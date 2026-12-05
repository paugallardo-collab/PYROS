import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { coverage, parseDeclaredSize, parseInventory, type Manifest } from '../../src/data/psi/inventory.ts';
import { detectFormat, ingestFile, parseTable, splitHeader, PROCESSOR } from '../../src/data/psi/ingest.ts';

const inventory = parseInventory(JSON.parse(await readFile(new URL('../../data/psi/inventario.json', import.meta.url), 'utf8')));
const fixture = await readFile(new URL('../fixtures/psi/PSI-69_tabla_5filas.csv', import.meta.url));
const emptyManifest: Manifest = {schemaVersion: '1.0.0', processor: PROCESSOR, files: []};

test('RF-17 · el inventario cubre los 12 programas del reto y cada investigación pertenece a su programa', () => {
  assert.deepEqual(inventory.programas.map(p => p.id).sort(),
    ['ACME', 'BASS', 'BASS-II', 'CFI', 'DAFT', 'FLEX', 'FLEX-2', 'SAFFIRE', 'SAME', 'SAME-R', 'SLICE', 'SPICE']);
  for (const p of inventory.programas) for (const id of p.investigaciones) {
    const inv = inventory.investigaciones.find(i => i.psiId === id);
    assert.ok(inv, `${p.id} → ${id}`);
    assert.equal(inv.programa, p.id);
  }
  assert.equal(inventory.investigaciones.length, 19);
});

test('RF-17 · el esquema rechaza una investigación huérfana o un programa sin investigaciones', () => {
  const raw = JSON.parse(JSON.stringify(inventory));
  raw.programas[0].investigaciones.push('PSI-9999');
  assert.throws(() => parseInventory(raw), /PSI-9999/);
  const empty = JSON.parse(JSON.stringify(inventory));
  empty.programas[1].investigaciones = [];
  assert.throws(() => parseInventory(empty));
});

test('RF-17 · los tamaños declarados se convierten en base binaria, como los muestra PSI', () => {
  assert.equal(Math.round(parseDeclaredSize('24.2 KB') / 10), Math.round(24780 / 10));
  assert.equal(parseDeclaredSize('1.98 TB'), Math.round(1.98 * 1024 ** 4));
  assert.throws(() => parseDeclaredSize('mucho'));
});

test('RF-17 · sin archivos ingeridos ningún programa figura como integrado', () => {
  const c = coverage(inventory, emptyManifest);
  assert.equal(c.length, 12);
  for (const p of c) {
    assert.notEqual(p.estado, 'integrado', p.programa);
    assert.equal(p.integrados, 0);
  }
  const flex = c.find(p => p.programa === 'FLEX')!;
  assert.equal(flex.estado, 'pendiente');
  assert.equal(flex.total, 2, 'tabla experimental + datos completos');
});

test('RF-17 · integrar solo la tabla de FLEX deja el programa como parcial, no como completo', () => {
  const manifest: Manifest = {...emptyManifest, files: [{
    psiId: 'PSI-69', asset: 'tabla-experimental', path: 'PSI-69/x.csv', bytes: 10, sha256: 'a'.repeat(64),
    format: 'csv', license: 'CC0-1.0', ingestedAt: '2026-12-02', parse: {ok: true, rows: 275, columns: 15, issues: []},
  }]};
  const flex = coverage(inventory, manifest).find(p => p.programa === 'FLEX')!;
  assert.equal(flex.estado, 'parcial');
  assert.equal(flex.integrados, 1);
  const datos = flex.investigaciones[0].activos.find(a => a.tipo === 'datos-completos')!;
  assert.equal(datos.estado, 'pendiente');
  assert.match(datos.motivo, /GB/);
});

test('RF-18 · la cabecera conserva nombre y unidad original en sus tres formas', () => {
  assert.deepEqual(splitHeader('Ambient pressure; mmHg'), {name: 'Ambient pressure', unit: 'mmHg', original: 'Ambient pressure; mmHg'});
  assert.deepEqual(splitHeader('Burn time (s)'), {name: 'Burn time', unit: 's', original: 'Burn time (s)'});
  assert.deepEqual(splitHeader('Flow [cm/s]'), {name: 'Flow', unit: 'cm/s', original: 'Flow [cm/s]'});
  assert.deepEqual(splitHeader('Fuel'), {name: 'Fuel', unit: null, original: 'Fuel'});
});

