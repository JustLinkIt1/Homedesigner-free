// The iPhone app's sign-in session (the Worker side is
// workers/design-sync/src/session.ts).
//
// Android and the web send a Google ID token with every request; Google's SDK
// renews it. The iPhone app also offers Sign in with Apple, whose identity
// token lasts ten minutes and cannot be renewed on the device. So on iPhone a
// fresh Google or Apple token is traded ONCE, at sign-in, for a HomeDesigner
// session token (30 days), which every request then carries. It is renewed in
// the background while the app is used.

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
const SESSION_KEY = 'homedesigner.session.v1';
const DAY_MS = 86_400_000;
/** Renew once fewer than this many days remain of the 30. */
const RENEW_BELOW_MS = 20 * DAY_MS;
const REQUEST_TIMEOUT_MS = 20_000;

export type SessionProvider = 'google' | 'apple';

interface StoredSession {
  token: string;
  expiresAt: number;
  provider: SessionProvider;
}

export interface SessionAccount {
  subject: string;
  email: string | null;
  provider: SessionProvider;
}

function read(): StoredSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Partial<StoredSession> | null;
    if (!value || typeof value.token !== 'string' || typeof value.expiresAt !== 'number') return null;
    return { token: value.token, expiresAt: value.expiresAt, provider: value.provider === 'apple' ? 'apple' : 'google' };
  } catch {
    return null;
  }
}

function write(session: StoredSession | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable: the session then lasts until the app closes */
  }
  memory = session;
}

let memory: StoredSession | null = read();
let renewing: Promise<void> | null = null;

async function post(path: string, body: unknown, bearer?: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${BASE}${path}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Trade a provider's identity token for a session. Throws with a message for the user. */
export async function startSession(
  provider: SessionProvider,
  idToken: string,
  authorizationCode?: string | null,
): Promise<SessionAccount> {
  if (!BASE) throw new Error('Sign-in is not available in this build.');
  const response = await post('/v1/auth/session', { provider, idToken, ...(authorizationCode ? { authorizationCode } : {}) });
  const body = await response.json().catch(() => ({})) as {
    token?: unknown; expiresAt?: unknown; account?: Partial<SessionAccount>; error?: unknown;
  };
  if (!response.ok || typeof body.token !== 'string' || typeof body.expiresAt !== 'number' || typeof body.account?.subject !== 'string') {
    throw new Error(typeof body.error === 'string' ? body.error : 'Sign-in could not be completed. Please try again.');
  }
  write({ token: body.token, expiresAt: body.expiresAt, provider });
  return {
    subject: body.account.subject,
    email: typeof body.account.email === 'string' ? body.account.email : null,
    provider,
  };
}

export function hasSession(): boolean {
  return !!memory && memory.expiresAt > Date.now() + 60_000;
}

export function sessionProvider(): SessionProvider | null {
  return memory?.provider ?? null;
}

export function endSession(): void {
  write(null);
}

async function renew(current: StoredSession): Promise<void> {
  try {
    const response = await post('/v1/auth/session/refresh', {}, current.token);
    if (response.status === 401) {
      // Signed out everywhere, or the account was deleted on another device.
      if (memory?.token === current.token) write(null);
      return;
    }
    if (!response.ok) return;
    const body = await response.json().catch(() => ({})) as { token?: unknown; expiresAt?: unknown };
    if (typeof body.token === 'string' && typeof body.expiresAt === 'number' && memory?.token === current.token) {
      write({ token: body.token, expiresAt: body.expiresAt, provider: current.provider });
    }
  } catch {
    /* offline: the current token is still good; try again on a later call */
  }
}

/** The bearer token for the sync Worker. Throws when signed out or expired. */
export async function sessionToken(): Promise<string> {
  const current = memory;
  if (!current || current.expiresAt <= Date.now() + 60_000) {
    if (current) write(null);
    throw new Error('Your sign-in has expired. Sign in again to sync your plans.');
  }
  if (current.expiresAt - Date.now() < RENEW_BELOW_MS) {
    renewing ??= renew(current).finally(() => { renewing = null; });
    // Never make a request wait for the renewal unless the token is about to lapse.
    if (current.expiresAt - Date.now() < DAY_MS) await renewing;
  }
  return memory?.token ?? current.token;
}
