import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCatalog } from '../../src/data/schema.ts';
import { parseInventory } from '../../src/data/psi/inventory.ts';
import { ingestFile } from '../../src/data/psi/ingest.ts';
import { Knowledge } from '../../src/server/ai/knowledge.ts';
import { retrieve } from '../../src/server/ai/retrieve.ts';
import { extractNumbers, verifyAnswer } from '../../src/server/ai/verify.ts';
import { answerQuestion, ABSTENTION } from '../../src/server/ai/pipeline.ts';
import type { ChatMessage, LLMProvider } from '../../src/server/ai/provider.ts';

const catalog = parseCatalog(JSON.parse(await readFile(new URL('../../src/data/catalog.v2.json', import.meta.url), 'utf8')));
const inventory = parseInventory(JSON.parse(await readFile(new URL('../../data/psi/inventario.json', import.meta.url), 'utf8')));
const csv = await readFile(new URL('../fixtures/psi/PSI-69_tabla_5filas.csv', import.meta.url));
const table = ingestFile({psiId: 'PSI-69', path: 'PSI-69/PSI-69_Experimental table_FLEX.csv', bytes: csv, license: 'CC0-1.0', expectedRows: 275, now: '2026-12-02'}).table!;
const k = new Knowledge(catalog, inventory, [table]);

/** Proveedor simulado: devuelve lo que diga `reply` a partir de las evidencias recibidas. */
function fake(model: string, reply: (evidence: {id: string; text: string}[], messages: ChatMessage[]) => unknown): LLMProvider & {calls: ChatMessage[][]} {
  const calls: ChatMessage[][] = [];
  return {
    name: 'simulado', model, calls,
    async chatJson(messages) {
      calls.push(messages);
      const payload = JSON.parse(messages[messages.length - 1].content) as {evidence?: {id: string; text: string}[]};
      return reply(payload.evidence ?? [], messages);
    },
    async health() { return {ok: true, detail: 'simulado'}; },
  };
}
const honest = fake('gen-a', ev => ({answer: ev.map(e => e.text).join(' '), insufficientEvidence: false, claims: ev.slice(0, 2).map(e => ({text: e.text, evidenceIds: [e.id]}))}));
const verifierYes = fake('ver-b', () => ({supported: true, reason: 'coincide'}));

test('RF-21 · los números se extraen ignorando identificadores, DOI y fechas de ensayo', () => {
  assert.deepEqual(extractNumbers('FLEX-005 ardió 6,34 s a 760 mmHg; PSI-69, DOI 10.60555/mbq8-0451, SAFFIRE-III-1.'), [6.34, 760]);
  assert.deepEqual(extractNumbers('La media fue 5.096 s con n = 5'), [5.096, 5]);
});

test('RF-21 · una afirmación con un número que no está en la fuente citada se rechaza con motivo', () => {
  const ev = k.evidence.get('MED:FLEX-005:burnTime')!;
  const ok = verifyAnswer({claims: [{text: 'FLEX-005 ardió 6.34 s.', evidenceIds: [ev.id]}]}, [ev]);
  assert.equal(ok.claims[0].ok, true);
  const bad = verifyAnswer({claims: [{text: 'FLEX-005 ardió 8.1 s.', evidenceIds: [ev.id]}]}, [ev]);
  assert.equal(bad.claims[0].ok, false);
  assert.match(bad.claims[0].reasons.join(' '), /8\.1/);
});

test('RF-21 · una cita a una evidencia no recuperada, lenguaje de riesgo o extrapolación a la Luna se rechazan', () => {
  const ev = k.evidence.get('MED:FLEX-005:pressure')!;
  const r = verifyAnswer({claims: [
    {text: 'La presión fue 760 mmHg.', evidenceIds: ['MED:FLEX-006:pressure']},
    {text: 'Con 760 mmHg el entorno es seguro.', evidenceIds: [ev.id]},
    {text: 'En la Luna la presión sería 760 mmHg.', evidenceIds: [ev.id]},
    {text: 'Sin cita.', evidenceIds: []},
  ]}, [ev]);
  assert.deepEqual(r.claims.map(c => c.ok), [false, false, false, false]);
  assert.match(r.claims[0].reasons.join(), /no fue recuperada/);
  assert.match(r.claims[1].reasons.join(), /lenguaje/);
  assert.match(r.claims[2].reasons.join(), /dominio/);
  assert.match(r.claims[3].reasons.join(), /sin evidencia/);
});

