/** Servicio HTTP de PYROS (ADR 0007). Rutas /api/* y la app estática compilada en un solo proceso.
 * Seguridad (RNF-08): Zod en toda entrada, límite de cuerpo, CSRF por encabezado y Origin, cookies HttpOnly,
 * CSP, límite de tasa por IP, errores genéricos y logs sin datos personales. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { z } from 'zod';
import type { JWTVerifyGetKey } from 'jose';
import type { Config } from './config.ts';
import type { Store, User } from './store/types.ts';
import { ITEM_KINDS, quotaSchema } from './store/types.ts';
import { COOKIE, hashToken, newSessionToken, readCookie, sessionCookie, SESSION_DAYS, verifyGoogleIdToken } from './auth.ts';
import type { Knowledge } from './ai/knowledge.ts';
import type { LLMProvider } from './ai/provider.ts';
import { answerQuestion } from './ai/pipeline.ts';
import { DEFAULT_THRESHOLDS, recommend, thresholdsSchema } from './ai/recommend.ts';
import { estimateRisk } from './ai/risk.ts';
import type { Catalog, ScenarioSet } from '../data/schema.ts';
import { parseScenario } from '../data/schema.ts';
import { DEFAULT_WEIGHTS, RANKING_VARIABLES, rankRuns } from '../data/ranking.ts';
import { coverage, type Inventory, type Manifest } from '../data/psi/inventory.ts';
import type { TableRecord } from '../data/psi/ingest.ts';
import { linearTrend, tableColumn } from '../science/stats.ts';

export const API_VERSION = '2.0.0';

export const SERVER_CSP = [
  "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style", "style-src-attr 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com", "font-src 'self'",
  "connect-src 'self' https://accounts.google.com/gsi/", "frame-src https://accounts.google.com/gsi/",
  "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const SECURITY = {
  'content-security-policy': SERVER_CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin-allow-popups', 'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const TYPES: Record<string, string> = {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.json': 'application/json', '.webp': 'image/webp'};

export interface Deps {
  config: Config; store: Store; knowledge: Knowledge; inventory: Inventory; manifest: Manifest; tables: TableRecord[];
  catalog: Catalog; scenarios: ScenarioSet; generator: LLMProvider | null; verifier: LLMProvider | null;
  jwks: JWTVerifyGetKey | null; log: (entry: Record<string, unknown>) => void; now?: () => Date;
}

class HttpError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra; }
}

const turnSchema = z.object({role: z.enum(['user', 'assistant']), content: z.string().max(4000), entities: z.array(z.string().max(40)).max(20).optional()});
const askSchema = z.object({question: z.string().trim().min(1).max(500), history: z.array(turnSchema).max(12).default([])});
const itemSchema = z.object({id: z.uuid().optional(), kind: z.enum(ITEM_KINDS), title: z.string().trim().min(1).max(160), data: z.json()});
const recommendSchema = z.object({scenarioId: z.string().max(40).optional(), scenario: z.unknown().optional(), weights: z.record(z.enum(RANKING_VARIABLES), z.number().min(0).max(10)).optional()});
const trendSchema = z.object({psiId: z.string().regex(/^PSI-\d+$/), x: z.string().min(1).max(200), y: z.string().min(1).max(200)});

const UTF8 = new TextDecoder('utf-8', {fatal: true});
/** El cuerpo se lee como UTF-8. Si los bytes no son UTF-8 válido (p. ej., Invoke-RestMethod de PowerShell 5.1 envía
 * Latin-1 sin declarar charset), se decodifica como Latin-1 para no perder las tildes de la pregunta. */
export function decodeBody(bytes: Buffer): string {
  try { return UTF8.decode(bytes); } catch { return bytes.toString('latin1'); }
}

