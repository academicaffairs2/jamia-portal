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
