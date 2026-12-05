/** Ingesta reproducible de los archivos PSI descargados por el equipo (RF-18).
 * Uso: coloca los archivos en data/psi/raw/<PSI-ID>/... (carpeta ignorada por Git) y ejecuta `npm run psi:ingest`.
 * Escribe data/psi/manifest.json (todos los archivos) y data/psi/tablas/<PSI-ID>.json (tablas experimentales). */
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ingestFile, PROCESSOR, type TableRecord } from '../../src/data/psi/ingest.ts';
import { coverage, parseInventory, type Manifest, type ManifestEntry } from '../../src/data/psi/inventory.ts';

const root = fileURLToPath(new URL('../../data/psi/', import.meta.url));
const rawDir = join(root, 'raw');
const inventory = parseInventory(JSON.parse(await readFile(join(root, 'inventario.json'), 'utf8')));
const today = new Date().toISOString().slice(0, 10);

async function walk(dir: string): Promise<string[]> {
  let entries;
  try { entries = await readdir(dir, {withFileTypes: true}); } catch { return []; }
  const out: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else out.push(p);
  }
  return out.sort();
}

const files = await walk(rawDir);
const entries: ManifestEntry[] = [];
const tables = new Map<string, TableRecord[]>();
for (const file of files) {
  const rel = relative(rawDir, file).split(sep).join('/');
  const psiId = rel.split('/')[0];
  const inv = inventory.investigaciones.find(i => i.psiId === psiId);
  if (!inv) { console.warn(`Ignorado (carpeta sin investigación del inventario): ${rel}`); continue; }
  if ((await stat(file)).size > 512 * 1024 * 1024) { console.warn(`Ignorado por tamaño (> 512 MB): ${rel}`); continue; }
  const {entry, table} = ingestFile({psiId, path: rel, bytes: await readFile(file), license: inv.licencia, expectedRows: inv.filasTablaExperimental, now: today});
  entries.push(entry);
  if (table) tables.set(psiId, [...(tables.get(psiId) ?? []), table]);
  console.log(`${entry.asset.padEnd(18)} ${entry.format.padEnd(6)} ${String(entry.bytes).padStart(10)} B  ${entry.sha256.slice(0, 12)}…  ${rel}${entry.parse?.issues.length ? '  ⚠ ' + entry.parse.issues.join(' | ') : ''}`);
}
const manifest: Manifest = {schemaVersion: '1.0.0', processor: PROCESSOR, files: entries};
await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
await mkdir(join(root, 'tablas'), {recursive: true});
for (const [psiId, list] of tables) await writeFile(join(root, 'tablas', `${psiId}.json`), JSON.stringify({schemaVersion: '1.0.0', tablas: list}) + '\n');
const cov = coverage(inventory, manifest);
console.log(`\n${entries.length} archivo(s) en el manifiesto · ${tables.size} investigación(es) con tabla integrada`);
for (const p of cov) console.log(`${p.programa.padEnd(8)} ${p.estado.padEnd(9)} ${p.integrados}/${p.total} activos`);
