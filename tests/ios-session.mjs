// iPhone sign-in sessions and App Store point tags (workers/design-sync/src/session.ts, apple.ts).
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdsession-'));
const entry = join(root, '.session-entry.tmp.ts');
writeFileSync(entry, `export * from '${rootImport}/workers/design-sync/src/session.ts';\nexport { appleAccountToken } from '${rootImport}/workers/design-sync/src/apple.ts';\nexport { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';\n`);
const out = join(dir, 'bundle.mjs');
let mod;
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, nodePaths: [join(root, 'workers/design-sync/node_modules')] });
  mod = await import(pathToFileURL(out).href);
} finally {
  rmSync(entry, { force: true });
}
const {
  issueSession, verifySession, isSessionToken, sessionsConfigured, verifyAppleIdToken, verifyGoogleIdToken,
  appleAccountToken, SignJWT, generateKeyPair, exportJWK, createLocalJWKSet,
} = mod;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};
const rejects = async (promise) => { try { await promise; return false; } catch { return true; } };

const env = { SESSION_SECRET: 'x'.repeat(40), GOOGLE_WEB_CLIENT_ID: 'web.apps.googleusercontent.com', GOOGLE_IOS_CLIENT_ID: 'ios.apps.googleusercontent.com' };

check('sessions need a 32+ character secret', sessionsConfigured(env) && !sessionsConfigured({ SESSION_SECRET: 'short' }) && !sessionsConfigured({}));
const { token, expiresAt } = await issueSession(env, { subject: 'apple:001.abc', email: 'x@privaterelay.appleid.com', emailVerified: true, provider: 'apple' });
check('a session token is recognised as ours', isSessionToken(token) && !isSessionToken('a.b.c') && !isSessionToken('junk'));
check('a session lasts 30 days', Math.abs(expiresAt - Date.now() - 30 * 86_400_000) < 60_000);
const back = await verifySession(env, token);
check('a session round-trips subject, email and provider', back.subject === 'apple:001.abc' && back.emailVerified && back.provider === 'apple' && back.issuedAt > 0);
check('another secret is refused', await rejects(verifySession({ SESSION_SECRET: 'y'.repeat(40) }, token)));
const tampered = token.split('.'); tampered[1] = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(tampered[1], 'base64url')), sub: 'someone-else' })).toString('base64url');
check('a tampered session is refused', await rejects(verifySession(env, tampered.join('.'))));
const expired = await issueSession(env, { subject: 's', email: null, emailVerified: false, provider: 'google' }, Math.floor(Date.now() / 1000) - 31 * 86_400);
check('an expired session is refused', await rejects(verifySession(env, expired.token)));
check('no secret: sessions refused as Unauthorized', await verifySession({}, token).then(() => false, (e) => /Unauthorized/.test(e.message)));

// A fake Apple and a fake Google signing key.
const apple = await generateKeyPair('RS256');
const appleJwk = { ...(await exportJWK(apple.publicKey)), kid: 'apple1', alg: 'RS256' };
const appleKeys = createLocalJWKSet({ keys: [appleJwk] });
const now = Math.floor(Date.now() / 1000);
const appleToken = (claims, aud = 'com.homedesignerapp.app', iss = 'https://appleid.apple.com') => new SignJWT(claims)
  .setProtectedHeader({ alg: 'RS256', kid: 'apple1' }).setIssuer(iss).setAudience(aud).setSubject('001234.abcd.5678')
  .setIssuedAt(now).setExpirationTime(now + 600).sign(apple.privateKey);
const a = await verifyAppleIdToken(await appleToken({ email: 'x@privaterelay.appleid.com', email_verified: 'true' }), appleKeys);
check('Apple token: subject is namespaced apple:<sub>', a.subject === 'apple:001234.abcd.5678' && a.provider === 'apple');
check('Apple token: email_verified "true" (string) counts', a.emailVerified === true && a.email === 'x@privaterelay.appleid.com');
const noEmail = await verifyAppleIdToken(await appleToken({}), appleKeys);
check('Apple token without email: not verified', noEmail.emailVerified === false && noEmail.email === null);
check('Apple token for another app is refused', await rejects(verifyAppleIdToken(await appleToken({}, 'com.other.app'), appleKeys)));
check('Apple token from another issuer is refused', await rejects(verifyAppleIdToken(await appleToken({}, undefined, 'https://evil.example'), appleKeys)));

const google = await generateKeyPair('RS256');
const googleKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(google.publicKey)), kid: 'g1', alg: 'RS256' }] });
const googleToken = (aud) => new SignJWT({ email: 'a@gmail.com', email_verified: true })
  .setProtectedHeader({ alg: 'RS256', kid: 'g1' }).setIssuer('https://accounts.google.com').setAudience(aud).setSubject('1077')
  .setIssuedAt(now).setExpirationTime(now + 3600).sign(google.privateKey);
const gi = await verifyGoogleIdToken(env, await googleToken('ios.apps.googleusercontent.com'), googleKeys);
check('Google token for the iPhone client: plain Google sub (same account as Android)', gi.subject === '1077' && gi.emailVerified);
check('Google token for the web client also accepted', (await verifyGoogleIdToken(env, await googleToken('web.apps.googleusercontent.com'), googleKeys)).subject === '1077');
check('Google token for another client is refused', await rejects(verifyGoogleIdToken(env, await googleToken('other.apps.googleusercontent.com'), googleKeys)));

const tag = await appleAccountToken('1077');
check('appAccountToken is a lowercase v4-layout UUID', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(tag), tag);
check('appAccountToken is stable per account and differs between accounts', tag === await appleAccountToken('1077') && tag !== await appleAccountToken('apple:1077'));

rmSync(dir, { recursive: true, force: true });
if (failures) { console.log(`IOS SESSION: ${failures} failed`); process.exit(1); }
console.log('IOS SESSION: all green');
