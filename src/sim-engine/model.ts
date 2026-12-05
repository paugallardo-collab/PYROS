/** Discrete source superposition on an advection–diffusion cross-section.
 * Cells and brightness are reduced units. Time and control inputs are explicit;
 * there is no fitted chemistry, calibrated thermometry or random rendering state.
 */
export const NX = 76;
export const NY = 128;
export const STEPS_PER_SECOND = 12;
/** Fila de la fuente en la sección (0 = arriba). La escena 3D coloca la muestra en esta fila. */
export const SOURCE_Y = 94;
export const gravity = {earth: 9.81, space: 0, moon: 1.62, mars: 3.7} as const;
/** Umbral EDUCATIVO de O₂ (% molar) por debajo del cual la fuente no sostiene llama.
 * No está calibrado para una vela. Orden de magnitud tomado de concentraciones límite
 * medidas para propagación sobre PMMA (17 % en microgravedad, 18 % en 1 g; Sci. Rep. 2017,
 * doi:10.1038/s41598-017-18398-4). PENDIENTE: fuente específica para mecha/vela. */
export const OXYGEN_LIMIT = 16;
/** Contrato de entrada del motor: rango aceptado, unidad y qué representa cada variable en el MODELO EDUCATIVO.
 * Es la única fuente de rangos: la validación y los controles de la interfaz la leen de aquí. */
export const ENGINE_LIMITS = {
  pressure: {min: 60, max: 125, unit: 'kPa', meaning: 'Presión de la cámara. Solo escala la difusividad (D ∝ 1/P); no cambia la química.'},
  oxygen: {min: 0, max: 40, unit: '%', meaning: 'Fracción de O₂. Desplaza la capa luminosa (concentración objetivo ∝ O₂) y apaga la fuente por debajo de OXYGEN_LIMIT.'},
  temperature: {min: 260, max: 325, unit: 'K', meaning: 'Temperatura ambiente inicial. Solo escala la difusividad (D ∝ T^1,5); no es temperatura de llama.'},
  wind: {min: 0, max: 0.35, unit: 'm/s', meaning: 'Flujo lateral. Desplaza las parcelas en x proporcionalmente a su edad (unidades reducidas).'},
  gravity: {min: 0, max: 12, unit: 'm/s²', meaning: 'Aceleración efectiva. La flotación está PRESCRITA como √(g/9,81); el ascenso y el parpadeo dependen de ella por construcción.'},
} as const;
export const OXYGEN_RANGE = [ENGINE_LIMITS.oxygen.min, ENGINE_LIMITS.oxygen.max] as const;
export type Environment = keyof typeof gravity;
export interface Conditions {
  pressure: number;
  oxygen: number;
  temperature: number;
  wind: number;
  fuel: 'wax' | 'gas';
}
export const DEFAULT_CONDITIONS: Conditions = {pressure: 101.3, oxygen: 21, temperature: 293, wind: 0, fuel: 'wax'};
export interface Field {
  emission: Uint8Array;
  width: number;
  height: number;
  aspect: number;
  /** true cuando el O₂ está por debajo de OXYGEN_LIMIT: el campo es nulo. */
  extinguished: boolean;
}
export interface FramePair {tick: number; left: Field; right: Field}
export interface SampleRequest {conditions: Conditions; left: number; right: number; tick: number}
const inside = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high;
export function validConditions(c: Conditions): boolean {
  const L = ENGINE_LIMITS;
  return !!c && inside(c.pressure, L.pressure.min, L.pressure.max) && inside(c.oxygen, L.oxygen.min, L.oxygen.max) &&
    inside(c.temperature, L.temperature.min, L.temperature.max) && inside(c.wind, L.wind.min, L.wind.max) &&
    (c.fuel === 'gas' || c.fuel === 'wax');
}
export function sampleField(c: Conditions, g: number, tick: number): Field {
  if (!validConditions(c) || !inside(g, ENGINE_LIMITS.gravity.min, ENGINE_LIMITS.gravity.max) || !Number.isSafeInteger(tick) || tick < 0) {
    throw new RangeError('Condiciones de cámara fuera de rango');
  }
  const emission = new Uint8Array(NX * NY);
  if (c.oxygen < OXYGEN_LIMIT) return {emission, width: 0, height: 0, aspect: 0, extinguished: true};
  const mixture = new Float32Array(NX * NY);
  const time = tick / STEPS_PER_SECOND;
  const diffusivity = 12 * (c.temperature / 293) ** 1.5 * (101.3 / c.pressure);
  const buoyancy = Math.sqrt(g / gravity.earth);
  const fuelFlux = c.fuel === 'gas' ? 0.85 : 1;
  const sourceY = SOURCE_Y;
  // Start with a finite ignition kernel. Each later virtual parcel spreads
  // with variance 2Dt and loses scalar concentration with age.
  const ageCount = Math.min(50, 5 + tick);
  const xWeight = new Float32Array(NX);
  for (let step = 0; step < ageCount; step++) {
    const age = step / STEPS_PER_SECOND;
    const variance = 10 + 2 * diffusivity * age;
    const phase = time - age;
    const x0 = (NX - 1) / 2 + c.wind * 9 * age + buoyancy * 0.7 * Math.sin(phase * 3.5) * age;
    const y0 = sourceY - buoyancy * 12 * age ** 1.32;
    const strength = 11.5 * fuelFlux * Math.exp(-0.55 * age) / Math.sqrt(variance);
    const radius = Math.ceil(3.8 * Math.sqrt(variance));
    const xMin = Math.max(0, Math.floor(x0 - radius));
    const xMax = Math.min(NX - 1, Math.ceil(x0 + radius));
    const yMin = Math.max(0, Math.floor(y0 - radius));
    const yMax = Math.min(NY - 1, Math.ceil(y0 + radius));
    for (let x = xMin; x <= xMax; x++) xWeight[x] = Math.exp(-((x - x0) ** 2) / (2 * variance));
    for (let y = yMin; y <= yMax; y++) {
      const yWeight = strength * Math.exp(-((y - y0) ** 2) / (2 * variance));
      for (let x = xMin; x <= xMax; x++) mixture[y * NX + x] += xWeight[x] * yWeight;
    }
  }
  // A luminous mixing layer is drawn around a chosen mixture concentration.
  // Darkness inside means fuel-rich, not physically measured optical opacity.
  const target = 2.4 * (c.oxygen / 21);
  let minX = NX, maxX = -1, minY = NY, maxY = -1;
  for (let i = 0; i < mixture.length; i++) {
    const scaled = mixture[i] / target;
    const signal = scaled > 0.015 ? scaled ** 1.8 * Math.exp(1.8 * (1 - scaled)) : 0;
    const light = Math.round(255 * Math.min(1, signal));
    emission[i] = light;
    if (light >= 110) {
      const x = i % NX, y = Math.floor(i / NX);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  }
  const width = Math.max(0, 1 + maxX - minX);
  const height = Math.max(0, 1 + maxY - minY);
  return {emission, width, height, aspect: width ? height / width : 0, extinguished: false};
}
export function samplePair(c: Conditions, a: number, b: number, tick: number): FramePair {
  return {tick, left: sampleField(c, a, tick), right: sampleField(c, b, tick)};
}
