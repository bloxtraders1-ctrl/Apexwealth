import { authCookie, createLoginSession, digest, randomToken, sessionAccount } from './auth-session.mjs';
import { resolveReferrer } from './referrals.mjs';

const startPath = '/api/auth/google';
const defaultCallback = startPath + '/callback';
const callbackPaths = new Set([defaultCallback, '/api/google/callback', '/api/auth/callback/google']);
const returnPaths = new Set(['/', '/plan', '/profile', '/portfolio', '/referrals', '/faq', '/how-it-works', '/admin/cashier', '/cashier-review']);
const stateCookie = 'apex_google_state';
const expiresIn = 600;
const emailFormat = /^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

export function isGoogleAuthPath(pathname) {
  return pathname === startPath || callbackPaths.has(pathname);
}

export function googleConfig(env, origin) {
  const [clientId, secret] = [
    [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
    [env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET],
    [env.AUTH_GOOGLE_ID, env.AUTH_GOOGLE_SECRET],
  ].find(pair => pair.every(value => typeof value === 'string' && value.trim())) || [];
  if (!clientId) return null;

  const configured = env.GOOGLE_REDIRECT_URI || env.GOOGLE_CALLBACK_URL || env.GOOGLE_OAUTH_REDIRECT_URI || defaultCallback;
  let redirect;
  try {
    redirect = new URL(configured, origin);
  } catch {
    return null;
  }
  if (redirect.origin !== origin || redirect.username || redirect.password || !callbackPaths.has(redirect.pathname) || redirect.search || redirect.hash) return null;
  if (redirect.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname)) return null;
  return { clientId: clientId.trim(), secret: secret.trim(), redirectUri: redirect.href };
}

function returnTo(value, origin) {
  let next;
  try {
    next = new URL(value || '/', origin);
  } catch {
    return '/';
  }
  if (next.origin !== origin || !returnPaths.has(next.pathname)) return '/';
  next.searchParams.delete('wallet');
  next.searchParams.delete('google');
  return next.pathname + next.search;
}

function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

function authPage(source, code, next = '/') {
  const query = new URLSearchParams({ google: code });
  if (source !== 'profile' && next !== '/') query.set('next', next);
  return '/' + source + '?' + query;
}

async function challenge(verifier) {
  const bytes = new TextEncoder().encode(verifier);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return btoa(String.fromCharCode(...hash)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function googleProfile(code, attempt, config) {
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      client_id: config.clientId,
      client_secret: config.secret,
      redirect_uri: config.redirectUri,
      code_verifier: attempt.verifier,
    }),
  });
  if (!tokenResponse.ok) return null;
  const { access_token: token, token_type: type } = await tokenResponse.json();
  if (typeof token !== 'string' || typeof type !== 'string' || type.toLowerCase() !== 'bearer') return null;
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const profile = await response.json();
  const email = typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : '';
  if (profile?.email_verified !== true || email.length > 254 || !emailFormat.test(email)) return null;
  if (typeof profile.sub !== 'string' || !/^[\w.-]{1,255}$/.test(profile.sub)) return null;
  return { email, subject: profile.sub };
}

