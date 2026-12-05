/** Recomendaciones de evidencia habilitadas por umbrales objetivos (RF-23). Una RECOMENDACIÓN de PYROS dice qué
 * ensayos estudiar primero para un escenario; nunca es una recomendación operativa de seguridad ni una certificación. */
import { z } from 'zod';
import type { Catalog, Scenario } from '../../data/schema.ts';
import { MICROGRAVITY_LIMIT, rankRuns, type Weights } from '../../data/ranking.ts';

export const thresholdsSchema = z.object({
  minCoverage: z.number().min(0).max(1),
  minSimilarity: z.number().min(0).max(1),
  minRuns: z.number().int().min(1).max(100),
});
export type Thresholds = z.infer<typeof thresholdsSchema>;
export const DEFAULT_THRESHOLDS: Thresholds = {minCoverage: 0.75, minSimilarity: 0.7, minRuns: 2};

interface Check { name: string; ok: boolean; detail: string }
export type Recommendation =
  | {status: 'habilitada'; kind: 'RECOMENDACIÓN'; text: string; runs: {runId: string; score: number; coverage: number}[]; sources: string[]; assumptions: string[]; applicability: string; uncertainty: string; checks: Check[]; thresholds: Thresholds}
  | {status: 'retenida'; text: string; missing: string[]; checks: Check[]; thresholds: Thresholds};

const pct = (x: number) => `${Math.round(x * 100)} %`;

export function recommend(catalog: Catalog, scenario: Scenario, weights: Weights, thresholdsIn: Thresholds): Recommendation {
  const thresholds = thresholdsSchema.parse(thresholdsIn);
  const ranked = rankRuns(catalog, scenario, weights);
  const partialGravity = scenario.gravity.value >= MICROGRAVITY_LIMIT;
  const eligible = ranked.filter(r => r.coverage >= thresholds.minCoverage && r.score >= thresholds.minSimilarity);
  const checks: Check[] = [
    {name: 'Dominio de gravedad', ok: !partialGravity, detail: partialGravity ? `El escenario tiene ${scenario.gravity.value} m/s² y todos los ensayos son orbitales o terrestres.` : 'El escenario es de microgravedad, como los ensayos orbitales.'},
    {name: 'Ensayos que superan cobertura y similitud', ok: eligible.length >= thresholds.minRuns, detail: `${eligible.length} de ${ranked.length} ensayos superan cobertura ≥ ${pct(thresholds.minCoverage)} y similitud ≥ ${pct(thresholds.minSimilarity)}; se exigen ${thresholds.minRuns}.`},
  ];
  const missing: string[] = [];
  if (partialGravity) missing.push('Ensayos de combustión en gravedad parcial (Luna 1,6 m/s², Marte 3,7 m/s²) con atmósfera y material comparables; PYROS no extrapola desde microgravedad.');
  if (eligible.length < thresholds.minRuns) missing.push(`Al menos ${thresholds.minRuns} ensayos con cobertura ≥ ${pct(thresholds.minCoverage)} y similitud ≥ ${pct(thresholds.minSimilarity)} (hay ${eligible.length}). Ingerir más tablas PSI aumenta la base.`);
  if (missing.length) return {status: 'retenida', text: `No hay evidencia suficiente para recomendar ensayos de referencia para «${scenario.name}».`, missing, checks, thresholds};

  const runs = eligible.slice(0, 3).map(r => ({runId: r.runId, score: r.score, coverage: r.coverage}));
  const chosen = runs.map(r => catalog.runs.find(x => x.id === r.runId)!);
  const sources = [...new Set(chosen.flatMap(r => r.measurements.map(m => m.sourceId)))];
  const range = (key: 'oxygen' | 'pressure') => {
    const vs = chosen.map(r => r.measurements.find(m => m.key === key && m.role === 'condition')?.normalized?.value).filter((v): v is number => v !== undefined);
    return vs.length ? `${Math.min(...vs)}–${Math.max(...vs)}` : 'no reportado';
  };
  const assumptions = (['gravity', 'pressure', 'oxygen', 'flow'] as const).filter(k => scenario[k].assumption).map(k => `${k}: ${scenario[k].value} ${scenario[k].unit} es un SUPUESTO DE ESCENARIO, sin fuente.`);
  assumptions.push('Gravedad de los ensayos: microgravedad asumida por la plataforma orbital.');
  const absent = [...new Set(ranked.filter(r => runs.some(x => x.runId === r.runId)).flatMap(r => r.breakdown.filter(b => b.status === 'ausente').map(b => b.variable)))];
  return {
    status: 'habilitada', kind: 'RECOMENDACIÓN', checks, thresholds, runs, sources, assumptions,
    applicability: `Aplica a escenarios de microgravedad con O₂ ${range('oxygen')} % y presión ${range('pressure')} kPa, para los materiales de esos ensayos.`,
    uncertainty: `Basada en ${runs.length} ensayo(s) individuales, sin réplicas ni barras de error publicadas en el catálogo${absent.length ? `; variables no reportadas: ${absent.join(', ')}` : ''}. La similitud usa escalas educativas (ADR 0004).`,
    text: `Para estudiar «${scenario.name}», empieza por ${runs.map(r => `${r.runId} (similitud ${pct(r.score)}, cobertura ${pct(r.coverage)})`).join(', ')}. Es una recomendación de qué evidencia consultar; no es una recomendación operativa ni de diseño de seguridad.`,
  };
}
