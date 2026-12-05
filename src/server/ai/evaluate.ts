/** Evaluación de AI Scientist v2 sobre preguntas etiquetadas (RF-20, RF-21). La usan la prueba en modo evidencia
 * y `scripts/evaluar-ia.ts` con un modelo real. Mide acierto, abstención, citas y latencia. */
import { z } from 'zod';
import { answerQuestion, type Deps, type Turn } from './pipeline.ts';

export const labeledSchema = z.object({
  id: z.string(), from: z.string().optional(), question: z.string(), after: z.string().optional(), note: z.string().optional(),
  expect: z.enum(['answer', 'abstain']), evidence: z.array(z.string()).default([]), mustContain: z.array(z.string()).default([]),
});
export type Labeled = z.infer<typeof labeledSchema>;

export interface QuestionResult {
  id: string; expect: Labeled['expect']; status: 'respuesta' | 'abstencion'; mode: 'generativo' | 'evidencia';
  /** Estado esperado y, si responde, todas las evidencias esperadas citadas y todos los textos presentes. */
  correct: boolean; statusOk: boolean; citedExpected: number; expectedEvidence: number; missingText: string[];
  failedChecks: string[]; confidence: string; notice: string | null; ms: number; text: string;
}

export async function evaluateQuestion(deps: Deps, q: Labeled): Promise<QuestionResult> {
  const history: Turn[] = [];
  if (q.after) {
    const prev = await answerQuestion(deps, q.after, []);
    history.push({role: 'user', content: q.after}, {role: 'assistant', content: prev.text, entities: prev.entities});
  }
  const t0 = performance.now();
  const a = await answerQuestion(deps, q.question, history);
  const ms = Math.round(performance.now() - t0);
  const status = a.status;
  const statusOk = (q.expect === 'answer') === (status === 'respuesta');
  const cited = new Set(a.claims.flatMap(c => c.evidenceIds));
  const citedExpected = q.evidence.filter(id => cited.has(id)).length;
  const missingText = status === 'respuesta' ? q.mustContain.filter(s => !a.text.includes(s)) : [];
  const correct = statusOk && (q.expect === 'abstain' || (citedExpected === q.evidence.length && missingText.length === 0));
  return {id: q.id, expect: q.expect, status, mode: a.mode, correct, statusOk, citedExpected, expectedEvidence: q.evidence.length, missingText,
    failedChecks: a.verification.checks.filter(c => !c.ok).map(c => c.name), confidence: a.verification.confidence, notice: a.notice, ms, text: a.text};
}

const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : 0; };

export async function evaluate(deps: Deps, questions: Labeled[]) {
  const results: QuestionResult[] = [];
  for (const q of questions) results.push(await evaluateQuestion(deps, q));
  const answers = results.filter(r => r.expect === 'answer'), abstains = results.filter(r => r.expect === 'abstain');
  const ms = results.map(r => r.ms);
  return {
    summary: {
      questions: results.length, correct: results.filter(r => r.correct).length,
      answerCorrect: answers.filter(r => r.correct).length, answerTotal: answers.length,
      abstainCorrect: abstains.filter(r => r.correct).length, abstainTotal: abstains.length,
      wrongAbstentions: answers.filter(r => r.status === 'abstencion').length,
      unsupportedAnswers: abstains.filter(r => r.status === 'respuesta').length,
      citationRecall: answers.reduce((s, r) => s + r.citedExpected, 0) / Math.max(1, answers.reduce((s, r) => s + r.expectedEvidence, 0)),
      generativeAnswers: results.filter(r => r.mode === 'generativo').length,
      latencyMs: {p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: Math.max(0, ...ms), mean: Math.round(ms.reduce((a, b) => a + b, 0) / Math.max(1, ms.length))},
    },
    results,
  };
}
