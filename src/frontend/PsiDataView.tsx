/** Vista «Datos PSI» (RF-17, RF-18): inventario de los 12 programas y cobertura verificable desde el manifiesto real.
 * Se carga de forma diferida (Zod y el inventario quedan en su propio fragmento) y funciona sin servidor. */
import inventoryData from '../../data/psi/inventario.json';
import manifestData from '../../data/psi/manifest.json';
import { coverage, manifestSchema, parseInventory } from '../data/psi/inventory';
import { EvidenceTag } from './EvidenceTag';

const inventory = parseInventory(inventoryData);
const manifest = manifestSchema.parse(manifestData);
const rows = coverage(inventory, manifest);
const STATUS: Record<string, string> = {integrado: 'Integrado', parcial: 'Parcial', pendiente: 'Pendiente', inaccesible: 'Inaccesible', 'requiere-registro': 'Requiere registro'};

export default function PsiDataView() {
  const invs = new Map(inventory.investigaciones.map(i => [i.psiId, i]));
  const integrated = rows.filter(r => r.estado === 'integrado').length;
  return <main id="main" className="wrap psi-data">
    <div className="page-title"><div><span className="eyebrow"><EvidenceTag kind="DATO PUBLICADO"/> NASA Physical Sciences Informatics · consultado el {inventory.consulta.fecha}</span><h1>Datos PSI</h1>
      <p>{rows.length} programas y {inventory.investigaciones.length} investigaciones del reto. La cobertura se calcula con el manifiesto real de ingesta ({manifest.files.length} archivos ingeridos): {integrated} de {rows.length} programas integrados. Lo que falta se marca «pendiente» con su motivo; PYROS no inventa datos.</p></div></div>
    {rows.map(p => <section key={p.programa} className="panel psi-program" aria-labelledby={'psi-' + p.programa}>
      <div className="panel-top"><h2 id={'psi-' + p.programa}>{p.programa} <small>{p.nombre}</small></h2><span className={'status status-' + p.estado}>{STATUS[p.estado]} · {p.integrados}/{p.total} activos</span></div>
      <div className="table-scroll"><table>
        <caption className="sr">Investigaciones PSI de {p.programa}</caption>
        <thead><tr><th>Investigación</th><th>Plataforma</th><th>Tabla experimental</th><th>Datos completos</th><th>Licencia · DOI</th></tr></thead>
        <tbody>{p.investigaciones.map(i => { const inv = invs.get(i.psiId); const [tabla, todo] = [i.activos.find(a => a.tipo === 'tabla-experimental'), i.activos.find(a => a.tipo === 'datos-completos')]; return <tr key={i.psiId}>
          <th scope="row"><a href={`https://psi.nasa.gov/physci/repo/data/investigations/${i.psiId}`} target="_blank" rel="noreferrer">{i.psiId}</a><br/><small>{i.titulo}</small></th>
          <td>{inv?.plataforma ?? <span className="missing">no reportado</span>}</td>
          <td>{tabla ? <><span className={'status status-' + tabla.estado}>{STATUS[tabla.estado]}</span><br/><small>{tabla.motivo}</small></> : <span className="missing">PSI no muestra tabla</span>}</td>
          <td>{todo && <><span className={'status status-' + todo.estado}>{STATUS[todo.estado]}</span><br/><small>{todo.motivo}</small></>}</td>
          <td>{i.licencia ?? <span className="missing">no reportado</span>}<br/><a href={`https://doi.org/${i.doi}`} target="_blank" rel="noreferrer"><small>{i.doi}</small></a></td>
        </tr>; })}</tbody>
      </table></div>
    </section>)}
    <p className="body-note">Para integrar una tabla: descarga «Experimental table» de la página PSI en <code>data/psi/raw/PSI-N/</code> y ejecuta <code>npm run psi:ingest</code>. El manifiesto y las tablas resultantes se versionan; los volúmenes de GB o TB no.</p>
  </main>;
}
