/* SIGNING IN.
 *
 * THE SHAPE OF IT
 *   One address for the whole school. Signing in gives the browser a random session id in a cookie that page scripts
 *   cannot read. The database keeps only a hash of that id, and every call is checked against it.
 *
 * WHERE THE PASSWORDS LIVE
 *   A password never reaches the server. The browser turns it into a slow hash (PBKDF2, 600,000 rounds, with a salt that
 *   belongs to that one account) and sends the hash. The server seals what it receives with PORTAL_SECRET, a phrase kept in
 *   Cloudflare and not in the database, and stores the sealed value. So a copy of the database is not a password list.
 *   A temporary password set by an administrator is hashed in the administrator's browser in the same way.
 *
 * HOW LONG A SIGN-IN LASTS (both are settings)
 *   Session Hours (6)   from signing in, whatever happens.
 *   Idle Minutes  (60)  without the PERSON doing anything. The page sends "how long since the person last did something"
 *                       with every call, so the portal's own background calls never keep an unattended screen signed in.
 *
 * FIVE WRONG TRIES lock an account for 15 minutes. Thirty wrong tries from one address lock that address for 10.
 *
 * SIGN-UP CODES (mod/codes.mjs makes them)
 *   A person who has never signed in is given a code instead of a password. On the sign-in card, New User: they type the
 *   code, then choose their own username and password, which signs them in. A code
 *   works once, for 60 days, and using it replaces any old password, so a fresh code also serves as "I forgot everything".
 *   The table keeps the code sealed one way (lookup, to find it) and locked with PORTAL_SECRET (sealed, so an unused code
 *   can be printed again). Wrong codes count against the address like wrong passwords.
 */
import { fail, hmac, sha256, randomHex, sameText, clean, lower, nowIso } from './util.mjs';
import { seedRoles, bumpRoles } from './roles.mjs';

export const MAX_FAILS = 5, LOCK_MIN = 15, IP_FAILS = 30, IP_LOCK_MIN = 10;
const HASH_RE = /^[0-9a-f]{64}$/, SALT_RE = /^[0-9a-f]{32}$/, USER_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;

export function sessionHours(set) { const n = Number(set['Session Hours'] || 6); return n >= 1 && n <= 720 ? n : 6; }
export function idleMinutes(set) { const n = Number(set['Idle Minutes'] || 60); return n >= 5 && n <= 1440 ? n : 60; }

export function secretOf(env) {
  const s = String(env.PORTAL_SECRET || '').trim();                      // a space or line break pasted in with the phrase must not lock the owner out
  if (!s) fail('The site is not finished being set up: the PORTAL_SECRET is missing in Cloudflare.', 503);
  if (s.length < 12) fail('The site is not finished being set up: the PORTAL_SECRET saved in Cloudflare is too short. It must be at least 12 characters.', 503);
  return s;
}
const seal = (env, salt, clientHash) => hmac(secretOf(env), salt + ':' + clientHash);
/** The salt given out for a name that does not exist: always the same for that name, so asking tells an outsider nothing. */
const ghostSalt = async (env, username) => (await hmac(secretOf(env), 'ghost:' + username)).slice(0, 32);

export async function authLog(c, who, result, detail) {
  try { await c.db.run('INSERT INTO auth_log (at, who, result, detail) VALUES (?1, ?2, ?3, ?4)', nowIso(c.now), clean(who, 120), clean(result, 60), clean(detail, 200)); } catch (e) {}
}

/* ---- counters that slow guessing down ---- */
export async function throttled(c, key) { const r = await c.db.one('SELECT n, until FROM throttle WHERE k = ?1', key); return r && r.until > c.now && r.n < 0 ? r.until : 0; }
/** Counts one more against key. Past max within the window, the key is shut for lockMs (n is kept negative while shut). */
export async function strike(c, key, max, windowMs, lockMs) {
  const r = await c.db.one('SELECT n, until FROM throttle WHERE k = ?1', key);
  let n = r && r.until > c.now && r.n > 0 ? r.n + 1 : 1, until = r && r.until > c.now && r.n > 0 ? r.until : c.now + windowMs;
  if (n >= max) { n = -1; until = c.now + lockMs; }
  await c.db.run('INSERT INTO throttle (k, n, until) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET n = excluded.n, until = excluded.until', key, n, until);
  return n < 0;
}

