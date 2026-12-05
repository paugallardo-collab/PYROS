/** RF-25 · Lógica pura del laboratorio 3D: modos declarados, cuerpos con gravedad citada, vectores con unidades
 * y sensores esquemáticos. La escena Three.js solo dibuja lo que devuelve esta lógica. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCatalog, parseScenarioSet } from '../../src/data/schema.ts';
import { BODIES, MODE_LABELS, editScene, fabricPlane, flowArrow, gravityArrow, sceneFromRun, sceneFromScenario, sensorLayout, toEngineConditions } from '../../src/sim-engine/scene3d.logic.ts';

const read = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const catalog = parseCatalog(await read('../../src/data/catalog.v2.json'));
const set = parseScenarioSet(await read('../../src/data/scenarios.json'));
const run = (id: string) => catalog.runs.find(r => r.id === id)!;
const scenario = (id: string) => set.scenarios.find(s => s.id === id)!;

test('RF-25 · los tres modos se nombran tal como exige la especificación', () => {
  assert.deepEqual(MODE_LABELS, {datos: 'Visualización de datos experimentales', exploratorio: 'Escenario exploratorio', validada: 'Simulación física validada: no disponible'});
});

test('RF-25 · una corrida publicada se ve en modo datos, en órbita, con valores normalizados y su fuente', () => {
  const s = sceneFromRun(run('SAFFIRE-V-2'));
  assert.equal(s.mode, 'datos');
  assert.equal(s.body, 'orbita');
  assert.equal(s.runId, 'SAFFIRE-V-2');
  assert.deepEqual([s.oxygen.value, s.pressure.value, s.flow.value], [26.2, 70.7, 0.2]);
  assert.deepEqual([s.oxygen.kind, s.pressure.kind, s.flow.kind], ['DATO PUBLICADO', 'DATO PUBLICADO', 'DATO PUBLICADO']);
  assert.equal(s.pressure.unit, 'kPa');
  assert.match(s.pressure.source ?? '', /SAFFIRE-V-2/);
  const flex = sceneFromRun(run('FLEX-005'));
  assert.equal(flex.flow.value, null, 'FLEX no reporta flujo: queda «no reportado», no 0');
  assert.equal(flex.sample, 'gota');
  assert.equal(sceneFromRun(run('SAFFIRE-I-1')).sample, 'tejido');
});

test('RF-25 · las plantillas de escenario son exploratorias y la gravedad del cuerpo sale de la plantilla con su fuente', () => {
  const moon = sceneFromScenario(scenario('LUNA-AIRE'), set.sources);
  assert.equal(moon.mode, 'exploratorio');
  assert.equal(moon.body, 'luna');
  assert.equal(moon.gravity.value, scenario('LUNA-AIRE').gravity.value);
  assert.equal(moon.gravity.value, BODIES.luna.g, 'la plantilla y el cuerpo usan el mismo valor de la misma fuente');
  assert.match(moon.gravity.source ?? '', /Planetary Fact Sheet/);
  assert.equal(sceneFromScenario(scenario('MARTE-HABITAT'), set.sources).body, 'marte');
  assert.equal(sceneFromScenario(scenario('TIERRA-LAB'), set.sources).body, 'tierra');
  assert.equal(sceneFromScenario(scenario('ISS-CABINA'), set.sources).body, 'orbita');
  assert.equal(sceneFromScenario(scenario('ISS-CABINA'), set.sources).oxygen.kind, 'SUPUESTO');
});

test('RF-25 · editar un parámetro de una corrida la convierte en escenario exploratorio y valida rangos', () => {
  const s = editScene(sceneFromRun(run('FLEX-005')), 'oxygen', 30);
  assert.equal(s.mode, 'exploratorio');
  assert.equal(s.oxygen.value, 30);
  assert.equal(s.oxygen.kind, 'SUPUESTO');
  assert.equal(s.runId, 'FLEX-005', 'conserva de qué corrida partió');
  assert.equal(editScene(s, 'body', 'marte').gravity.value, BODIES.marte.g);
  assert.throws(() => editScene(s, 'oxygen', 80), /0–40/);
  assert.throws(() => editScene(s, 'pressure', Number.NaN), /presión/i);
  assert.throws(() => editScene(s, 'flow', -1), /flujo/i);
});

test('RF-25 · los vectores de gravedad y flujo llevan magnitud con unidades y crecen de forma monótona', () => {
  const g = (['orbita', 'luna', 'marte', 'tierra'] as const).map(b => gravityArrow(BODIES[b].g));
  assert.equal(g[0].length, 0);
  assert.match(g[0].label, /≈ 0 m\/s² · microgravedad/);
  assert.ok(g[1].length > 0 && g[1].length < g[2].length && g[2].length < g[3].length);
  assert.equal(g[1].label, '1,6 m/s²');
  assert.equal(g[3].label, '9,8 m/s²');
  assert.deepEqual(flowArrow(null), {length: 0, label: 'flujo no reportado'});
  assert.equal(flowArrow(0.2).label, '0,2 m/s');
  assert.ok(flowArrow(0.2).length < flowArrow(0.35).length);
});

test('RF-25 · los sensores se ubican como esquema rotulado SUPUESTO porque las fuentes no reportan su posición', () => {
  const sensors = sensorLayout(sceneFromRun(run('FLEX-005')));
  assert.ok(sensors.length >= 3);
  assert.ok(sensors.every(x => x.kind === 'SUPUESTO' && /esquem/i.test(x.note)));
  assert.ok(sensors.some(x => /cámara/i.test(x.label)));
});

test('RF-25 · el tejido se dibuja a escala real (1 unidad = 10 cm) o con un tamaño genérico declarado', () => {
  const plane = (id: string) => fabricPlane(catalog.runs.find(r => r.id === id));
  assert.deepEqual(plane('SAFFIRE-V-2'), {width: 4.1, length: 5, published: true}, '41 × 50 cm');
  assert.deepEqual(plane('SAFFIRE-I-1'), {width: 4.1, length: 9.4, published: true}, '41 × 94 cm');
  assert.deepEqual(plane('FLEX-005'), {width: 4, length: 5, published: false}, 'sin tamaño publicado, 40 × 50 cm genérico');
  assert.deepEqual(fabricPlane(undefined), {width: 4, length: 5, published: false});
});

test('RF-25 · las condiciones para el motor educativo se recortan a su contrato y sin flujo se usa 0 declarado', () => {
  const c = toEngineConditions(sceneFromRun(run('FLEX-005')));
  assert.deepEqual({p: Math.round(c.pressure * 10) / 10, o: c.oxygen, w: c.wind}, {p: 101.3, o: 21, w: 0});
  const fast = toEngineConditions(editScene(sceneFromRun(run('SAFFIRE-V-2')), 'flow', 1.5));
  assert.equal(fast.wind, 0.35, 'el motor admite hasta 0,35 m/s');
});
