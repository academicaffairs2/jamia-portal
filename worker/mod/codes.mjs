/* SIGN-UP CODES: what the administration hands out instead of passwords.
 *
 * WHO MAKES THEM   Roles & Users (edit). The Developer for anyone; everyone else only for people of a lower rank than their
 *                  own (the same rule as resetting a password). Never for the owner account.
 * WHAT A CODE IS   12 letters and digits with nothing to mistake (no 0, O, 1, I, L), shown as XXXX-XXXX-XXXX. One per person:
 *                  making a new one replaces the old. It works once, for 60 days. Making a code changes nothing about the
 *                  person's present sign-in; using it (core/auth.mjs, codeClaim) replaces their password.
 * HOW IT IS KEPT   lookup: the code sealed one way with PORTAL_SECRET, to find it when typed. sealed: the code locked with a key
 *                  made from PORTAL_SECRET (AES-GCM), so a code not used yet can be printed again. A copy of the database
 *                  alone reveals neither. The table is sealed on the Database page.
 * GROUPS           each person is in one: student (any Student role), staff (any other role), parent, alumni. The sheets are
 *                  printed by campus and year for students, by campus for the rest.
 */
import { fail, clean, lower, nowIso } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, roleData, allUsers, levelOf, isDev, isStudentRole, isAlumniRole, PARENT_ROLE } from '../core/roles.mjs';
import { secretOf, codeLookup, showCode, normCode, CODE_ABC, CODE_LEN, CODE_DAYS, authLog } from '../core/auth.mjs';

const MAKE_MAX = 100;
/* ---- the key that locks a code, made from the secret phrase */
let KEY = null, KEY_FOR = '';
async function key(env) {
  const s = secretOf(env); if (KEY && KEY_FOR === s) return KEY;
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('signup-codes|' + s));
  KEY = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); KEY_FOR = s; return KEY;
}
const b64 = (u8) => btoa(String.fromCharCode.apply(null, Array.from(u8)));
const unb64 = (t) => Uint8Array.from(atob(t), (ch) => ch.charCodeAt(0));
async function lock(env, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await key(env), new TextEncoder().encode(code)));
  return b64(iv) + '.' + b64(ct);
}
async function unlock(env, sealed) {
  try { const p = String(sealed).split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p[0]) }, await key(env), unb64(p[1]))); } catch (e) { return ''; }
}
/** A new code: every letter equally likely (bytes past the last whole multiple of the alphabet are thrown away). */
function newCode() {
  let out = ''; const n = CODE_ABC.length, top = 256 - (256 % n);
  while (out.length < CODE_LEN) { const b = crypto.getRandomValues(new Uint8Array(24)); for (let i = 0; i < b.length && out.length < CODE_LEN; i++) if (b[i] < top) out += CODE_ABC[b[i] % n]; }
  return out;
}

/* ---- who is who */
function groupOf(u, rd) {
  const rs = u.roles.map((n) => rd.byName[String(n).toLowerCase()]).filter(Boolean);
  if (rs.some(isStudentRole)) return 'students';
  if (rs.some((r) => !isAlumniRole(r) && r.role !== PARENT_ROLE)) return 'staff';
  if (rs.some((r) => r.role === PARENT_ROLE)) return 'parents';
  if (rs.some(isAlumniRole)) return 'alumni';
  return 'staff';
}
const GROUP_NAME = { students: 'Students', staff: 'Staff', parents: 'Parents', alumni: 'Alumni' };
/** Everyone the signed-in person may make a code for. */
async function mine(c) {
  const me = await whoIs(c), rd = await roleData(c), users = await allUsers(c), dev = isDev(me);
  return { me: me, rd: rd, list: users.filter((u) => u.active && !u.isOwner && (dev || levelOf(u, rd) > me.level)) };
}
function roleText(u, rd, group) {
  if (group === 'students') return '';
  const rs = u.roles.filter((n) => { const r = rd.byName[String(n).toLowerCase()]; return r && !isStudentRole(r); });
  return rs.map((n) => String(n).replace(/\s*\(.*\)\s*$/, '')).filter((v, i, a) => a.indexOf(v) === i).join(', ');
}

/** The people a sheet can be made for, with where they stand: signed in already, a code waiting, or nothing yet.
 *  q: { campus, group: students|staff|parents|alumni|'' } */
async function codesList(c, q) {
  q = q || {}; const M = await mine(c), campus = lower(q.campus), group = clean(q.group, 20);
  const [cr, sc] = await c.db.batch([c.db.st('SELECT user_id, updated_at FROM creds'), c.db.st('SELECT user_id, made_at, expires FROM signup_codes')]);
  const has = {}, code = {}; (cr.results || []).forEach((r) => { has[r.user_id] = r.updated_at; }); (sc.results || []).forEach((r) => { code[r.user_id] = r; });
  const campuses = [];
  const rows = M.list.map((u) => {
    const g = groupOf(u, M.rd); if (u.campus && campuses.indexOf(u.campus) < 0) campuses.push(u.campus);
    const k = code[u.id];
    return { id: u.id, name: u.name || u.email, campus: u.campus || '', grade: g === 'students' ? u.grade || '' : '', group: g, groupName: GROUP_NAME[g], role: roleText(u, M.rd, g),
      username: u.username, signedIn: !!has[u.id], code: k ? { made: k.made_at, expires: nowIso(k.expires), expired: k.expires <= c.now } : null };
  }).filter((r) => (!campus || r.campus.toLowerCase() === campus) && (!group || r.group === group));
  return { rows: rows, campuses: campuses.sort(), days: CODE_DAYS };
}

