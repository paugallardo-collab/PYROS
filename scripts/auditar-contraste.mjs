// Auditoría de contraste WCAG 2.x de PYROS (RF-28). Lee los tokens de src/frontend/tokens.css y comprueba cada par
// texto/fondo en el tema claro, en el oscuro y en las pantallas de instrumento (siempre oscuras).
// Uso: node scripts/auditar-contraste.mjs  (sale con código 1 si algún par baja de su mínimo)
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const hex = h => h.replace('#', '').match(/../g).slice(0, 3).map(x => parseInt(x, 16) / 255);
const lum = h => { const [r, g, b] = hex(h).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (fg, bg) => { const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };

/** Devuelve {light, dark}: `--x: light-dark(claro, oscuro)` aporta un valor a cada tema; `--x: valor` fijo, a ambos. */
export function leerTokens(css) {
  const light = {}, dark = {};
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const [, name, raw] = m;
    const v = raw.trim();
    const ld = v.match(/^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/i);
    light[name] = ld ? ld[1].toLowerCase() : v.toLowerCase();
    dark[name] = ld ? ld[2].toLowerCase() : v.toLowerCase();
  }
  return {light, dark};
}

// [nombre, token de texto o marca, token de fondo, mínimo]. 4,5:1 para texto normal; 3:1 para marcas y foco.
const TEMA = [
  ['Texto principal sobre página', 'ink', 'page', 4.5],
  ['Texto principal sobre panel', 'ink', 'panel', 4.5],
  ['Texto principal sobre barra', 'ink', 'bar', 4.5],
  ['Texto principal sobre botón discreto', 'ink', 'raised', 4.5],
  ['Texto principal sobre botón pulsado', 'ink', 'hover', 4.5],
  ['Prosa (ink-2) sobre panel', 'ink-2', 'panel', 4.5],
  ['Prosa (ink-2) sobre página', 'ink-2', 'page', 4.5],
  ['Secundario sobre página', 'sub', 'page', 4.5],
  ['Secundario sobre panel', 'sub', 'panel', 4.5],
  ['Secundario sobre fila', 'sub', 'panel-alt', 4.5],
  ['Secundario sobre cabecera de tabla', 'sub', 'thead', 4.5],
  ['Secundario sobre barra', 'sub', 'bar', 4.5],
  ['Secundario sobre campo', 'sub', 'sunken', 4.5],
  ['Atenuado sobre página', 'muted', 'page', 4.5],
  ['Atenuado sobre panel', 'muted', 'panel', 4.5],
  ['Énfasis cálido del titular sobre panel', 'ink-warm', 'panel', 4.5],
  ['Canal A sobre panel', 'a', 'panel', 4.5],
  ['Canal A sobre campo', 'a', 'sunken', 4.5],
  ['Canal B sobre panel', 'b', 'panel', 4.5],
  ['Canal B sobre campo', 'b', 'sunken', 4.5],
  ['Enlace de evidencia sobre panel', 'link', 'panel', 4.5],
  ['Etiqueta DATO PUBLICADO sobre panel', 'green', 'panel', 4.5],
  ['Etiqueta RESULTADO DEL MODELO sobre panel', 'accent-ink', 'panel', 4.5],
  ['Etiqueta RANKING sobre panel', 'b', 'panel', 4.5],
  ['Etiqueta INTERPRETACIÓN DE IA sobre panel', 'violet', 'panel', 4.5],
  ['Etiqueta SUPUESTO sobre panel', 'warn', 'panel', 4.5],
  ['Aviso de comparabilidad sobre página', 'warn', 'page', 4.5],
  ['Botón contorno: texto sobre su fondo', 'accent-ink', 'accent-soft', 4.5],
  ['Opción elegida: texto sobre su fondo', 'accent-ink', 'accent-soft-hover', 4.5],
  ['Botón primario: texto sobre acento', 'on-accent', 'accent', 4.5],
  ['Botón primario: texto sobre acento al pasar', 'on-accent', 'accent-hover', 4.5],
  ['Peligro: texto sobre panel', 'danger-ink', 'panel', 4.5],
  ['Peligro: texto sobre su botón', 'on-danger', 'danger-bg', 4.5],
  ['Foco (marca) sobre página', 'focus', 'page', 3],
  ['Foco (marca) sobre panel', 'focus', 'panel', 3],
  ['Barra de ranking (marca) sobre su pista', 'a', 'line-soft', 3],
  ['Borde de campo (marca) sobre campo', 'line-strong', 'sunken', 3],
];
// Pantallas de instrumento: cámaras, escena 3D y fotografía NASA. Son oscuras en ambos temas.
const PANTALLA = [
  ['Rótulo de sensor sobre cámara', 'screen-sub', 'screen', 4.5],
  ['Crédito de la foto sobre pantalla', 'screen-ink', 'screen', 4.5],
  ['Canal A sobre cámara', 'a', 'screen', 4.5],
  ['Canal B sobre cámara', 'b', 'screen', 4.5],
  ['Escala (marca) sobre cámara', 'screen-grid', 'screen', 3],
  ['Vector de gravedad (marca) sobre escena 3D', 'gravity', 'screen-3d', 3],
  ['Vector de flujo (marca) sobre escena 3D', 'flow', 'screen-3d', 3],
  ['HUD: texto sobre panel', 'screen-ink', 'screen', 4.5],
  ['HUD: rótulo y unidades sobre panel', 'screen-sub', 'screen-fade', 4.5],
  ['HUD: acento y foco sobre panel', 'logo', 'screen', 4.5],
  ['HUD: lectura de flujo sobre panel', 'flow', 'screen', 4.5],
  ['HUD: lectura de gravedad sobre panel', 'gravity', 'screen', 4.5],
];

export function auditar(css) {
  const {light, dark} = leerTokens(css);
  const fila = (tema, t) => ([nombre, fg, bg, minimo]) => {
    if (!t[fg] || !t[bg]) throw new Error(`Token ausente en ${tema}: --${t[fg] ? bg : fg}`);
    return {tema, nombre, fg: t[fg], bg: t[bg], ratio: ratio(t[fg], t[bg]), minimo};
  };
  return [...TEMA.map(fila('claro', light)), ...TEMA.map(fila('oscuro', dark)), ...PANTALLA.map(fila('pantalla', dark))];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const r = auditar(readFileSync(new URL('../src/frontend/tokens.css', import.meta.url), 'utf8'));
  for (const x of r) console.log(`${x.ratio >= x.minimo ? 'AA ' : 'NO '} ${x.ratio.toFixed(2).padStart(5)}:1 (mín. ${x.minimo})  ${x.tema.padEnd(8)} ${x.nombre} (${x.fg} / ${x.bg})`);
  const fallos = r.filter(x => x.ratio < x.minimo).length;
  console.log(`${r.length} pares · ${fallos} por debajo de su mínimo`);
  process.exitCode = fallos ? 1 : 0;
}
