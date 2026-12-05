/** Inventario de los 12 programas del reto y sus investigaciones PSI (RF-17).
 * La cobertura se calcula a partir del manifiesto de ingesta. Un programa solo es «integrado»
 * si todos sus activos inventariados lo están; nunca por figurar en el catálogo. */
import { z } from 'zod';

const psiId = z.string().regex(/^PSI-\d+$/);
const isoDate = z.iso.date().nullable();
export const PROGRAM_IDS = ['ACME', 'BASS', 'BASS-II', 'FLEX', 'FLEX-2', 'CFI', 'SPICE', 'SLICE', 'SAME', 'SAME-R', 'SAFFIRE', 'DAFT'] as const;
export type ProgramId = typeof PROGRAM_IDS[number];

export const investigationSchema = z.object({
  psiId,
  programa: z.enum(PROGRAM_IDS),
  titulo: z.string().min(1),
  version: z.number().int().min(1),
  doi: z.string().regex(/^10\.\d{4,}\/\S+$/),
  licencia: z.string().min(1).nullable(),
  plataforma: z.string().min(1).nullable(),
  hardware: z.array(z.string().min(1)),
  subarea: z.string().min(1).nullable(),
  inicio: isoDate,
  fin: isoDate,
  publicacion: isoDate,
  tamanoDeclarado: z.string().regex(/^[\d.]+ (B|KB|MB|GB|TB)$/),
  filasTablaExperimental: z.number().int().min(0).nullable(),
  ejesSeguridadPyros: z.array(z.enum(['prevencion', 'deteccion', 'supresion'])),
  /** Fragmento del apartado Objectives de PSI, en inglés y a veces abreviado (ver consulta.notas). */
  objetivoExtracto: z.string().min(1).optional(),
  archivoTabla: z.string().min(1).optional(),
  bytesTabla: z.number().int().positive().optional(),
});
export type Investigation = z.infer<typeof investigationSchema>;

export const inventorySchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  consulta: z.object({fecha: z.iso.date(), metodo: z.string().min(1), unidadesTamano: z.string().min(1), notas: z.array(z.string())}),
  programas: z.array(z.object({id: z.enum(PROGRAM_IDS), nombre: z.string().min(1), investigaciones: z.array(psiId).min(1)})).length(PROGRAM_IDS.length),
  investigaciones: z.array(investigationSchema).min(1),
}).superRefine((inv, ctx) => {
  const ids = new Set(inv.investigaciones.map(i => i.psiId));
  if (ids.size !== inv.investigaciones.length) ctx.addIssue({code: 'custom', message: 'psiId duplicado'});
  const seen = new Set<string>();
  for (const p of inv.programas) for (const id of p.investigaciones) {
    if (!ids.has(id)) ctx.addIssue({code: 'custom', message: `Investigación inexistente ${id} en ${p.id}`});
    seen.add(id);
    const i = inv.investigaciones.find(x => x.psiId === id);
    if (i && i.programa !== p.id) ctx.addIssue({code: 'custom', message: `${id} declara el programa ${i.programa}, no ${p.id}`});
  }
  for (const id of ids) if (!seen.has(id)) ctx.addIssue({code: 'custom', message: `Investigación sin programa: ${id}`});
});
export type Inventory = z.infer<typeof inventorySchema>;

export function parseInventory(data: unknown): Inventory {
  const r = inventorySchema.safeParse(data);
  if (!r.success) throw new Error('Inventario PSI inválido:\n' + r.error.issues.map(i => `- ${i.path.join('.')}: ${i.message}`).join('\n'));
  return r.data;
}

const UNITS: Record<string, number> = {B: 0, KB: 1, MB: 2, GB: 3, TB: 4};
/** «1.98 TB» → bytes. PSI usa base binaria (ver inventario.consulta.unidadesTamano). */
export function parseDeclaredSize(text: string): number {
  const m = /^([\d.]+) (B|KB|MB|GB|TB)$/.exec(text.trim());
  if (!m || !Number.isFinite(Number(m[1]))) throw new Error(`Tamaño no reconocido: ${text}`);
  return Math.round(Number(m[1]) * 1024 ** UNITS[m[2]]);
}