test('RF-18 · la tabla de FLEX se analiza con unidades, tipos y la celda vacía como null', () => {
  const t = parseTable(fixture.toString('utf8'));
  assert.equal(t.delimiter, ',');
  assert.equal(t.rows.length, 5);
  assert.equal(t.columns.length, 15);
  const p = t.columns.findIndex(c => c.name === 'Ambient pressure');
  assert.equal(t.columns[p].unit, 'mmHg');
  assert.equal(t.columns[p].type, 'number');
  assert.equal(t.rows[0][p], 757.7);
  const ext = t.columns.findIndex(c => c.name === 'Visible flame extinction diameter');
  assert.equal(t.rows[3][ext], null, 'la fila 4 no reporta diámetro de extinción');
  assert.equal(t.columns[ext].missing, 1);
  const fuel = t.columns.findIndex(c => c.name === 'Fuel');
  assert.equal(t.columns[fuel].type, 'text');
  assert.equal(t.rows[0][fuel], 'Methanol');
});

test('RF-18 · BOM, CRLF, comillas y filas irregulares se registran sin inventar valores', () => {
  const t = parseTable(String.fromCharCode(0xfeff) + 'a;b;c\r\n"1,5";2;3\r\n4;5\r\n');
  assert.equal(t.delimiter, ';');
  assert.deepEqual(t.columns.map(c => c.name), ['a', 'b', 'c']);
  assert.equal(t.rows[0][0], '1,5', 'un número con coma decimal entre comillas no se reinterpreta');
  assert.equal(t.rows[1][2], null);
  assert.ok(t.issues.some(i => /fila 3/.test(i)), t.issues.join('|'));
});

test('RF-18 · el formato se detecta por la firma del archivo, no solo por la extensión', () => {
  assert.equal(detectFormat('x.pdf', Buffer.from('%PDF-1.7')), 'pdf');
  assert.equal(detectFormat('x.csv', Buffer.from('PK\u0003\u0004')), 'zip');
  assert.equal(detectFormat('x.mp4', Buffer.from('\u0000\u0000\u0000\u0018ftypmp42')), 'mp4');
  assert.equal(detectFormat('x.txt', Buffer.from('a\tb\n1\t2\n')), 'tsv');
  assert.equal(detectFormat('x.csv', Buffer.from('a,b\n1,2\n')), 'csv');
  assert.equal(detectFormat('x.bin', Buffer.from([0, 1, 2, 3])), 'desconocido');
});

test('RF-18 · la ingesta registra SHA-256, tamaño, procesador y la discrepancia de filas esperadas', () => {
  const result = ingestFile({psiId: 'PSI-69', path: 'PSI-69/PSI-69_Experimental table_FLEX.csv', bytes: fixture, license: 'CC0-1.0', expectedRows: 275, now: '2026-12-02'});
  assert.equal(result.entry.sha256, createHash('sha256').update(fixture).digest('hex'));
  assert.equal(result.entry.bytes, fixture.length);
  assert.equal(result.entry.asset, 'tabla-experimental');
  assert.equal(result.entry.parse?.rows, 5);
  assert.ok(result.entry.parse?.issues.some(i => /275/.test(i)), 'avisa que faltan filas frente a PSI');
  assert.equal(result.table?.procedencia.processor.version, PROCESSOR.version);
  assert.ok(result.table?.procedencia.transformaciones.length);
  const pdf = ingestFile({psiId: 'PSI-69', path: 'PSI-69/doc.pdf', bytes: Buffer.from('%PDF-1.4 x'), license: 'CC0-1.0', expectedRows: null, now: '2026-12-02'});
  assert.equal(pdf.entry.asset, 'documento');
  assert.equal(pdf.table, null);
});
