/** Punto de entrada: `npm run server`. */
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import pg from 'pg';
import { loadConfig } from './config.ts';
import { createApp } from './app.ts';
import { MemoryStore } from './store/memory.ts';
import { PostgresStore } from './store/postgres.ts';
import { Knowledge } from './ai/knowledge.ts';
import { createProvider } from './ai/provider.ts';
import { googleJwks } from './auth.ts';
import { parseCatalog, parseScenarioSet } from '../data/schema.ts';
import { manifestSchema, parseInventory } from '../data/psi/inventory.ts';
import type { TableRecord } from '../data/psi/ingest.ts';

const root = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p: string) => JSON.parse(await readFile(root(p), 'utf8'));
const log = (entry: Record<string, unknown>) => process.stdout.write(JSON.stringify({t: new Date().toISOString(), ...entry}) + '\n');

const config = loadConfig(process.env);
const catalog = parseCatalog(await json('src/data/catalog.v2.json'));
const scenarios = parseScenarioSet(await json('src/data/scenarios.json'));
const inventory = parseInventory(await json('data/psi/inventario.json'));
const manifest = manifestSchema.parse(await json('data/psi/manifest.json'));
const tables: TableRecord[] = [];
for (const f of (await readdir(root('data/psi/tablas')).catch(() => [] as string[])).filter(f => /^PSI-\d+\.json$/.test(f)))
  tables.push(...(JSON.parse(await readFile(join(root('data/psi/tablas'), f), 'utf8')) as {tablas: TableRecord[]}).tablas);

const store = config.databaseUrl ? new PostgresStore(new pg.Pool({connectionString: config.databaseUrl, max: 5})) : new MemoryStore();
await store.init();
const {handler} = createApp({
  config, store, catalog, scenarios, inventory, manifest, tables, log,
  knowledge: new Knowledge(catalog, inventory, tables),
  generator: createProvider(config.llm), verifier: createProvider(config.verifier),
  jwks: config.googleClientId ? googleJwks() : null,
});
const server = createServer((req, res) => { void handler(req, res); });
server.listen(config.port, config.host, () => log({nivel: 'info', mensaje: `PYROS ${config.origin} · almacén ${store.kind} · IA ${config.llm.kind}`}));
