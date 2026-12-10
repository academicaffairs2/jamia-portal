// What every test file shares: a browser-like client with its own cookies, the password hash, and the pass/fail count.
import { pbkdf2Sync, randomBytes } from 'node:crypto';

export const BASE = process.env.PORTAL_URL || 'http://localhost:8788';
export const SECRET = 'local-test-secret-phrase';
let pass = 0, failed = 0;
export function ok(name, cond, extra) {
  if (cond) pass++;
  else { failed++; console.log('FAIL ' + name + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra).slice(0, 600))); }
}
export function done(label) { console.log((label ? label + ': ' : '') + pass + ' passed, ' + failed + ' failed'); if (failed) process.exitCode = 1; }

/** The browser's slow hash. The server never checks the number of rounds, so the tests use few. */
export const pw = (password, salt) => pbkdf2Sync(String(password), Buffer.from(salt, 'hex'), 1000, 32, 'sha256').toString('hex');
export const newSalt = () => randomBytes(16).toString('hex');

let ipSeq = 10;
/** One browser. ip: every client gets its own address unless one is given, so one test's wrong tries never lock another's. */
export function client(ip) {
  const me = { cookie: '', ip: ip || '10.0.0.' + (++ipSeq), idle: 0 };
  async function post(path, body, headers) {
    const r = await fetch(BASE + path, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json', 'x-jtm': '1', 'cf-connecting-ip': me.ip }, me.cookie ? { cookie: me.cookie } : {}, headers || {}), body: JSON.stringify(body || {}) });
    const sc = r.headers.get('set-cookie'); if (sc) { const m = sc.match(/sid=([^;]*)/); me.cookie = m && m[1] ? 'sid=' + m[1] : ''; }
    let j = null; try { j = await r.json(); } catch (e) {}
    return { status: r.status, body: j || {}, setCookie: sc || '' };
  }
  me.post = post;
  me.open = (name, ...args) => post('/api/open/' + name, { args: args, idle: me.idle });
  /** The answer's value, or throws the server's message. */
  me.call = async (fn, ...args) => { const r = await post('/api/call', { fn: fn, args: args, idle: me.idle }); if (!r.body.ok) { const e = new Error(r.body.error || 'failed'); e.status = r.status; e.code = r.body.code; throw e; } return r.body.v; };
  /** The server's refusal as text ('' when it did not refuse). */
  me.why = async (fn, ...args) => { try { await me.call(fn, ...args); return ''; } catch (e) { return e.message + ' [' + e.status + (e.code ? ' ' + e.code : '') + ']'; } };
  me.signIn = async (username, password) => {
    const s = (await me.open('warm', username)).body.v.salt;
    return me.open('login', username, pw(password, s));
  };
  return me;
}
/** A password ready for setUserPassword or setup: a fresh salt and its hash. */
export function sealed(password) { const s = newSalt(); return { clientSalt: s, clientHash: pw(password, s) }; }

/** A new site set up with its Developer signed in. -> the Developer's client */
export async function setupSite() {
  const dev = client();
  for (let i = 0; i < 6; i++) { const st = await dev.open('state'); if (st.body.ok) break; await new Promise((r) => setTimeout(r, 300)); }
  const r = await dev.open('setup', Object.assign({ code: SECRET, name: 'Dev One', username: 'dev', email: 'dev@example.test' }, sealed('Developer-Pass-1')));
  if (!r.body.ok) throw new Error('setup failed: ' + JSON.stringify(r.body));
  return dev;
}
/** A person made through Roles & Users' own calls is tested elsewhere; this one goes straight into the tables. */
export async function person(dev, name, username, roleName, extra, password) {
  const u = await dev.call('dbAddRow', 'users', Object.assign({ email: username + '@example.test', username: username, name: name, created_at: '2026-12-10T00:00:00Z' }, extra || {}));
  for (const rn of [].concat(roleName)) {
    const role = (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + rn.replace(/'/g, "''") + "'")).rows[0];
    await dev.call('dbAddRow', 'user_roles', { user_id: u.row.id, role_id: role.id });
  }
  await dev.call('setUserPassword', username + '@example.test', sealed(password || 'Test-Pass-1'), '', false);
  const cl = client(); const r = await cl.signIn(username, password || 'Test-Pass-1');
  if (r.status !== 200) throw new Error('could not sign in as ' + username + ': ' + JSON.stringify(r.body));
  return cl;
}
export const ROLE = { P: (c) => 'Principal (Jamia tul Madinah ' + c + ')', T: (c) => 'Teacher (Jamia tul Madinah ' + c + ')', S: (c) => 'Student (Jamia tul Madinah ' + c + ')', ST: (c) => 'Staff (Jamia tul Madinah ' + c + ')',
  TU: (c) => 'Tutor (Jamia tul Madinah ' + c + ')', A: (c) => 'Alumni (Jamia tul Madinah ' + c + ')', SUP: 'Jamia tul Madinah USA Supervisor', REP: 'Taleemi Umoor Representative' };
