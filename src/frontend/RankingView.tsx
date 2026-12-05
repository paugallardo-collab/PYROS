import { useState } from 'react';
import { RANKING_VARIABLES, type RankedRun, type RankingVariable } from '../data/ranking';
import type { Catalog, ScenarioSet } from '../data/schema';
import { EvidenceTag } from './EvidenceTag';
import { scenarioParamKind, type ScenarioKey } from './viewmodels/ranking.logic';
import { useRanking } from './viewmodels/useRanking';
import { RecommendationPanel } from './RecommendationPanel';
import type { ServerVM } from './viewmodels/useServer';

const labels: Record<RankingVariable, string> = {oxygen: 'Oxígeno', pressure: 'Presión', flow: 'Flujo', gravity: 'Gravedad'};
const steps: Record<ScenarioKey, number> = {oxygen: 0.5, pressure: 0.1, flow: 0.01, gravity: 0.1};
const pct = (x: number) => Math.round(x * 100) + ' %';
const num = (x: number | null) => x === null ? 'no reportado' : x.toLocaleString('es-EC', {maximumFractionDigits: 3});

function Breakdown({result}: {result: RankedRun}) {
  return <div className="table-scroll"><table className="breakdown">
    <caption className="sr">Desglose de similitud de {result.runId}</caption>
    <thead><tr><th>Variable</th><th>Ensayo</th><th>Escenario</th><th>Similitud</th><th>Peso</th><th>Aporte</th><th>Nota</th></tr></thead>
    <tbody>{result.breakdown.map(b => <tr key={b.variable} className={b.status === 'ausente' ? 'is-missing' : ''}>
      <th scope="row">{labels[b.variable]}</th>
      <td>{num(b.runValue)} {b.runValue !== null && b.unit} <EvidenceTag kind={b.kind}/></td>
      <td>{num(b.scenarioValue)} {b.unit}</td>
      <td>{b.status === 'ausente' ? '—' : pct(b.similarity)}</td>
      <td>{b.weight}</td>
      <td>{b.status === 'ausente' ? 'excluida' : pct(b.contribution)}</td>
      <td className="note">{b.note}</td>
    </tr>)}</tbody>
  </table></div>;
}

/** Vista de escenarios de misión y ranking explicable (RF-10, RF-11, RF-12). */
export function RankingView({catalog, set, server = null}: {catalog: Catalog; set: ScenarioSet; server?: ServerVM | null}) {
  const vm = useRanking(catalog, set);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const titles = new Map(catalog.runs.map(r => [r.id, r.title]));
  const sourceTitle = (id: string | null) => vm.sources.find(s => s.id === id);
  return <main id="main" className="wrap ranking">
    <div className="page-title"><div><span className="eyebrow">Escenarios de misión · similitud de condiciones</span><h1>¿Qué ensayos se parecen a mi escenario?</h1>
      <p>Elige un escenario, ajusta sus condiciones y los pesos. PYROS ordena las corridas publicadas por <strong>parecido de condiciones</strong>. No es una evaluación de riesgo ni una recomendación de diseño.</p></div></div>
    <div className="ranking-grid">
      <section className="panel scenario-panel" aria-labelledby="scenario-title">
        <h2 id="scenario-title">Escenario</h2>
        <label className="label">Plantilla<select value={vm.scenarioId} onChange={e => vm.selectScenario(e.target.value)}>
          {vm.scenarios.map(s => <option key={s.id} value={s.id}>{s.name} · v{s.version}</option>)}</select></label>
        <p className="body-note">{vm.scenario.description}</p>
        {(['gravity', 'pressure', 'oxygen', 'flow'] as const).map(key => {
          const p = vm.scenario[key]; const source = sourceTitle(p.sourceId);
          return <div className="param" key={key}>
            <label className="label">{labels[key]} ({p.unit})
              <input type="number" min={0} step={steps[key]} value={p.value} onChange={e => vm.edit(key, Number(e.target.value))}/></label>
            <div className="param-meta"><EvidenceTag kind={scenarioParamKind(p)}/>
              {source ? <a href={source.url} target="_blank" rel="noreferrer">{source.title} ↗</a> : <span>SUPUESTO DE ESCENARIO</span>}</div>
          </div>;
        })}
        {vm.error && <p className="notice" role="alert">{vm.error}</p>}
        <button className="btn quiet" onClick={vm.resetScenario}>Restaurar plantilla</button>
        <h2>Pesos</h2>
        {RANKING_VARIABLES.map(v => <label className="label weight" key={v}>{labels[v]} <output>{vm.weights[v]}</output>
          <input type="range" min={0} max={5} step={1} value={vm.weights[v]} aria-valuetext={`peso ${vm.weights[v]} de 5`} onChange={e => vm.setWeight(v, Number(e.target.value))}/></label>)}
        <button className="btn quiet" onClick={vm.resetWeights}>Pesos por defecto</button>
        <h2>Cuaderno</h2>
        <label className="label">Nota sobre este escenario<textarea rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)}/></label>
        <button className="btn outline" onClick={() => vm.saveToNotebook(note)}>Guardar en cuaderno</button>
        {vm.saved && <p className="notice" role="status">{vm.saved}</p>}
      </section>
      <section className="panel ranking-panel" aria-labelledby="ranking-title">
        <div className="panel-top"><h2 id="ranking-title">Ranking de similitud</h2><EvidenceTag kind="RANKING"/></div>
        {vm.ranked instanceof Error ? <p role="alert" className="notice">{vm.ranked.message}</p> : <>
          <p className="body-note">{vm.ranked[0]?.disclaimer}</p>
          <ol className="rank-list">{vm.ranked.map(r => <li key={r.runId}>
            <button className="rank-row" aria-expanded={open === r.runId} onClick={() => setOpen(open === r.runId ? null : r.runId)}
              title={`${r.runId}: similitud ${pct(r.score)}, cobertura ${pct(r.coverage)}`}>
              <span className="rank-id">{r.runId}</span>
              <span className="rank-title">{titles.get(r.runId)}</span>
              <span className="rank-bar" aria-hidden="true"><i style={{width: pct(r.score)}}/></span>
              <span className="rank-score">{pct(r.score)}</span>
              <span className={'rank-coverage' + (r.coverage < 1 ? ' is-partial' : '')}>cobertura {pct(r.coverage)}{r.coverage < 1 && ' · faltan datos'}</span>
            </button>
            {open === r.runId && <Breakdown result={r}/>}
          </li>)}</ol>
          <p className="body-note">Similitud por variable = 1 − |diferencia| / escala (O₂ 20 %, presión 60 kPa, flujo 0,3 m/s). Las variables sin dato publicado se excluyen y bajan la cobertura. La gravedad compara el escenario con ensayos orbitales: sin datos de gravedad parcial no se extrapola.</p>
        </>}
      </section>
    </div>
    <RecommendationPanel server={server} scenario={vm.scenario} weights={vm.weights}/>
  </main>;
}
