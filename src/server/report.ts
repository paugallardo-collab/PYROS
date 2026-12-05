/** Informes descargables de AI Scientist (RF-24): Markdown y HTML autocontenido, con citas, verificación y versiones.
 * Puro y sin dependencias del navegador; el cliente lo reutiliza para generar el informe sin conexión. */
import type { AnswerResult } from './ai/pipeline.ts';

export interface ReportInput { title: string; createdAt: string; turns: {question: string; answer: AnswerResult}[] }

const DISCLAIMER = 'Modelo educativo simplificado; no predice incendios reales. PYROS no es un producto oficial de NASA ni está certificado por NASA. Las respuestas se verifican automáticamente con reglas deterministas; esto no equivale a una validación independiente por expertos.';

export function buildReport(input: ReportInput): {markdown: string; html: string} {
  const md: string[] = [`# ${input.title}`, '', `Generado: ${input.createdAt}`, '', `> ${DISCLAIMER}`, ''];
  input.turns.forEach((t, i) => {
    const a = t.answer;
    md.push(`## ${i + 1}. ${t.question}`, '', `**Estado:** ${a.status === 'respuesta' ? 'respuesta verificada' : 'abstención'} · **Modo:** ${a.mode} · **Confianza: ${a.verification.confidence}** (puntuación ${a.verification.score})`, '', a.text, '');
    if (a.claims.length) {
      md.push('### Afirmaciones', '');
      for (const c of a.claims) md.push(`- [${c.kind}] ${c.text} — evidencias: ${c.evidenceIds.join(', ')}`);
      md.push('');
    }
    const cited = new Set(a.claims.flatMap(c => c.evidenceIds));
    const sources = a.evidence.filter(e => cited.has(e.id));
    if (sources.length) {
      md.push('### Fuentes', '');
      for (const e of sources) md.push(`- ${e.id}: ${e.source.title} · ${e.source.locator} — ${e.source.url}`);
      md.push('');
    }
    md.push('### Verificación', '');
    for (const c of a.verification.checks) md.push(`- ${c.ok ? '✔' : '✖'} ${c.name}: ${c.detail}`);
    if (a.verification.verifier) md.push(`- Verificador separado (${a.verification.verifier.model}, ${a.verification.verifier.independent ? 'independiente' : 'mismo modelo: no cuenta'}): ${a.verification.verifier.supported}/${a.verification.verifier.checked} afirmaciones respaldadas.`);
    if (a.missing.length) md.push('', '**Datos que faltan:**', ...a.missing.map(m => `- ${m}`));
    md.push('', `<sub>Versiones: ${Object.entries(a.versions).map(([k, v]) => `${k}=${v ?? 'ninguno'}`).join(' · ')}</sub>`, '');
  });
  md.push('## Límites', '', '- La similitud de condiciones no es una medida de riesgo.', '- No se extrapola a gravedad parcial (Luna, Marte).', '- Los valores conservan la unidad original de la fuente.', '');
  const markdown = md.join('\n');
  return {markdown, html: toHtml(input.title, markdown)};
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Conversión mínima y segura de nuestro propio Markdown: todo el texto se escapa antes de dar formato. */
function toHtml(title: string, markdown: string): string {
  const body = markdown.split('\n').map(line => {
    const e = escape(line).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/&lt;sub&gt;(.*)&lt;\/sub&gt;/, '<small>$1</small>');
    if (line.startsWith('### ')) return `<h3>${e.slice(4)}</h3>`;
    if (line.startsWith('## ')) return `<h2>${e.slice(3)}</h2>`;
    if (line.startsWith('# ')) return `<h1>${e.slice(2)}</h1>`;
    if (line.startsWith('> ')) return `<blockquote>${e.slice(5)}</blockquote>`;
    if (line.startsWith('- ')) return `<li>${e.slice(2)}</li>`;
    return line.trim() ? `<p>${e}</p>` : '';
  }).join('\n');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escape(title)}</title><style>body{font:16px/1.55 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#1d2430}blockquote{border-left:4px solid #e0662c;margin:1rem 0;padding:.5rem 1rem;background:#fbf3ee}li{margin:.25rem 0}small{color:#4b5563}</style></head><body>\n${body}\n</body></html>`;
}
