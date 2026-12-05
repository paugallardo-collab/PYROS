/** Base de conocimiento de PYROS para la IA (RF-20). Convierte el catálogo, el inventario PSI y las tablas ingeridas
 * en evidencias atómicas con ID estable, valores con unidad y procedencia. La IA solo puede citar estas evidencias. */
import type { Catalog, EvidenceKind } from '../../data/schema.ts';
import type { Inventory } from '../../data/psi/inventory.ts';
import type { TableRecord } from '../../data/psi/ingest.ts';
import { describe } from '../../science/stats.ts';
import { normalize } from '../../frontend/research.ts';

export interface EvidenceValue { value: number; unit: string }
export interface Evidence {
  id: string;
  entity: string;
  variable: string;
  label: string;
  text: string;
  values: EvidenceValue[];
  kind: EvidenceKind;
  source: {title: string; locator: string; url: string};
}
export interface Entity {
  id: string;
  type: 'corrida' | 'programa' | 'investigacion';
  label: string;
  /** Términos normalizados que identifican la entidad en una pregunta. */
  terms: string[];
  /** Entidades relacionadas (programa ↔ investigaciones ↔ corridas). */
  related: string[];
}

/** Variables consultables y sus sinónimos en español e inglés (normalizados, sin tildes). */
export const VARIABLES: Record<string, string[]> = {
  oxygen: ['oxigeno', 'o2', 'oxygen'],
  pressure: ['presion', 'pressure', 'kpa', 'mmhg'],
  initialDiameter: ['diametro inicial', 'tamano de gota', 'initial diameter'],
  flow: ['flujo', 'velocidad de aire', 'flow', 'velocity'],
  burnTime: ['tiempo de combustion', 'duracion', 'cuanto duro', 'duro', 'cuanto tiempo', 'tardo', 'tiempo de quemado', 'burn time', 'how long'],
  extinctionDiameter: ['diametro de extincion', 'al extinguirse', 'extinction diameter'],
  burnRate: ['constante de combustion', 'tasa de combustion', 'burning rate', 'burn rate'],
  sampleWidth: ['ancho de muestra', 'ancho'],
  sampleLength: ['longitud de muestra'],
  steadyLength: ['longitud estable', 'llama estable'],
  maxLength: ['longitud maxima', 'llama maxima', 'max length'],
  summary: ['resumen', 'resume', 'resumir', 'de que trata', 'que es', 'que estudia', 'que observaron', 'resultado', 'hallazgo'],
  limitation: ['limite', 'limitacion', 'comparable', 'comparabilidad', 'alcance'],
  objective: ['objetivo', 'proposito', 'para que'],
  doi: ['doi', 'citar', 'cita'],
  platform: ['plataforma', 'donde se hizo', 'donde volo', 'hardware', 'rack', 'equipo'],
  dates: ['fecha', 'cuando', 'periodo', 'ano'],
  size: ['tamano de datos', 'cuantos datos', 'volumen', 'gb', 'tb'],
  table: ['tabla', 'ensayos', 'filas', 'cuantos ensayos', 'cuantas pruebas'],
  license: ['licencia', 'uso permitido'],
};

export class Knowledge {
  readonly entities: Entity[] = [];
  readonly evidence = new Map<string, Evidence>();
  readonly version: string;

