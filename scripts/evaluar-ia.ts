// Evalúa AI Scientist v2 (pipeline del servidor) con las preguntas etiquetadas de test/fixtures/preguntas-evaluacion-v2.json.
// Uso: node --experimental-strip-types scripts/evaluar-ia.ts [modelo] [salida.json]
//   modelo: nombre en Ollama local (por defecto llama3.2:3b). Ollama solo se consulta en loopback (127.0.0.1:11434).
// Ejecuta tres configuraciones: modo evidencia (sin modelo), generador solo y generador con verificador del MISMO modelo
// (su voto no cuenta como independiente: es lo único instalable en el presupuesto local; se declara en el informe).
import { readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { parseCatalog } from '../src/data/schema.ts';
import { parseInventory } from '../src/data/psi/inventory.ts';
import { Knowledge } from '../src/server/ai/knowledge.ts';
import { OllamaProvider } from '../src/server/ai/provider.ts';
import { evaluate, labeledSchema } from '../src/server/ai/evaluate.ts';
import { PIPELINE_VERSION } from '../src/server/ai/pipeline.ts';

const OLLAMA = 'http://127.0.0.1:11434';
const model = process.argv[2] ?? 'llama3.2:3b';
if (!/^[\w.:-]{1,80}$/.test(model)) throw new Error('Nombre de modelo no válido.');
const json = async (p: string) => JSON.parse(await readFile(new URL(p, import.meta.url), 'utf8'));
const knowledge = new Knowledge(parseCatalog(await json('../src/data/catalog.v2.json')), parseInventory(await json('../data/psi/inventario.json')), []);
const questions = (await json('../test/fixtures/preguntas-evaluacion-v2.json')).questions.map((q: unknown) => labeledSchema.parse(q));

const ollama = new OllamaProvider(OLLAMA, model);
const health = await ollama.health();
if (!health.ok) throw new Error(`Ollama no está disponible: ${health.detail}`);

// Calentamiento: la primera llamada carga el modelo en memoria y no representa la latencia de servicio.
const warm0 = performance.now();
await ollama.chatJson([{role: 'user', content: 'Responde solo {"ok":true}'}], {maxTokens: 10}).catch(() => null);
const warmupMs = Math.round(performance.now() - warm0);

const runs: unknown[] = [];
const header = {
  fecha: new Date().toISOString(), node: process.version, plataforma: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model,
  memoriaGB: Math.round(totalmem() / 2 ** 30), pipeline: PIPELINE_VERSION, modelo: model, ollama: OLLAMA, calentamientoMs: warmupMs,
  metodo: 'Preguntas etiquetadas a mano antes de ejecutar. Correcta = estado esperado y, si responde, todas las evidencias esperadas citadas y todos los textos esperados presentes en la respuesta final (tras la verificación). Latencia por pregunta en la misma máquina, secuencial, temperatura 0.1.',
};
// Se escribe tras cada configuración: si una ejecución larga se interrumpe, las anteriores quedan registradas.
const write = async (complete: boolean) => {
  const out = JSON.stringify({...header, completo: complete, ejecuciones: runs}, null, 2) + '\n';
  if (process.argv[3]) await writeFile(process.argv[3], out, 'utf8');
  return out;
};
for (const [name, deps] of [
  ['evidencia (sin modelo)', {knowledge, generator: null, verifier: null}],
  [`generador ${model}`, {knowledge, generator: ollama, verifier: null}],
  [`generador ${model} + verificador ${model} (mismo modelo, no independiente)`, {knowledge, generator: ollama, verifier: ollama}],
] as const) {
  process.stderr.write(`· ${name}…\n`);
  const r = await evaluate(deps, questions);
  runs.push({configuracion: name, ...r});
  await write(false);
  process.stderr.write(`  ${r.summary.correct}/${r.summary.questions} correctas · p50 ${r.summary.latencyMs.p50} ms\n`);
}
process.stdout.write(await write(true));
