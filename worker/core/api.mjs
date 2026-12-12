/* THE GATEWAY EVERY CALL GOES THROUGH.
 *
 * EVERY call the page can make is listed in the registry, with what it costs to make it. A name that is not listed
 * cannot be called at all. That is deliberate: a new server function is unreachable until it is registered with a rule,
 * so forgetting a permission check breaks it loudly instead of leaking quietly.
 *
 *   rule: ['Page name', 'view' | 'edit']   the role must have at least that much of that page
 *         'session'                        any signed-in person
 *         'dev'                            the Developer alone, as themselves
 *   rule: (args...) => one of the above   when the page depends on what is asked for
 *   write: true      it changes something under a 'view' or 'session' rule: refused, like every 'edit', during a preview
 *   preview: true    it may run during a preview even though it writes (leaving the preview, for one)
 */
import { UserError, fail, json, sha256, nowIso, clean, lower } from './util.mjs';
import { ensureSchema, dbOf } from './db.mjs';
import * as auth from './auth.mjs';
import { whoIs, can, isDev } from './roles.mjs';

export const registry = {};
export function register(defs) {
  Object.keys(defs).forEach((k) => { if (registry[k]) throw new Error('Registered twice: ' + k); registry[k] = defs[k]; });
}
export const jobs = { five: [], hourly: [] };                           // timed work: functions (c) => promise

const setMem = { ver: null, map: null };
/** Everything a request needs to know before any rule is applied: the versions, the settings, and who is asking. */
export async function context(env, req) {
  await ensureSchema(env);
  const db = dbOf(env), now = Date.now(), raw = req ? auth.readCookie(req, 'sid') : '';
  const c = { env: env, db: db, req: req, now: now, ip: req ? (req.headers.get('cf-connecting-ip') || 'local') : 'job', user: null, me: null, set: {}, roleVer: '0', setVer: '0', sessionHash: '', sessionWhy: 'none', hasUsers: true, setCookie: '' };
  const list = [db.st('SELECT k, v FROM meta')];
  if (raw && /^[0-9a-f]{64}$/.test(raw)) {
    c.sessionHash = await sha256(raw);
    list.push(db.st(`SELECT s.user_id, s.expires, s.active_at, u.id, u.email, u.username, u.name, u.active, u.is_owner, u.campus, u.program, u.grade, u.tab_override, u.notes, u.theme,
      u.active_role, u.preview_role, u.preview_user, cr.must_change FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN creds cr ON cr.user_id = u.id WHERE s.id_hash = ?1`, [c.sessionHash]));
    // the person's roles travel in the same journey, so every request starts with one trip to the database and not two
    list.push(db.st('SELECT r.name FROM sessions s JOIN user_roles ur ON ur.user_id = s.user_id JOIN roles r ON r.id = ur.role_id WHERE s.id_hash = ?1 ORDER BY r.sort, r.id', [c.sessionHash]));
  } else list.push(db.st('SELECT id FROM users LIMIT 1'));
  const out = await db.batch(list);
  (out[0].results || []).forEach((m) => { if (m.k === 'role_ver') c.roleVer = m.v; if (m.k === 'set_ver') c.setVer = m.v; });
  if (setMem.ver !== c.setVer || !setMem.map) {
    const m = {}; (await db.all('SELECT key, value FROM settings')).forEach((r) => { m[r.key] = r.value; });
    setMem.ver = c.setVer; setMem.map = m;
  }
  c.set = setMem.map;
  if (c.sessionHash) {
    const s = (out[1].results || [])[0] || null;
    c.sessionRow = s; c.sessionRoles = (out[2].results || []).map((r) => r.name);
  } else c.hasUsers = (out[1].results || []).length > 0;
  return c;
}
/** Decides whether the session stands, now that the page has said how long the person has been quiet. */
async function admit(c, idleMs) {
  const s = c.sessionRow;
  c.sessionWhy = auth.sessionState(c, s, idleMs);
  if (c.sessionWhy !== 'ok') {
    if (s && (c.sessionWhy === 'expired' || c.sessionWhy === 'idle' || c.sessionWhy === 'off')) { try { await c.db.run('DELETE FROM sessions WHERE id_hash = ?1', c.sessionHash); } catch (e) {} }
    return false;
  }
  c.user = { id: s.id, email: lower(s.email), username: s.username, name: s.name || '', active: !!s.active, isOwner: !!s.is_owner, campus: s.campus || '', program: s.program || '', grade: s.grade || '',
    tabs: String(s.tab_override || '').split(',').map((x) => x.trim()).filter(Boolean), notes: s.notes || '', theme: s.theme || '', activeRole: s.active_role || '', previewRole: s.preview_role || '',
    previewUser: lower(s.preview_user || ''), roles: null, mustChange: !!s.must_change };
  c.user.roles = c.sessionRoles || [];
  await auth.touchSession(c, s);
  return true;
}

