import { createRemoteJWKSet, decodeJwt, importPKCS8, jwtVerify, SignJWT } from 'jose';
import { APPLE_BUNDLE_ID } from './apple';

/**
 * HomeDesigner's own sign-in session, used by the iPhone app.
 *
 * Android and the web send a Google ID token with every request (Google's SDK
 * renews it). On iPhone the app also offers Sign in with Apple, whose identity
 * token lasts ten minutes and cannot be renewed on the device. So the iPhone
 * app trades a freshly signed Google or Apple token for a session token signed
 * here, once, at sign-in, and sends that instead. authenticate() in index.ts
 * accepts both kinds.
 *
 * Subjects: a Google account keeps its plain Google `sub`, so signing in with
 * Google on iPhone opens the same account (plans, points, Pro) as on Android
 * and the web. An Apple account is `apple:<sub>`, so the two can never collide.
 */

export const SESSION_ISSUER = 'https://homedesignerapp.com/session';
const SESSION_AUDIENCE = 'homedesigner-app';
/** A session lasts 30 days; the app renews it when fewer than 20 remain. */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionEnv {
  /** Random secret (32+ bytes) that signs session tokens. */
  SESSION_SECRET?: string;
  GOOGLE_WEB_CLIENT_ID: string;
  /** The iPhone app's Google OAuth client id (Google signs its tokens for it). */
  GOOGLE_IOS_CLIENT_ID?: string;
  /** Sign in with Apple key, to revoke Apple sign-in when an account is deleted. */
  APPLE_TEAM_ID?: string;
  APPLE_SIWA_KEY_ID?: string;
  APPLE_SIWA_PRIVATE_KEY?: string;
}

export interface SessionIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
  provider: 'google' | 'apple';
}

export function sessionsConfigured(env: SessionEnv): boolean {
  return typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 32;
}

function secretKey(env: SessionEnv): Uint8Array {
  if (!sessionsConfigured(env)) throw new Error('Unauthorized: sessions are not configured.');
  return new TextEncoder().encode(String(env.SESSION_SECRET));
}

/** True when `token` claims to be one of ours (cheap check; verifySession decides). */
export function isSessionToken(token: string): boolean {
  try {
    return decodeJwt(token).iss === SESSION_ISSUER;
  } catch {
    return false;
  }
}

export async function issueSession(env: SessionEnv, identity: SessionIdentity, now = Math.floor(Date.now() / 1000)): Promise<{ token: string; expiresAt: number }> {
  const exp = now + SESSION_TTL_SECONDS;
  const token = await new SignJWT({
    email: identity.email ?? undefined,
    email_verified: identity.emailVerified,
    provider: identity.provider,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setSubject(identity.subject)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(secretKey(env));
  return { token, expiresAt: exp * 1000 };
}

export async function verifySession(env: SessionEnv, token: string): Promise<SessionIdentity & { issuedAt: number }> {
  const { payload } = await jwtVerify(token, secretKey(env), {
    issuer: SESSION_ISSUER,
    audience: SESSION_AUDIENCE,
    algorithms: ['HS256'],
  });
  if (!payload.sub) throw new Error('Unauthorized');
  return {
    subject: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    provider: payload.provider === 'apple' ? 'apple' : 'google',
    issuedAt: typeof payload.iat === 'number' ? payload.iat : 0,
  };
}

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

/** Checks a Google ID token signed for the web or the iPhone client. */
export async function verifyGoogleIdToken(env: SessionEnv, token: string, keys = googleKeys): Promise<SessionIdentity> {
  const audience = [env.GOOGLE_WEB_CLIENT_ID, env.GOOGLE_IOS_CLIENT_ID].filter((value): value is string => !!value);
  const { payload } = await jwtVerify(token, keys, {
    audience,
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
  });
  if (!payload.sub) throw new Error('Unauthorized');
  return {
    subject: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    provider: 'google',
  };
}

/** Checks an Apple identity token from Sign in with Apple in the iPhone app. */
export async function verifyAppleIdToken(token: string, keys = appleKeys): Promise<SessionIdentity> {
  const { payload } = await jwtVerify(token, keys, {
    audience: APPLE_BUNDLE_ID,
    issuer: 'https://appleid.apple.com',
  });
  if (!payload.sub) throw new Error('Unauthorized');
  // Apple sends email_verified as a boolean or as the string "true". A "Hide
  // My Email" relay address is verified too: Apple delivers to it.
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  return {
    subject: `apple:${payload.sub}`,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: verified,
    provider: 'apple',
  };
}

// --- Revoking Sign in with Apple when an account is deleted -----------------
// Apple asks apps that offer Sign in with Apple to revoke the user's token when
// they delete their account. That needs a refresh token, which only an
// authorization code exchanged at sign-in gives, and a "Sign in with Apple"
// key. Without the key both steps are skipped (sign-in still works).

export function siwaConfigured(env: SessionEnv): boolean {
  return !!(env.APPLE_TEAM_ID && env.APPLE_SIWA_KEY_ID && env.APPLE_SIWA_PRIVATE_KEY);
}

async function siwaClientSecret(env: SessionEnv): Promise<string> {
  const key = await importPKCS8(String(env.APPLE_SIWA_PRIVATE_KEY).replace(/\\n/g, '\n').trim(), 'ES256');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: String(env.APPLE_SIWA_KEY_ID) })
    .setIssuer(String(env.APPLE_TEAM_ID))
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .setAudience('https://appleid.apple.com')
    .setSubject(APPLE_BUNDLE_ID)
    .sign(key);
}

/** Exchanges a sign-in authorization code for Apple's refresh token, or null. */
export async function appleRefreshToken(env: SessionEnv, authorizationCode: string): Promise<string | null> {
  if (!siwaConfigured(env)) return null;
  const response = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: APPLE_BUNDLE_ID,
      client_secret: await siwaClientSecret(env),
      code: authorizationCode,
      grant_type: 'authorization_code',
    }),
  });
  if (!response.ok) return null;
  const body = await response.json().catch(() => ({})) as { refresh_token?: unknown };
  return typeof body.refresh_token === 'string' ? body.refresh_token : null;
}

export async function revokeAppleToken(env: SessionEnv, refreshToken: string): Promise<boolean> {
  if (!siwaConfigured(env)) return false;
  const response = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: APPLE_BUNDLE_ID,
      client_secret: await siwaClientSecret(env),
      token: refreshToken,
      token_type_hint: 'refresh_token',
    }),
  });
  return response.ok;
}
