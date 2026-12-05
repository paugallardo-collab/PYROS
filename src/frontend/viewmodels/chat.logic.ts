/** Lógica pura del chat de AI Scientist v2 (RF-20, RF-24, RF-27). */
import type { AnswerResult, QuotaStatus, Turn } from '../api.ts';

export interface ChatTurn { id: string; question: string; answer?: Pick<AnswerResult, 'text' | 'entities'> & Partial<AnswerResult>; error?: string }

const MAX_MESSAGES = 12;
const MAX_CONTENT = 4000;

/** Historial para la API: pares usuario/asistente de los turnos respondidos, con las entidades para la memoria. */
export function historyFor(turns: ChatTurn[]): Turn[] {
  const out: Turn[] = [];
  for (const t of turns) {
    if (!t.answer) continue;
    out.push({role: 'user', content: t.question.slice(0, MAX_CONTENT)});
    out.push({role: 'assistant', content: t.answer.text.slice(0, MAX_CONTENT), entities: t.answer.entities.slice(0, 20)});
  }
  return out.slice(-MAX_MESSAGES);
}

export function quotaText(q: QuotaStatus): string {
  if (q.remaining > 0) return `Te quedan ${q.remaining} de ${q.limit} consultas de IA hoy.`;
  const [day, time] = q.resetAt.split('T');
  return `Cuota diaria de IA agotada. Se reinicia el ${day} a las ${time.slice(0, 5)} UTC.`;
}

export const reportFile = (format: 'md' | 'html', now = new Date()) => `pyros-informe-${now.toISOString().slice(0, 10)}.${format}`;
