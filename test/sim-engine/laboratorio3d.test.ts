/** RF-30 · Laboratorio 3D completo con llama en volumen. Lógica pura: ley d² con datos publicados de FLEX, tamaño de
 * llama publicado o SUPUESTO, colocación del volumen respecto a la fuente del motor, color por combustible y equipo
 * rotulado como esquema. La escena Three.js solo dibuja lo que devuelve esta lógica. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCatalog, parseScenarioSet } from '../../src/data/schema.ts';
import { NX, NY, SOURCE_Y } from '../../src/sim-engine/model.ts';
import { sceneFromRun, sceneFromScenario } from '../../src/sim-engine/scene3d.logic.ts';
import { VESSEL, burnClock, dropletBurn, emissionColor, flameAnchorX, flameExtent, flamePalette, flowDuct, labEquipment, labViews, videoCamera, volumeBox } from '../../src/sim-engine/lab3d.logic.ts';

const read = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const catalog = parseCatalog(await read('../../src/data/catalog.v2.json'));
const set = parseScenarioSet(await read('../../src/data/scenarios.json'));
const run = (id: string) => catalog.runs.find(r => r.id === id)!;
const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b} (±${tol})`);

test('RF-30 · la gota de FLEX se consume con la ley d² y los datos publicados hasta su diámetro de extinción', () => {
  const flex = run('FLEX-005');
  const start = dropletBurn(flex, 0)!;
  assert.equal(start.diameter, 1.92);
  assert.equal(start.burning, true);
  assert.equal(start.kind, 'DATO PUBLICADO');
  // d² = d0² − K·t con K = 0,48 mm²/s: a los 3 s, d = √(1,92² − 1,44).
  close(dropletBurn(flex, 3)!.diameter, Math.sqrt(1.92 ** 2 - 0.48 * 3), 1e-9);
  // Duración hasta la extinción publicada (0,81 mm): (1,92² − 0,81²)/0,48 ≈ 6,31 s, frente a 6,34 s publicados.
  close(start.duration, (1.92 ** 2 - 0.81 ** 2) / 0.48, 1e-9);
  assert.equal(start.publishedBurnTime, 6.34);
  const end = dropletBurn(flex, 20)!;
  assert.deepEqual([end.diameter, end.burning], [0.81, false]);
  // FLEX-006: la ley d² con la tasa publicada da ≈ 8,06 s y el catálogo publica 9,6 s; se muestran ambos, no se ajusta.
  const f6 = dropletBurn(run('FLEX-006'), 0)!;
  close(f6.duration, (2.54 ** 2 - 1.53 ** 2) / 0.51, 1e-9);
  assert.equal(f6.publishedBurnTime, 9.6);
  assert.equal(dropletBurn(run('SAFFIRE-V-2'), 0), null, 'el tejido no tiene ley d²');
  assert.equal(dropletBurn(undefined, 0), null);
});

test('RF-30 · el reloj de combustión recorre la quema, mantiene la extinción un momento y vuelve a encender', () => {
  assert.deepEqual(burnClock(2, 6), {t: 2, burning: true});
  assert.deepEqual(burnClock(7, 6), {t: 6, burning: false}, 'tras la duración queda extinguida');
  assert.deepEqual(burnClock(8.5, 6), {t: 0.5, burning: true}, 'ciclo de 6 s de quema + 2 s de pausa');
  assert.throws(() => burnClock(-1, 6), RangeError);
});

test('RF-30 · el tamaño de la llama es publicado en Saffire y SUPUESTO en la gota y la mecha', () => {
  const saffire = flameExtent(sceneFromRun(run('SAFFIRE-V-2')), run('SAFFIRE-V-2'), null);
  assert.deepEqual([saffire.extent, saffire.kind, saffire.mode], [1, 'DATO PUBLICADO', 'extrusion'], '10 cm de llama estable = 1 unidad');
  assert.match(saffire.note, /longitud de llama estable publicada/);
  const drop = flameExtent(sceneFromRun(run('FLEX-005')), run('FLEX-005'), 1.5);
  assert.deepEqual([drop.kind, drop.mode], ['SUPUESTO', 'revolucion']);
  close(drop.extent, 10 * 1.5 / 100, 1e-12);
  assert.match(drop.note, /no reporta el tamaño de la llama/);
  const wick = flameExtent(sceneFromScenario(set.scenarios[0], set.sources), undefined, null);
  assert.deepEqual([wick.extent, wick.kind, wick.mode], [0.2, 'SUPUESTO', 'revolucion']);
});

test('RF-30 · el volumen se escala para que la zona luminosa del motor mida lo indicado y la fuente quede sobre la muestra', () => {
  const box = volumeBox(1, {width: NX / 4, height: 40, extinguished: false});
  close(box.sx, 4, 1e-12);
  close(box.sy, 4 * NY / NX, 1e-12);
  close(box.sourceFromBottom, box.sy * (NY - 1 - SOURCE_Y) / (NY - 1), 1e-12);
  assert.equal(volumeBox(1, {width: 0, height: 0, extinguished: true}), null, 'sin llama no hay volumen');
});

test('RF-30 · el color de la llama depende del combustible y crece con la emisión del motor', () => {
  assert.equal(flamePalette(run('FLEX-005')).palette, 'azul', 'el metanol arde casi sin hollín');
  assert.equal(flamePalette(run('SAFFIRE-V-2')).palette, 'hollin');
  assert.equal(flamePalette(undefined).palette, 'hollin', 'la mecha de cera produce hollín');
  assert.equal(flamePalette(run('FLEX-005')).kind, 'SUPUESTO');
  for (const palette of ['azul', 'hollin'] as const) {
    assert.deepEqual(emissionColor(0, palette), [0, 0, 0]);
    const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const steps = [0.1, 0.3, 0.5, 0.7, 1].map(e => lum(emissionColor(e, palette)));
    assert.ok(steps.every((v, i) => i === 0 || v > steps[i - 1]), `${palette}: luminancia creciente`);
    assert.ok(emissionColor(1, palette).every(v => v >= 0 && v <= 1));
  }
  const [r, , b] = emissionColor(0.5, 'azul');
  assert.ok(b > r);
  const [r2, , b2] = emissionColor(0.5, 'hollin');
  assert.ok(r2 > b2);
});

test('RF-30 · el laboratorio incluye cámara, soporte, encendedor, cámaras y sensores, todo rotulado como esquema', () => {
  const ids = (s: ReturnType<typeof sceneFromRun>) => labEquipment(s).map(x => x.id);
  assert.deepEqual(ids(sceneFromRun(run('FLEX-005'))).slice(0, 4), ['modulo', 'rack', 'camara-combustion', 'soporte-gota']);
  assert.ok(ids(sceneFromRun(run('SAFFIRE-V-2'))).includes('tunel-flujo'));
  assert.ok(ids(sceneFromRun(run('SAFFIRE-V-2'))).includes('ventilador'));
  const all = labEquipment(sceneFromRun(run('FLEX-005')));
  assert.ok(all.some(x => x.id === 'encendedor') && all.some(x => /cámara de vídeo/i.test(x.label)) && all.some(x => /O₂/.test(x.label)));
  assert.ok(all.every(x => x.kind === 'SUPUESTO' && /esquem/i.test(x.note)));
});

type P = [number, number, number];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: P) => Math.hypot(...a);
/** Distancia de un punto al segmento a→b. */
const segDist = (p: P, a: P, b: P) => {
  const ab = sub(b, a), ap = sub(p, a);
  const t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (len(ab) ** 2)));
  return len(sub(ap, [ab[0] * t, ab[1] * t, ab[2] * t]));
};

