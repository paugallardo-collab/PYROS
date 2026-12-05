/** Estimación de riesgo, separada de la similitud y del ranking de evidencia (RF-22).
 * Un riesgo exige probabilidad y consecuencia. Ningún conjunto ingerido reporta frecuencias de incendio ni daños,
 * así que la estimación no está disponible y se dice exactamente qué datos faltan. */
import type { Scenario } from '../../data/schema.ts';

export interface RiskEstimate { available: false; reason: string; missing: string[]; scenarioId: string }

export const RISK_REQUIREMENTS = [
  'Frecuencia de ignición por hora de misión para el tipo de hábitat o vehículo.',
  'Inventario de materiales combustibles y fuentes de ignición del escenario.',
  'Consecuencias por evento: crecimiento del fuego, productos tóxicos y daño a la tripulación.',
  'Eficacia medida de detección y supresión en ese entorno (tiempo de detección, agente, extinción).',
];

export function estimateRisk(scenario: Scenario): RiskEstimate {
  return {
    available: false, scenarioId: scenario.id, missing: RISK_REQUIREMENTS,
    reason: 'Estimación de riesgo no disponible: los datos integrados describen condiciones y observaciones de ensayos, no probabilidades ni consecuencias. La similitud de condiciones del ranking no es una medida de riesgo.',
  };
}
