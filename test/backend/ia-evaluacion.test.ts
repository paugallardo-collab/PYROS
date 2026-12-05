/** RF-20/RF-21 · Evaluación determinista (modo evidencia, sin modelo) sobre las preguntas etiquetadas de v2.
 * La misma evaluación con llama3.2:3b real se ejecuta con `scripts/evaluar-ia.ts` (no forma parte de `npm test`). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCatalog } from '../../src/data/schema.ts';
import { parseInventory } from '../../src/data/psi/inventory.ts';
import { Knowledge } from '../../src/server/ai/knowledge.ts';
import { evaluate, labeledSchema } from '../../src/server/ai/evaluate.ts';

const read = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const k = new Knowledge(parseCatalog(await read('../../src/data/catalog.v2.json')), parseInventory(await read('../../data/psi/inventario.json')), []);
const questions = (await read('../fixtures/preguntas-evaluacion-v2.json')).questions.map((q: unknown) => labeledSchema.parse(q));

test('RF-20/RF-21 · en modo evidencia las 20 preguntas etiquetadas responden o se abstienen como se esperaba', async () => {
  assert.equal(questions.length, 20);
  const r = await evaluate({knowledge: k, generator: null, verifier: null}, questions);
  const wrong = r.results.filter(x => !x.correct).map(x => `${x.id}: esperado ${x.expect}, obtenido ${x.status}; citas ${x.citedExpected}/${x.expectedEvidence}; faltan ${JSON.stringify(x.missingText)} · ${x.text.slice(0, 90)}`);
  assert.deepEqual(wrong, []);
  assert.equal(r.summary.unsupportedAnswers, 0);
  assert.equal(r.summary.citationRecall, 1);
});