test('RF-31 · la cámara de vídeo está fuera del recipiente, frente a la ventana, y apunta a la muestra', () => {
  for (const s of [sceneFromRun(run('FLEX-005')), sceneFromScenario(set.scenarios[0], set.sources)]) {
    const r = s.sample === 'gota' ? run('FLEX-005') : undefined;
    const {body, target} = videoCamera(s, r);
    const radial = Math.hypot(body[1], body[2]);
    assert.ok(radial > VESSEL.radius + 0.3, `fuera del recipiente (${radial})`);
    assert.ok(Math.abs(Math.atan2(body[1], body[2])) < VESSEL.window * 0.6, 'mira por la ventana frontal');
    assert.ok(Math.abs(body[0]) < VESSEL.length / 2, 'dentro del largo de la ventana');
    assert.ok(len(target) < 0.15, 'apunta a la muestra');
  }
  const saffire = sceneFromRun(run('SAFFIRE-V-2'));
  const duct = flowDuct(run('SAFFIRE-V-2'));
  const x = flameAnchorX(saffire, run('SAFFIRE-V-2'));
  close(x, -5 / 2 + 1.5, 1e-12);
  assert.equal(flameAnchorX(sceneFromRun(run('FLEX-005')), run('FLEX-005')), 0);
  const cam = videoCamera(saffire, run('SAFFIRE-V-2'));
  assert.ok(cam.body[1] > duct.y0 + duct.height || Math.abs(cam.body[2]) > duct.width / 2, 'fuera del túnel');
  assert.ok(Math.abs(cam.target[0] - x) < 0.3 && cam.target[1] >= 0, 'apunta a la llama sobre el tejido');
});

test('RF-31 · «Cámara de vídeo» sale del objetivo de la cámara dibujada y se distingue de la vista del recipiente', () => {
  for (const id of ['FLEX-005', 'SAFFIRE-V-2']) {
    const s = sceneFromRun(run(id));
    const views = labViews(s, run(id));
    assert.deepEqual(Object.keys(views), ['muestra', 'recipiente', 'video', 'laboratorio']);
    assert.equal(views.video.label, 'Cámara de vídeo');
    assert.equal(views.recipiente.label, s.sample === 'tejido' ? 'Túnel de flujo' : 'Cámara de combustión');
    const {body, target} = videoCamera(s, run(id));
    const dir = sub(target, body), u = dir.map(v => v / len(dir)) as P;
    // El punto de vista queda justo delante del objetivo, mirando lo mismo que la cámara.
    close(len(sub(views.video.position, [body[0] + u[0] * 0.5, body[1] + u[1] * 0.5, body[2] + u[2] * 0.5])), 0, 1e-9);
    assert.deepEqual(views.video.target, target);
    assert.ok(views.video.fov < views.recipiente.fov, 'teleobjetivo: encuadre más cerrado');
    assert.ok(len(sub(views.video.position, views.recipiente.position)) > 1, 'no es la misma vista');
    // La cámara de vídeo no tapa la vista del recipiente.
    assert.ok(segDist(body, views.recipiente.position, views.recipiente.target) > 0.5, `${id}: la cámara no tapa la vista del recipiente`);
  }
  const gota = labViews(sceneFromRun(run('FLEX-005')), run('FLEX-005'));
  assert.ok(gota.video.fov <= 12, 'la gota de 2 mm necesita un encuadre estrecho');
  // Exposición: la llama tenue de metanol no se oscurece; la de hollín del tejido se filma con menos exposición.
  assert.equal(gota.video.exposure, gota.recipiente.exposure);
  const tejido = labViews(sceneFromRun(run('SAFFIRE-V-2')), run('SAFFIRE-V-2'));
  assert.ok(tejido.video.exposure < tejido.recipiente.exposure);
});