export function createApp(deps: Deps) {
  const now = deps.now ?? (() => new Date());
  const metrics = {started: now().toISOString(), requests: 0, errors5xx: 0, byRoute: {} as Record<string, number>, ai: {respuesta: 0, abstencion: 0, generativo: 0, evidencia: 0, cuota: 0}, latencyMsTotal: 0};
  const buckets = new Map<string, {tokens: number; at: number}>();
  const ipKey = (req: IncomingMessage) => createHash('sha256').update(deps.config.quotaSalt + (req.socket.remoteAddress ?? '')).digest('hex').slice(0, 24);

  function rateLimited(req: IncomingMessage): boolean {
    const key = ipKey(req), t = now().getTime();
    const b = buckets.get(key) ?? {tokens: 120, at: t};
    b.tokens = Math.min(120, b.tokens + ((t - b.at) / 60_000) * 120);
    b.at = t;
    if (b.tokens < 1) { buckets.set(key, b); return true; }
    b.tokens -= 1; buckets.set(key, b);
    if (buckets.size > 10_000) buckets.clear();
    return false;
  }

  async function body(req: IncomingMessage, limit: number): Promise<unknown> {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Se espera JSON.');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > limit) throw new HttpError(413, 'Cuerpo demasiado grande.');
      chunks.push(chunk as Buffer);
    }
    try { return JSON.parse(decodeBody(Buffer.concat(chunks))); } catch { throw new HttpError(400, 'JSON inválido.'); }
  }
  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const r = schema.safeParse(value);
    if (!r.success) throw new HttpError(400, 'Solicitud inválida.', {campos: r.error.issues.slice(0, 5).map(i => i.path.join('.') || '(raíz)')});
    return r.data;
  }
  function csrf(req: IncomingMessage) {
    if (req.headers['x-pyros-csrf'] !== '1' || req.headers.origin !== deps.config.origin) throw new HttpError(403, 'Solicitud no permitida.');
  }
  async function currentUser(req: IncomingMessage): Promise<User | null> {
    const token = readCookie(req.headers.cookie);
    return token ? deps.store.sessionUser(hashToken(token), now().toISOString()) : null;
  }
  async function requireUser(req: IncomingMessage) {
    const u = await currentUser(req);
    if (!u) throw new HttpError(401, 'Inicia sesión para guardar en el servidor.');
    return u;
  }
  async function requireConsent(req: IncomingMessage) {
    const u = await requireUser(req);
    if (!u.consentAt) throw new HttpError(403, 'Acepta el aviso de datos antes de guardar en el servidor.', {consentimiento: false});
    return u;
  }
  async function requireAdmin(req: IncomingMessage) {
    const u = await requireUser(req);
    if (u.role !== 'admin') throw new HttpError(403, 'Requiere rol de administrador.');
    return u;
  }
  const day = () => now().toISOString().slice(0, 10);
  const resetAt = () => `${day()}T23:59:59Z`;
  async function quotaStatus(req: IncomingMessage, user: User | null) {
    const q = await deps.store.getQuota();
    const limit = user ? q.userPerDay : q.anonymousPerDay;
    const subject = user ? `u:${user.id}` : `ip:${createHash('sha256').update(deps.config.quotaSalt + day() + (req.socket.remoteAddress ?? '')).digest('hex').slice(0, 32)}`;
    const used = await deps.store.usage(subject, day());
    return {limit, used, remaining: Math.max(0, limit - used), resetAt: resetAt(), subject};
  }
  const publicUser = (u: User) => ({id: u.id, email: u.email, name: u.name, role: u.role, consentAt: u.consentAt});

  async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<[number, unknown, Record<string, string>?]> {
    const m = req.method ?? 'GET';
    if (m !== 'GET' && m !== 'HEAD') csrf(req);
    if (path === '/api/health' && m === 'GET') {
      const [store, gen, ver] = await Promise.all([deps.store.health(), deps.generator?.health() ?? Promise.resolve({ok: false, detail: 'sin modelo configurado: modo evidencia'}), deps.verifier?.health() ?? Promise.resolve({ok: false, detail: 'sin verificador separado configurado'})]);
      return [store.ok ? 200 : 503, {estado: store.ok ? (gen.ok ? 'ok' : 'degradado') : 'error', version: API_VERSION, almacen: {tipo: deps.store.kind, ...store}, ia: {generador: gen, verificador: ver}, conocimiento: deps.knowledge.version}];
    }
    if (path === '/api/config' && m === 'GET') {
      const user = await currentUser(req);
      return [200, {googleClientId: deps.config.googleClientId, ia: {proveedor: deps.generator ? `${deps.generator.name}:${deps.generator.model}` : null, verificador: deps.verifier ? `${deps.verifier.name}:${deps.verifier.model}` : null}, cuota: await quotaStatus(req, user).then(({subject: _, ...q}) => q), usuario: user ? publicUser(user) : null}];
    }
    if (path === '/api/psi/inventario' && m === 'GET') return [200, {inventario: deps.inventory, cobertura: coverage(deps.inventory, deps.manifest), manifiesto: {procesador: deps.manifest.processor, archivos: deps.manifest.files.length}}];
    const table = /^\/api\/psi\/tablas\/(PSI-\d+)$/.exec(path);
    if (table && m === 'GET') {
      const t = deps.tables.filter(x => x.psiId === table[1]);
      if (!t.length) throw new HttpError(404, 'No hay tabla ingerida para esa investigación.');
      return [200, {tablas: t}];
    }
    if (path === '/api/ciencia/tendencia' && m === 'POST') {
      const b = parse(trendSchema, await body(req, 4096));
      const t = deps.tables.find(x => x.psiId === b.psiId);
      if (!t) throw new HttpError(404, 'No hay tabla ingerida para esa investigación.');
      const tbl = {columns: t.columnas, rows: t.filas};
      let x, y;
      try { x = tableColumn(tbl, b.x); y = tableColumn(tbl, b.y); } catch (e) { throw new HttpError(400, (e as Error).message); }
      const trend = linearTrend(x.values, y.values, {xUnit: x.unit, yUnit: y.unit});
      const {extrapolationWarning: _, ...out} = trend.ok ? trend : {...trend, extrapolationWarning: null};
      return [200, {tendencia: out, procedencia: {archivo: t.archivo, sha256: t.procedencia.sha256}, etiqueta: 'RESULTADO DEL MODELO'}];
    }
    if (path === '/api/ia/preguntar' && m === 'POST') {
      const b = parse(askSchema, await body(req, 32_768));
      const user = await currentUser(req);
      const q = await quotaStatus(req, user);
      if (q.remaining <= 0) { metrics.ai.cuota++; throw new HttpError(429, 'Cuota diaria de IA agotada.', {cuota: {limit: q.limit, used: q.used, remaining: 0, resetAt: q.resetAt}}); }
      await deps.store.incrementUsage(q.subject, day());
      const answer = await answerQuestion({knowledge: deps.knowledge, generator: deps.generator, verifier: deps.verifier}, b.question, b.history);
      metrics.ai[answer.status]++; metrics.ai[answer.mode]++;
      return [200, {respuesta: answer, cuota: {limit: q.limit, used: q.used + 1, remaining: q.remaining - 1, resetAt: q.resetAt}}];
    }
    if (path === '/api/escenarios/recomendacion' && m === 'POST') {
      const b = parse(recommendSchema, await body(req, 8192));
      let scenario;
      try { scenario = b.scenario ? parseScenario(b.scenario) : deps.scenarios.scenarios.find(s => s.id === b.scenarioId); } catch { throw new HttpError(400, 'Escenario inválido.'); }
      if (!scenario) throw new HttpError(404, 'Escenario desconocido.');
      const weights = {...DEFAULT_WEIGHTS, ...b.weights};
      const thresholds = thresholdsSchema.safeParse(await deps.store.getSetting('umbrales')).data ?? DEFAULT_THRESHOLDS;
      try {
        return [200, {ranking: rankRuns(deps.catalog, scenario, weights), recomendacion: recommend(deps.catalog, scenario, weights, thresholds), riesgo: estimateRisk(scenario)}];
      } catch (e) { throw new HttpError(400, (e as Error).message); }
    }
    if (path === '/api/auth/google' && m === 'POST') {
      if (!deps.config.googleClientId || !deps.jwks) throw new HttpError(503, 'El inicio de sesión con Google no está configurado en este servidor.');
      const b = parse(z.object({credential: z.string().min(20).max(4096)}), await body(req, 8192));
      let id;
      try { id = await verifyGoogleIdToken(b.credential, deps.config.googleClientId, deps.jwks, now()); } catch { throw new HttpError(401, 'No se pudo verificar la identidad con Google.'); }
      const user = await deps.store.upsertUser({googleSub: id.sub, email: id.email, name: id.name, role: deps.config.adminEmails.includes(id.email) ? 'admin' : 'user'});
      const token = newSessionToken();
      await deps.store.createSession(user.id, hashToken(token), new Date(now().getTime() + SESSION_DAYS * 86400_000).toISOString());
      return [200, {usuario: publicUser(user)}, {'set-cookie': sessionCookie(token, deps.config.production)}];
    }
    if (path === '/api/auth/salir' && m === 'POST') {
      const token = readCookie(req.headers.cookie);
      if (token) await deps.store.deleteSession(hashToken(token));
      return [200, {ok: true}, {'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`}];
    }
    if (path === '/api/yo' && m === 'GET') { const u = await requireUser(req); return [200, {usuario: publicUser(u)}]; }
    if (path === '/api/yo/consentimiento' && m === 'POST') {
      const u = await requireUser(req);
      parse(z.object({acepto: z.literal(true)}), await body(req, 1024));
      await deps.store.setConsent(u.id, now().toISOString());
      return [200, {usuario: publicUser((await deps.store.getUser(u.id))!)}];
    }
    if (path === '/api/yo/exportar' && m === 'GET') {
      const u = await requireUser(req);
      return [200, {exportado: now().toISOString(), usuario: publicUser(u), elementos: await deps.store.listItems(u.id)}, {'content-disposition': 'attachment; filename="pyros-mis-datos.json"'}];
    }
    if (path === '/api/yo' && m === 'DELETE') {
      const u = await requireUser(req);
      await deps.store.deleteUser(u.id);
      return [200, {borrado: true}, {'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`}];
    }
    if (path === '/api/yo/elementos' && m === 'GET') {
      const u = await requireUser(req);
      const kind = new URL(req.url ?? '/', 'http://x').searchParams.get('tipo');
      const k = kind ? parse(z.enum(ITEM_KINDS), kind) : undefined;
      return [200, {elementos: await deps.store.listItems(u.id, k)}];
    }
    if (path === '/api/yo/elementos' && m === 'POST') {
      const u = await requireConsent(req);
      const b = parse(itemSchema, await body(req, 262_144));
      if ((await deps.store.listItems(u.id)).length >= 500 && !b.id) throw new HttpError(409, 'Límite de 500 elementos guardados.');
      try { return [201, {elemento: await deps.store.saveItem(u.id, b, now().toISOString())}]; } catch { throw new HttpError(404, 'No encontrado.'); }
    }
    const del = /^\/api\/yo\/elementos\/([0-9a-f-]{36})$/.exec(path);
    if (del && m === 'DELETE') {
      const u = await requireUser(req);
      if (!(await deps.store.deleteItem(u.id, del[1]))) throw new HttpError(404, 'No encontrado.');
      return [200, {borrado: true}];
    }
    if (path === '/api/admin/ajustes' && m === 'GET') {
      await requireAdmin(req);
      return [200, {cuota: await deps.store.getQuota(), umbrales: thresholdsSchema.safeParse(await deps.store.getSetting('umbrales')).data ?? DEFAULT_THRESHOLDS}];
    }
    if (path === '/api/admin/ajustes' && m === 'PUT') {
      await requireAdmin(req);
      const b = parse(z.object({cuota: quotaSchema.optional(), umbrales: thresholdsSchema.optional()}), await body(req, 2048));
      if (b.cuota) await deps.store.setQuota(b.cuota);
      if (b.umbrales) await deps.store.setSetting('umbrales', b.umbrales);
      return [200, {cuota: await deps.store.getQuota(), umbrales: thresholdsSchema.safeParse(await deps.store.getSetting('umbrales')).data ?? DEFAULT_THRESHOLDS}];
    }
    if (path === '/api/admin/metricas' && m === 'GET') {
      await requireAdmin(req);
      return [200, {...metrics, usuarios: await deps.store.countUsers(), latenciaMediaMs: metrics.requests ? Math.round(metrics.latencyMsTotal / metrics.requests) : 0}];
    }
    throw new HttpError(path.startsWith('/api/') ? 404 : 405, 'Ruta no encontrada.');
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (!deps.config.staticDir) { res.writeHead(404, {...SECURITY, 'content-type': 'text/plain; charset=utf-8'}); res.end('Sin interfaz compilada.'); return 404; }
    const root = resolve(deps.config.staticDir);
    const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!path.startsWith(root + sep)) { res.writeHead(403, SECURITY); res.end(); return 403; }
    try {
      const bytes = await readFile(path);
      res.writeHead(200, {...SECURITY, 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': bytes.length, 'cache-control': /\/assets\//.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache'});
      res.end(req.method === 'HEAD' ? undefined : bytes);
      return 200;
    } catch { res.writeHead(404, {...SECURITY, 'content-type': 'text/plain; charset=utf-8'}); res.end('No se encuentra el recurso'); return 404; }
  }

  async function handler(req: IncomingMessage, res: ServerResponse) {
    const id = randomUUID(), t0 = performance.now();
    let pathname = '/';
    let status = 500;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      if (rateLimited(req)) throw new HttpError(429, 'Demasiadas solicitudes; espera un minuto.');
      if (pathname.startsWith('/api/')) {
        const [s, payload, headers = {}] = await route(req, res, pathname);
        status = s;
        res.writeHead(s, {...SECURITY, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-request-id': id, ...headers});
        res.end(JSON.stringify(payload));
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        status = await serveStatic(req, res, pathname);
      } else throw new HttpError(405, 'Método no permitido.');
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, 'Error interno.');
      status = err.status;
      if (!(e instanceof HttpError)) deps.log({nivel: 'error', id, ruta: pathname.slice(0, 80), error: (e as Error)?.name ?? 'Error'});
      if (!res.headersSent) {
        res.writeHead(err.status, {...SECURITY, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-request-id': id});
        res.end(JSON.stringify({error: err.message, ...err.extra}));
      } else res.end();
    } finally {
      const ms = Math.round(performance.now() - t0);
      metrics.requests++; metrics.latencyMsTotal += ms;
      if (status >= 500) metrics.errors5xx++;
      const group = pathname.startsWith('/api/') ? pathname.replace(/\/(PSI-\d+|[0-9a-f-]{36})$/, '/:id') : 'estatico';
      metrics.byRoute[group] = (metrics.byRoute[group] ?? 0) + 1;
      deps.log({nivel: 'info', id, metodo: req.method, ruta: group, estado: status, ms});
    }
  }
  return {handler, metrics};
}
