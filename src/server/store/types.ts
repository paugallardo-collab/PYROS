/** Contrato de persistencia (RF-26, RF-27). Dos implementaciones: memoria (demo local y pruebas) y PostgreSQL. */
import { z } from 'zod';

export type Role = 'user' | 'admin';
export interface User { id: string; email: string; name: string; role: Role; consentAt: string | null; createdAt: string }

export const ITEM_KINDS = ['investigacion', 'nota', 'comparacion', 'conversacion', 'informe', 'configuracion'] as const;
export type ItemKind = typeof ITEM_KINDS[number];
export interface Item { id: string; kind: ItemKind; title: string; data: unknown; createdAt: string; updatedAt: string }

export const quotaSchema = z.object({
  anonymousPerDay: z.number().int().min(0).max(10_000),
  userPerDay: z.number().int().min(0).max(100_000),
});
export type Quota = z.infer<typeof quotaSchema>;
export const DEFAULT_QUOTA: Quota = {anonymousPerDay: 15, userPerDay: 60};

export interface Store {
  readonly kind: 'memoria' | 'postgres';
  init(): Promise<void>;
  health(): Promise<{ok: boolean; detail: string}>;
  upsertUser(input: {googleSub: string; email: string; name: string; role: Role}): Promise<User>;
  getUser(id: string): Promise<User | null>;
  setConsent(userId: string, at: string): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  createSession(userId: string, tokenHash: string, expiresAt: string): Promise<void>;
  sessionUser(tokenHash: string, now: string): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  listItems(userId: string, kind?: ItemKind): Promise<Item[]>;
  saveItem(userId: string, input: {id?: string; kind: ItemKind; title: string; data: unknown}, now: string): Promise<Item>;
  deleteItem(userId: string, id: string): Promise<boolean>;
  getQuota(): Promise<Quota>;
  /** Ajustes JSON genéricos del administrador (por ejemplo, umbrales de recomendación). */
  getSetting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<void>;
  setQuota(q: Quota): Promise<void>;
  /** Incrementa y devuelve el uso del sujeto en el día (UTC). */
  incrementUsage(subject: string, day: string): Promise<number>;
  usage(subject: string, day: string): Promise<number>;
  countUsers(): Promise<number>;
}
