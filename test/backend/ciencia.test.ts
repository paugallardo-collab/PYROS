import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { convert, describe, linearTrend, SCIENCE_VERSION, tableColumn } from '../../src/science/stats.ts';
import { parseTable } from '../../src/data/psi/ingest.ts';

const flex = parseTable(await readFile(new URL('../fixtures/psi/PSI-69_tabla_5filas.csv', import.meta.url), 'utf8'));

test('RF-19 · la estadística descriptiva se reproduce a mano y excluye ausentes sin imputar', () => {
  const d = describe([1, 2, 3, 4, null, 10], 's');
  assert.equal(d.n, 5);
  assert.equal(d.missing, 1);
  assert.equal(d.mean, 4);
  assert.equal(d.median, 3);
  assert.equal(d.min, 1);
  assert.equal(d.max, 10);
  // desviación típica muestral: sqrt(((9+4+1+0+36)/4)) = sqrt(12.5)
  assert.ok(Math.abs(d.sd! - Math.sqrt(12.5)) < 1e-12);
  assert.equal(d.q1, 2);
  assert.equal(d.q3, 4);
  assert.equal(d.iqr, 2);
  assert.equal(d.unit, 's');
  assert.equal(d.version, SCIENCE_VERSION);
  assert.match(d.formula, /n − 1/);
});

test('RF-19 · sin datos o con un solo valor no se inventa dispersión', () => {
  assert.throws(() => describe([null, null], 's'), /sin valores/);
  const one = describe([5], 'mm');
  assert.equal(one.sd, null);
  assert.equal(one.mean, 5);
});

test('RF-19 · la tendencia lineal recupera una recta exacta con R² = 1', () => {
  const t = linearTrend([1, 2, 3, 4], [3, 5, 7, 9], {xUnit: 'mm', yUnit: 's'});
  assert.ok(t.ok);
  if (!t.ok) return;
  assert.ok(Math.abs(t.slope - 2) < 1e-12);
  assert.ok(Math.abs(t.intercept - 1) < 1e-12);
  assert.ok(Math.abs(t.r2 - 1) < 1e-12);
  assert.equal(t.n, 4);
  assert.deepEqual(t.domain, [1, 4]);
  assert.equal(t.slopeUnit, 's/mm');
  assert.match(t.extrapolationWarning(10)!, /fuera del rango/);
  assert.equal(t.extrapolationWarning(2.5), null);
});

test('RF-19 · la tendencia se niega con n insuficiente, x constante o pares incompletos', () => {
  const few = linearTrend([1, 2], [1, 2], {xUnit: 'mm', yUnit: 's'});
  assert.equal(few.ok, false);
  if (!few.ok) assert.match(few.reason, /al menos 3/);
  const flat = linearTrend([2, 2, 2], [1, 2, 3], {xUnit: 'mm', yUnit: 's'});
  assert.equal(flat.ok, false);
  if (!flat.ok) assert.match(flat.reason, /no varía/);
  const holes = linearTrend([1, null, 3, 4], [2, 4, null, 8], {xUnit: 'mm', yUnit: 's'});
  assert.equal(holes.ok, false, 'solo quedan 2 pares completos');
});

test('RF-19 · las conversiones registradas se aplican y las desconocidas se rechazan', () => {
  assert.ok(Math.abs(convert(760, 'mmHg', 'kPa').value - 101.325) < 1e-9);
  assert.ok(Math.abs(convert(1, 'atm', 'kPa').value - 101.325) < 1e-9);
  assert.ok(Math.abs(convert(0.21, 'mole fraction', '%').value - 21) < 1e-9);
  assert.equal(convert(5, 'mm', 'mm').value, 5);
  assert.throws(() => convert(1, 'mm', 'kPa'), /Conversión no registrada/);
});

test('RF-19 · una columna de la tabla FLEX se describe con su unidad original y su procedencia', () => {
  const col = tableColumn(flex, 'Burn time');
  assert.equal(col.unit, 's');
  assert.deepEqual(col.values, [4.3, 5, 3.2, 7.64, 6.34]);
  const d = describe(col.values, col.unit);
  assert.equal(d.n, 5);
  assert.equal(d.median, 5);
  assert.throws(() => tableColumn(flex, 'Fuel'), /no es numérica/);
  assert.throws(() => tableColumn(flex, 'Inexistente'), /no existe/);
  const trend = linearTrend(tableColumn(flex, 'Droplet initial diameter').values, col.values, {xUnit: 'mm', yUnit: 's'});
  assert.ok(trend.ok);
  if (trend.ok) assert.ok(trend.slope > 0, 'en estas 5 filas, gotas mayores arden más tiempo');
});
