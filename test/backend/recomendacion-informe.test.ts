import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCatalog, parseScenarioSet } from '../../src/data/schema.ts';
import { DEFAULT_WEIGHTS } from '../../src/data/ranking.ts';
import { DEFAULT_THRESHOLDS, recommend } from '../../src/server/ai/recommend.ts';
import { estimateRisk } from '../../src/server/ai/risk.ts';
import { buildReport } from '../../src/server/report.ts';

const read = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const catalog = parseCatalog(await read('../../src/data/catalog.v2.json'));
const set = parseScenarioSet(await read('../../src/data/scenarios.json'));
const scenario = (id: string) => set.scenarios.find(s => s.id === id)!;

test('RF-23 · un escenario orbital con evidencia suficiente habilita una RECOMENDACIÓN con fuentes, supuestos, aplicabilidad e incertidumbre', () => {
  const r = recommend(catalog, scenario('ISS-CABINA'), DEFAULT_WEIGHTS, {...DEFAULT_THRESHOLDS, minCoverage: 0.5, minSimilarity: 0.5, minRuns: 2});
  assert.equal(r.status, 'habilitada', JSON.stringify(r.checks));
  if (r.status !== 'habilitada') return;
  assert.equal(r.kind, 'RECOMENDACIÓN');
  assert.ok(r.runs.length >= 2);
  assert.ok(r.sources.length > 0);
  assert.ok(r.assumptions.length > 0);
  assert.match(r.applicability, /O₂|presión/);
  assert.match(r.uncertainty, /ensayo/);
  assert.match(r.text, /no es una recomendación operativa/i);
  assert.doesNotMatch(r.text, /\bseguro\b|riesgo bajo|certific/i);
});

test('RF-23 · con umbrales exigentes o en la Luna PYROS retiene la recomendación y dice qué falta', () => {
  const strict = recommend(catalog, scenario('ISS-CABINA'), DEFAULT_WEIGHTS, {...DEFAULT_THRESHOLDS, minRuns: 50});
  assert.equal(strict.status, 'retenida');
  if (strict.status === 'retenida') assert.ok(strict.missing.some(m => /50/.test(m)));
  const moon = recommend(catalog, scenario('LUNA-AIRE'), DEFAULT_WEIGHTS, DEFAULT_THRESHOLDS);
  assert.equal(moon.status, 'retenida');
  if (moon.status === 'retenida') assert.ok(moon.missing.some(m => /gravedad parcial/.test(m)), moon.missing.join('|'));
});

test('RF-23 · los umbrales inválidos se rechazan', () => {
  assert.throws(() => recommend(catalog, scenario('ISS-CABINA'), DEFAULT_WEIGHTS, {...DEFAULT_THRESHOLDS, minCoverage: 2}));
  assert.throws(() => recommend(catalog, scenario('ISS-CABINA'), DEFAULT_WEIGHTS, {...DEFAULT_THRESHOLDS, minRuns: 0}));
});

test('RF-22 · la estimación de riesgo está separada de la similitud y no se calcula sin los datos necesarios', () => {
  const risk = estimateRisk(scenario('ISS-CABINA'));
  assert.equal(risk.available, false);
  assert.ok(risk.missing.length >= 3);
  assert.match(risk.reason, /similitud/);
  assert.equal('score' in risk, false, 'no hay número de riesgo');
});

test('RF-24 · el informe incluye preguntas, respuestas, citas, verificación, versiones, límites y escapa el HTML', () => {
  const report = buildReport({
    title: 'Informe <script>', createdAt: '2026-12-02T12:00:00Z',
    turns: [{question: '¿Cuánto duró FLEX-005?', answer: {
      status: 'respuesta', mode: 'evidencia', text: 'FLEX-005 · Tiempo de combustión: 6.34 s.',
      claims: [{text: 'FLEX-005 · Tiempo de combustión: 6.34 s.', evidenceIds: ['MED:FLEX-005:burnTime'], ok: true, reasons: [], kind: 'DATO PUBLICADO'}],
      evidence: [{id: 'MED:FLEX-005:burnTime', entity: 'FLEX-005', variable: 'burnTime', label: 'Tiempo', text: 't', values: [], kind: 'DATO PUBLICADO', source: {title: 'NASA/TP-2015-216046', locator: 'Tabla IX', url: 'https://ntrs.nasa.gov/x'}}],
      entities: ['FLEX-005'], usedMemory: false, missing: [], notice: null,
      verification: {passed: true, confidence: 'media', score: 1, reasons: [], verifier: null, checks: [{name: 'Citas existentes', ok: true, detail: 'ok'}]},
      versions: {pipeline: 'p', science: 's', knowledge: 'k', generator: null, verifier: null},
    }}],
  });
  assert.match(report.markdown, /¿Cuánto duró FLEX-005\?/);
  assert.match(report.markdown, /NASA\/TP-2015-216046 · Tabla IX/);
  assert.match(report.markdown, /Confianza: media/);
  assert.match(report.markdown, /Modelo educativo|no predice incendios reales/);
  assert.match(report.markdown, /versiones/i);
  assert.doesNotMatch(report.html, /<script>/);
  assert.match(report.html, /&lt;script&gt;/);
  assert.match(report.html, /<!doctype html>/i);
});
