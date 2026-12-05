/** Configuración del servicio desde variables de entorno (ver .env.example). Sin secretos en el código. */
import { z } from 'zod';
import type { ProviderConfig } from './ai/provider.ts';

const env = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  HOST: z.string().default('127.0.0.1'),
  PUBLIC_ORIGIN: z.url().default('http://127.0.0.1:8787'),
  DATABASE_URL: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  ADMIN_EMAILS: z.string().default(''),
  QUOTA_SALT: z.string().min(16).optional(),
  LLM_PROVIDER: z.enum(['ollama', 'openai-compatible', 'none']).default('none'),
  LLM_URL: z.url().optional(),
  LLM_MODEL: z.string().min(1).optional(),
  LLM_API_KEY: z.string().min(1).optional(),
  VERIFIER_PROVIDER: z.enum(['ollama', 'openai-compatible', 'none']).default('none'),
  VERIFIER_URL: z.url().optional(),
  VERIFIER_MODEL: z.string().min(1).optional(),
  STATIC_DIR: z.string().optional(),
  NODE_ENV: z.string().default('development'),
});

export interface Config {
  port: number; host: string; origin: string; production: boolean;
  databaseUrl: string | null; googleClientId: string | null; adminEmails: string[];
  quotaSalt: string; llm: ProviderConfig; verifier: ProviderConfig; staticDir: string | null;
}

export function loadConfig(source: Record<string, string | undefined>): Config {
  const e = env.parse(Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== '')));
  const production = e.NODE_ENV === 'production';
  if (production && !e.QUOTA_SALT) throw new Error('QUOTA_SALT es obligatorio en producción (16+ caracteres aleatorios).');
  return {
    port: e.PORT, host: e.HOST, origin: new URL(e.PUBLIC_ORIGIN).origin, production,
    databaseUrl: e.DATABASE_URL ?? null, googleClientId: e.GOOGLE_CLIENT_ID ?? null,
    adminEmails: e.ADMIN_EMAILS.split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    // En desarrollo, una sal fija basta: solo se usa para no guardar IP en claro.
    quotaSalt: e.QUOTA_SALT ?? 'pyros-desarrollo-local-sin-produccion',
    llm: {kind: e.LLM_PROVIDER, url: e.LLM_URL ?? null, model: e.LLM_MODEL ?? null, apiKey: e.LLM_API_KEY ?? null},
    verifier: {kind: e.VERIFIER_PROVIDER, url: e.VERIFIER_URL ?? null, model: e.VERIFIER_MODEL ?? null, apiKey: null},
    staticDir: e.STATIC_DIR ?? null,
  };
}
