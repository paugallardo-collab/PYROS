/** Cuenta opcional con Google (RF-26) y panel de administración (RF-27). Sin cuenta, toda la investigación funciona. */
import { useEffect, useRef, useState } from 'react';
import type { Quota, Thresholds } from './api';
import { useAccount } from './viewmodels/useAccount';
import type { ServerVM } from './viewmodels/useServer';

interface GoogleId { accounts: {id: {initialize(o: {client_id: string; callback: (r: {credential: string}) => void; ux_mode?: string}): void; renderButton(el: HTMLElement, o: Record<string, unknown>): void}} }
declare global { interface Window { google?: GoogleId } }

let gsi: Promise<void> | null = null;
/** Carga Google Identity Services solo cuando la persona abre «Cuenta» y el servidor tiene un cliente configurado. */
function loadGsi() {
  gsi ??= new Promise((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), {src: 'https://accounts.google.com/gsi/client', async: true});
    s.onload = () => resolve(); s.onerror = () => { gsi = null; reject(new Error('gsi')); };
    document.head.append(s);
  });
  return gsi;
}

function GoogleButton({clientId, onCredential}: {clientId: string; onCredential: (c: string) => void}) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    loadGsi().then(() => {
      if (!live || !ref.current || !window.google) return;
      window.google.accounts.id.initialize({client_id: clientId, callback: r => onCredential(r.credential)});
      window.google.accounts.id.renderButton(ref.current, {theme: 'filled_black', text: 'signin_with', locale: 'es', shape: 'pill'});
    }).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [clientId, onCredential]);
  return failed ? <p className="notice" role="alert">No se pudo cargar el inicio de sesión de Google (¿sin conexión o bloqueado?). PYROS sigue funcionando sin cuenta.</p> : <div ref={ref} className="gsi-slot"/>;
}

function AdminPanel({vm}: {vm: ReturnType<typeof useAccount>}) {
  const a = vm.admin;
  const [cuota, setCuota] = useState<Quota | null>(null);
  const [umbrales, setUmbrales] = useState<Thresholds | null>(null);
  useEffect(() => { if (a) { setCuota(a.cuota); setUmbrales(a.umbrales); } }, [a]);
  if (!a || !cuota || !umbrales) return <p className="body-note">Cargando el panel de administración…</p>;
  const num = (label: string, value: number, set: (n: number) => void, opts: {min: number; max: number; step: number}) =>
    <label className="label">{label}<input type="number" inputMode="decimal" value={value} {...opts} onChange={e => set(Number(e.target.value))}/></label>;
  return <section className="panel admin" aria-labelledby="admin-title">
    <h2 id="admin-title">Administración</h2>
    <form onSubmit={e => { e.preventDefault(); void vm.saveAdmin({cuota, umbrales}); }}>
      <fieldset><legend>Cuota diaria de IA</legend>
        {num('Consultas por día sin cuenta (por IP con hash)', cuota.anonymousPerDay, n => setCuota({...cuota, anonymousPerDay: n}), {min: 0, max: 10000, step: 1})}
        {num('Consultas por día con cuenta', cuota.userPerDay, n => setCuota({...cuota, userPerDay: n}), {min: 0, max: 100000, step: 1})}
      </fieldset>
      <fieldset><legend>Umbrales de RECOMENDACIÓN</legend>
        {num('Cobertura mínima (0–1)', umbrales.minCoverage, n => setUmbrales({...umbrales, minCoverage: n}), {min: 0, max: 1, step: 0.05})}
        {num('Similitud mínima (0–1)', umbrales.minSimilarity, n => setUmbrales({...umbrales, minSimilarity: n}), {min: 0, max: 1, step: 0.05})}
        {num('Ensayos mínimos', umbrales.minRuns, n => setUmbrales({...umbrales, minRuns: n}), {min: 1, max: 100, step: 1})}
      </fieldset>
      <button className="btn primary" disabled={vm.busy}>Guardar ajustes</button>
    </form>
    <h3>Métricas desde {new Date(a.metricas.started).toLocaleString('es-EC')}</h3>
    <dl className="metrics"><div><dt>Solicitudes</dt><dd>{a.metricas.requests}</dd></div><div><dt>Errores 5xx</dt><dd>{a.metricas.errors5xx}</dd></div><div><dt>Latencia media</dt><dd>{a.metricas.latenciaMediaMs} ms</dd></div><div><dt>Usuarios</dt><dd>{a.metricas.usuarios}</dd></div>
      {Object.entries(a.metricas.ai).map(([k, v]) => <div key={k}><dt>IA · {k}</dt><dd>{v}</dd></div>)}</dl>
  </section>;
}

