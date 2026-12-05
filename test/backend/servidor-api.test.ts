/** Pruebas de la API HTTP (RF-26, RF-27, RNF-08, RNF-09) contra `createApp` con `MemoryStore`.
 * El inicio de sesión con Google usa un JWKS local generado con jose: ninguna prueba sale a la red. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createApp, type Deps } from '../../src/server/app.ts';
import { loadConfig } from '../../src/server/config.ts';
import { MemoryStore } from '../../src/server/store/memory.ts';
import { Knowledge } from '../../src/server/ai/knowledge.ts';
import { parseCatalog, parseScenarioSet } from '../../src/data/schema.ts';
import { manifestSchema, parseInventory } from '../../src/data/psi/inventory.ts';

const read = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const catalog = parseCatalog(await read('../../src/data/catalog.v2.json'));
const scenarios = parseScenarioSet(await read('../../src/data/scenarios.json'));
const inventory = parseInventory(await read('../../data/psi/inventario.json'));
const manifest = manifestSchema.parse(await read('../../data/psi/manifest.json'));
const knowledge = new Knowledge(catalog, inventory, []);

const ORIGIN = 'http://127.0.0.1:8787';
const CLIENT_ID = 'pyros-pruebas.apps.googleusercontent.com';
const NOW = new Date('2026-12-02T15:00:00Z');

// Par de claves local que hace de «Google» en las pruebas.
const {privateKey, publicKey} = await generateKeyPair('RS256');
const jwk: JWK = {...await exportJWK(publicKey), kid: 'clave-prueba', alg: 'RS256', use: 'sig'};
const jwks = createLocalJWKSet({keys: [jwk]});

async function googleToken(claims: Record<string, unknown> = {}, opts: {aud?: string; iss?: string; expSeconds?: number} = {}) {
  const iat = Math.floor(NOW.getTime() / 1000);
  return new SignJWT({email: 'ana@example.org', email_verified: true, name: 'Ana Prueba', ...claims})
    .setProtectedHeader({alg: 'RS256', kid: 'clave-prueba'})
    .setIssuer(opts.iss ?? 'https://accounts.google.com').setAudience(opts.aud ?? CLIENT_ID)
    .setSubject(String(claims.sub ?? 'google-sub-ana')).setIssuedAt(iat).setExpirationTime(iat + (opts.expSeconds ?? 3600))
    .sign(privateKey);
}

interface Harness { base: string; store: MemoryStore; logs: Record<string, unknown>[]; server: Server; close: () => Promise<void> }

async function start(overrides: Partial<Deps> = {}, env: Record<string, string> = {}): Promise<Harness> {
  const store = new MemoryStore();
  await store.init();
  const logs: Record<string, unknown>[] = [];
  const config = loadConfig({PUBLIC_ORIGIN: ORIGIN, GOOGLE_CLIENT_ID: CLIENT_ID, ADMIN_EMAILS: 'admin@example.org', ...env});
  const {handler} = createApp({
    config, store, knowledge, inventory, manifest, tables: [], catalog, scenarios,
    generator: null, verifier: null, jwks, log: e => logs.push(e), now: () => NOW, ...overrides,
  });
  const server = createServer((req, res) => { void handler(req, res); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const {port} = server.address() as AddressInfo;
  return {base: `http://127.0.0.1:${port}`, store, logs, server, close: () => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); })};
}

type Req = {method?: string; body?: unknown; raw?: string; cookie?: string; csrf?: boolean; origin?: string | null; type?: string};
async function call(h: Harness, path: string, r: Req = {}) {
  const method = r.method ?? (r.body !== undefined || r.raw !== undefined ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  const mutating = method !== 'GET' && method !== 'HEAD';
  if (mutating && r.csrf !== false) headers['x-pyros-csrf'] = '1';
  if (mutating && r.origin !== null) headers.origin = r.origin ?? ORIGIN;
  if (r.body !== undefined || r.raw !== undefined) headers['content-type'] = r.type ?? 'application/json';
  if (r.cookie) headers.cookie = r.cookie;
  const res = await fetch(h.base + path, {method, headers, body: r.raw ?? (r.body !== undefined ? JSON.stringify(r.body) : undefined)});
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(text); } catch { /* respuesta no JSON */ }
  return {status: res.status, json, headers: res.headers};
}

