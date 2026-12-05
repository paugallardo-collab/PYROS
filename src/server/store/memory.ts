/** Almacén en memoria: demo local sin base de datos y pruebas. Se pierde al reiniciar (se avisa en /api/health). */
import { randomUUID } from 'node:crypto';
import { DEFAULT_QUOTA, type Item, type ItemKind, type Quota, type Role, type Store, type User } from './types.ts';

export class MemoryStore implements Store {
  readonly kind = 'memoria' as const;
  private users = new Map<string, User & {googleSub: string}>();
  private sessions = new Map<string, {userId: string; expiresAt: string}>();
  private items = new Map<string, Item & {userId: string}>();
  private quota: Quota = DEFAULT_QUOTA;
  private usageMap = new Map<string, number>();

  async init() {}
  async health() { return {ok: true, detail: 'almacén en memoria (los datos se pierden al reiniciar)'}; }
  async upsertUser(input: {googleSub: string; email: string; name: string; role: Role}) {
    const existing = [...this.users.values()].find(u => u.googleSub === input.googleSub);
    const user = existing ? {...existing, email: input.email, name: input.name, role: input.role}
      : {id: randomUUID(), googleSub: input.googleSub, email: input.email, name: input.name, role: input.role, consentAt: null, createdAt: new Date().toISOString()};
    this.users.set(user.id, user);
    return strip(user);
  }
  async getUser(id: string) { const u = this.users.get(id); return u ? strip(u) : null; }
  async setConsent(userId: string, at: string) { const u = this.users.get(userId); if (u) u.consentAt = at; }
  async deleteUser(userId: string) {
    this.users.delete(userId);
    for (const [k, s] of this.sessions) if (s.userId === userId) this.sessions.delete(k);
    for (const [k, i] of this.items) if (i.userId === userId) this.items.delete(k);
  }
  async createSession(userId: string, tokenHash: string, expiresAt: string) { this.sessions.set(tokenHash, {userId, expiresAt}); }
  async sessionUser(tokenHash: string, now: string) {
    const s = this.sessions.get(tokenHash);
    if (!s || s.expiresAt <= now) return null;
    return this.getUser(s.userId);
  }
  async deleteSession(tokenHash: string) { this.sessions.delete(tokenHash); }
  async listItems(userId: string, kind?: ItemKind) {
    return [...this.items.values()].filter(i => i.userId === userId && (!kind || i.kind === kind))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(({userId: _, ...i}) => i);
  }
  async saveItem(userId: string, input: {id?: string; kind: ItemKind; title: string; data: unknown}, now: string) {
    const prev = input.id ? this.items.get(input.id) : undefined;
    // Mismo contrato que PostgreSQL: un id ajeno o inexistente no crea un elemento nuevo.
    if (input.id && (!prev || prev.userId !== userId)) throw new Error('No encontrado');
    const item = {id: prev?.id ?? randomUUID(), userId, kind: input.kind, title: input.title, data: structuredClone(input.data), createdAt: prev?.createdAt ?? now, updatedAt: now};
    this.items.set(item.id, item);
    const {userId: _, ...out} = item;
    return out;
  }
  async deleteItem(userId: string, id: string) {
    const i = this.items.get(id);
    if (!i || i.userId !== userId) return false;
    return this.items.delete(id);
  }
  private settings = new Map<string, unknown>();
  async getSetting(key: string) { return structuredClone(this.settings.get(key) ?? null); }
  async setSetting(key: string, value: unknown) { this.settings.set(key, structuredClone(value)); }
  async getQuota() { return {...this.quota}; }
  async setQuota(q: Quota) { this.quota = {...q}; }
  async incrementUsage(subject: string, day: string) {
    const key = `${day}|${subject}`;
    const n = (this.usageMap.get(key) ?? 0) + 1;
    this.usageMap.set(key, n);
    return n;
  }
  async usage(subject: string, day: string) { return this.usageMap.get(`${day}|${subject}`) ?? 0; }
  async countUsers() { return this.users.size; }
}

function strip(u: User & {googleSub: string}): User {
  const {googleSub: _, ...rest} = u;
  return rest;
}