  constructor(catalog: Catalog, inventory: Inventory, tables: TableRecord[] = []) {
    this.version = `catalogo ${catalog.schemaVersion} · inventario PSI ${inventory.consulta.fecha} · ${tables.length} tabla(s) ingerida(s)`;
    const add = (e: Evidence) => this.evidence.set(e.id, e);
    const psiUrl = (id: string) => `https://psi.nasa.gov/physci/repo/data/investigations/${id}`;

    for (const run of catalog.runs) {
      const inv = catalog.investigations.find(i => i.id === run.investigationId)!;
      const runTerms = [normalize(run.id), normalize(run.id).replace(/-/g, ' ')];
      this.entities.push({id: run.id, type: 'corrida', label: `${run.id} · ${run.title}`, terms: runTerms, related: [inv.program.toUpperCase()]});
      const firstSource = catalog.sources.find(s => s.id === run.measurements[0]?.sourceId) ?? catalog.sources[0];
      const src = (id: string) => { const s = catalog.sources.find(x => x.id === id) ?? firstSource; return {title: s.title, locator: s.locator, url: s.url}; };
      for (const m of run.measurements) {
        const n = m.value === null ? NaN : Number(m.value);
        const values = Number.isFinite(n) ? [{value: n, unit: m.unit}, ...(m.normalized ? [{value: m.normalized.value, unit: m.normalized.unit}] : [])] : [];
        add({id: `MED:${run.id}:${m.key}`, entity: run.id, variable: m.key, label: m.label, kind: 'DATO PUBLICADO', source: src(m.sourceId), values,
          text: m.value === null ? `${run.id} no reporta ${m.label.toLocaleLowerCase('es')}.` : `${run.id} · ${m.label}: ${m.value} ${m.unit}${m.uncertainty ? ` (incertidumbre ${m.uncertainty})` : ''}.`});
      }
      add({id: `RES:${run.id}`, entity: run.id, variable: 'summary', label: 'Resumen publicado', kind: 'DATO PUBLICADO', source: src(run.measurements[0].sourceId), values: [], text: `${run.id} (${run.fuel}, ${run.type}, ${inv.platform}): ${run.summary}`});
      add({id: `LIM:${run.id}`, entity: run.id, variable: 'limitation', label: 'Alcance', kind: 'DATO PUBLICADO', source: src(run.measurements[0].sourceId), values: [], text: `Límite de ${run.id}: ${run.limitation}`});
    }

    for (const p of inventory.programas) {
      const terms = [normalize(p.id), normalize(p.id).replace(/-/g, ' '), normalize(p.nombre)];
      if (p.id === 'SAFFIRE') terms.push('saffire');
      const runs = catalog.runs.filter(r => normalize(r.investigationId) === normalize(p.id)).map(r => r.id);
      this.entities.push({id: p.id, type: 'programa', label: `${p.id} · ${p.nombre}`, terms, related: [...p.investigaciones, ...runs]});
    }
    for (const inv of inventory.investigaciones) {
      const title = inv.titulo;
      const source = {title: `NASA PSI ${inv.psiId} · ${title}`, locator: `Página de la investigación, consultada el ${inventory.consulta.fecha}`, url: psiUrl(inv.psiId)};
      const acronym = /\(([^()]+)\)$/.exec(title)?.[1];
      this.entities.push({id: inv.psiId, type: 'investigacion', label: `${inv.psiId} · ${title}`, related: [inv.programa],
        terms: [normalize(inv.psiId), normalize(inv.psiId).replace('-', ' '), ...(acronym ? [normalize(acronym)] : [])]});
      const meta = (variable: string, label: string, text: string, values: EvidenceValue[] = []) =>
        add({id: `META:${inv.psiId}:${variable}`, entity: inv.psiId, variable, label, text, values, kind: 'DATO PUBLICADO', source});
      if (inv.objetivoExtracto) meta('objective', 'Objetivo (extracto PSI, en inglés)', `${inv.psiId} (${inv.programa}) · objetivo publicado en PSI: «${inv.objetivoExtracto}»`);
      meta('doi', 'DOI', `${inv.psiId} se cita con el DOI ${inv.doi}${inv.licencia ? ` y tiene licencia ${inv.licencia}` : '; PSI no muestra su licencia'}.`);
      meta('license', 'Licencia', inv.licencia ? `${inv.psiId} tiene licencia ${inv.licencia}.` : `${inv.psiId}: PSI no muestra licencia en su página.`);
      meta('platform', 'Plataforma y hardware', `${inv.psiId} se realizó en ${inv.plataforma ?? 'una plataforma no indicada'}${inv.hardware.length ? ` con ${inv.hardware.join(', ')}` : ''}.`);
      meta('dates', 'Fechas', `${inv.psiId}: inicio ${inv.inicio ?? 'no indicado'}, fin ${inv.fin ?? 'no indicado'}, publicación en PSI ${inv.publicacion ?? 'no indicada'}.`);
      meta('size', 'Volumen de datos declarado', `PSI declara ${inv.tamanoDeclarado} de datos para ${inv.psiId}.`);
      meta('table', 'Tabla experimental', inv.filasTablaExperimental === null ? `${inv.psiId} no muestra una tabla experimental paginada en PSI.` : `La tabla experimental de ${inv.psiId} declara ${inv.filasTablaExperimental} filas (ensayos).`,
        inv.filasTablaExperimental === null ? [] : [{value: inv.filasTablaExperimental, unit: 'filas'}]);
    }

    for (const t of tables) {
      t.columnas.forEach((col, j) => {
        if (col.type !== 'number') return;
        const values = t.filas.map(r => r[j] as number | null);
        if (!values.some(v => v !== null)) return;
        const d = describe(values, col.unit);
        const u = col.unit ?? '';
        add({id: `CALC:${t.psiId}:${col.name}`, entity: t.psiId, variable: normalize(col.name), label: `${col.name} (estadística)`, kind: 'RESULTADO DEL MODELO',
          source: {title: `Tabla experimental ${t.archivo} (SHA-256 ${t.procedencia.sha256.slice(0, 12)}…)`, locator: `columna «${col.original}», ${d.n} valores, ${d.missing} ausentes`, url: psiUrl(t.psiId)},
          values: [{value: d.mean, unit: u}, {value: d.median, unit: u}, {value: d.min, unit: u}, {value: d.max, unit: u}, {value: d.n, unit: 'ensayos'}],
          text: `${t.psiId} · ${col.name}: n = ${d.n}, media ${round(d.mean)} ${u}, mediana ${round(d.median)} ${u}, mínimo ${round(d.min)} ${u}, máximo ${round(d.max)} ${u}${d.missing ? `, ${d.missing} ensayos sin dato` : ''}. Cálculo de PYROS (${d.version}).`});
      });
    }
  }

  entity(id: string) { return this.entities.find(e => e.id === id); }
  byEntity(id: string) { return [...this.evidence.values()].filter(e => e.entity === id); }
}

export const round = (x: number) => Number(x.toPrecision(4));