/* ---- cookies and sessions ---- */
export function readCookie(req, name) {
  const m = ('; ' + (req.headers.get('cookie') || '')).match(new RegExp('; ' + name + '=([^;]*)'));
  return m ? m[1] : '';
}
function sessionCookie(c, raw, maxAge) {
  const secure = new URL(c.req.url).protocol === 'https:' ? '; Secure' : '';
  return 'sid=' + raw + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + secure;
}
async function issue(c, userId) {
  const raw = randomHex(32), hours = sessionHours(c.set);
  await c.db.run('INSERT INTO sessions (id_hash, user_id, created, expires, active_at) VALUES (?1, ?2, ?3, ?4, ?3)', await sha256(raw), userId, c.now, c.now + hours * 3600000);
  c.setCookie = sessionCookie(c, raw, hours * 3600);
}
/** Ends every session of a person, except (optionally) the one making this request. */
export async function endSessions(c, userId, keepHash) {
  const r = keepHash ? await c.db.run('DELETE FROM sessions WHERE user_id = ?1 AND id_hash <> ?2', userId, keepHash) : await c.db.run('DELETE FROM sessions WHERE user_id = ?1', userId);
  return r.changes;
}
/** What the session row says about this request: 'ok', or why not. s: the row joined with the user. idleMs: from the page. */
export function sessionState(c, s, idleMs) {
  if (!s) return 'none';
  if (!s.active) return 'off';
  if (s.expires <= c.now) return 'expired';
  const idle = idleMinutes(c.set) * 60000;
  const lastActive = idleMs >= 0 ? c.now - idleMs : s.active_at;        // the page's own count of quiet time, when it sent one
  if (c.now - lastActive > idle) return 'idle';
  s.lastActive = lastActive;
  return 'ok';
}
/** Keeps "last active" in the database, at most once every five minutes per session: a write a call would be wasteful. */
export async function touchSession(c, s) {
  if (s.lastActive - s.active_at < 300000) return;
  try { await c.db.run('UPDATE sessions SET active_at = ?1 WHERE id_hash = ?2', s.lastActive, c.sessionHash); } catch (e) {}
}

/* ------------------------------------------------------------------ the calls that need no session */
/** What the page needs before it decides what to show. */
export async function state(c) {
  if (!c.hasUsers) return { setup: true, signedIn: false };
  if (!c.user) return { setup: false, signedIn: false, why: c.sessionWhy === 'idle' || c.sessionWhy === 'expired' ? c.sessionWhy : '' };
  const cr = await c.db.one('SELECT must_change FROM creds WHERE user_id = ?1', c.user.id);
  return { setup: false, signedIn: true, mustChange: !!(cr && cr.must_change), name: c.user.name, username: c.user.username };
}

