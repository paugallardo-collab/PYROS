/** Motor científico determinista de PYROS (RF-19). Es la única capa que calcula: la IA solo cita estos resultados.
 * Cada resultado incluye la fórmula y la versión para que cualquiera pueda reproducirlo. */
import type { ParsedTable } from '../data/psi/ingest.ts';

export const SCIENCE_VERSION = 'pyros-science 1.0.0';

export interface Description {
  n: number; missing: number; unit: string | null;
  mean: number; median: number; min: number; max: number;
  sd: number | null; q1: number; q3: number; iqr: number;
  formula: string; version: string;
}

/** Cuantil por interpolación lineal entre rangos (tipo 7 de Hyndman y Fan, el de R y NumPy por defecto). */
function quantile(sorted: number[], p: number): number {
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[Math.ceil(h)] ?? sorted[lo]) - sorted[lo]);
}

export function describe(values: readonly (number | null)[], unit: string | null): Description {
  const xs = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!xs.length) throw new RangeError('La variable está sin valores numéricos presentes; no se calcula nada.');
  const sorted = [...xs].sort((a, b) => a - b);
  const n = xs.length;
  const mean = xs.reduce((s, x) => s + x, 0) / n;
  const sd = n > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : null;
  const q1 = quantile(sorted, 0.25), q3 = quantile(sorted, 0.75);
  return {
    n, missing: values.length - n, unit, mean, median: quantile(sorted, 0.5), min: sorted[0], max: sorted[n - 1], sd, q1, q3, iqr: q3 - q1,
    formula: 'media = Σx/n; desviación típica muestral = √(Σ(x − media)²/(n − 1)); cuantiles por interpolación lineal (tipo 7). Los valores ausentes se excluyen y se cuentan aparte.',
    version: SCIENCE_VERSION,
  };
}

export type Trend =
  | {ok: true; slope: number; intercept: number; r2: number; n: number; rowsUsed: number[]; domain: [number, number]; slopeUnit: string; formula: string; version: string; extrapolationWarning: (x: number) => string | null}
  | {ok: false; reason: string; n: number};

/** Mínimos cuadrados ordinarios con una variable. Solo usa pares completos; no imputa. */
export function linearTrend(xsIn: readonly (number | null)[], ysIn: readonly (number | null)[], units: {xUnit: string | null; yUnit: string | null}, minN = 3): Trend {
  if (xsIn.length !== ysIn.length) return {ok: false, reason: 'Las dos variables tienen distinto número de filas.', n: 0};
  const rowsUsed: number[] = [];
  xsIn.forEach((x, i) => { const y = ysIn[i]; if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) rowsUsed.push(i); });
  const n = rowsUsed.length;
  if (n < minN) return {ok: false, reason: `Se necesitan al menos ${minN} pares completos; hay ${n}.`, n};
  const xs = rowsUsed.map(i => xsIn[i] as number), ys = rowsUsed.map(i => ysIn[i] as number);
  const mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (sxx === 0) return {ok: false, reason: 'La variable de entrada no varía; no hay tendencia que estimar.', n};
  const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const slope = sxy / sxx, intercept = my - slope * mx;
  const ssTot = ys.reduce((s, y) => s + (y - my) ** 2, 0);
  const ssRes = ys.reduce((s, y, i) => s + (y - (intercept + slope * xs[i])) ** 2, 0);
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const domain: [number, number] = [Math.min(...xs), Math.max(...xs)];
  return {
    ok: true, slope, intercept, r2, n, rowsUsed, domain,
    slopeUnit: `${units.yUnit ?? 'sin unidad'}/${units.xUnit ?? 'sin unidad'}`,
    formula: 'pendiente = Σ(x − x̄)(y − ȳ) / Σ(x − x̄)²; intercepto = ȳ − pendiente·x̄; R² = 1 − SSres/SStot. Es una descripción de estos ensayos, no una ley física.',
    version: SCIENCE_VERSION,
    extrapolationWarning: x => x < domain[0] || x > domain[1] ? `x = ${x} está fuera del rango observado [${domain[0]}, ${domain[1]}]; la tendencia no se valida fuera de él.` : null,
  };
}

/** Conversiones de unidad registradas. Fuentes: 1 atm = 101,325 kPa = 760 mmHg (definición); 1 psi = 6,894757 kPa (NIST SP 811). */
const FACTORS: Record<string, {to: string; apply: (x: number) => number; formula: string}[]> = {
  mmHg: [{to: 'kPa', apply: x => x * 101.325 / 760, formula: 'kPa = mmHg × 101,325 / 760'}],
  atm: [{to: 'kPa', apply: x => x * 101.325, formula: 'kPa = atm × 101,325'}],
  psia: [{to: 'kPa', apply: x => x * 6.894757, formula: 'kPa = psia × 6,894757'}],
  psi: [{to: 'kPa', apply: x => x * 6.894757, formula: 'kPa = psi × 6,894757'}],
  'mole fraction': [{to: '%', apply: x => x * 100, formula: '% = fracción molar × 100'}],
  'cm/s': [{to: 'm/s', apply: x => x / 100, formula: 'm/s = cm/s ÷ 100'}],
  'mm/s': [{to: 'm/s', apply: x => x / 1000, formula: 'm/s = mm/s ÷ 1000'}],
};
export function convert(value: number, from: string, to: string): {value: number; unit: string; formula: string} {
  if (from === to) return {value, unit: to, formula: 'identidad'};
  const c = FACTORS[from]?.find(f => f.to === to);
  if (!c) throw new RangeError(`Conversión no registrada: ${from} → ${to}`);
  return {value: c.apply(value), unit: to, formula: c.formula};
}

/** Extrae una columna numérica de una tabla ingerida, con su unidad original y las filas de procedencia. */
export function tableColumn(table: Pick<ParsedTable, 'columns' | 'rows'>, name: string): {name: string; unit: string | null; values: (number | null)[]} {
  const j = table.columns.findIndex(c => c.name === name);
  if (j < 0) throw new RangeError(`La columna «${name}» no existe en la tabla.`);
  if (table.columns[j].type !== 'number') throw new TypeError(`La columna «${name}» no es numérica.`);
  return {name, unit: table.columns[j].unit, values: table.rows.map(r => r[j] as number | null)};
}