/** Makes a new code for each person (replacing any they had) and hands the codes back, once, to be printed. ids: [userId] */
async function codesMake(c, ids) {
  if (!Array.isArray(ids) || !ids.length) fail('Choose who the codes are for.');
  if (ids.length > MAKE_MAX) fail('At most ' + MAKE_MAX + ' at a time.');
  const M = await mine(c), by = {}; M.list.forEach((u) => { by[u.id] = u; });
  const want = Array.from(new Set(ids.map(Number))), people = want.map((id) => by[id]);
  if (people.some((u) => !u)) fail('Some of those people are not yours to make codes for, or are switched off. Close this window and start again.');
  return makeFor(c, people.map((u) => { const g = groupOf(u, M.rd); return { id: u.id, name: u.name || u.email, campus: u.campus || '', grade: g === 'students' ? u.grade || '' : '', group: g, groupName: GROUP_NAME[g], role: roleText(u, M.rd, g) }; }));
}
/** Makes and keeps a code for each of people ([{ id, name, campus, grade, group, groupName, role }], already checked), replacing
 *  any they had. -> { made: people with their code, expires, days }. Also used by the Parent Portal for a parent's code. */
export async function makeFor(c, people) {
  const at = nowIso(c.now), expires = c.now + CODE_DAYS * 86400000, rows = [], out = [];
  for (const p of people) {
    const code = newCode();
    rows.push({ id: p.id, l: await codeLookup(c.env, code), s: await lock(c.env, code) });
    out.push(Object.assign({}, p, { code: showCode(code) }));
  }
  await c.db.run(`INSERT INTO signup_codes (user_id, lookup, sealed, made_at, made_by, expires) SELECT value->>'id', value->>'l', value->>'s', ?2, ?3, ?4 FROM json_each(?1) WHERE true
    ON CONFLICT(user_id) DO UPDATE SET lookup = excluded.lookup, sealed = excluded.sealed, made_at = excluded.made_at, made_by = excluded.made_by, expires = excluded.expires`,
    JSON.stringify(rows), at, c.user ? c.user.name || c.user.username : '', expires);
  await authLog(c, c.user ? c.user.username : '', 'CODES MADE', out.length + ' sign-up code(s)');
  await audit(c, 'codes.make', 'signup_codes', '', null, { people: out.length }, out.map((x) => x.name).slice(0, 40).join(', '));
  return { made: out, expires: nowIso(expires), days: CODE_DAYS };
}

/** The codes not used yet, to print again. ids: [userId] (the people shown on the sheet). */
async function codesPrint(c, ids) {
  if (!Array.isArray(ids) || !ids.length) fail('Choose whose codes to print.');
  if (ids.length > 400) fail('At most 400 at a time.');
  const M = await mine(c), by = {}; M.list.forEach((u) => { by[u.id] = u; });
  const rows = await c.db.all(`SELECT user_id, sealed, expires FROM signup_codes WHERE user_id IN (SELECT value FROM json_each(?1)) AND expires > ?2`, JSON.stringify(ids.map(Number)), c.now);
  const out = [];
  for (const r of rows) {
    const u = by[r.user_id]; if (!u) continue;
    const code = await unlock(c.env, r.sealed); if (!code) continue;      // the secret phrase changed: that code can only be made again
    const g = groupOf(u, M.rd);
    out.push({ id: u.id, name: u.name || u.email, campus: u.campus || '', grade: g === 'students' ? u.grade || '' : '', group: g, groupName: GROUP_NAME[g], role: roleText(u, M.rd, g), code: showCode(code), expires: nowIso(r.expires) });
  }
  return { codes: out };
}

/** Takes a code away: it stops working at once. */
async function codeCancel(c, id) {
  const M = await mine(c), u = M.list.filter((x) => x.id === Number(id))[0];
  if (!u) fail('That person is not yours to change.');
  const r = await c.db.run('DELETE FROM signup_codes WHERE user_id = ?1', u.id);
  if (r.changes) await authLog(c, u.username, 'CODE CANCELLED', 'by ' + c.user.username);
  return { ok: true, removed: r.changes };
}

register({
  codesList: { rule: ['Roles & Users', 'edit'], run: codesList },
  codesMake: { rule: ['Roles & Users', 'edit'], write: true, run: codesMake },
  codesPrint: { rule: ['Roles & Users', 'edit'], run: codesPrint },
  codeCancel: { rule: ['Roles & Users', 'edit'], write: true, run: codeCancel }
});
export { normCode };