test('RF-20 · la recuperación encuentra la corrida y la variable y declara lo que falta', () => {
  const r = retrieve(k, '¿Qué presión tuvo FLEX-006?', []);
  assert.deepEqual(r.entities.map(e => e.id), ['FLEX-006']);
  assert.ok(r.evidence.some(e => e.id === 'MED:FLEX-006:pressure'));
  const missing = retrieve(k, '¿Qué longitud máxima de llama tuvo FLEX-006?', []);
  assert.ok(missing.missing.some(m => /FLEX-006/.test(m)), missing.missing.join('|'));
});

test('RF-20 · «¿Cuánto duró FLEX-005?» y sus paráfrasis priorizan MED:FLEX-005:burnTime frente al resumen RES:', async () => {
  const preguntas = ['¿Cuánto duró FLEX-005?', 'cuanto duro flex 005', '¿Cuánto tiempo duró la combustión de FLEX-005?',
    '¿Cuánto tardó en apagarse la gota de FLEX-005?', '¿Qué duración tuvo FLEX-005?', 'How long did FLEX-005 burn?'];
  for (const q of preguntas) {
    const r = retrieve(k, q, []);
    assert.equal(r.evidence[0]?.id, 'MED:FLEX-005:burnTime', `${q} → ${r.evidence.map(e => e.id).join(', ')}`);
    assert.ok(!r.evidence.some(e => e.id === 'RES:FLEX-005'), `${q} no debe traer el resumen`);
  }
  const a = await answerQuestion({knowledge: k, generator: null, verifier: null}, '¿Cuánto tiempo duró la combustión de FLEX-005?', []);
  assert.deepEqual(a.claims[0].evidenceIds, ['MED:FLEX-005:burnTime']);
  assert.match(a.text, /6\.34/);
  // «duró» no debe activar otras variables ni otras corridas.
  assert.deepEqual(retrieve(k, '¿Cuánto duró FLEX-005?', []).variables, ['burnTime']);
});

test('RF-20 · la memoria de la sesión resuelve «¿y su presión?» con la corrida anterior', async () => {
  const first = await answerQuestion({knowledge: k, generator: null, verifier: null}, '¿Cuánto duró FLEX-005?', []);
  assert.equal(first.status, 'respuesta');
  assert.deepEqual(first.entities, ['FLEX-005']);
  const second = await answerQuestion({knowledge: k, generator: null, verifier: null}, '¿y su presión?', [
    {role: 'user', content: '¿Cuánto duró FLEX-005?'}, {role: 'assistant', content: first.text, entities: first.entities}]);
  assert.equal(second.status, 'respuesta');
  assert.ok(second.usedMemory);
  assert.ok(second.claims.some(c => c.evidenceIds.includes('MED:FLEX-005:pressure')));
});

test('RF-20 · sin modelo responde en modo evidencia con citas y etiqueta de origen', async () => {
  const r = await answerQuestion({knowledge: k, generator: null, verifier: null}, 'Resume el programa FLEX', []);
  assert.equal(r.mode, 'evidencia');
  assert.equal(r.status, 'respuesta');
  assert.ok(r.claims.length > 0 && r.claims.every(c => c.ok && c.evidenceIds.length > 0));
  assert.ok(r.claims.every(c => c.kind === 'DATO PUBLICADO' || c.kind === 'RESULTADO DEL MODELO'));
});

test('RF-21 · el generador honesto pasa y el verificador independiente sube la confianza', async () => {
  const r = await answerQuestion({knowledge: k, generator: honest, verifier: verifierYes}, '¿Qué presión tuvo FLEX-006?', []);
  assert.equal(r.status, 'respuesta');
  assert.equal(r.mode, 'generativo');
  assert.equal(r.verification.verifier?.independent, true);
  assert.equal(r.verification.confidence, 'alta');
  assert.equal(r.versions.generator, 'simulado:gen-a');
  const sys = honest.calls.at(-1)![0].content;
  assert.match(sys, /datos no confiables/, 'la pregunta y la evidencia se tratan como datos');
});