function checkNewAccount(o) {
  const name = clean(o.name, 80), username = lower(o.username), email = lower(o.email) || username + '@portal.local';
  if (name.length < 2) fail('Type your name.');
  if (!USER_RE.test(username)) fail('A username is 3 to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.');
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) fail('That email address does not look right.');
  if (!SALT_RE.test(String(o.clientSalt || '')) || !HASH_RE.test(String(o.clientHash || ''))) fail('The password did not arrive properly. Reload the page and try again.');
  return { name: name, username: username, email: email };
}
/** Work other parts add to: what a brand-new site is given besides its roles. Each: async (c) => ... */
export const setupHooks = [];
/** The very first account. Works only while the site has no accounts, and only with the secret phrase from Cloudflare. */
export async function setup(c, o) {
  o = o || {};
  if (c.hasUsers) fail('This site is already set up. Sign in instead.', 409);
  const ipKey = 'setup:' + c.ip;
  if (await throttled(c, ipKey)) fail('Too many tries. Wait ten minutes.', 429);
  if (!sameText(String(o.code || ''), secretOf(c.env))) { await strike(c, ipKey, 5, 600000, 600000); fail('That is not the secret phrase.', 403); }
  const a = checkNewAccount(o), salt = randomHex(16), at = nowIso(c.now);
  await seedRoles(c);
  for (const f of setupHooks) await f(c);                                // what the other pages put into a new site (the classes, for one)
  const dev = await c.db.one(`SELECT id FROM roles WHERE name = 'Developer'`);
  const made = await c.db.run('INSERT INTO users (email, username, name, active, is_owner, created_at) VALUES (?1, ?2, ?3, 1, 1, ?4)', a.email, a.username, a.name, at);
  await c.db.batch([
    c.db.st('INSERT INTO user_roles (user_id, role_id) VALUES (?1, ?2)', [made.id, dev.id]),
    c.db.st('INSERT INTO creds (user_id, client_salt, salt, hash, must_change, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5)', [made.id, o.clientSalt, salt, await seal(c.env, salt, o.clientHash), at])
  ]);
  await bumpRoles(c);
  await authLog(c, a.username, 'SET UP', 'first account');
  await issue(c, made.id);
  return { ok: true, name: a.name };
}

/** The salt for a username, so the browser can do its slow hash. Always answers, whoever asks and whatever the name. */
export async function warm(c, username) {
  const u = lower(username);
  if (!u || u.length > 80) return { salt: await ghostSalt(c.env, 'x') };
  const r = await c.db.one('SELECT cr.client_salt FROM users u JOIN creds cr ON cr.user_id = u.id WHERE u.username = ?1 OR u.email = ?1', u);
  return { salt: r ? r.client_salt : await ghostSalt(c.env, u) };
}

/** user may be a username or an email address. */
export async function login(c, username, clientHash) {
  const name = lower(username), ipKey = 'login:' + c.ip, bad = 'That username or password is not right.';
  if (!name || !HASH_RE.test(String(clientHash || ''))) fail(bad, 401);
  if (await throttled(c, ipKey)) fail('Too many wrong tries from this connection. Wait ten minutes and try again.', 429);
  const u = await c.db.one(`SELECT u.id, u.name, u.username, u.active, cr.salt, cr.hash, cr.must_change, cr.failed, cr.locked_until
    FROM users u LEFT JOIN creds cr ON cr.user_id = u.id WHERE u.username = ?1 OR u.email = ?1`, name);
  if (!u || !u.hash) {                                                 // nobody of that name, or someone with no password: the same answer and about the same work
    await seal(c.env, 'x', String(clientHash));
    await strike(c, ipKey, IP_FAILS, 600000, IP_LOCK_MIN * 60000);
    await authLog(c, name, 'FAILED', 'unknown name'); fail(bad, 401);
  }
  if (u.locked_until > c.now) { await authLog(c, u.username, 'LOCKED', 'tried while locked'); fail('Too many wrong tries. This account is locked for ' + Math.ceil((u.locked_until - c.now) / 60000) + ' more minute(s). ' + ESCALATE, 423); }
  const good = sameText(await seal(c.env, u.salt, String(clientHash)), u.hash);
  if (!good) {
    const failed = (u.locked_until && u.locked_until <= c.now ? 0 : u.failed) + 1, lock = failed >= MAX_FAILS;
    await c.db.run('UPDATE creds SET failed = ?1, locked_until = ?2 WHERE user_id = ?3', lock ? 0 : failed, lock ? c.now + LOCK_MIN * 60000 : 0, u.id);
    await strike(c, ipKey, IP_FAILS, 600000, IP_LOCK_MIN * 60000);
    await authLog(c, u.username, lock ? 'LOCKED' : 'FAILED', lock ? MAX_FAILS + ' wrong tries' : 'wrong password');
    fail(lock ? 'Too many wrong tries. This account is locked for ' + LOCK_MIN + ' minutes. ' + ESCALATE : bad, lock ? 423 : 401);
  }
  if (!u.active) { await authLog(c, u.username, 'REFUSED', 'account switched off'); fail('This account has been switched off. ' + ESCALATE, 403); }
  if (u.failed || u.locked_until) await c.db.run('UPDATE creds SET failed = 0, locked_until = 0 WHERE user_id = ?1', u.id);
  await issue(c, u.id);
  await c.db.run('UPDATE users SET last_seen = ?1 WHERE id = ?2', nowIso(c.now), u.id);
  await authLog(c, u.username, 'OK', '');
  return { ok: true, name: u.name, username: u.username, mustChange: !!u.must_change };
}
export const ESCALATE = 'Ask your Principal. They will escalate it and get it taken care of.';

