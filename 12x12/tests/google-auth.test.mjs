import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticate } from '../gateway/auth.mjs';
import { localDB } from '../gateway/local-db.mjs';

const origin = 'https://fixture.example';
const password = 'Local-only-fixture-password';

function setup() {
  const DB = localDB(':memory:');
  const env = { DB, GOOGLE_CLIENT_ID: 'fixture-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fixture-secret' };
  const query = (sql, ...args) => DB.prepare(sql).bind(...args);
  const call = (path, { cookie, data } = {}) => authenticate(new Request(origin + '/api/' + path, {
    method: data ? 'POST' : 'GET',
    headers: { origin, ...(cookie && { cookie }), ...(data && { 'content-type': 'application/json' }) },
    body: data ? JSON.stringify(data) : undefined,
  }), env, null, 'selfhost', 'fixture-ip');
  const firstCookie = response => response.headers.getSetCookie()[0].split(';')[0];
  const start = async (queryString = '', session) => {
    const response = await call('auth/google?' + queryString, { cookie: session });
    assert.equal(response.status, 303);
    const authorization = new URL(response.headers.get('Location'));
    assert.equal(authorization.origin, 'https://accounts.google.com');
    const state = authorization.searchParams.get('state');
    assert.ok(state && authorization.searchParams.get('code_challenge'));
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    assert.match(response.headers.get('Set-Cookie'), /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
    return { state, cookie: [firstCookie(response), session].filter(Boolean).join('; '), authorization };
  };
  const finish = (attempt, cookie = attempt.cookie) => call(
    'auth/google/callback?code=fixture-code&state=' + attempt.state, { cookie },
  );
  const register = async email => {
    const response = await call('register', { data: { email, password } });
    assert.equal(response.status, 200);
    return firstCookie(response);
  };
  return { env, query, call, start, finish, register, firstCookie };
}

function mockGoogle(t, profile) {
  let calls = 0;
  let tokenFields;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.method, 'POST');
      tokenFields = options.body;
      return Response.json({ token_type: 'Bearer', access_token: 'fixture-access-token' });
    }
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
    assert.equal(options.headers.Authorization, 'Bearer fixture-access-token');
    return Response.json(profile);
  });
  return { calls: () => calls, fields: () => tokenFields };
}

test('Google creates one verified account with referral attribution and a normal session', async t => {
  const s = setup();
  const sponsorSession = await s.register('sponsor@example.test');
  const { user: sponsor } = await s.call('status', { cookie: sponsorSession });
  s.query(`INSERT INTO receipts (id,user_id,payout,amount,referrer,receiver,factory,vault,created,stage)
    VALUES ('fixture-receipt', ?, '0', 100000000, 'ref', 'fixture', 'factory', 'vault', 0, 'active')`, sponsor).run();
  const google = mockGoogle(t, { sub: 'fixture-subject', email: 'Investor@example.test', email_verified: true });
  const attempt = await s.start('source=register&next=%2Fplan&' + new URLSearchParams({ r: sponsor }));
  const reply = await s.finish(attempt);
  assert.equal(reply.headers.get('Location'), '/plan');
  assert.equal(google.fields().get('redirect_uri'), origin + '/api/auth/google/callback');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(google.fields().get('code_verifier')));
  assert.equal(Buffer.from(hash).toString('base64url'), attempt.authorization.searchParams.get('code_challenge'));
  assert.equal(reply.headers.getSetCookie().length, 2);
  assert.match(reply.headers.getSetCookie()[1], /apex_google_state=;.*Max-Age=0/);
  const { user } = await s.call('status', { cookie: s.firstCookie(reply) });
  assert.ok(user);
  const account = await s.query('SELECT email,referred_by FROM login_accounts WHERE id=?', user).first();
  assert.equal(account.email, 'investor@example.test');
  assert.equal(account.referred_by, sponsor);

  const repeat = await s.finish(await s.start('source=login'));
  assert.equal((await s.call('status', { cookie: s.firstCookie(repeat) })).user, user);
  assert.equal(s.query('SELECT COUNT(*) AS total FROM login_accounts WHERE google_oidc_subject=?', 'fixture-subject').first().total, 1);
});

test('Google callback binds the browser cookie, consumes state once, and rejects unverified email', async t => {
  const s = setup();
  const google = mockGoogle(t, { sub: 'fixture-subject', email: 'investor@example.test', email_verified: false });
  const attempt = await s.start('source=register&next=https%3A%2F%2Fother.example');
  const wrongBrowser = await s.finish(attempt, 'apex_google_state=' + '0'.repeat(64));
  assert.equal(wrongBrowser.headers.get('Location'), '/login?google=retry');
  assert.equal(google.calls(), 0);

  const failed = await s.finish(attempt);
  assert.equal(failed.headers.get('Location'), '/register?google=verification-failed');
  assert.equal(google.calls(), 2);
  const replay = await s.finish(attempt);
  assert.equal(replay.headers.get('Location'), '/login?google=retry');
  assert.equal(google.calls(), 2);
  assert.equal(s.query('SELECT COUNT(*) AS total FROM login_accounts').first().total, 0);
});

test('existing Google email requires signing into the original 12x12 account before linking', async t => {
  const s = setup();
  const session = await s.register('existing@example.test');
  const { user: original } = await s.call('status', { cookie: session });
  const profile = { sub: 'fixture-subject', email: 'existing@example.test', email_verified: true };
  const google = mockGoogle(t, profile);
  assert.equal((await s.finish(await s.start())).headers.get('Location'), '/login?google=link-required');
  assert.equal((await s.call('auth/google?source=profile')).headers.get('Location'), '/login?google=sign-in-first&next=%2Fprofile');

  const attempt = await s.start('source=profile', session);
  const before = google.calls();
  const result = await s.finish(attempt, attempt.cookie.split('; ')[0]);
  assert.equal(result.headers.get('Location'), '/profile?google=sign-in-first');
  assert.equal(google.calls(), before);

  profile.email = 'different@example.test';
  assert.equal((await s.finish(await s.start('source=profile', session))).headers.get('Location'), '/profile?google=wrong-email');
  profile.email = 'existing@example.test';
  const linked = await s.finish(await s.start('source=profile', session));
  assert.equal(linked.headers.get('Location'), '/profile?google=connected');
  const login = await s.finish(await s.start());
  assert.equal((await s.call('status', { cookie: s.firstCookie(login) })).user, original);
  assert.equal(s.query('SELECT COUNT(*) AS total FROM login_accounts').first().total, 1);
  const passwordLogin = await s.call('login', { data: { email: profile.email, password } });
  assert.equal(passwordLogin.status, 200);
});

test('Google accepts an existing same-origin callback alias and shows a fallback when unavailable', async () => {
  const s = setup();
  s.env.GOOGLE_REDIRECT_URI = origin + '/api/auth/callback/google';
  const { authorization } = await s.start();
  assert.equal(authorization.searchParams.get('redirect_uri'), s.env.GOOGLE_REDIRECT_URI);
  s.env.GOOGLE_REDIRECT_URI = 'https://other.example/api/auth/callback/google';
  assert.equal((await s.call('auth/google?source=register')).headers.get('Location'), '/register?google=unavailable');
  delete s.env.GOOGLE_REDIRECT_URI;
  delete s.env.GOOGLE_CLIENT_SECRET;
  assert.equal((await s.call('auth/google?source=register')).headers.get('Location'), '/register?google=unavailable');
});
