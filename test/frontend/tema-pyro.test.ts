/** RF-28 (tokens y temas) y RF-29 (Pyro). Lógica pura: sin DOM ni React. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditar, leerTokens } from '../../scripts/auditar-contraste.mjs';
import { THEMES, applyTheme, nextTheme, parseTheme, themeLabel } from '../../src/frontend/viewmodels/theme.logic.ts';
import { DEFAULT_PREFS, TIPS, markSeen, nextTip, parsePrefs, serializePrefs, speakTip, tipFor } from '../../src/frontend/viewmodels/pyro.logic.ts';

const css = (p: string) => readFile(new URL(p, import.meta.url), 'utf8');
const tokensCss = await css('../../src/frontend/tokens.css');

test('RF-28 · los tokens viven en un solo archivo y el tema oscuro conserva la identidad grafito de v1', () => {
  const {light, dark} = leerTokens(tokensCss);
  assert.ok(Object.keys(dark).length >= 30, 'hay un conjunto semántico completo');
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort(), 'cada token tiene valor claro y oscuro');
  for (const [k, v] of Object.entries({page: '#101215', panel: '#191c20', ink: '#f5f4ee', sub: '#b3b8be', a: '#ff9464', accent: '#ff834c', b: '#80cced', green: '#9bd8b5'}))
    assert.equal(dark[k], v, `--${k} oscuro = valor de v1`);
  assert.notEqual(light.page, dark.page);
});

test('RF-28 · ninguna hoja de estilos de la app declara colores fuera de tokens.css', async () => {
  for (const f of ['../../src/frontend/console.css', '../../src/sim-engine/simulation.css']) {
    const sheet = (await css(f)).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual(sheet.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|:\s*(white|black)\b/gi) ?? [], [], f);
  }
});

test('RF-28 · contraste AA en ambos temas y en las pantallas de instrumento', () => {
  const r = auditar(tokensCss);
  assert.ok(r.length >= 40, 'se auditan los pares de los dos temas');
  assert.ok(r.some(x => x.tema === 'claro') && r.some(x => x.tema === 'oscuro') && r.some(x => x.tema === 'pantalla'));
  const fallos = r.filter(x => x.ratio < x.minimo).map(x => `${x.tema} · ${x.nombre} ${x.ratio.toFixed(2)}`);
  assert.deepEqual(fallos, []);
});

test('RF-28 · preferencia de tema: sistema por defecto, datos corruptos se ignoran y el selector recorre los tres estados', () => {
  assert.deepEqual(THEMES, ['system', 'light', 'dark']);
  assert.equal(parseTheme(null), 'system');
  assert.equal(parseTheme('<script>'), 'system');
  assert.equal(parseTheme('light'), 'light');
  assert.equal(nextTheme('system'), 'light');
  assert.equal(nextTheme('light'), 'dark');
  assert.equal(nextTheme('dark'), 'system');
  assert.equal(themeLabel('system'), 'Según el sistema');
  const attrs = new Map<string, string>();
  const root = {setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k)};
  applyTheme(root, 'light'); assert.equal(attrs.get('data-theme'), 'light');
  applyTheme(root, 'system'); assert.equal(attrs.has('data-theme'), false, 'sistema = sin atributo; manda prefers-color-scheme');
});

test('RF-29 · Pyro ofrece una burbuja por contexto y no la repite una vez vista', () => {
  const ids = TIPS.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const ctx of ['research', 'explorer', 'ranking', 'simulation', 'simulation-3d', 'jury', 'scientist', 'datos', 'cuenta'] as const)
    assert.ok(tipFor(ctx), `hay ayuda para ${ctx}`);
  const first = nextTip('simulation-3d', DEFAULT_PREFS);
  assert.ok(first && /SUPUESTO/.test(first.text));
  const seen = markSeen(DEFAULT_PREFS, first.id);
  assert.equal(nextTip('simulation-3d', seen), null, 'no se repite');
  assert.ok(nextTip('research', seen), 'los demás contextos siguen disponibles');
  assert.equal(markSeen(seen, first.id).seen.length, 1, 'marcar dos veces no duplica');
  assert.equal(nextTip('research', {...DEFAULT_PREFS, hidden: true}), null, 'oculto no ofrece burbujas');
});

test('RF-29 · preferencias de Pyro: voz apagada por defecto y lectura validada del navegador', () => {
  assert.deepEqual(DEFAULT_PREFS, {hidden: false, voice: false, still: false, seen: []});
  assert.deepEqual(parsePrefs(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs('{no es json'), DEFAULT_PREFS);
  assert.deepEqual(parsePrefs(JSON.stringify({hidden: 'sí', voice: 1, seen: ['x'.repeat(500), 'tip-3d', 42]})), {...DEFAULT_PREFS, seen: ['tip-3d']}, 'tipos erróneos e ID desconocidos se descartan');
  const p = {hidden: true, voice: true, still: true, seen: ['tip-3d']};
  assert.deepEqual(parsePrefs(serializePrefs(p)), p);
});

test('RF-29 · la voz usa la síntesis del navegador solo si el usuario la activa', () => {
  const calls: string[] = [];
  class Utter { text: string; lang = ''; constructor(t: string) { this.text = t; } }
  const synth = {speak: (u: {text: string; lang: string}) => calls.push(`speak:${u.lang}:${u.text.slice(0, 8)}`), cancel: () => calls.push('cancel')};
  const tip = TIPS[0];
  assert.equal(speakTip(tip, DEFAULT_PREFS, synth, Utter), false);
  assert.deepEqual(calls, []);
  assert.equal(speakTip(tip, {...DEFAULT_PREFS, voice: true}, synth, Utter), true);
  assert.deepEqual(calls, ['cancel', `speak:es:${tip.text.slice(0, 8)}`]);
  assert.equal(speakTip(tip, {...DEFAULT_PREFS, voice: true}, undefined, Utter), false, 'sin speechSynthesis no falla');
  calls.length = 0;
  assert.equal(speakTip(tip, {...DEFAULT_PREFS, voice: true}, synth, Utter, false), false, 'una burbuja automática no habla antes de que la persona interactúe');
  assert.deepEqual(calls, []);
});
