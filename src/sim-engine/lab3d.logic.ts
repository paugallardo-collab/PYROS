/** Lógica pura del laboratorio 3D completo (RF-30). Decide el tamaño, la colocación y el color de la llama en volumen,
 * el consumo de la gota con la ley d² y el equipo dibujado. Lo publicado se usa como DATO PUBLICADO; lo que el
 * catálogo no reporta se declara SUPUESTO. La forma de la llama sale del motor educativo (`model.ts`). */
import type { EvidenceKind, Run } from '../data/schema.ts';
import { NX, NY, SOURCE_Y, type Field } from './model.ts';
import { fabricPlane, fmt, measurementNumber, sensorLayout, type SceneState } from './scene3d.logic.ts';

/** Ley d² de la gota con datos publicados: d² = d0² − K·t hasta el diámetro de extinción publicado. */
export function dropletBurn(run: Run | undefined, t: number) {
  const d0 = measurementNumber(run, 'initialDiameter'), k = measurementNumber(run, 'burnRate'), dExt = measurementNumber(run, 'extinctionDiameter');
  if (!d0 || !k || !dExt || dExt >= d0) return null;
  const duration = (d0 ** 2 - dExt ** 2) / k;
  const burning = t < duration;
  return {
    diameter: t <= 0 ? d0 : burning ? Math.sqrt(d0 ** 2 - k * t) : dExt,
    burning, duration, publishedBurnTime: measurementNumber(run, 'burnTime'),
    kind: 'DATO PUBLICADO' as EvidenceKind,
  };
}

/** Reloj de la animación: la quema dura `duration` s, la extinción se mantiene `pause` s y el ciclo se repite. */
export function burnClock(elapsed: number, duration: number, pause = 2): {t: number; burning: boolean} {
  if (!Number.isFinite(elapsed) || elapsed < 0 || !(duration > 0)) throw new RangeError('Tiempo de animación inválido.');
  const c = elapsed % (duration + pause);
  return c < duration ? {t: c, burning: true} : {t: duration, burning: false};
}

export type VolumeMode = 'revolucion' | 'extrusion';
/** Extensión que debe medir la zona luminosa del motor, en unidades de escena (1 unidad = 10 cm). La gota y la mecha
 * se revuelven alrededor del eje vertical; el tejido se extruye a lo ancho de la muestra. */
export function flameExtent(state: SceneState, run: Run | undefined, dropletMm: number | null): {extent: number; kind: EvidenceKind; mode: VolumeMode; note: string} {
  if (state.sample === 'tejido') {
    const l = measurementNumber(run, 'steadyLength');
    return l ? {extent: l / 10, kind: 'DATO PUBLICADO', mode: 'extrusion', note: `longitud de llama estable publicada: ${fmt(l)} cm`}
      : {extent: 0.6, kind: 'SUPUESTO', mode: 'extrusion', note: 'el catálogo no reporta la longitud de llama: 6 cm esquemáticos'};
  }
  if (state.sample === 'gota') {
    const d = dropletMm ?? measurementNumber(run, 'initialDiameter') ?? 2;
    return {extent: 10 * d / 100, kind: 'SUPUESTO', mode: 'revolucion', note: 'el catálogo no reporta el tamaño de la llama: diámetro esquemático de 10 veces el de la gota'};
  }
  return {extent: 0.2, kind: 'SUPUESTO', mode: 'revolucion', note: 'llama de mecha esquemática de 2 cm de ancho'};
}

/** Caja del volumen: se escala para que la zona luminosa (`field.width` celdas) mida `extent`; la fuente del motor
 * (fila SOURCE_Y) queda a `sourceFromBottom` del borde inferior. */
export function volumeBox(extent: number, field: Pick<Field, 'width' | 'height' | 'extinguished'>) {
  if (field.extinguished || !field.width) return null;
  const sx = extent * NX / field.width, sy = sx * NY / NX;
  return {sx, sy, sourceFromBottom: sy * (NY - 1 - SOURCE_Y) / (NY - 1)};
}

export type Palette = 'azul' | 'hollin';
export function flamePalette(run: Run | undefined): {palette: Palette; kind: EvidenceKind; note: string} {
  return /metanol/i.test(run?.fuel ?? '')
    ? {palette: 'azul', kind: 'SUPUESTO', note: 'color cualitativo: el metanol arde casi sin hollín y su llama es tenue y azulada'}
    : {palette: 'hollin', kind: 'SUPUESTO', note: 'color cualitativo: el hollín incandescente da la llama amarilla y naranja'};
}

/** Paradas de color en RGB lineal (0–1), con luminancia creciente. */
const STOPS: Record<Palette, [number, [number, number, number]][]> = {
  azul: [[0, [0, 0, 0]], [0.3, [0.02, 0.05, 0.35]], [0.6, [0.08, 0.25, 0.85]], [0.85, [0.35, 0.55, 1]], [1, [0.7, 0.8, 1]]],
  hollin: [[0, [0, 0, 0]], [0.25, [0.5, 0.05, 0]], [0.5, [1, 0.35, 0.05]], [0.75, [1, 0.75, 0.3]], [1, [1, 0.95, 0.8]]],
};
/** Color de una emisión del motor (0–1) en la paleta del combustible. La textura de paleta del shader sale de aquí. */
export function emissionColor(e: number, palette: Palette): [number, number, number] {
  const s = STOPS[palette], x = Math.min(1, Math.max(0, e));
  const i = Math.max(1, s.findIndex(([at]) => at >= x));
  const [a0, c0] = s[i - 1], [a1, c1] = s[i];
  const f = a1 === a0 ? 0 : (x - a0) / (a1 - a0);
  return [0, 1, 2].map(k => c0[k] + (c1[k] - c0[k]) * f) as [number, number, number];
}

