/** RNF-12 · Responsive y sensación nativa de 320 a 2560 px. Se ejecuta una vez (proyecto escritorio): cada caso crea su
 * propio contexto con el ancho y el tipo de puntero que prueba. */
import { test, expect, type Browser, type Page } from '@playwright/test';

const TIPS = ['tip-comparador', 'tip-explorador', 'tip-escenarios', 'tip-camaras', 'tip-3d', 'tip-jurado', 'tip-ia', 'tip-datos', 'tip-cuenta'];
const MODULES = ['Comparador', 'Explorador', 'Escenarios', 'Simulación', 'AI Scientist', 'Datos PSI', 'Cuenta'] as const;

async function open(browser: Browser, width: number, touch: boolean): Promise<Page> {
  const ctx = await browser.newContext({viewport: {width, height: 900}, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', baseURL: 'http://127.0.0.1:4173'});
  // Pyro ya mostró sus burbujas: la prueba mide la interfaz, no la ayuda contextual.
  await ctx.addInitScript(seen => localStorage.setItem('pyros-pyro', JSON.stringify({hidden: false, voice: false, still: true, seen})), TIPS);
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Módulos'}).waitFor();
  return page;
}
/** Cambia de módulo y espera a que termine de cargar (Datos PSI y el laboratorio 3D llegan en fragmentos diferidos). */
async function go(page: Page, name: string) {
  await page.getByRole('navigation', {name: 'Módulos'}).getByRole('button', {name, exact: true}).click();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('status').filter({hasText: /^Cargando/})).toHaveCount(0);
}

/** Ancho que la página desborda, controles de cabecera que se solapan y botones de módulo ocultos tras el borde de la navegación. */
const layout = (page: Page) => page.evaluate(() => {
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  const head = [...document.querySelectorAll('.app-bar .logo-btn, .app-bar .notebook-btn, .app-bar nav')].map(e => ({n: e.className, r: e.getBoundingClientRect()}));
  const overlaps: string[] = [];
  for (let i = 0; i < head.length; i++) for (let j = i + 1; j < head.length; j++) {
    const a = head[i].r, b = head[j].r;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(`${head[i].n} × ${head[j].n}`);
  }
  const nav = document.querySelector('.app-bar nav')!.getBoundingClientRect();
  const hidden = [...document.querySelectorAll('.app-bar nav button')].filter(b => { const r = b.getBoundingClientRect(); return r.left < nav.left - 1 || r.right > nav.right + 1; }).map(b => b.textContent);
  return {overflow, overlaps, hidden};
});

/** Controles fuera de texto corrido con menos de 44 × 44 px (las casillas cuentan por su etiqueta). */
const smallTargets = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  // Los enlaces de una tabla (PSI, DOI, «fuente ↗») no están en texto corrido: cuentan como controles.
  for (const el of document.querySelectorAll<HTMLElement>('button, select, input, summary, a.btn, table a[href], [role=button]')) {
    if (el.closest('.sr, .skip') || (el as HTMLInputElement).type === 'hidden') continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const target = el.matches('input[type=checkbox], input[type=radio]') ? el.closest('label') ?? el : el;
    const r = target.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.height < 43.5 || r.width < 43.5) out.push(`${el.tagName} «${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}» ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  const zoom = [...document.querySelectorAll<HTMLElement>('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea')]
    .filter(e => e.getClientRects().length && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.getAttribute('aria-label') ?? e.id ?? e.tagName);
  return {small: [...new Set(out)], zoom};
});

test('RNF-12 · sin desplazamiento horizontal, cabecera sin solapes y controles táctiles de 44 px de 320 a 2560 px', async ({browser}, info) => {
  test.skip(info.project.name !== 'escritorio', 'el caso crea sus propios contextos de cada ancho');
  test.setTimeout(300_000);
  for (const width of [320, 390, 768, 1024, 1280, 1440, 2560]) {
    const page = await open(browser, width, width < 1024);
    for (const m of MODULES) {
      await go(page, m);
      const l = await layout(page);
      expect.soft(l.overflow, `${width} px · ${m}: desplazamiento horizontal`).toBeLessThanOrEqual(0);
      expect.soft(l.overlaps, `${width} px · ${m}: cabecera`).toEqual([]);
      if (width >= 1280) expect.soft(l.hidden, `${width} px: módulos fuera de la navegación`).toEqual([]);
    }
    // En pantallas menores la navegación se desplaza y deja a la vista el módulo activo.
    await go(page, 'Cuenta');
    const active = await page.locator('.app-bar nav button[aria-current]').boundingBox();
    const nav = await page.locator('.app-bar nav').boundingBox();
    expect.soft(active && nav && active.x >= nav.x - 1 && active.x + active.width <= nav.x + nav.width + 1, `${width} px: módulo activo visible`).toBe(true);
    await page.context().close();
  }
  // Teléfono táctil: tamaño de los controles y campos de 16 px en cada módulo, en las cámaras 2D y en el laboratorio 3D.
  const phone = await open(browser, 390, true);
  const report: string[] = [];
  for (const m of MODULES) {
    await go(phone, m);
    const t = await smallTargets(phone);
    report.push(...t.small.map(s => `${m}: ${s}`), ...t.zoom.map(z => `${m}: campo de menos de 16 px «${z}»`));
  }
  await go(phone, 'Simulación');
  await phone.getByRole('button', {name: 'Laboratorio 3D'}).click();
  await expect(phone.locator('.lab3d .modes')).toBeVisible({timeout: 20_000});
  const t3 = await smallTargets(phone);
  report.push(...t3.small.map(s => `Laboratorio 3D: ${s}`), ...t3.zoom.map(z => `Laboratorio 3D: campo de menos de 16 px «${z}»`));
  expect(report).toEqual([]);
  await phone.context().close();
});
