/** Contrato de `Store` (RF-26, RF-27): la misma batería corre sobre MemoryStore y PostgresStore.
 * PostgreSQL se ejecuta en proceso con PGlite (WASM), sin servidor ni red. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { MemoryStore } from '../../src/server/store/memory.ts';
import { PostgresStore } from '../../src/server/store/postgres.ts';
import { DEFAULT_QUOTA, type Store } from '../../src/server/store/types.ts';

const T0 = '2026-12-02T15:00:00.000Z';
const T1 = '2026-12-02T15:05:00.000Z';
const LATER = '2027-01-01T00:00:00.000Z';
const ana = {googleSub: 'sub-ana', email: 'ana@example.org', name: 'Ana', role: 'user' as const};
const beto = {googleSub: 'sub-beto', email: 'beto@example.org', name: 'Beto', role: 'user' as const};

const factories: [string, () => Promise<{store: Store; close: () => Promise<void>}>][] = [
  ['MemoryStore', async () => ({store: new MemoryStore(), close: async () => {}})],
  ['PostgresStore (PGlite)', async () => {
    const db = new PGlite();
    return {store: new PostgresStore(db), close: () => db.close()};
  }],
];

for (const [name, make] of factories) {
  const fresh = async (t: test.TestContext) => {
    const {store, close} = await make();
    t.after(close);
    await store.init();
    await store.init(); // init es idempotente
    return store;
  };

  test(`Contrato Store · ${name} · salud, usuarios y upsert por google_sub`, async t => {
    const s = await fresh(t);
    assert.equal((await s.health()).ok, true);
    const a = await s.upsertUser(ana);
    assert.match(a.id, /^[0-9a-f-]{36}$/);
    assert.equal(a.consentAt, null);
    assert.ok(!Number.isNaN(Date.parse(a.createdAt)));
    assert.equal('googleSub' in a, false, 'el sub de Google no sale del almacén');
    await s.setConsent(a.id, T0);
    const again = await s.upsertUser({...ana, email: 'ana.nueva@example.org', role: 'admin'});
    assert.equal(again.id, a.id);
    assert.equal(again.email, 'ana.nueva@example.org');
    assert.equal(again.role, 'admin');
    assert.equal(again.consentAt, T0, 'el upsert conserva el consentimiento');
    assert.deepEqual(await s.getUser(a.id), again);
    assert.equal(await s.getUser('00000000-0000-4000-8000-000000000000'), null);
    await s.upsertUser(beto);
    assert.equal(await s.countUsers(), 2);
  });

  test(`Contrato Store · ${name} · sesiones con caducidad y borrado`, async t => {
    const s = await fresh(t);
    const a = await s.upsertUser(ana);
    await s.createSession(a.id, 'hash-1', T1);
    assert.equal((await s.sessionUser('hash-1', T0))?.id, a.id);
    assert.equal(await s.sessionUser('hash-1', T1), null, 'caduca en expiresAt');
    assert.equal(await s.sessionUser('hash-x', T0), null);
    await s.deleteSession('hash-1');
    assert.equal(await s.sessionUser('hash-1', T0), null);
  });

  test(`Contrato Store · ${name} · elementos: crear, actualizar, filtrar, aislar y borrar`, async t => {
    const s = await fresh(t);
    const a = await s.upsertUser(ana), b = await s.upsertUser(beto);
    const n = await s.saveItem(a.id, {kind: 'nota', title: 'Nota', data: {x: [1, 2], y: 'ñ'}}, T0);
    assert.deepEqual(n.data, {x: [1, 2], y: 'ñ'});
    assert.equal(n.createdAt, T0);
    const c = await s.saveItem(a.id, {kind: 'comparacion', title: 'A/B', data: null}, T0);
    assert.equal(c.data, null);
    const u = await s.saveItem(a.id, {id: n.id, kind: 'nota', title: 'Nota editada', data: {x: []}}, T1);
    assert.equal(u.id, n.id);
    assert.equal(u.createdAt, T0);
    assert.equal(u.updatedAt, T1);
    assert.deepEqual((await s.listItems(a.id)).map(i => i.title), ['Nota editada', 'A/B'], 'orden por updatedAt descendente');
    assert.deepEqual((await s.listItems(a.id, 'comparacion')).map(i => i.id), [c.id]);
    assert.deepEqual(await s.listItems(b.id), []);
    // Un id ajeno o inexistente no se sobrescribe ni crea un elemento nuevo.
    await assert.rejects(s.saveItem(b.id, {id: n.id, kind: 'nota', title: 'robo', data: {}}, T1), /No encontrado/);
    await assert.rejects(s.saveItem(a.id, {id: '00000000-0000-4000-8000-000000000000', kind: 'nota', title: 'fantasma', data: {}}, T1), /No encontrado/);
    assert.equal((await s.listItems(a.id)).length, 2);
    assert.equal(await s.deleteItem(b.id, n.id), false);
    assert.equal(await s.deleteItem(a.id, n.id), true);
    assert.equal(await s.deleteItem(a.id, n.id), false);
  });

  test(`Contrato Store · ${name} · borrar la cuenta elimina sesiones y elementos en cascada`, async t => {
    const s = await fresh(t);
    const a = await s.upsertUser(ana), b = await s.upsertUser(beto);
    await s.createSession(a.id, 'hash-a', LATER);
    await s.saveItem(a.id, {kind: 'informe', title: 'Informe', data: {}}, T0);
    await s.saveItem(b.id, {kind: 'informe', title: 'De Beto', data: {}}, T0);
    await s.deleteUser(a.id);
    assert.equal(await s.getUser(a.id), null);
    assert.equal(await s.sessionUser('hash-a', T0), null);
    assert.deepEqual(await s.listItems(a.id), []);
    assert.equal((await s.listItems(b.id)).length, 1);
    assert.equal(await s.countUsers(), 1);
  });

  test(`Contrato Store · ${name} · cuota, ajustes y uso diario`, async t => {
    const s = await fresh(t);
    assert.deepEqual(await s.getQuota(), DEFAULT_QUOTA);
    await s.setQuota({anonymousPerDay: 3, userPerDay: 9});
    assert.deepEqual(await s.getQuota(), {anonymousPerDay: 3, userPerDay: 9});
    assert.equal(await s.getSetting('umbrales'), null);
    await s.setSetting('umbrales', {minRuns: 2, lista: ['a']});
    await s.setSetting('umbrales', {minRuns: 3, lista: ['b']});
    assert.deepEqual(await s.getSetting('umbrales'), {minRuns: 3, lista: ['b']});
    assert.equal(await s.usage('ip:abc', '2026-12-02'), 0);
    assert.equal(await s.incrementUsage('ip:abc', '2026-12-02'), 1);
    assert.equal(await s.incrementUsage('ip:abc', '2026-12-02'), 2);
    assert.equal(await s.incrementUsage('ip:abc', '2026-12-03'), 1, 'el uso se cuenta por día');
    assert.equal(await s.usage('ip:abc', '2026-12-02'), 2);
    assert.equal(await s.usage('u:otro', '2026-12-02'), 0);
  });
}
