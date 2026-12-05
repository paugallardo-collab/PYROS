/** Cliente de la API y lógica de los ViewModels v2 (RF-20, RF-24, RF-26, RF-27). Sin red: `fetch` simulado. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi, probeServer } from '../../src/frontend/api.ts';
import { historyFor, quotaText, reportFile, type ChatTurn } from '../../src/frontend/viewmodels/chat.logic.ts';

type Call = {url: string; init: RequestInit};
function fakeFetch(responses: (url: string, init: RequestInit) => {status: number; body?: unknown; type?: string}) {
  const calls: Call[] = [];
  const http = (async (input: string | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({url, init});
    const r = responses(url, init);
    return new Response(r.body === undefined ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body), {status: r.status, headers: {'content-type': r.type ?? 'application/json'}});
  }) as typeof fetch;
  return {http, calls};
}
const header = (c: Call, name: string) => new Headers(c.init.headers).get(name);

test('RNF-08 · el cliente envía CSRF y JSON solo en métodos que modifican, con cookies del mismo origen', async () => {
  const {http, calls} = fakeFetch(() => ({status: 200, body: {ok: true}}));
  const api = createApi('', http);
  await api.config();
  await api.ask('¿Cuánto duró FLEX-005?', []);
  await api.deleteItem('00000000-0000-4000-8000-000000000000');
  assert.equal(calls[0].url, '/api/config');
  assert.equal(header(calls[0], 'x-pyros-csrf'), null);
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(header(calls[1], 'x-pyros-csrf'), '1');
  assert.equal(header(calls[1], 'content-type'), 'application/json');
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), {question: '¿Cuánto duró FLEX-005?', history: []});
  assert.equal(calls[2].init.method, 'DELETE');
  assert.equal(header(calls[2], 'x-pyros-csrf'), '1');
  assert.equal(calls[2].url, '/api/yo/elementos/00000000-0000-4000-8000-000000000000');
});

test('RF-27 · un 429 de cuota se convierte en ApiError con el estado de cuota; otros errores conservan el mensaje del servidor', async () => {
  const {http} = fakeFetch(url => url.endsWith('/preguntar')
    ? {status: 429, body: {error: 'Cuota diaria de IA agotada.', cuota: {limit: 15, used: 15, remaining: 0, resetAt: '2026-12-02T23:59:59Z'}}}
    : {status: 403, body: {error: 'Acepta el aviso de datos antes de guardar en el servidor.', consentimiento: false}});
  const api = createApi('', http);
  await assert.rejects(api.ask('hola', []), (e: unknown) => e instanceof ApiError && e.status === 429 && e.quota?.resetAt === '2026-12-02T23:59:59Z' && /agotada/.test(e.message));
  await assert.rejects(api.saveItem({kind: 'nota', title: 'x', data: {}}), (e: unknown) => e instanceof ApiError && e.status === 403 && e.needsConsent === true);
});

test('RF-26 · el cliente no acepta identificadores de elementos con forma inesperada', async () => {
  const {http, calls} = fakeFetch(() => ({status: 200, body: {}}));
  await assert.rejects(createApi('', http).deleteItem('../admin/ajustes'), /identificador/);
  assert.equal(calls.length, 0);
});

test('Sin servidor · probeServer devuelve offline ante 404 estático, HTML, error de red o JSON sin versión', async () => {
  assert.equal((await probeServer(fakeFetch(() => ({status: 404, body: 'No se encuentra', type: 'text/plain'})).http)).online, false);
  assert.equal((await probeServer(fakeFetch(() => ({status: 200, body: '<!doctype html>', type: 'text/html'})).http)).online, false);
  assert.equal((await probeServer((async () => { throw new TypeError('fetch failed'); }) as typeof fetch)).online, false);
  assert.equal((await probeServer(fakeFetch(() => ({status: 200, body: {estado: 'ok'}})).http)).online, false);
  const ok = await probeServer(fakeFetch(url => url.endsWith('/api/health')
    ? {status: 200, body: {estado: 'degradado', version: '2.0.0', ia: {generador: {ok: false, detail: 'sin modelo'}}}}
    : {status: 200, body: {googleClientId: null, usuario: null, cuota: {limit: 15, used: 0, remaining: 15, resetAt: '2026-12-02T23:59:59Z'}, ia: {proveedor: null, verificador: null}}}).http);
  assert.equal(ok.online, true);
  assert.equal(ok.online && ok.config.cuota.remaining, 15);
});

const turn = (q: string, entities: string[], text = 'respuesta'): ChatTurn => ({id: q, question: q, answer: {text, entities} as ChatTurn['answer']});

test('RF-20 · el historial que se envía alterna usuario/asistente, conserva las entidades y se limita a 12 mensajes', () => {
  const turns = Array.from({length: 8}, (_, i) => turn(`p${i}`, [`FLEX-00${i}`]));
  const h = historyFor(turns);
  assert.equal(h.length, 12);
  assert.deepEqual(h.at(-1), {role: 'assistant', content: 'respuesta', entities: ['FLEX-007']});
  assert.deepEqual(h.at(-2), {role: 'user', content: 'p7'});
  const pending: ChatTurn = {id: 'x', question: 'sin respuesta'};
  assert.deepEqual(historyFor([turn('a', ['FLEX-005']), pending]).map(t => t.role), ['user', 'assistant']);
  assert.ok(historyFor([turn('a', [], 'x'.repeat(5000))])[1].content.length <= 4000);
});

test('RF-27 · el texto de cuota dice cuántas quedan y, si se agotó, cuándo se reinicia (hora UTC)', () => {
  assert.equal(quotaText({limit: 15, used: 3, remaining: 12, resetAt: '2026-12-02T23:59:59Z'}), 'Te quedan 12 de 15 consultas de IA hoy.');
  assert.equal(quotaText({limit: 15, used: 15, remaining: 0, resetAt: '2026-12-02T23:59:59Z'}), 'Cuota diaria de IA agotada. Se reinicia el 2026-12-02 a las 23:59 UTC.');
});

test('RF-24 · el nombre del informe es seguro y lleva la fecha', () => {
  assert.equal(reportFile('md', new Date('2026-12-02T15:00:00Z')), 'pyros-informe-2026-12-02.md');
  assert.equal(reportFile('html', new Date('2026-12-02T15:00:00Z')), 'pyros-informe-2026-12-02.html');
});
