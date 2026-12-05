/** Inicio de sesión opcional con Google y sesiones propias (ADR 0010, RF-26). */
import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
export const googleJwks = (): JWTVerifyGetKey => createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export interface GoogleIdentity { sub: string; email: string; name: string }

/** Verifica firma, emisor, audiencia, caducidad y correo verificado del ID token de Google.
 * `now` es el reloj del servicio: la caducidad se comprueba con el mismo reloj que fija la de la sesión. */
export async function verifyGoogleIdToken(token: string, clientId: string, jwks: JWTVerifyGetKey, now: Date = new Date()): Promise<GoogleIdentity> {
  const {payload} = await jwtVerify(token, jwks, {issuer: GOOGLE_ISSUERS, audience: clientId, clockTolerance: 30, currentDate: now});
  if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') throw new Error('Token sin identidad');
  if (payload.email_verified !== true) throw new Error('Correo no verificado');
  const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 120) : payload.email.split('@')[0];
  return {sub: payload.sub, email: payload.email.toLowerCase(), name};
}

export const newSessionToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const SESSION_DAYS = 30;
export const COOKIE = 'pyros_sesion';

export function sessionCookie(token: string, secure: boolean, maxAgeSeconds = SESSION_DAYS * 86400) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}
export function readCookie(header: string | undefined, name = COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) { const value = v.join('='); return /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : null; }
  }
  return null;
}