async function start(req, url, config, query, token, now) {
  const requested = url.searchParams.get('source');
  const source = ['register', 'profile'].includes(requested) ? requested : 'login';
  const next = source === 'profile' ? '/profile' : returnTo(url.searchParams.get('next'), url.origin);
  if (!config) return redirect(authPage(source, 'unavailable', next));
  if (req.headers.get('sec-fetch-site') === 'cross-site') return redirect(authPage(source, 'retry', next));

  const account = source === 'profile' ? await sessionAccount(query, token, now) : null;
  if (source === 'profile' && !account) return redirect(authPage('login', 'sign-in-first', '/profile'));

  const state = randomToken(32);
  const verifier = randomToken(32);
  await query('DELETE FROM google_signin_attempts WHERE expires<=?', now).run();
  await query(`INSERT INTO google_signin_attempts
    (digest, verifier, expires, source, return_to, account_id, referral, legacy_referral)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    await digest(state), verifier, now + expiresIn, source, next, account,
    url.searchParams.get('r')?.slice(0, 80) || null, url.searchParams.get('ref')?.slice(0, 42) || null).run();

  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: await challenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return redirect(authorization.href, [authCookie(req, stateCookie, state, expiresIn)]);
}

async function identifyAccount(query, google, attempt) {
  const bySubject = () => query('SELECT id FROM login_accounts WHERE google_oidc_subject=?', google.subject).first();
  const linked = await bySubject();
  if (attempt.source === 'profile') {
    const account = await query('SELECT id, email, google_oidc_subject FROM login_accounts WHERE id=?', attempt.account_id).first();
    if (account?.email?.toLowerCase() !== google.email) return { error: 'wrong-email' };
    if ((linked && linked.id !== account.id) || (account.google_oidc_subject && account.google_oidc_subject !== google.subject)) {
      return { error: 'already-linked' };
    }
    if (!linked) {
      await query('UPDATE OR IGNORE login_accounts SET google_oidc_subject=? WHERE id=? AND google_oidc_subject IS NULL',
        google.subject, account.id).run();
      if ((await bySubject())?.id !== account.id) return { error: 'already-linked' };
    }
    return { account: account.id };
  }
  if (linked) return { account: linked.id };
  // An existing password account requires its signed-in session before Google can be linked.
  const existing = await query('SELECT id FROM login_accounts WHERE email=?', google.email).first();
  if (existing) return { error: 'link-required' };

  const account = 'apex-' + randomToken(16);
  const referrer = await resolveReferrer((sql, ...params) => query(sql, ...params).first(), account, {
    referral: attempt.referral,
    legacyReferral: attempt.legacy_referral,
  });
  await query(`INSERT OR IGNORE INTO login_accounts
    (username, id, salt, verifier, email, referred_by, google_oidc_subject) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    account, account, randomToken(16), randomToken(64), google.email, referrer, google.subject).run();
  const created = await bySubject();
  return created ? { account: created.id } : { error: 'link-required' };
}

async function callback(req, url, config, query, token, now) {
  const state = url.searchParams.get('state');
  const cookie = (req.headers.get('cookie') || '').match(/(?:^|; *)apex_google_state=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!state || state !== cookie) return redirect(authPage('login', 'retry'));
  const cleared = authCookie(req, stateCookie, '', 0);
  const attempt = await query('DELETE FROM google_signin_attempts WHERE digest=? AND expires>? RETURNING *',
    await digest(state), now).first();
  if (!attempt) return redirect(authPage('login', 'retry'), [cleared]);

  const error = code => redirect(authPage(attempt.source, code, attempt.return_to), [cleared]);
  if (!config || url.pathname !== new URL(config.redirectUri).pathname) return error('unavailable');
  if (attempt.source === 'profile' && await sessionAccount(query, token, now) !== attempt.account_id) return error('sign-in-first');

  const code = url.searchParams.get('code');
  if (!code || code.length > 2048 || url.searchParams.has('error')) return error('cancelled');
  try {
    const profile = await googleProfile(code, attempt, config);
    if (!profile) return error('verification-failed');
    const result = await identifyAccount(query, profile, attempt);
    if (result.error) return error(result.error);
    const session = await createLoginSession(req, query, result.account, token, now);
    return redirect(attempt.source === 'profile' ? '/profile?google=connected' : attempt.return_to, [session, cleared]);
  } catch {
    return error('retry');
  }
}

export async function handleGoogleAuth(req, env, query, token, now) {
  if (req.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
  const url = new URL(req.url);
  const config = googleConfig(env, url.origin);
  return url.pathname === startPath ? start(req, url, config, query, token, now) : callback(req, url, config, query, token, now);
}
