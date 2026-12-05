import { useRef, useState } from 'react';
import { buildReport } from '../../server/report';
import { ApiError, type AnswerResult } from '../api';
import { historyFor, quotaText, reportFile, type ChatTurn } from './chat.logic';
import type { ServerVM } from './useServer';

/** Descarga un texto como archivo sin enviarlo a ningún servidor. */
export function downloadText(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const a = Object.assign(document.createElement('a'), {href: url, download: name});
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** ViewModel de la conversación con AI Scientist v2 (RF-20, RF-21, RF-24): memoria, verificación, cuota e informe. */
export function useScientistChat(server: ServerVM) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const seq = useRef(0);

  async function ask(q: string) {
    const text = q.trim();
    if (!text || pending) return;
    const id = `t${++seq.current}`;
    const history = historyFor(turns);
    setTurns(t => [...t, {id, question: text}]);
    setQuestion(''); setPending(true); setStatus('Buscando evidencias y verificando…');
    try {
      const r = await server.api.ask(text, history);
      setTurns(t => t.map(x => x.id === id ? {...x, answer: r.respuesta} : x));
      server.setQuota(r.cuota);
      setStatus(r.respuesta.status === 'respuesta' ? 'Respuesta verificada.' : 'PYROS se abstuvo: no hay evidencia suficiente.');
    } catch (e) {
      const msg = e instanceof ApiError && e.quota ? quotaText(e.quota) : e instanceof ApiError ? e.message : 'No se pudo contactar con el servidor de PYROS.';
      if (e instanceof ApiError && e.quota) server.setQuota(e.quota);
      setTurns(t => t.map(x => x.id === id ? {...x, error: msg} : x));
      setStatus(msg);
    } finally { setPending(false); }
  }

  const answered = turns.filter((t): t is ChatTurn & {answer: AnswerResult} => !!t.answer?.verification);
  function report(format: 'md' | 'html') {
    const r = buildReport({title: 'Informe de AI Scientist · PYROS', createdAt: new Date().toISOString(), turns: answered.map(t => ({question: t.question, answer: t.answer}))});
    downloadText(reportFile(format), format === 'md' ? r.markdown : r.html, format === 'md' ? 'text/markdown;charset=utf-8' : 'text/html;charset=utf-8');
  }
  async function save() {
    if (!answered.length) return;
    try {
      await server.api.saveItem({kind: 'conversacion', title: answered[0].question.slice(0, 160), data: {turns: answered.map(t => ({question: t.question, answer: t.answer}))}});
      setStatus('Conversación guardada en tu cuenta.');
    } catch (e) {
      setStatus(e instanceof ApiError && e.needsConsent ? 'Acepta el aviso de datos en «Cuenta» para guardar en el servidor.' : e instanceof ApiError && e.status === 401 ? 'Inicia sesión en «Cuenta» para guardar en el servidor.' : 'No se pudo guardar la conversación.');
    }
  }
  const reset = () => { setTurns([]); setStatus('Conversación nueva: la memoria se reinició.'); };
  return {turns, question, setQuestion, pending, status, ask, report, save, reset, canReport: answered.length > 0};
}
