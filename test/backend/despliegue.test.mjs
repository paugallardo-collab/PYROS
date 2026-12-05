/** RNF-11 · Despliegue reproducible y de mínimo privilegio. Lectura estática de Dockerfile, docker-compose.yml, el
 * archivo de ejemplo de variables y la guía de despliegue: no construye imágenes ni necesita Docker. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const dockerfile = read('Dockerfile');
const compose = read('docker-compose.yml');
const example = read('.env.example');
const guide = read('docs/despliegue.md');

/** Bloque de un servicio de compose: desde `  nombre:` hasta el siguiente servicio o sección de primer nivel. */
const service = name => compose.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  \\S|^\\S)`, 'm'))?.[1] ?? '';

test('RNF-11 · cada imagen lleva versión exacta y el Dockerfile usa la misma base de Node en sus dos etapas', () => {
  const images = [...compose.matchAll(/^\s+image:\s*(\S+)/gm), ...dockerfile.matchAll(/^FROM\s+(\S+)/gm)].map(m => m[1]);
  assert.ok(images.length >= 4);
  // PostgreSQL publica versiones mayor.menor (17.12); Node y Ollama, mayor.menor.parche.
  for (const image of images) assert.match(image, /:\d+\.\d+/, `${image} debe fijar una versión exacta`);
  assert.ok(images.every(i => !/:latest\b/.test(i)));
  const bases = [...dockerfile.matchAll(/^FROM\s+(\S+)/gm)].map(m => m[1]);
  assert.equal(new Set(bases).size, 1, 'compilación y ejecución usan la misma imagen base');
  const major = Number(JSON.parse(read('package.json')).engines.node.match(/\d+/)[0]);
  assert.match(bases[0], new RegExp(`^node:${major}\\.`), 'la base sigue la línea de Node que declara package.json');
});

test('RNF-11 · la instalación sale del lockfile, la ejecución no lleva dependencias de desarrollo y corre sin privilegios', () => {
  assert.match(dockerfile, /COPY package\.json package-lock\.json/);
  assert.doesNotMatch(dockerfile, /npm install\b/);
  assert.match(dockerfile, /npm ci --omit=dev/);
  const runtime = dockerfile.slice(dockerfile.lastIndexOf('FROM '));
  assert.match(runtime, /^USER node$/m);
  assert.match(runtime, /^HEALTHCHECK /m);
  assert.match(runtime, /COPY src \.\/src/, 'el servidor importa src/science y src/frontend además de src/server');
});

test('RNF-11 · solo la API publica un puerto, en loopback, con contenedor de solo lectura y sin capacidades', () => {
  const api = service('api');
  assert.deepEqual([...compose.matchAll(/^\s+ports:/gm)].length, 1);
  assert.match(api, /- "127\.0\.0\.1:8787:8787"/);
  assert.match(api, /read_only: true/);
  assert.match(api, /cap_drop: \[ALL\]/);
  assert.match(api, /no-new-privileges:true/);
  assert.equal(service('postgres').includes('ports:'), false);
  assert.equal(service('ollama').includes('ports:'), false);
});

test('RNF-11 · los secretos obligatorios detienen compose y cada variable de compose figura en el archivo de ejemplo', () => {
  for (const name of ['POSTGRES_PASSWORD', 'PUBLIC_ORIGIN', 'QUOTA_SALT']) assert.match(compose, new RegExp(`\\$\\{${name}:\\?`), `${name} es obligatoria`);
  const used = new Set([...compose.matchAll(/\$\{([A-Z_]+)/g)].map(m => m[1]));
  const listed = new Map([...example.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(m => [m[1], m[2]]));
  for (const name of used) assert.ok(listed.has(name), `${name} falta en el archivo de ejemplo`);
  for (const name of ['POSTGRES_PASSWORD', 'QUOTA_SALT', 'GOOGLE_CLIENT_ID', 'ADMIN_EMAILS', 'LLM_API_KEY']) assert.equal(listed.get(name), '', `${name} no trae valor en el ejemplo`);
  // Copiar el ejemplo tal cual no debe pisar en silencio los valores por defecto de compose.
  for (const [, name, fallback] of compose.matchAll(/\$\{([A-Z_]+):-([^}]*)\}/g)) {
    const value = listed.get(name);
    assert.ok(value === '' || value === fallback, `${name}=${value} en el ejemplo anula el valor de compose (${fallback || 'vacío'})`);
  }
});

test('RNF-11 · la guía recomienda secretos sin caracteres reservados de URL, porque la contraseña va dentro de DATABASE_URL', () => {
  assert.match(compose, /DATABASE_URL: postgres:\/\/pyros:\$\{POSTGRES_PASSWORD\}@/);
  assert.match(guide, /openssl rand -hex/);
  assert.doesNotMatch(guide, /openssl rand -base64/);
});