export function AccountView({server}: {server: ServerVM}) {
  const vm = useAccount(server);
  const [confirming, setConfirming] = useState(false);
  const u = vm.user;
  const clientId = server.config?.googleClientId;
  return <main id="main" className="wrap account">
    <div className="page-title"><div><span className="eyebrow">Cuenta opcional</span><h1>Cuenta</h1>
      <p>PYROS se usa completo sin cuenta. Iniciar sesión con Google solo sirve para guardar en el servidor investigaciones, notas, comparaciones, conversaciones e informes, y recuperarlos en otro dispositivo.</p></div></div>
    {!server.online && <p className="notice" role="status">{server.checking ? 'Comprobando el servidor de PYROS…' : 'Esta copia de PYROS funciona sin servidor: las cuentas no están disponibles. El cuaderno guarda tus comparaciones en este navegador.'}</p>}
    {server.online && !u && (clientId
      ? <section className="panel"><h2>Iniciar sesión</h2><p>Solo se guarda tu identificador de Google, tu nombre y tu correo. La sesión usa una cookie HttpOnly; el servidor guarda únicamente su hash.</p><GoogleButton clientId={clientId} onCredential={c => void vm.login(c)}/></section>
      : <p className="notice">Este servidor no tiene configurado el inicio de sesión con Google (falta <code>GOOGLE_CLIENT_ID</code>).</p>)}
    {u && <>
      <section className="panel"><h2>{u.name}</h2><p className="body-note">{u.email} · rol {u.role === 'admin' ? 'administrador' : 'usuario'}</p>
        {!u.consentAt ? <div className="consent"><h3>Aviso de datos</h3><p>Para guardar en el servidor, PYROS almacena lo que guardes (títulos y contenido) junto a tu cuenta. Puedes exportarlo en JSON o borrarlo todo cuando quieras. No se usa para publicidad ni se comparte.</p>
          <button className="btn primary" disabled={vm.busy} onClick={() => void vm.acceptConsent()}>Acepto el aviso de datos</button></div>
          : <p className="body-note">Aviso aceptado el {new Date(u.consentAt).toLocaleString('es-EC')}.</p>}
        <div className="row-actions"><button className="btn quiet" disabled={vm.busy} onClick={() => void vm.exportData()}>Exportar mis datos (JSON)</button><button className="btn quiet" disabled={vm.busy} onClick={() => void vm.logout()}>Cerrar sesión</button>
          {!confirming ? <button className="btn outline danger" onClick={() => setConfirming(true)}>Borrar mi cuenta…</button>
            : <span className="confirm" role="group" aria-label="Confirmar borrado"><strong>Se borrarán tu cuenta y {vm.items.length} elemento(s). No se puede deshacer.</strong> <button className="btn danger" disabled={vm.busy} onClick={() => { setConfirming(false); void vm.deleteAccount(); }}>Sí, borrar todo</button> <button className="btn quiet" onClick={() => setConfirming(false)}>Cancelar</button></span>}</div>
      </section>
      <section className="panel"><h2>Guardado en el servidor ({vm.items.length}/500)</h2>
        {vm.items.length ? <ul className="saved-items">{vm.items.map(i => <li key={i.id} className="catalog-line"><div><strong>{i.title}</strong><p>{i.kind} · {new Date(i.updatedAt).toLocaleString('es-EC')}</p></div><button className="btn quiet" disabled={vm.busy} aria-label={'Borrar ' + i.title} onClick={() => void vm.removeItem(i.id)}>Borrar</button></li>)}</ul>
          : <p className="body-note">Aún no hay elementos. Guarda una conversación desde AI Scientist.</p>}
      </section>
      {u.role === 'admin' && <AdminPanel vm={vm}/>}
    </>}
    <p className="body-note" role="status" aria-live="polite">{vm.status}</p>
  </main>;
}