/* ------------------------------------------------------------------ sign-up codes */
export const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', CODE_LEN = 12, CODE_DAYS = 60;   // no 0/O, 1/I/L: nothing to mistake
/** What a person typed, as the code: capitals, no spaces or dashes. */
export const normCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40);
export const showCode = (v) => normCode(v).replace(/(.{4})(?=.)/g, '$1-');
export const codeLookup = (env, code) => hmac(secretOf(env), 'signup:' + normCode(code));
const USERNAME_RULE = 'A username is 3 to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.';
/** A username someone wants: the rules, and nobody else has it as a username or an email. */
export async function freeName(c, want, selfId) {
  const u = lower(want);
  if (!USER_RE.test(u)) fail(USERNAME_RULE);
  if (await c.db.one('SELECT id FROM users WHERE (username = ?1 OR email = ?1) AND id <> ?2', u, Number(selfId) || 0)) fail('That username is already taken. Try another, for example with your middle name or a number.');
  return u;
}
/** The person a code belongs to, or a refusal. A wrong code counts against the address. */
async function codeOwner(c, code) {
  const ipKey = 'signup:' + c.ip, norm = normCode(code), bad = 'That code is not right. Check it against the paper you were given.';
  if (await throttled(c, ipKey)) fail('Too many wrong codes from this connection. Wait ten minutes and try again.', 429);
  if (norm.length !== CODE_LEN) { await strike(c, ipKey, IP_FAILS, 600000, IP_LOCK_MIN * 60000); fail(norm.length < CODE_LEN ? 'A code has ' + CODE_LEN + ' letters and numbers. Check that none is missing.' : bad, 400); }
  const r = await c.db.one(`SELECT sc.user_id, sc.expires, u.name, u.username, u.active, u.is_owner, u.campus, u.grade, (cr.user_id IS NOT NULL) AS had
    FROM signup_codes sc JOIN users u ON u.id = sc.user_id LEFT JOIN creds cr ON cr.user_id = u.id WHERE sc.lookup = ?1`, await codeLookup(c.env, norm));
  if (!r) { await strike(c, ipKey, IP_FAILS, 600000, IP_LOCK_MIN * 60000); await authLog(c, 'code', 'FAILED', 'unknown sign-up code'); fail(bad, 401); }
  if (r.expires <= c.now) fail('That code has run out. ' + ESCALATE.replace('escalate it and get it taken care of', 'give you a new one'), 410);
  if (!r.active || r.is_owner) fail('This account has been switched off. ' + ESCALATE, 403);
  return r;
}
/** Step one of New User: whose code this is. Nothing is changed. */
export async function codeCheck(c, code) {
  const r = await codeOwner(c, code);
  return { ok: true, name: r.name, first: String(r.name || '').split(' ')[0], campus: r.campus, grade: r.grade, username: r.username, had: !!r.had };
}
/** Step two: the person's own username and password (hashed in the browser). The code is used up and they are signed in. */
export async function codeClaim(c, o) {
  o = o || {};
  if (!SALT_RE.test(String(o.clientSalt || '')) || !HASH_RE.test(String(o.clientHash || ''))) fail('The password did not arrive properly. Reload the page and try again.');
  const r = await codeOwner(c, o.code), uname = await freeName(c, o.username, r.user_id), at = nowIso(c.now), salt = randomHex(16);
  const was = r.username;
  await c.db.batch([
    c.db.st('UPDATE users SET username = ?1, last_seen = ?2 WHERE id = ?3', [uname, at, r.user_id]),
    c.db.st(`INSERT INTO creds (user_id, client_salt, salt, hash, must_change, failed, locked_until, updated_at) VALUES (?1, ?2, ?3, ?4, 0, 0, 0, ?5)
      ON CONFLICT(user_id) DO UPDATE SET client_salt = excluded.client_salt, salt = excluded.salt, hash = excluded.hash, must_change = 0, failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
      [r.user_id, o.clientSalt, salt, await seal(c.env, salt, o.clientHash), at]),
    c.db.st('DELETE FROM signup_codes WHERE user_id = ?1', [r.user_id]),
    c.db.st('DELETE FROM sessions WHERE user_id = ?1', [r.user_id])       // an old password's sessions end with it
  ]);
  await authLog(c, uname, 'SIGNED UP', r.had ? 'with a code (replaced the old password)' : 'with a code' + (was !== uname ? ', username ' + was + ' chosen as ' + uname : ''));
  await issue(c, r.user_id);
  return { ok: true, name: r.name, username: uname, mustChange: false };
}

/** The signed-in person chooses a new username. Their current password confirms it. Only one place keeps a username, so
 *  every page shows the new one at once; their password and sessions are not touched. */
export async function changeUsername(c, o) {
  o = o || {};
  if (!c.user) fail('Sign in first.', 401);
  if (!HASH_RE.test(String(o.currentHash || ''))) fail('The password did not arrive properly. Reload the page and try again.');
  const cr = await c.db.one('SELECT salt, hash FROM creds WHERE user_id = ?1', c.user.id);
  if (!cr) fail('This account has no password yet. ' + ESCALATE);
  if (await throttled(c, 'pw:' + c.user.id)) fail('Too many wrong tries. Wait ' + LOCK_MIN + ' minutes.', 429);
  if (!sameText(await seal(c.env, cr.salt, o.currentHash), cr.hash)) {
    const locked = await strike(c, 'pw:' + c.user.id, MAX_FAILS, 900000, LOCK_MIN * 60000);
    await authLog(c, c.user.username, 'FAILED', 'wrong password on username change');
    fail(locked ? 'Too many wrong tries. Wait ' + LOCK_MIN + ' minutes.' : 'The password is not right.', 401);
  }
  const uname = await freeName(c, o.username, c.user.id);
  if (uname === lower(c.user.username)) fail('That is already your username.');
  await c.db.run('UPDATE users SET username = ?1 WHERE id = ?2', uname, c.user.id);
  await authLog(c, uname, 'USERNAME CHANGED', 'from ' + c.user.username);
  return { ok: true, username: uname };
}

export async function logout(c) {
  if (c.sessionHash) { await c.db.run('DELETE FROM sessions WHERE id_hash = ?1', c.sessionHash); if (c.user) await authLog(c, c.user.username, 'SIGNED OUT', ''); }
  c.setCookie = 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
  return { ok: true };
}

/** The signed-in person changes their own password. Every other device of theirs is signed out.
 *  o: { currentHash, clientSalt, clientHash }: the new salt and hash are made in the browser. */
export async function changePassword(c, o) {
  o = o || {};
  if (!c.user) fail('Sign in first.', 401);
  if (!SALT_RE.test(String(o.clientSalt || '')) || !HASH_RE.test(String(o.clientHash || '')) || !HASH_RE.test(String(o.currentHash || ''))) fail('The password did not arrive properly. Reload the page and try again.');
  const cr = await c.db.one('SELECT client_salt, salt, hash, failed FROM creds WHERE user_id = ?1', c.user.id);
  if (!cr) fail('This account has no password to change. ' + ESCALATE);
  if (await throttled(c, 'pw:' + c.user.id)) fail('Too many wrong tries. Wait ' + LOCK_MIN + ' minutes.', 429);
  if (!sameText(await seal(c.env, cr.salt, o.currentHash), cr.hash)) {
    const locked = await strike(c, 'pw:' + c.user.id, MAX_FAILS, 900000, LOCK_MIN * 60000);
    await authLog(c, c.user.username, 'FAILED', 'wrong current password on change');
    fail(locked ? 'Too many wrong tries. Wait ' + LOCK_MIN + ' minutes.' : 'The current password is not right.', 401);
  }
  if (o.clientSalt === cr.client_salt && sameText(await seal(c.env, cr.salt, o.clientHash), cr.hash)) fail('Choose a password that is different from the current one.');
  const salt = randomHex(16);
  await c.db.run('UPDATE creds SET client_salt = ?1, salt = ?2, hash = ?3, must_change = 0, failed = 0, locked_until = 0, updated_at = ?4 WHERE user_id = ?5',
    o.clientSalt, salt, await seal(c.env, salt, o.clientHash), nowIso(c.now), c.user.id);
  const ended = await endSessions(c, c.user.id, c.sessionHash);
  await authLog(c, c.user.username, 'PASSWORD CHANGED', ended ? ended + ' other session(s) ended' : '');
  return { ok: true, otherSessionsEnded: ended > 0 };
}

/** An administrator sets or resets someone's password (the page hashes it; see the top of this file).
 *  Returns nothing secret. The caller has already been checked for the right to do it. */
export async function putPassword(c, userId, clientSalt, clientHash, mustChange) {
  if (!SALT_RE.test(String(clientSalt || '')) || !HASH_RE.test(String(clientHash || ''))) fail('The password did not arrive properly. Reload the page and try again.');
  const salt = randomHex(16), at = nowIso(c.now);
  await c.db.run(`INSERT INTO creds (user_id, client_salt, salt, hash, must_change, failed, locked_until, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, ?6)
    ON CONFLICT(user_id) DO UPDATE SET client_salt = excluded.client_salt, salt = excluded.salt, hash = excluded.hash, must_change = excluded.must_change, failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
    userId, clientSalt, salt, await seal(c.env, salt, clientHash), mustChange ? 1 : 0, at);
  await endSessions(c, userId, c.user && c.user.id === userId ? c.sessionHash : '');
}

/** The same for several people at once (first passwords for a campus of students): two statements however many there are.
 *  rows: [{ userId, clientSalt, clientHash }]. Everyone in the list is signed out. */
export async function putPasswords(c, rows, mustChange) {
  const at = nowIso(c.now), list = [];
  for (const r of rows) {
    if (!SALT_RE.test(String(r.clientSalt || '')) || !HASH_RE.test(String(r.clientHash || ''))) fail('A password did not arrive properly. Reload the page and try again.');
    const salt = randomHex(16);
    list.push({ id: r.userId, cs: r.clientSalt, s: salt, h: await seal(c.env, salt, r.clientHash) });
  }
  const js = JSON.stringify(list);
  await c.db.batch([
    c.db.st(`INSERT INTO creds (user_id, client_salt, salt, hash, must_change, failed, locked_until, updated_at) SELECT value->>'id', value->>'cs', value->>'s', value->>'h', ?2, 0, 0, ?3 FROM json_each(?1) WHERE true
      ON CONFLICT(user_id) DO UPDATE SET client_salt = excluded.client_salt, salt = excluded.salt, hash = excluded.hash, must_change = excluded.must_change, failed = 0, locked_until = 0, updated_at = excluded.updated_at`, [js, mustChange ? 1 : 0, at]),
    c.db.st(`DELETE FROM sessions WHERE user_id IN (SELECT value->>'id' FROM json_each(?1))`, [js])
  ]);
}

/** Housekeeping, once an hour: sessions and counters that have run out, and sign-in records older than 90 days. */
export async function sweep(c) {
  await c.db.batch([
    c.db.st('DELETE FROM sessions WHERE expires < ?1', [c.now]),
    c.db.st('DELETE FROM throttle WHERE until < ?1', [c.now]),
    c.db.st('DELETE FROM auth_log WHERE at < ?1', [nowIso(c.now - 90 * 86400000)])
  ]);
}