/** Records a change made by an administrator: what the line was before, and after. Never stops the change itself. */
export async function audit(c, action, tbl, rowId, before, after, note) {
  try {
    const me = c.me || {};
    const r = await c.db.run('INSERT INTO audit (at, user_email, user_name, role, action, tbl, row_id, before, after, note) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)',
      nowIso(c.now), c.user ? c.user.email : '', c.user ? c.user.name : '', (me.roles || []).join(', '), clean(action, 60), clean(tbl, 60), clean(rowId, 120),
      before === undefined || before === null ? null : JSON.stringify(before), after === undefined || after === null ? null : JSON.stringify(after), clean(note, 300));
    return r.id;
  } catch (e) { return 0; }
}
/** Changes settings and tells every running copy of the server to read them again. */
export async function saveSettings(c, obj) {
  const keys = Object.keys(obj); if (!keys.length) return;
  const at = nowIso(c.now), v = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const list = keys.map((k) => c.db.st('INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [k, String(obj[k]), at]));
  list.push(c.db.st(`INSERT INTO meta (k, v) VALUES ('set_ver', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, [v]));
  await c.db.batch(list);
  c.setVer = v; setMem.map = null; c.set = Object.assign({}, c.set, obj);
}
export async function bumpSettings(c) {
  const v = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await c.db.run(`INSERT INTO meta (k, v) VALUES ('set_ver', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, v);
  c.setVer = v; setMem.map = null;
}

/* Every answer says what it cost: milliseconds on the server (nearly all of it waiting for the database), journeys to the
   database, statements, rows read, rows written. The page keeps these for the Developer's Speed screen (core.js). */
function reply(c, body, status) {
  const h = {}; if (c && c.setCookie) h['set-cookie'] = c.setCookie;
  if (c && c.db) h['x-jtm-cost'] = [Math.max(0, Date.now() - c.now), c.db.trips | 0, c.db.n | 0, c.db.rr | 0, c.db.rw | 0].join(';');
  return json(body, status, h);
}
function refuse(c, e) {
  if (e instanceof UserError) return reply(c, e.code ? { ok: false, error: e.message, code: e.code } : { ok: false, error: e.message }, e.status || 400);
  const ref = Math.random().toString(36).slice(2, 8);
  console.error('portal error ' + ref, e && e.stack ? e.stack : e);
  return reply(c, { ok: false, error: 'Something went wrong on the server. Try again. If it keeps happening, tell the Developer and give this reference: ' + ref + '.' }, 500);
}
/** A request that changes anything must come from the portal's own pages: the header a page script adds, and the same origin. */
function ownPage(req) {
  if (req.headers.get('x-jtm') !== '1') return false;
  const o = req.headers.get('origin'); if (!o) return true;
  try { return new URL(o).host === new URL(req.url).host; } catch (e) { return false; }
}
async function body(req) { try { const t = await req.text(); if (t.length > 2000000) fail('That is too much to send at once.', 413); return t ? JSON.parse(t) : {}; } catch (e) { if (e instanceof UserError) throw e; fail('The request could not be read.', 400); } }

const OPEN = { state: (c) => auth.state(c), setup: (c, a) => auth.setup(c, a[0]), warm: (c, a) => auth.warm(c, a[0]), login: (c, a) => auth.login(c, a[0], a[1]),
  logout: (c) => auth.logout(c), changePassword: (c, a) => auth.changePassword(c, a[0]), changeUsername: (c, a) => auth.changeUsername(c, a[0]),
  codeCheck: (c, a) => auth.codeCheck(c, a[0]), codeClaim: (c, a) => auth.codeClaim(c, a[0]) };
/** Calls that need no sign-in, added by a module (the public admission form): name -> (c, args) => value. Each one must
 *  guard itself (rate limits, sizes), because anyone on the internet can make it. */
export const openCalls = {};

/** FILES. A file is too large for one question-and-answer, so it travels in parts through a door of its own:
 *    GET  /api/file/<name>/<id>?n=<part>   one part comes down
 *    POST /api/file/<name>?...             one part goes up
 *  Each part travels as base64 text and is stored as that text. The server never turns it into bytes or back: the browser does
 *  that work, which keeps a part well inside the few milliseconds of processing a request is allowed on Cloudflare's free plan.
 *  A module puts its name in fileDoors with { tab, get(c, id, url) -> text, put(c, url, text) }. The same sign-in, the same idle
 *  rule and the same page rule apply as everywhere else; sending needs 'edit', and is refused during a preview. */
export const fileDoors = {};
const FILE_PART_MAX = 1100000;
async function handleFile(env, req) {
  let c = null;
  try {
    const url = new URL(req.url), bits = url.pathname.slice(10).split('/'), door = Object.prototype.hasOwnProperty.call(fileDoors, bits[0]) ? fileDoors[bits[0]] : null;
    if (!door || (req.method !== 'GET' && req.method !== 'POST')) return json({ ok: false, error: 'Not found.' }, 404);
    if (req.method === 'POST' && !ownPage(req)) return json({ ok: false, error: 'This request did not come from the portal.' }, 403);
    c = await context(env, req);
    if (!c.hasUsers || !c.sessionHash || !(await admit(c, -1))) return reply(c, { ok: false, error: 'Sign in to continue.', code: 'signin' }, 401);
    if (c.user.mustChange) return reply(c, { ok: false, error: 'Choose a new password first.', code: 'mustchange' }, 403);
    const me = await whoIs(c), v = can(me, door.tab);
    if (v === 'none') fail('You do not have access to ' + door.tab + '.', 403);
    if (req.method === 'GET') {
      const text = await door.get(c, bits[1] || '', url);
      return new Response(text, { status: 200, headers: Object.assign({ 'content-type': 'text/plain; charset=us-ascii', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex' }, c.setCookie ? { 'set-cookie': c.setCookie } : {}) });
    }
    if (v !== 'edit') fail('You can only view ' + door.tab + ', not change it.', 403);
    if (me.previewing) fail('You are looking through a preview, so nothing can be changed. Leave the preview first.', 403);
    const len = Number(req.headers.get('content-length')) || 0; if (len > FILE_PART_MAX) fail('That part of the file is too large.', 413);
    const text = await req.text(); if (text.length > FILE_PART_MAX) fail('That part of the file is too large.', 413);
    return reply(c, { ok: true, v: await door.put(c, url, text) });
  } catch (e) { return refuse(c, e); }
}
export async function handleApi(env, req) {
  let c = null;
  try {
    const url = new URL(req.url), path = url.pathname;
    if (path.indexOf('/api/file/') === 0) return handleFile(env, req);
    if (req.method !== 'POST') return json({ ok: false, error: 'Not found.' }, 404);
    if (!ownPage(req)) return json({ ok: false, error: 'This request did not come from the portal.' }, 403);
    const b = await body(req), args = Array.isArray(b.args) ? b.args : [], idle = Number(b.idle);
    c = await context(env, req);
    const idleMs = isFinite(idle) && idle >= 0 ? idle : -1;

    if (path.indexOf('/api/open/') === 0) {
      const name = path.slice(10), own = (o) => Object.prototype.hasOwnProperty.call(o, name), fn = own(OPEN) ? OPEN[name] : own(openCalls) ? openCalls[name] : null;
      if (!fn) return json({ ok: false, error: 'Not found.' }, 404);
      if (c.sessionHash) await admit(c, idleMs);
      return reply(c, { ok: true, v: await fn(c, args) });
    }
    if (path !== '/api/call') return json({ ok: false, error: 'Not found.' }, 404);
    if (!c.hasUsers) return reply(c, { ok: false, error: 'The site has not been set up yet.', code: 'setup' }, 401);
    if (!c.sessionHash || !(await admit(c, idleMs))) {
      const why = c.sessionWhy === 'idle' ? 'You were signed out after being away for a while.' : c.sessionWhy === 'expired' ? 'Your sign-in has run out. Sign in again.' : 'Sign in to continue.';
      return reply(c, { ok: false, error: why, code: 'signin', why: c.sessionWhy }, 401);
    }
    if (c.user.mustChange) return reply(c, { ok: false, error: 'Choose a new password first.', code: 'mustchange' }, 403);
    const name = String(b.fn || ''), def = Object.prototype.hasOwnProperty.call(registry, name) ? registry[name] : null;
    if (!def) return reply(c, { ok: false, error: 'The portal does not know that request (' + clean(name, 40) + ').' }, 404);
    const me = await whoIs(c), rule = typeof def.rule === 'function' ? def.rule.apply(null, args) : def.rule;   // a rule may depend on what is asked for (which programme's page)
    if (rule === 'dev') { if (!isDev(me)) fail('Only the Developer can do that.', 403); }
    else if (Array.isArray(rule)) {
      const v = can(me, rule[0]);
      if (v === 'none') fail('You do not have access to ' + rule[0] + '.', 403);
      if (rule[1] === 'edit' && v !== 'edit') fail('You can only view ' + rule[0] + ', not change it.', 403);
    } else if (rule !== 'session') fail('That request has no rule.', 500);
    const writes = def.write || (Array.isArray(rule) && rule[1] === 'edit');
    if (me.previewing && writes && !def.preview) fail('You are looking through a preview, so nothing can be changed. Leave the preview first.', 403);
    const v = await def.run(c, ...args);
    if (c.db.n > QUERY_WARN) console.warn('MANY QUERIES ' + c.db.n + ' in ' + name);   // the free plan stops a request at 50
    return reply(c, { ok: true, v: v });
  } catch (e) { if (c && c.db && c.db.n > QUERY_WARN) console.warn('MANY QUERIES ' + c.db.n + ' in a refused request'); return refuse(c, e); }
}
const QUERY_WARN = 40;

/** Timed work. which: 'five' | 'hourly'. One failing job never stops the others. */
export async function runJobs(env, which) {
  const c = await context(env, null);
  for (const job of jobs[which] || []) { try { await job(c); } catch (e) { console.error('job failed', e && e.stack ? e.stack : e); } }
  if (c.db.n > QUERY_WARN) console.warn('MANY QUERIES ' + c.db.n + ' in the ' + which + ' jobs');
}
jobs.hourly.push((c) => auth.sweep(c));
