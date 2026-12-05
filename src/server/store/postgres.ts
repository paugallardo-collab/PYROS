/** Almacén PostgreSQL (ADR 0007). Recibe cualquier cliente con `query(sql, params)`: `pg.Pool` en producción,
 * PGlite en las pruebas. Todas las consultas son parametrizadas. */
import { randomUUID } from 'node:crypto';
import { DEFAULT_QUOTA, quotaSchema, type Item, type ItemKind, type Quota, type Role, type Store, type User } from './types.ts';

export interface Queryable { query(sql: string, params?: unknown[]): Promise<{rows: Record<string, unknown>[]}> }

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY, google_sub text UNIQUE NOT NULL, email text NOT NULL, name text NOT NULL,
    role text NOT NULL CHECK (role IN ('user','admin')), consent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS items (
    id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind text NOT NULL, title text NOT NULL, data jsonb NOT NULL,
    created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS items_user ON items(user_id, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usage (day date NOT NULL, subject text NOT NULL, n integer NOT NULL, PRIMARY KEY (day, subject))`,
];

const iso = (v: unknown) => v === null || v === undefined ? null : new Date(v as string).toISOString();
const toUser = (r: Record<string, unknown>): User => ({id: String(r.id), email: String(r.email), name: String(r.name), role: r.role as Role, consentAt: iso(r.consent_at), createdAt: iso(r.created_at)!});
const toItem = (r: Record<string, unknown>): Item => ({id: String(r.id), kind: r.kind as ItemKind, title: String(r.title), data: typeof r.data === 'string' ? JSON.parse(r.data) : r.data, createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!});

export class PostgresStore implements Store {
  readonly kind = 'postgres' as const;
  private readonly db: Queryable;
  constructor(db: Queryable) { this.db = db; }
  async init() { for (const sql of SCHEMA) await this.db.query(sql); }
  async health() {
    try { await this.db.query('SELECT 1'); return {ok: true, detail: 'PostgreSQL disponible'}; }
    catch { return {ok: false, detail: 'PostgreSQL no responde'}; }
  }
  async upsertUser(i: {googleSub: string; email: string; name: string; role: Role}) {
    const {rows} = await this.db.query(
      `INSERT INTO users (id, google_sub, email, name, role) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, role = EXCLUDED.role
       RETURNING *`, [randomUUID(), i.googleSub, i.email, i.name, i.role]);
    return toUser(rows[0]);
  }
  async getUser(id: string) { const {rows} = await this.db.query('SELECT * FROM users WHERE id = $1', [id]); return rows[0] ? toUser(rows[0]) : null; }
  async setConsent(userId: string, at: string) { await this.db.query('UPDATE users SET consent_at = $2 WHERE id = $1', [userId, at]); }
  async deleteUser(userId: string) { await this.db.query('DELETE FROM users WHERE id = $1', [userId]); }
  async createSession(userId: string, tokenHash: string, expiresAt: string) {
    await this.db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, expiresAt]);
  }
  async sessionUser(tokenHash: string, now: string) {
    const {rows} = await this.db.query('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > $2', [tokenHash, now]);
    return rows[0] ? toUser(rows[0]) : null;
  }
  async deleteSession(tokenHash: string) { await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]); }
  async listItems(userId: string, kind?: ItemKind) {
    const {rows} = kind
      ? await this.db.query('SELECT * FROM items WHERE user_id = $1 AND kind = $2 ORDER BY updated_at DESC', [userId, kind])
      : await this.db.query('SELECT * FROM items WHERE user_id = $1 ORDER BY updated_at DESC', [userId]);
    return rows.map(toItem);
  }
  async saveItem(userId: string, i: {id?: string; kind: ItemKind; title: string; data: unknown}, now: string) {
    if (i.id) {
      const {rows} = await this.db.query('UPDATE items SET kind = $3, title = $4, data = $5, updated_at = $6 WHERE id = $1 AND user_id = $2 RETURNING *',
        [i.id, userId, i.kind, i.title, JSON.stringify(i.data), now]);
      if (!rows[0]) throw new Error('No encontrado');
      return toItem(rows[0]);
    }
    const {rows} = await this.db.query('INSERT INTO items (id, user_id, kind, title, data, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING *',
      [randomUUID(), userId, i.kind, i.title, JSON.stringify(i.data), now]);
    return toItem(rows[0]);
  }
  async deleteItem(userId: string, id: string) {
    const {rows} = await this.db.query('DELETE FROM items WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
    return rows.length > 0;
  }
  async getQuota() {
    const {rows} = await this.db.query("SELECT value FROM settings WHERE key = 'quota'");
    if (!rows[0]) return DEFAULT_QUOTA;
    const v = typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
    return quotaSchema.parse(v);
  }
  async setQuota(q: Quota) {
    await this.db.query("INSERT INTO settings (key, value) VALUES ('quota', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(quotaSchema.parse(q))]);
  }
  async getSetting(key: string) {
    const {rows} = await this.db.query("SELECT value FROM settings WHERE key = $1", [key]);
    if (!rows[0]) return null;
    return typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value;
  }
  async setSetting(key: string, value: unknown) {
    await this.db.query("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, JSON.stringify(value)]);
  }
  async incrementUsage(subject: string, day: string) {
    const {rows} = await this.db.query('INSERT INTO usage (day, subject, n) VALUES ($1,$2,1) ON CONFLICT (day, subject) DO UPDATE SET n = usage.n + 1 RETURNING n', [day, subject]);
    return Number(rows[0].n);
  }
  async usage(subject: string, day: string) {
    const {rows} = await this.db.query('SELECT n FROM usage WHERE day = $1 AND subject = $2', [day, subject]);
    return rows[0] ? Number(rows[0].n) : 0;
  }
  async countUsers() { const {rows} = await this.db.query('SELECT count(*)::int AS n FROM users'); return Number(rows[0].n); }
}
