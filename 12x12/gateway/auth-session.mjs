const utf8 = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const lifetime = 7 * 86400;

export const randomToken = length => hex(crypto.getRandomValues(new Uint8Array(length)));
export const digest = async value => hex(await crypto.subtle.digest('SHA-256', utf8.encode(value)));
export const sessionToken = req => (req.headers.get('cookie') || '').match(/(?:^|; *)apex_session=([a-z0-9]+)(?:;|$)/)?.[1];

export function authCookie(req, name, value, seconds) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + seconds + secure;
}

export async function sessionAccount(query, token, now) {
  if (!token || token === 'off') return null;
  const row = await query('SELECT account_id FROM login_sessions WHERE digest=? AND expires>?', await digest(token), now).first();
  return row?.account_id || null;
}

export async function createLoginSession(req, query, account, token, now) {
  const fresh = randomToken(32);
  await query('DELETE FROM login_sessions WHERE expires<=?', now).run();
  if (token && token !== 'off') await query('DELETE FROM login_sessions WHERE digest=?', await digest(token)).run();
  await query('INSERT INTO login_sessions VALUES(?,?,?)', await digest(fresh), account, now + lifetime).run();
  return authCookie(req, 'apex_session', fresh, lifetime);
}

export function clearLoginSession(req) {
  return authCookie(req, 'apex_session', 'off', lifetime);
}
