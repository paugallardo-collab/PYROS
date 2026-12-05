import type { AnswerResult } from './api';
import { EvidenceTag } from './EvidenceTag';
import { quotaText, type ChatTurn } from './viewmodels/chat.logic';
import { useScientistChat } from './viewmodels/useScientistChat';
import type { ServerVM } from './viewmodels/useServer';

const SUGGESTIONS = ['¿Cuánto duró FLEX-005?', '¿y su presión?', '¿Qué oxígeno había en SAFFIRE-IV-1 y SAFFIRE-V-2?', '¿Cuál es el DOI de PSI-69?', '¿Qué riesgo de incendio hay en la ISS?'];
const CONFIDENCE: Record<string, string> = {alta: 'Confianza alta', media: 'Confianza media', baja: 'Confianza baja'};

function Verification({a}: {a: AnswerResult}) {
  const v = a.verification;
  return <details className="verify">
    <summary><span className={'conf conf-' + v.confidence}>{CONFIDENCE[v.confidence] ?? v.confidence}</span> · verificación automática ({v.score}) · {a.mode === 'generativo' ? 'redacción con modelo' : 'modo evidencia'}</summary>
    <ul className="checks">{v.checks.map(c => <li key={c.name} className={c.ok ? 'ok' : 'no'}><span aria-hidden="true">{c.ok ? '✔' : '✖'}</span> <strong>{c.name}.</strong> {c.detail}</li>)}</ul>
    {v.verifier && <p className="body-note">Verificador separado <code>{v.verifier.model}</code>: {v.verifier.supported}/{v.verifier.checked} afirmaciones respaldadas{v.verifier.independent ? '.' : ' · mismo modelo que el generador, su voto no cuenta como verificación independiente.'}</p>}
    {v.reasons.length > 0 && <ul className="body-note">{v.reasons.slice(0, 5).map(r => <li key={r}>{r}</li>)}</ul>}
    <p className="versions">{Object.entries(a.versions).map(([k, val]) => `${k}: ${val ?? 'ninguno'}`).join(' · ')}</p>
  </details>;
}

function Answer({turn}: {turn: ChatTurn}) {
  if (turn.error) return <p className="notice" role="alert">{turn.error}</p>;
  const a = turn.answer as AnswerResult | undefined;
  if (!a) return <p className="body-note" role="status">Buscando evidencias…</p>;
  const byId = new Map(a.evidence.map(e => [e.id, e]));
  return <div className={'answer ' + a.status}>
    <p className="answer-status">{a.status === 'respuesta' ? 'Respuesta verificada' : 'Abstención'}{a.usedMemory && <span className="memory"> · usa la conversación anterior ({a.entities.join(', ')})</span>}</p>
    {a.notice && <p className="body-note">{a.notice}</p>}
    {a.claims.length ? <ul className="claims">{a.claims.map((c, i) => <li key={i}><EvidenceTag kind={c.kind}/> {c.text}
      <span className="cites">{c.evidenceIds.map(id => { const e = byId.get(id); return e ? <a key={id} href={e.source.url} target="_blank" rel="noreferrer" title={`${e.source.title} · ${e.source.locator}`}>{id}</a> : <code key={id}>{id}</code>; })}</span></li>)}</ul>
      : <p>{a.text}</p>}
    {a.missing.length > 0 && <details className="missing-data"><summary>Datos que faltan ({a.missing.length})</summary><ul>{a.missing.map(m => <li key={m}>{m}</li>)}</ul></details>}
    <Verification a={a}/>
  </div>;
}

/** AI Scientist v2 conversacional (RF-20, RF-21, RF-24). Solo se muestra con el servidor de PYROS disponible. */
export function ScientistChat({server}: {server: ServerVM}) {
  const vm = useScientistChat(server);
  const ia = server.config?.ia;
  return <main id="main" className="scientist wrap">
    <div className="page-title"><div><span className="eyebrow"><EvidenceTag kind="INTERPRETACIÓN DE IA"/> Servidor de PYROS · {ia?.proveedor ?? 'modo evidencia (sin modelo)'}</span><h1>AI Scientist</h1>
      <p>Pregunta por corridas (FLEX-005, SAFFIRE-V-2), investigaciones PSI (PSI-69) o programas (BASS). Cada afirmación cita su evidencia y pasa una verificación automática. Sin evidencia suficiente, PYROS se abstiene y dice qué dato falta.</p></div></div>
    <section className="panel scientist-box">
      {server.quota && <p className="body-note" aria-live="polite">{quotaText(server.quota)}</p>}
      <ol className="chat" aria-label="Conversación">{vm.turns.map(t => <li key={t.id}><p className="question"><span className="sr">Pregunta: </span>{t.question}</p><Answer turn={t}/></li>)}</ol>
      {!vm.turns.length && <div className="suggestions">{SUGGESTIONS.map(q => <button className="btn quiet" key={q} onClick={() => void vm.ask(q)}>{q}</button>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void vm.ask(vm.question); }}>
        <label className="label">Tu pregunta<input maxLength={500} value={vm.question} placeholder="Pregunta por un ensayo, una variable o una investigación PSI…" onChange={e => vm.setQuestion(e.target.value)}/></label>
        <button className="btn primary" disabled={vm.pending || !vm.question.trim()}>{vm.pending ? 'Verificando…' : 'Preguntar'}</button>
      </form>
      <p className="body-note" role="status" aria-live="polite">{vm.status}</p>
      <div className="row-actions">
        <button className="btn quiet" disabled={!vm.canReport} onClick={() => vm.report('md')}>Descargar informe (Markdown)</button>
        <button className="btn quiet" disabled={!vm.canReport} onClick={() => vm.report('html')}>Descargar informe (HTML)</button>
        {server.user && <button className="btn quiet" disabled={!vm.canReport} onClick={() => void vm.save()}>Guardar en mi cuenta</button>}
        <button className="text-link" disabled={!vm.turns.length} onClick={vm.reset}>Nueva conversación</button>
      </div>
    </section>
  </main>;
}