export interface Equipment { id: string; label: string; kind: EvidenceKind; note: string }
/** Equipo dibujado. Las fuentes integradas no describen el hardware: todo es esquema rotulado SUPUESTO. */
export function labEquipment(state: SceneState): Equipment[] {
  const note = 'Geometría esquemática: las fuentes integradas no describen el equipo ni su posición.';
  const item = (id: string, label: string): Equipment => ({id, label, kind: 'SUPUESTO', note});
  const sample = state.sample === 'tejido'
    ? [item('tunel-flujo', 'Túnel de flujo con paredes transparentes'), item('portamuestras', 'Marco portamuestras'), item('ventilador', 'Ventilador del flujo de aire')]
    : [item('camara-combustion', 'Cámara de combustión con ventanas'), state.sample === 'gota' ? item('soporte-gota', 'Agujas y fibra de soporte de la gota') : item('soporte-mecha', 'Vela con mecha')];
  return [item('modulo', 'Módulo presurizado con racks'), item('rack', 'Rack de experimentos'), ...sample, item('encendedor', 'Encendedor de hilo caliente'),
    ...sensorLayout(state).map(s => ({id: s.id, label: s.label, kind: s.kind, note: s.note}))];
}

/* ---------- RF-31 · Colocación de la cámara de vídeo y puntos de vista ---------- */
export type V3 = [number, number, number];
/** Recipiente cilíndrico de gota y mecha (eje x): radio, largo y semiángulo de la ventana frontal alrededor de +z. */
export const VESSEL = {radius: 1.6, length: 4, window: 0.75} as const;

/** Túnel de flujo de Saffire a escala del tejido dibujado. Esquemático (SUPUESTO). */
export function flowDuct(run: Run | undefined) {
  const plane = fabricPlane(run);
  return {length: plane.length + 4, width: plane.width + 1.2, height: 3, y0: -1.5};
}

/** Posición x de la llama: centro en gota y mecha; frente de llama aguas abajo del borde de ignición en el tejido (SUPUESTO). */
export function flameAnchorX(state: SceneState, run: Run | undefined): number {
  if (state.sample !== 'tejido') return 0;
  const {length} = fabricPlane(run);
  return -length / 2 + Math.min(1.5, length * 0.3);
}

/** Cuerpo de la cámara de vídeo y punto al que apunta. En gota y mecha queda frente a la ventana, abajo a la izquierda para
 * no tapar la vista del recipiente; en el tejido, al costado del túnel y algo aguas abajo, mirando la llama en oblicuo. */
export function videoCamera(state: SceneState, run: Run | undefined): {body: V3; target: V3} {
  if (state.sample === 'tejido') {
    const d = flowDuct(run), x = flameAnchorX(state, run);
    return {body: [x + 0.9, 0.9, d.width / 2 + 0.9], target: [x, 0.35, 0]};
  }
  return {body: [-0.9, -0.35, 2.6], target: state.sample === 'gota' ? [0, 0, 0] : [0, 0.1, 0]};
}

export type ViewId = 'muestra' | 'recipiente' | 'video' | 'laboratorio';
export interface ViewPose { label: string; position: V3; target: V3; fov: number; exposure: number }
/** Exposición de la cámara de vídeo: como una cámara real, cierra el diafragma ante la llama brillante con hollín y lo
 * abre ante la llama tenue de metanol. Valores esquemáticos para que la imagen no se sature (SUPUESTO). */
export function videoExposure(state: SceneState, run: Run | undefined): number {
  if (flamePalette(run).palette === 'azul') return 1.05;
  return state.sample === 'tejido' ? 0.3 : 0.6;
}
/** Puntos de vista del laboratorio. «Cámara de vídeo» se sitúa medio decímetro delante del objetivo y usa su encuadre. */
export function labViews(state: SceneState, run: Run | undefined): Record<ViewId, ViewPose> {
  const fabric = state.sample === 'tejido';
  const {body, target} = videoCamera(state, run);
  const dir = [0, 1, 2].map(i => target[i] - body[i]), n = Math.hypot(...dir);
  const lens = [0, 1, 2].map(i => body[i] + dir[i] / n * 0.5) as V3;
  const x = flameAnchorX(state, run), d = flowDuct(run);
  const lab: ViewPose = {label: 'Laboratorio', position: [6, fabric ? 3.2 : 3, 10.5], target: [0, -0.5, -1.5], fov: 45, exposure: 1.05};
  if (fabric) return {
    muestra: {label: 'Muestra', position: [x + 1.6, 2.2, 3.4], target: [x + 0.4, 0.1, 0], fov: 45, exposure: 1.05},
    recipiente: {label: 'Túnel de flujo', position: [d.length * 0.35, 4.2, d.width + 4.5], target: [0, -0.2, 0], fov: 45, exposure: 1.05},
    video: {label: 'Cámara de vídeo', position: lens, target, fov: 40, exposure: videoExposure(state, run)},
    laboratorio: lab,
  };
  const gota = state.sample === 'gota';
  return {
    muestra: gota ? {label: 'Muestra', position: [0.12, 0.05, 0.22], target: [0, 0, 0], fov: 45, exposure: 1.05} : {label: 'Muestra', position: [0.45, 0.25, 0.75], target: [0, 0.1, 0], fov: 45, exposure: 1.05},
    recipiente: {label: 'Cámara de combustión', position: [1.3, 0.9, 4.3], target: [0, -0.15, 0], fov: 45, exposure: 1.05},
    video: {label: 'Cámara de vídeo', position: lens, target, fov: gota ? 10 : 14, exposure: videoExposure(state, run)},
    laboratorio: lab,
  };
}
