/** Cliente de la API de PYROS v2 (ADR 0007). Mismo origen, cookie HttpOnly gestionada por el navegador y
 * encabezado CSRF en todo método que modifica (RNF-08). Sin servidor, `probeServer` devuelve offline y la app
 * conserva el comportamiento de v1. Los tipos se importan del servidor y desaparecen al compilar. */
import type { AnswerResult, Turn } from '../server/ai/pipeline.ts';
import type { Recommendation, Thresholds } from '../server/ai/recommend.ts';
import type { RiskEstimate } from '../server/ai/risk.ts';
import type { Item, ItemKind, Quota, Role } from '../server/store/types.ts';
import type { RankedRun, RankingVariable } from '../data/ranking.ts';
import type { Scenario } from '../data/schema.ts';
import type { Inventory, ProgramCoverage } from '../data/psi/inventory.ts';

export type { AnswerResult, Item, ItemKind, Quota, Recommendation, RiskEstimate, Thresholds, Turn };
export interface QuotaStatus { limit: number; used: number; remaining: number; resetAt: string }
export interface PublicUser { id: string; email: string; name: string; role: Role; consentAt: string | null }
export interface ServerConfig { googleClientId: string | null; ia: {proveedor: string | null; verificador: string | null}; cuota: QuotaStatus; usuario: PublicUser | null }
export interface Health { estado: 'ok' | 'degradado' | 'error'; version: string; almacen?: {tipo: string; ok: boolean; detail: string}; ia?: {generador: {ok: boolean; detail: string}; verificador: {ok: boolean; detail: string}}; conocimiento?: string }
export interface Metrics { started: string; requests: number; errors5xx: number; byRoute: Record<string, number>; ai: Record<string, number>; usuarios: number; latenciaMediaMs: number }

export class ApiError extends Error {
  readonly status: number;
  readonly quota: QuotaStatus | null;
  readonly needsConsent: boolean;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.quota = (body.cuota as QuotaStatus | undefined) ?? null;
    this.needsConsent = body.consentimiento === false;
  }
}

const ITEM_ID = /^[0-9a-f-]{36}$/;

export function createApi(base = '', http: typeof fetch = (...a) => fetch(...a)) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {accept: 'application/json'};
    if (method !== 'GET') headers['x-pyros-csrf'] = '1';
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await http(base + path, {method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body)});
    let data: Record<string, unknown> = {};
    try { data = await res.json() as Record<string, unknown>; } catch { /* cuerpo vacío o no JSON */ }
    if (!res.ok) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `El servidor respondió ${res.status}.`, data);
    return data as T;
  }
  const itemPath = (id: string) => {
    if (!ITEM_ID.test(id)) throw new Error('El identificador del elemento no es válido.');
    return `/api/yo/elementos/${id}`;
  };
  return {
    health: () => request<Health>('GET', '/api/health'),
    config: () => request<ServerConfig>('GET', '/api/config'),
    psi: () => request<{inventario: Inventory; cobertura: ProgramCoverage[]; manifiesto: {archivos: number}}>('GET', '/api/psi/inventario'),
    ask: (question: string, history: Turn[]) => request<{respuesta: AnswerResult; cuota: QuotaStatus}>('POST', '/api/ia/preguntar', {question, history}),
    recommend: (input: {scenarioId?: string; scenario?: Scenario; weights?: Partial<Record<RankingVariable, number>>}) =>
      request<{ranking: RankedRun[]; recomendacion: Recommendation; riesgo: RiskEstimate}>('POST', '/api/escenarios/recomendacion', input),
    loginGoogle: (credential: string) => request<{usuario: PublicUser}>('POST', '/api/auth/google', {credential}),
    logout: () => request<{ok: true}>('POST', '/api/auth/salir'),
    me: () => request<{usuario: PublicUser}>('GET', '/api/yo'),
    consent: () => request<{usuario: PublicUser}>('POST', '/api/yo/consentimiento', {acepto: true}),
    exportData: () => request<Record<string, unknown>>('GET', '/api/yo/exportar'),
    deleteAccount: () => request<{borrado: true}>('DELETE', '/api/yo'),
    listItems: (kind?: ItemKind) => request<{elementos: Item[]}>('GET', `/api/yo/elementos${kind ? `?tipo=${encodeURIComponent(kind)}` : ''}`),
    saveItem: (item: {id?: string; kind: ItemKind; title: string; data: unknown}) => request<{elemento: Item}>('POST', '/api/yo/elementos', item),
    deleteItem: async (id: string) => request<{borrado: true}>('DELETE', itemPath(id)),
    adminSettings: () => request<{cuota: Quota; umbrales: Thresholds}>('GET', '/api/admin/ajustes'),
    saveAdminSettings: (input: {cuota?: Quota; umbrales?: Thresholds}) => request<{cuota: Quota; umbrales: Thresholds}>('PUT', '/api/admin/ajustes', input),
    metrics: () => request<Metrics>('GET', '/api/admin/metricas'),
  };
}
export type Api = ReturnType<typeof createApi>;

export type ServerProbe = {online: true; health: Health; config: ServerConfig} | {online: false; reason: string};

/** Detecta el servidor v2. Un 404 del servidor estático, una página HTML o un error de red significan «sin servidor». */
export async function probeServer(http: typeof fetch = (...a) => fetch(...a), base = ''): Promise<ServerProbe> {
  try {
    const api = createApi(base, http);
    const health = await api.health();
    if (typeof health?.version !== 'string') return {online: false, reason: 'La respuesta no es la API de PYROS.'};
    return {online: true, health, config: await api.config()};
  } catch (e) {
    return {online: false, reason: e instanceof ApiError ? `El servidor respondió ${e.status}.` : 'No hay servidor de PYROS en este origen.'};
  }
}