/** Inicia sesión con un token firmado localmente y devuelve la cookie `pyros_sesion=…`. */
async function login(h: Harness, claims: Record<string, unknown> = {}) {
  const r = await call(h, '/api/auth/google', {body: {credential: await googleToken(claims)}});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const set = r.headers.get('set-cookie') ?? '';
  const cookie = /^(pyros_sesion=[^;]+)/.exec(set)?.[1];
  assert.ok(cookie, set);
  return {cookie, user: r.json.usuario as {id: string; role: string; consentAt: string | null}, setCookie: set};
}
const withConsent = async (h: Harness, claims: Record<string, unknown> = {}) => {
  const s = await login(h, claims);
  assert.equal((await call(h, '/api/yo/consentimiento', {body: {acepto: true}, cookie: s.cookie})).status, 200);
  return s;
};

test('RNF-09 · /api/health informa almacén, IA en modo evidencia y versión, con encabezados de seguridad', async t => {
  const h = await start(); t.after(h.close);
  const r = await call(h, '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.json.estado, 'degradado');
  assert.equal((r.json.almacen as {tipo: string}).tipo, 'memoria');
  assert.match(JSON.stringify(r.json.ia), /modo evidencia/);
  assert.match(r.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(r.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
  assert.equal(h.logs.at(-1)?.ruta, '/api/health');
  assert.equal(h.logs.at(-1)?.estado, 200);
});

test('RF-26 · /api/config expone el cliente de Google y la cuota anónima sin el sujeto con hash de IP', async t => {
  const h = await start(); t.after(h.close);
  const r = await call(h, '/api/config');
  assert.equal(r.status, 200);
  assert.equal(r.json.googleClientId, CLIENT_ID);
  assert.equal(r.json.usuario, null);
  assert.deepEqual(r.json.cuota, {limit: 15, used: 0, remaining: 15, resetAt: '2026-12-02T23:59:59Z'});
  assert.equal((await call(h, '/api/no-existe')).status, 404);
});

test('RNF-08 · CSRF: un POST sin x-pyros-csrf o con Origin ajeno o ausente devuelve 403', async t => {
  const h = await start(); t.after(h.close);
  const body = {question: '¿Cuánto duró FLEX-005?'};
  assert.equal((await call(h, '/api/ia/preguntar', {body, csrf: false})).status, 403);
  assert.equal((await call(h, '/api/ia/preguntar', {body, origin: 'https://atacante.example'})).status, 403);
  assert.equal((await call(h, '/api/ia/preguntar', {body, origin: null})).status, 403);
  const ok = await call(h, '/api/ia/preguntar', {body});
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
});

test('RNF-08 · cuerpo: 415 si no es JSON, 400 si el JSON es inválido o no cumple el esquema, 413 si supera el límite', async t => {
  const h = await start(); t.after(h.close);
  assert.equal((await call(h, '/api/ia/preguntar', {raw: 'question=hola', type: 'text/plain'})).status, 415);
  assert.equal((await call(h, '/api/ia/preguntar', {raw: '{"question":'})).status, 400);
  const bad = await call(h, '/api/ia/preguntar', {body: {question: ''}});
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.json.campos, ['question']);
  const big = await call(h, '/api/ia/preguntar', {raw: JSON.stringify({question: 'x', relleno: 'a'.repeat(40_000)})});
  assert.equal(big.status, 413);
  assert.equal(big.json.error, 'Cuerpo demasiado grande.');
});

test('RF-20 · /api/ia/preguntar entiende «¿Cuánto duró FLEX-005?» enviado en UTF-8 o en Latin-1 (PowerShell 5.1)', async t => {
  const h = await start(); t.after(h.close);
  const json = JSON.stringify({question: '¿Cuánto duró FLEX-005?'});
  for (const bytes of [Buffer.from(json, 'utf8'), Buffer.from(json, 'latin1')]) {
    const res = await fetch(h.base + '/api/ia/preguntar', {method: 'POST', body: bytes,
      headers: {'content-type': 'application/json', 'x-pyros-csrf': '1', origin: ORIGIN}});
    const r = await res.json() as {respuesta: {status: string; claims: {evidenceIds: string[]}[]}};
    assert.equal(res.status, 200);
    assert.equal(r.respuesta.status, 'respuesta');
    assert.deepEqual(r.respuesta.claims[0].evidenceIds, ['MED:FLEX-005:burnTime'], `${bytes.length} bytes`);
  }
});

test('RNF-08 · límite de tasa: la solicitud 121 en el mismo minuto recibe 429', async t => {
  const h = await start(); t.after(h.close);
  for (let i = 0; i < 120; i++) assert.equal((await call(h, '/api/health')).status, 200, `solicitud ${i + 1}`);
  const r = await call(h, '/api/health');
  assert.equal(r.status, 429);
  assert.match(String(r.json.error), /espera un minuto/);
});

test('RF-26 · inicio de sesión con Google: cookie HttpOnly SameSite=Strict, /api/yo y cierre de sesión', async t => {
  const h = await start(); t.after(h.close);
  const s = await login(h);
  assert.match(s.setCookie, /HttpOnly/);
  assert.match(s.setCookie, /SameSite=Strict/);
  assert.match(s.setCookie, /Max-Age=2592000/);
  assert.doesNotMatch(s.setCookie, /Secure/, 'en desarrollo no se fuerza Secure');
  assert.equal(s.user.role, 'user');
  const yo = await call(h, '/api/yo', {cookie: s.cookie});
  assert.equal(yo.status, 200);
  assert.equal((yo.json.usuario as {email: string}).email, 'ana@example.org');
  // Los logs no contienen el correo ni el token.
  assert.doesNotMatch(JSON.stringify(h.logs), /ana@example\.org|pyros_sesion=/);
  const out = await call(h, '/api/auth/salir', {method: 'POST', cookie: s.cookie});
  assert.equal(out.status, 200);
  assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.equal((await call(h, '/api/yo', {cookie: s.cookie})).status, 401);
});

test('RF-26 · se rechazan tokens con otra audiencia, otro emisor, caducados o con correo sin verificar', async t => {
  const h = await start(); t.after(h.close);
  const tokens = [
    await googleToken({}, {aud: 'otro-cliente'}),
    await googleToken({}, {iss: 'https://evil.example'}),
    await googleToken({}, {expSeconds: -120}),
    await googleToken({email_verified: false}),
  ];
  for (const credential of tokens) assert.equal((await call(h, '/api/auth/google', {body: {credential}})).status, 401);
  assert.equal(await h.store.countUsers(), 0);
});

test('RF-26 · sin GOOGLE_CLIENT_ID el inicio de sesión responde 503', async t => {
  const h = await start({jwks: null}); t.after(h.close);
  assert.equal((await call(h, '/api/auth/google', {body: {credential: await googleToken()}})).status, 503);
});

test('RF-27 · guardar elementos exige sesión y consentimiento; CRUD por usuario', async t => {
  const h = await start(); t.after(h.close);
  const item = {kind: 'nota', title: 'Mi nota', data: {texto: 'FLEX-005'}};
  assert.equal((await call(h, '/api/yo/elementos', {body: item})).status, 401);
  const s = await login(h);
  const noConsent = await call(h, '/api/yo/elementos', {body: item, cookie: s.cookie});
  assert.equal(noConsent.status, 403);
  assert.equal(noConsent.json.consentimiento, false);
  assert.equal((await call(h, '/api/yo/consentimiento', {body: {acepto: false}, cookie: s.cookie})).status, 400);
  const consent = await call(h, '/api/yo/consentimiento', {body: {acepto: true}, cookie: s.cookie});
  assert.equal((consent.json.usuario as {consentAt: string}).consentAt, NOW.toISOString());

  const created = await call(h, '/api/yo/elementos', {body: item, cookie: s.cookie});
  assert.equal(created.status, 201);
  const el = created.json.elemento as {id: string; title: string; data: unknown};
  assert.deepEqual(el.data, {texto: 'FLEX-005'});
  const updated = await call(h, '/api/yo/elementos', {body: {...item, id: el.id, title: 'Renombrada'}, cookie: s.cookie});
  assert.equal(updated.status, 201);
  assert.equal((updated.json.elemento as {id: string}).id, el.id);
  await call(h, '/api/yo/elementos', {body: {kind: 'informe', title: 'Informe', data: {}}, cookie: s.cookie});
  const notas = await call(h, '/api/yo/elementos?tipo=nota', {cookie: s.cookie});
  assert.deepEqual((notas.json.elementos as {title: string}[]).map(e => e.title), ['Renombrada']);
  assert.equal((await call(h, '/api/yo/elementos?tipo=desconocido', {cookie: s.cookie})).status, 400);

  // Otro usuario no ve, no sobrescribe ni borra elementos ajenos.
  const otro = await withConsent(h, {sub: 'google-sub-beto', email: 'beto@example.org'});
  assert.deepEqual((await call(h, '/api/yo/elementos', {cookie: otro.cookie})).json.elementos, []);
  assert.equal((await call(h, '/api/yo/elementos', {body: {...item, id: el.id}, cookie: otro.cookie})).status, 404);
  assert.equal((await call(h, `/api/yo/elementos/${el.id}`, {method: 'DELETE', cookie: otro.cookie})).status, 404);

  assert.equal((await call(h, `/api/yo/elementos/${el.id}`, {method: 'DELETE', cookie: s.cookie})).status, 200);
  assert.equal((await call(h, `/api/yo/elementos/${el.id}`, {method: 'DELETE', cookie: s.cookie})).status, 404);
});

test('RF-27 · un id inexistente no crea un elemento nuevo y un elemento sin data se rechaza', async t => {
  const h = await start(); t.after(h.close);
  const s = await withConsent(h);
  const ghost = await call(h, '/api/yo/elementos', {body: {id: '00000000-0000-4000-8000-000000000000', kind: 'nota', title: 'Fantasma', data: {}}, cookie: s.cookie});
  assert.equal(ghost.status, 404);
  const noData = await call(h, '/api/yo/elementos', {body: {kind: 'nota', title: 'Sin datos'}, cookie: s.cookie});
  assert.equal(noData.status, 400);
  assert.deepEqual((await call(h, '/api/yo/elementos', {cookie: s.cookie})).json.elementos, []);
});

test('RF-27 · máximo 500 elementos por usuario: el 501 devuelve 409, pero se puede actualizar uno existente', async t => {
  const h = await start(); t.after(h.close);
  const s = await withConsent(h);
  let last = '';
  for (let i = 0; i < 500; i++) last = (await h.store.saveItem(s.user.id, {kind: 'nota', title: `n${i}`, data: {i}}, NOW.toISOString())).id;
  const over = await call(h, '/api/yo/elementos', {body: {kind: 'nota', title: 'una más', data: {}}, cookie: s.cookie});
  assert.equal(over.status, 409);
  assert.equal((await call(h, '/api/yo/elementos', {body: {id: last, kind: 'nota', title: 'editada', data: {}}, cookie: s.cookie})).status, 201);
});

test('RF-27 · exportar devuelve un adjunto con los datos y borrar la cuenta elimina usuario, sesión y elementos', async t => {
  const h = await start(); t.after(h.close);
  const s = await withConsent(h);
  await call(h, '/api/yo/elementos', {body: {kind: 'comparacion', title: 'FLEX-005 vs FLEX-006', data: {a: 'FLEX-005', b: 'FLEX-006'}}, cookie: s.cookie});
  const exp = await call(h, '/api/yo/exportar', {cookie: s.cookie});
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-disposition') ?? '', /attachment; filename="pyros-mis-datos\.json"/);
  assert.equal((exp.json.usuario as {email: string}).email, 'ana@example.org');
  assert.equal((exp.json.elementos as unknown[]).length, 1);
  assert.equal(exp.json.exportado, NOW.toISOString());

  const del = await call(h, '/api/yo', {method: 'DELETE', cookie: s.cookie});
  assert.equal(del.status, 200);
  assert.match(del.headers.get('set-cookie') ?? '', /Max-Age=0/);
  assert.equal((await call(h, '/api/yo', {cookie: s.cookie})).status, 401);
  assert.equal(await h.store.countUsers(), 0);
  assert.deepEqual(await h.store.listItems(s.user.id), []);
});

test('RF-27 · /api/admin/* responde 401 sin sesión, 403 a un usuario y 200 a un correo de ADMIN_EMAILS', async t => {
  const h = await start(); t.after(h.close);
  assert.equal((await call(h, '/api/admin/ajustes')).status, 401);
  const user = await login(h);
  assert.equal((await call(h, '/api/admin/ajustes', {cookie: user.cookie})).status, 403);
  assert.equal((await call(h, '/api/admin/metricas', {cookie: user.cookie})).status, 403);
  assert.equal((await call(h, '/api/admin/ajustes', {method: 'PUT', body: {cuota: {anonymousPerDay: 1, userPerDay: 1}}, cookie: user.cookie})).status, 403);

  const admin = await login(h, {sub: 'google-sub-admin', email: 'Admin@Example.org'});
  assert.equal(admin.user.role, 'admin');
  const get = await call(h, '/api/admin/ajustes', {cookie: admin.cookie});
  assert.equal(get.status, 200);
  assert.deepEqual(get.json.cuota, {anonymousPerDay: 15, userPerDay: 60});
  const put = await call(h, '/api/admin/ajustes', {method: 'PUT', body: {cuota: {anonymousPerDay: 3, userPerDay: 9}}, cookie: admin.cookie});
  assert.equal(put.status, 200);
  assert.deepEqual(put.json.cuota, {anonymousPerDay: 3, userPerDay: 9});
  assert.equal((await call(h, '/api/admin/ajustes', {method: 'PUT', body: {cuota: {anonymousPerDay: -1, userPerDay: 9}}, cookie: admin.cookie})).status, 400);
  const m = await call(h, '/api/admin/metricas', {cookie: admin.cookie});
  assert.equal(m.status, 200);
  assert.equal(m.json.usuarios, 2);
  assert.ok((m.json.requests as number) >= 8);
});

test('RF-27 · cuota diaria de IA: al agotarse devuelve 429 con resetAt y la cuota de usuario es aparte', async t => {
  const h = await start(); t.after(h.close);
  await h.store.setQuota({anonymousPerDay: 2, userPerDay: 1});
  const q = {question: '¿Cuánto duró FLEX-005?'};
  const first = await call(h, '/api/ia/preguntar', {body: q});
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.cuota, {limit: 2, used: 1, remaining: 1, resetAt: '2026-12-02T23:59:59Z'});
  assert.equal((await call(h, '/api/ia/preguntar', {body: q})).status, 200);
  const over = await call(h, '/api/ia/preguntar', {body: q});
  assert.equal(over.status, 429);
  assert.deepEqual(over.json.cuota, {limit: 2, used: 2, remaining: 0, resetAt: '2026-12-02T23:59:59Z'});

  const s = await login(h);
  assert.equal((await call(h, '/api/ia/preguntar', {body: q, cookie: s.cookie})).status, 200);
  assert.equal((await call(h, '/api/ia/preguntar', {body: q, cookie: s.cookie})).status, 429);
});

test('RF-23 · /api/escenarios/recomendacion devuelve ranking, recomendación y riesgo «no disponible»', async t => {
  const h = await start(); t.after(h.close);
  const r = await call(h, '/api/escenarios/recomendacion', {body: {scenarioId: 'ISS-CABINA'}});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(Array.isArray(r.json.ranking) || typeof r.json.ranking === 'object');
  assert.match(JSON.stringify(r.json.recomendacion), /"status":"(habilitada|retenida)"/);
  assert.match(JSON.stringify(r.json.riesgo), /no disponible/);
  const moon = await call(h, '/api/escenarios/recomendacion', {body: {scenarioId: 'LUNA-AIRE'}});
  assert.equal((moon.json.recomendacion as {status: string}).status, 'retenida');
  assert.equal((await call(h, '/api/escenarios/recomendacion', {body: {scenarioId: 'NO-EXISTE'}})).status, 404);
  assert.equal((await call(h, '/api/escenarios/recomendacion', {body: {scenario: {id: 'x'}}})).status, 400);
  assert.equal((await call(h, '/api/escenarios/recomendacion', {body: {scenarioId: 'ISS-CABINA', weights: {oxygen: 99}}})).status, 400);
});
