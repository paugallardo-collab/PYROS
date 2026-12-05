/** Verificación automática de respuestas (RF-21, ADR 0009). Reglas deterministas primero; el verificador separado
 * es una señal adicional que nunca aprueba por sí sola. */
import type { Evidence } from './knowledge.ts';

export interface DraftClaim { text: string; evidenceIds: string[] }
export interface CheckedClaim extends DraftClaim { ok: boolean; reasons: string[] }
export interface DeterministicResult { claims: CheckedClaim[] }

const ID_LIKE = /\b(?:[A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)+|PSI-\d+|10\.\d{4,}\/\S+)\b/gi;
/** Extrae los números de un texto (coma o punto decimal), ignorando identificadores de ensayo, PSI y DOI. */
export function extractNumbers(text: string): number[] {
  const stripped = text.replace(ID_LIKE, ' ').replace(/«[^»]*»/g, ' ');
  return [...stripped.matchAll(/(?<![\p{L}\d.,])[-+]?\d+(?:[.,]\d+)?(?![\p{L}\d])/gu)]
    .map(m => Number(m[0].replace(',', '.'))).filter(Number.isFinite);
}

const FORBIDDEN = /\b(riesgo|peligros[oa]|segur[oa]s?|garantiz\w*|certific\w*|recomiendo|recomendamos|deber[ií]an?)\b/i;
const DOMAIN = /\b(luna|lunar|marte|marcian[oa]|gravedad parcial)\b/i;

function matches(n: number, ev: Evidence[]): boolean {
  return ev.some(e => e.values.some(v => Math.abs(v.value - n) <= Math.max(1e-9, Math.abs(v.value) * 1e-3) || Number(v.value.toPrecision(4)) === n || Number(v.value.toPrecision(3)) === n)
    || extractNumbers(e.text).some(x => x === n));
}

/** Comprueba cada afirmación contra las evidencias recuperadas para esta pregunta. */
export function verifyAnswer(draft: {claims: DraftClaim[]}, retrieved: Evidence[]): DeterministicResult {
  const allowed = new Map(retrieved.map(e => [e.id, e]));
  return {claims: draft.claims.map(claim => {
    const reasons: string[] = [];
    if (!claim.evidenceIds.length) reasons.push('Afirmación sin evidencia citada.');
    const cited = claim.evidenceIds.map(id => allowed.get(id)).filter((e): e is Evidence => !!e);
    for (const id of claim.evidenceIds) if (!allowed.has(id)) reasons.push(`La evidencia ${id} no fue recuperada para esta pregunta o no existe.`);
    if (cited.length) for (const n of extractNumbers(claim.text)) if (!matches(n, cited)) reasons.push(`El número ${n} no se reproduce en la evidencia citada.`);
    const bare = claim.text.replace(/«[^»]*»/g, ' ');
    if (FORBIDDEN.test(bare)) reasons.push('Usa lenguaje de riesgo, seguridad, certificación o recomendación que los datos no respaldan.');
    if (DOMAIN.test(bare) && !cited.some(e => DOMAIN.test(e.text))) reasons.push('Extrapola fuera del dominio de los ensayos (gravedad parcial, Luna o Marte).');
    return {...claim, ok: reasons.length === 0, reasons};
  })};
}

export type Confidence = 'alta' | 'media' | 'baja';
export interface VerifierSignal { model: string; independent: boolean; supported: number; checked: number; notes: string[] }
export interface Verification {
  passed: boolean;
  confidence: Confidence;
  score: number;
  checks: {name: string; ok: boolean; detail: string}[];
  reasons: string[];
  verifier: VerifierSignal | null;
}

/** Combina las comprobaciones en una decisión explicable. */
export function summarize(claims: CheckedClaim[], schemaOk: boolean, verifier: VerifierSignal | null): Verification {
  const passing = claims.filter(c => c.ok);
  const dropped = claims.length - passing.length;
  const checks = [
    {name: 'Formato de la respuesta', ok: schemaOk, detail: schemaOk ? 'JSON con afirmaciones y citas.' : 'La salida del modelo no cumplía el formato; se usó el modo evidencia.'},
    {name: 'Citas existentes', ok: claims.every(c => !c.reasons.some(r => /no fue recuperada|sin evidencia/.test(r))), detail: 'Cada afirmación cita evidencias recuperadas para esta pregunta.'},
    {name: 'Números reproducibles', ok: claims.every(c => !c.reasons.some(r => /número/.test(r))), detail: 'Cada número coincide con el dato publicado o con el cálculo de PYROS.'},
    {name: 'Lenguaje y dominio', ok: claims.every(c => !c.reasons.some(r => /lenguaje|dominio/.test(r))), detail: 'Sin afirmaciones de riesgo ni extrapolación a gravedad parcial.'},
  ];
  const deterministic = passing.length > 0 && dropped === 0;
  const verifierAgrees = verifier ? verifier.checked > 0 && verifier.supported === verifier.checked : false;
  const score = Math.round(100 * (checks.filter(c => c.ok).length / checks.length) * (claims.length ? passing.length / claims.length : 0)) / 100;
  const confidence: Confidence = deterministic && verifier?.independent && verifierAgrees ? 'alta' : deterministic ? 'media' : 'baja';
  return {passed: passing.length > 0, confidence, score, checks, reasons: claims.flatMap(c => c.reasons), verifier};
}