export const ASSET_KINDS = ['tabla-experimental', 'datos-crudos', 'documento', 'metadatos', 'otro'] as const;
export const manifestEntrySchema = z.object({
  psiId,
  asset: z.enum(ASSET_KINDS),
  path: z.string().min(1),
  bytes: z.number().int().min(0),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  format: z.string().min(1),
  license: z.string().nullable(),
  ingestedAt: z.iso.date(),
  parse: z.object({ok: z.boolean(), rows: z.number().int(), columns: z.number().int(), issues: z.array(z.string())}).nullable(),
});
export const manifestSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  processor: z.object({name: z.string(), version: z.string()}),
  files: z.array(manifestEntrySchema),
});
export type ManifestEntry = z.infer<typeof manifestEntrySchema>;
export type Manifest = z.infer<typeof manifestSchema>;

export type AssetStatus = 'integrado' | 'pendiente' | 'inaccesible' | 'requiere-registro';
export interface AssetCoverage { tipo: 'tabla-experimental' | 'datos-completos'; estado: AssetStatus; motivo: string; archivos: number }
export interface ProgramCoverage {
  programa: ProgramId; nombre: string;
  estado: 'integrado' | 'parcial' | 'pendiente';
  integrados: number; total: number;
  investigaciones: {psiId: string; titulo: string; doi: string; licencia: string | null; tamanoDeclarado: string; activos: AssetCoverage[]}[];
}

/** Cobertura verificable por programa a partir del manifiesto real de ingesta. */
export function coverage(inventory: Inventory, manifest: Manifest): ProgramCoverage[] {
  return inventory.programas.map(p => {
    const investigaciones = p.investigaciones.map(id => {
      const inv = inventory.investigaciones.find(i => i.psiId === id)!;
      const files = manifest.files.filter(f => f.psiId === id);
      const activos: AssetCoverage[] = [];
      if (inv.filasTablaExperimental !== null) {
        const tables = files.filter(f => f.asset === 'tabla-experimental' && f.parse?.ok);
        activos.push(tables.length
          ? {tipo: 'tabla-experimental', estado: 'integrado', motivo: `Tabla ingerida (${tables[0].parse!.rows} de ${inv.filasTablaExperimental} filas declaradas).`, archivos: tables.length}
          : {tipo: 'tabla-experimental', estado: 'pendiente', motivo: `Descarga pública disponible en PSI; falta ingerirla (${inv.filasTablaExperimental} filas declaradas).`, archivos: 0});
      }
      const raw = files.filter(f => f.asset !== 'tabla-experimental');
      const rawBytes = raw.reduce((s, f) => s + f.bytes, 0);
      const declared = parseDeclaredSize(inv.tamanoDeclarado);
      activos.push(rawBytes >= declared
        ? {tipo: 'datos-completos', estado: 'integrado', motivo: 'Todos los bytes declarados están ingeridos.', archivos: raw.length}
        : {tipo: 'datos-completos', estado: 'pendiente', motivo: `Ingeridos ${formatBytes(rawBytes)} de ${inv.tamanoDeclarado} declarados; el volumen completo excede el almacenamiento del proyecto.`, archivos: raw.length});
      return {psiId: id, titulo: inv.titulo, doi: inv.doi, licencia: inv.licencia, tamanoDeclarado: inv.tamanoDeclarado, activos};
    });
    const all = investigaciones.flatMap(i => i.activos);
    const integrados = all.filter(a => a.estado === 'integrado').length;
    const estado = integrados === all.length ? 'integrado' : integrados > 0 ? 'parcial' : 'pendiente';
    return {programa: p.id, nombre: p.nombre, estado, integrados, total: all.length, investigaciones};
  });
}

export function formatBytes(n: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${i ? v.toFixed(2) : v} ${units[i]}`;
}
