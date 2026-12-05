/** Recomendación por umbrales y riesgo «no disponible», separados de la similitud (RF-22, RF-23). */
import { useState } from 'react';
import { estimateRisk } from '../server/ai/risk';
import type { Scenario } from '../data/schema';
import type { Weights } from '../data/ranking';
import { ApiError, type Recommendation } from './api';
import { EvidenceTag } from './EvidenceTag';
import type { ServerVM } from './viewmodels/useServer';

export function RecommendationPanel({server, scenario, weights}: {server: ServerVM | null; scenario: Scenario; weights: Weights}) {
  const [rec, setRec] = useState<{key: string; value: Recommendation} | null>(null);
  const [status, setStatus] = useState('');
  const risk = estimateRisk(scenario);
  const key = JSON.stringify([scenario, weights]);
  const current = rec?.key === key ? rec.value : null;

  async function evaluate() {
    if (!server?.online) return;
    setStatus('Evaluando umbrales en el servidor…');
    try {
      const r = await server.api.recommend({scenario, weights});
      setRec({key, value: r.recomendacion}); setStatus('');
    } catch (e) { setStatus(e instanceof ApiError ? e.message : 'No se pudo evaluar la recomendación.'); }
  }
  return <section className="panel recommendation" aria-labelledby="rec-title">
    <div className="panel-top"><h2 id="rec-title">Recomendación de evidencia</h2></div>
    {!server?.online ? <p className="body-note">La RECOMENDACIÓN se habilita en el servidor de PYROS con umbrales configurados por el administrador. Esta copia funciona sin servidor: usa el ranking como guía de lectura.</p>
      : <><button className="btn outline" onClick={() => void evaluate()}>Evaluar con los umbrales actuales</button>
        <p className="body-note" role="status" aria-live="polite">{status}</p></>}
    {current && (current.status === 'habilitada'
      ? <div className="rec-ok"><p><EvidenceTag kind="RANKING"/> <strong>{current.kind}</strong> · {current.text}</p>
        <ul>{current.runs.map(r => <li key={r.runId}>{r.runId}: similitud {Math.round(r.score * 100)} %, cobertura {Math.round(r.coverage * 100)} %</li>)}</ul>
        <p className="body-note"><strong>Aplicabilidad.</strong> {current.applicability} <strong>Incertidumbre.</strong> {current.uncertainty}</p>
        <details><summary>Supuestos y fuentes</summary><ul>{current.assumptions.map(a => <li key={a}>{a}</li>)}</ul><ul>{current.sources.map(s => <li key={s}>{s}</li>)}</ul></details></div>
      : <div className="rec-held"><p><strong>Recomendación retenida.</strong> {current.text}</p><ul>{current.missing.map(m => <li key={m}>{m}</li>)}</ul></div>)}
    {current && <ul className="checks">{current.checks.map(c => <li key={c.name} className={c.ok ? 'ok' : 'no'}><span aria-hidden="true">{c.ok ? '✔' : '✖'}</span> <strong>{c.name}.</strong> {c.detail}</li>)}</ul>}
    <h3>Riesgo</h3>
    <p className="rec-held">{risk.reason}</p>
    <details><summary>Datos que harían falta ({risk.missing.length})</summary><ul>{risk.missing.map(m => <li key={m}>{m}</li>)}</ul></details>
  </section>;
}