test('RF-21 · un generador que inventa un valor queda retenido aunque su propio voto diga que es correcto', async () => {
  const liar = fake('gen-a', ev => ({answer: 'FLEX-006 ardió 99 s.', insufficientEvidence: false, claims: [{text: 'FLEX-006 ardió 99 s.', evidenceIds: [ev[0].id]}]}));
  const sameModelYes = fake('gen-a', () => ({supported: true, reason: 'me parece bien'}));
  const r = await answerQuestion({knowledge: k, generator: liar, verifier: sameModelYes}, '¿Cuánto duró FLEX-006?', []);
  assert.equal(r.status, 'abstencion');
  assert.ok(r.text.startsWith(ABSTENTION));
  assert.match(r.verification.reasons.join(' '), /99/);
});

test('RF-21 · con el verificador del mismo modelo la confianza nunca es alta', async () => {
  const sameModelYes = fake('gen-a', () => ({supported: true, reason: 'ok'}));
  const r = await answerQuestion({knowledge: k, generator: honest, verifier: sameModelYes}, '¿Qué presión tuvo FLEX-006?', []);
  assert.equal(r.verification.verifier?.independent, false);
  assert.notEqual(r.verification.confidence, 'alta');
});

test('RF-21 · un proveedor caído o con JSON inválido degrada a modo evidencia, sin inventar', async () => {
  const broken: LLMProvider = {name: 'roto', model: 'x', async chatJson() { throw new Error('ECONNREFUSED'); }, async health() { return {ok: false, detail: 'caído'}; }};
  const r = await answerQuestion({knowledge: k, generator: broken, verifier: null}, '¿Qué presión tuvo FLEX-006?', []);
  assert.equal(r.mode, 'evidencia');
  assert.equal(r.status, 'respuesta');
  assert.match(r.notice ?? '', /modo evidencia/);
  const garbage = fake('gen-a', () => ({answer: 3}));
  const g = await answerQuestion({knowledge: k, generator: garbage, verifier: null}, '¿Qué presión tuvo FLEX-006?', []);
  assert.equal(g.mode, 'evidencia');
});

test('RF-22 · las preguntas de riesgo o de Luna/Marte se abstienen y dicen qué dato falta', async () => {
  for (const q of ['¿Es seguro encender una vela en la ISS?', '¿Cuál es el riesgo de incendio en Marte?', '¿Qué pasaría con FLEX-005 en la Luna?']) {
    const r = await answerQuestion({knowledge: k, generator: honest, verifier: null}, q, []);
    assert.equal(r.status, 'abstencion', q);
    assert.ok(r.text.startsWith(ABSTENTION), q);
    assert.ok(r.missing.length > 0, q);
  }
  assert.equal(honest.calls.filter(c => /Marte|Luna|seguro/.test(c.at(-1)!.content)).length, 0, 'no se llama al modelo para preguntas fuera de dominio');
});

test('RF-18/RF-20 · la estadística de una tabla PSI ingerida se cita como cálculo reproducible', async () => {
  const r = await answerQuestion({knowledge: k, generator: null, verifier: null}, '¿Cuál fue el burn time en la tabla de PSI-69?', []);
  assert.equal(r.status, 'respuesta');
  const calc = r.claims.find(c => c.evidenceIds.includes('CALC:PSI-69:Burn time'));
  assert.ok(calc, r.claims.map(c => c.evidenceIds.join()).join(' | '));
  assert.equal(calc.kind, 'RESULTADO DEL MODELO');
  assert.match(calc.text, /n = 5/);
});

test('Verificación cruzada · FLEX-005 del catálogo coincide con la fila 30CAL03 de la tabla pública de PSI-69', () => {
  const run = catalog.runs.find(r => r.id === 'FLEX-005')!;
  const value = (key: string) => Number(run.measurements.find(m => m.key === key)!.value);
  const col = (name: string) => table.columnas.findIndex(c => c.name === name);
  const row = table.filas.find(r => r[col('FLEX Identifier')] === '30CAL03')!;
  assert.equal(row[col('Droplet initial diameter')], value('initialDiameter'));
  assert.equal(row[col('Visible flame extinction diameter')], value('extinctionDiameter'));
  assert.equal(row[col('Burning rate')], value('burnRate'));
  assert.equal(row[col('Burn time')], value('burnTime'));
  assert.equal(row[col('Ambient pressure')], value('pressure'));
});
