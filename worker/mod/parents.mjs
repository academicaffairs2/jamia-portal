// PARENT PORTAL
//
// A parent's account is issued by the administration, never asked for by the parent. It is linked to one student or to
// several (a family), and it sees one thing: the report cards that were RELEASED for those students, with the points and
// the details behind them, as they stood on the day of release. Nothing live, nothing about any other student.
//
//   guardians          which account is linked to which student. One for a student; a second only when asked for by name.
//   report_releases    what a parent (and the student) may see. Written by rpRelease in reportdocs.mjs.
//
// When every student linked to an account has left the roster (alumni, or left), the account is closed: it can no longer
// sign in, and its line stays as a record. An account that is also a staff account only loses its Parent role.
//
// The page has two faces. Staff with the Parent Portal page (the Principal and above by standard) see the accounts of their
// campuses and issue them. A parent sees their children.
import { fail, clean, lower, nowIso } from '../core/util.mjs';
import { register, audit, jobs } from '../core/api.mjs';
import { whoIs, can, isDev, myCampuses, roleData, PARENT_ROLE, PARENT_LEVEL } from '../core/roles.mjs';
import { putPassword, endSessions, authLog } from '../core/auth.mjs';
import { gradeOrd } from '../core/school.mjs';
import { yrOf } from './reports.mjs';

const MAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_GUARDIANS = 2;

/** The id of the person this request is worked out for (the previewed person, when someone is looking through a preview). */
async function myId(c, me) {
  if (!me.previewing || me.email === me.realEmail) return c.user.id;
  const u = await c.db.one('SELECT id FROM users WHERE email = ?1', me.email); return u ? u.id : 0;
}
async function parentRoleId(c) {
  const r = (await roleData(c)).byName[PARENT_ROLE.toLowerCase()]; if (!r) fail('The Parent role is missing. Ask the Developer to add a role named Parent.');
  return r.id;
}
/** Staff who may issue and change parent accounts: the Principal and above, with the page open for changes. */
async function staff(c, change) {
  const me = await whoIs(c), boss = me.isOwner && !me.previewing, level = boss ? 1 : (me.level || 99);
  if (level > 4) fail('Parent accounts are looked after by the Principal and above.', 403);
  if (change && !boss && can(me, 'Parent Portal') !== 'edit') fail('You can only view Parent Portal, not change it.', 403);
  return { me: me, campuses: myCampuses(me), name: me.name || me.email || 'Owner', edit: boss || can(me, 'Parent Portal') === 'edit' };
}
async function studentFor(c, w, id) {
  const st = await c.db.one(`SELECT id, name, campus, grade, program FROM students WHERE id = ?1 AND status = 'enrolled'`, Number(id) || 0);
  if (!st) fail('That student is not on the roster.');
  if (w.campuses.length && w.campuses.indexOf(st.campus) < 0) fail('Your role only covers ' + w.campuses.join(', ') + '.', 403);
  return st;
}
/** An account this person may act on: a parent account linked to a student of one of their campuses. */
async function accountFor(c, w, userId) {
  const u = await c.db.one('SELECT id, email, username, name, active, is_owner FROM users WHERE id = ?1', Number(userId) || 0);
  if (!u || u.is_owner) fail('That parent account is not on the list.');
  const links = await c.db.all('SELECT s.campus, s.status FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1', u.id);
  if (!links.length) fail('That parent account is not on the list.');
  if (w.campuses.length && !links.some((l) => w.campuses.indexOf(l.campus) > -1)) fail('That family is not at one of your campuses.', 403);
  const roles = await c.db.all('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?1', u.id);
  u.parentOnly = roles.every((r) => r.name.toLowerCase() === PARENT_ROLE.toLowerCase());
  return u;
}
async function freeUsername(c, email) {
  const base = (lower(email).split('@')[0].replace(/[^a-z0-9._-]+/g, '.').replace(/^[^a-z0-9]+/, '') || 'parent').slice(0, 30).padEnd(3, '0');
  const taken = {}; (await c.db.all(`SELECT username FROM users WHERE username = ?1 OR (username >= ?1 || '.' AND username < ?1 || '/')`, base)).forEach((r) => { taken[r.username.toLowerCase()] = 1; });
  if (!taken[base] && !(await c.db.one('SELECT 1 AS x FROM users WHERE email = ?1', base))) return base;
  for (let i = 2; i < 200; i++) if (!taken[base + '.' + i]) return base + '.' + i;
  fail('A username could not be made for that email. Ask the Developer.');
}

/* ------------------------------------------------------------------ what a parent sees */
async function family(c, me) {
  const uid = await myId(c, me);
  const kids = await c.db.all(`SELECT s.id, s.name, s.campus, s.grade, s.program, s.student_no FROM guardians g JOIN students s ON s.id = g.student_id
    WHERE g.user_id = ?1 AND s.status = 'enrolled' ORDER BY s.name COLLATE NOCASE`, uid);
  const out = kids.map((s) => ({ id: s.id, name: s.name, campus: s.campus, year: yrOf(s.program === 'Hifz' ? 'Hifz' : s.grade), no: s.student_no || '', cards: [] })), by = {};
  out.forEach((k) => { by[k.id] = k; });
  if (out.length) (await c.db.all(`SELECT r.student_id, r.year, r.label, r.card, r.released_at FROM report_releases r JOIN guardians g ON g.student_id = r.student_id
    WHERE g.user_id = ?1 ORDER BY r.released_at DESC, r.id DESC`, uid)).forEach((r) => {
    const k = by[r.student_id]; if (!k || k.cards.length >= 12) return; let card = null; try { card = JSON.parse(r.card); } catch (e) {}
    if (card) k.cards.push({ year: r.year, label: r.label, at: r.released_at, card: card });
  });
  return { parent: true, name: me.name || '', children: out };
}

/* ------------------------------------------------------------------ what staff see */
async function accounts(c, w) {
  const all = await c.db.all(`SELECT id, name, campus, grade, program FROM students WHERE status = 'enrolled' ORDER BY name COLLATE NOCASE`);
  const mine = all.filter((s) => !w.campuses.length || w.campuses.indexOf(s.campus) > -1), ok = {}; mine.forEach((s) => { ok[s.id] = 1; });
  const links = await c.db.all(`SELECT g.student_id, u.id, u.name, u.email, u.username, u.active, cr.user_id AS pw, cr.must_change, u.last_seen
    FROM guardians g JOIN users u ON u.id = g.user_id JOIN students s ON s.id = g.student_id LEFT JOIN creds cr ON cr.user_id = u.id WHERE s.status = 'enrolled' ORDER BY g.id`);
  const by = {}; links.forEach((l) => { if (ok[l.student_id]) (by[l.student_id] = by[l.student_id] || []).push({ id: l.id, name: l.name, email: l.email, username: l.username, active: !!l.active, password: !!l.pw, mustChange: !!l.must_change, seen: l.last_seen || '' }); });
  const closed = await c.db.one(`SELECT COUNT(*) AS n FROM users u WHERE u.active = 0 AND u.id IN (SELECT user_id FROM guardians)`);
  const camps = {}; mine.forEach((s) => { (camps[s.campus] = camps[s.campus] || []).push({ id: s.id, name: s.name, year: yrOf(s.program === 'Hifz' ? 'Hifz' : s.grade), ord: s.program === 'Hifz' ? 60 : gradeOrd(s.grade), guardians: by[s.id] || [] }); });
  return { parent: false, canEdit: w.edit, max: MAX_GUARDIANS, closed: closed ? closed.n : 0,
    campuses: Object.keys(camps).sort().map((k) => ({ campus: k, students: camps[k].sort((a, b) => a.ord - b.ord || a.name.localeCompare(b.name)) })) };
}
async function ppHome(c) {
  const me = await whoIs(c), boss = me.isOwner && !me.previewing;
  if (!boss && (me.level || 99) >= PARENT_LEVEL) return family(c, me);
  return accounts(c, await staff(c, false));
}

/** Issues a parent account for a student, or links the student to an account that already exists (a family with two
 *  children has ONE account). q: { studentId, name, email, second }. A second account for the same student is only made
 *  when second is true, and there are never more than two. */
async function ppGuardianSave(c, q) {
  const w = await staff(c, true); q = q || {};
  const st = await studentFor(c, w, q.studentId), name = clean(q.name, 120), email = lower(q.email);
  if (!MAIL_RE.test(email)) fail('Enter the parent\'s email address.');
  const have = await c.db.all('SELECT g.user_id, u.email FROM guardians g JOIN users u ON u.id = g.user_id WHERE g.student_id = ?1', st.id);
  if (have.some((h) => h.email.toLowerCase() === email)) fail('That account is already linked to ' + st.name + '.');
  if (have.length >= MAX_GUARDIANS) fail(st.name + ' already has two parent accounts, which is the most a student can have.');
  if (have.length && q.second !== true) fail(st.name + ' already has a parent account. Use Add A Second Account if the family needs one.');
  const rid = await parentRoleId(c), at = nowIso(c.now);
  let u = await c.db.one('SELECT id, name, username, active, is_owner FROM users WHERE email = ?1', email), made = false;
  if (u) {
    if (u.is_owner) fail('That email belongs to the owner of the portal.');
    if (await c.db.one(`SELECT 1 AS x FROM students WHERE user_id = ?1 AND status = 'enrolled'`, u.id)) fail('That email belongs to a student. A parent account needs the parent\'s own email.');
    await c.db.batch([c.db.st('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?1, ?2)', [u.id, rid]), c.db.st('UPDATE users SET active = 1 WHERE id = ?1', [u.id])]);
  } else {
    if (!name) fail('Enter the parent\'s name.');
    const username = await freeUsername(c, email);
    const r = await c.db.run(`INSERT INTO users (email, username, name, active, campus, program, grade, notes, created_at) VALUES (?1, ?2, ?3, 1, ?4, '', '', 'Parent account', ?5)`, email, username, name, st.campus, at);
    u = { id: r.id, name: name, username: username }; made = true;
    await c.db.run('INSERT INTO user_roles (user_id, role_id) VALUES (?1, ?2)', u.id, rid);
  }
  await c.db.run('INSERT INTO guardians (user_id, student_id, created_at, by_name) VALUES (?1, ?2, ?3, ?4)', u.id, st.id, at, w.name);
  await audit(c, 'guardian.link', 'guardians', String(st.id), null, null, email + ' for ' + st.name);
  const pw = await c.db.one('SELECT 1 AS x FROM creds WHERE user_id = ?1', u.id);
  return { ok: true, userId: u.id, username: u.username, name: u.name, made: made, password: !!pw };
}
/** Corrects the name or email of a parent account. Only for an account that is nothing but a parent's. */
async function ppGuardianEdit(c, q) {
  const w = await staff(c, true); q = q || {};
  const u = await accountFor(c, w, q.userId), name = clean(q.name, 120), email = lower(q.email);
  if (!u.parentOnly) fail('This person also has a staff account. Their name and email are changed in Roles & Users.');
  if (!name) fail('Enter the parent\'s name.'); if (!MAIL_RE.test(email)) fail('Enter the parent\'s email address.');
  if (await c.db.one('SELECT 1 AS x FROM users WHERE (email = ?1 OR username = ?1) AND id <> ?2', email, u.id)) fail('Another account already uses that email.');
  await c.db.run('UPDATE users SET name = ?1, email = ?2 WHERE id = ?3', name, email, u.id);
  await audit(c, 'guardian.edit', 'users', String(u.id), null, null, email);
  return { ok: true };
}
/** Takes a student off a parent account. An account left with no student is closed (or, for staff, loses its Parent role). */
async function ppGuardianRemove(c, q) {
  const w = await staff(c, true); q = q || {};
  const st = await studentFor(c, w, q.studentId), u = await accountFor(c, w, q.userId);
  const r = await c.db.run('DELETE FROM guardians WHERE user_id = ?1 AND student_id = ?2', u.id, st.id);
  if (!r.changes) fail('That account is not linked to ' + st.name + '.');
  await audit(c, 'guardian.unlink', 'guardians', String(st.id), null, null, u.email + ' from ' + st.name);
  const left = await c.db.one('SELECT COUNT(*) AS n FROM guardians WHERE user_id = ?1', u.id);
  if (!left.n) {
    if (u.parentOnly) { await c.db.run('UPDATE users SET active = 0 WHERE id = ?1', u.id); await endSessions(c, u.id, ''); }
    else await c.db.run('DELETE FROM user_roles WHERE user_id = ?1 AND role_id = ?2', u.id, await parentRoleId(c));
  }
  return { ok: true, closed: !left.n && u.parentOnly };
}
/** Gives a parent a password, to be changed the first time they sign in. pw: { clientSalt, clientHash } (the page hashes it). */
async function ppPassword(c, userId, pw) {
  const w = await staff(c, true), u = await accountFor(c, w, userId);
  if (!u.parentOnly && !isDev(w.me)) fail('This person also has a staff account. Their password is set in Roles & Users.');
  if (!u.active) fail('This account is closed. Link it to a student on the roster first.');
  await putPassword(c, u.id, (pw || {}).clientSalt, (pw || {}).clientHash, true);
  await authLog(c, u.username, 'RESET', 'parent account, set by ' + c.user.username);
  await audit(c, 'password.set', 'users', String(u.id), null, null, u.email);
  return { ok: true, username: u.username };
}

/** Closes parent accounts whose students have all left the roster. Three statements, whatever the number of accounts. */
export async function closeParents(c) {
  const none = `id IN (SELECT user_id FROM guardians) AND NOT EXISTS (SELECT 1 FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = users.id AND s.status = 'enrolled')`;
  const other = `EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = users.id AND r.name <> '${PARENT_ROLE}')`;
  const out = await c.db.batch([
    c.db.st(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE active = 1 AND is_owner = 0 AND ${none} AND NOT ${other})`),
    c.db.st(`UPDATE users SET active = 0 WHERE active = 1 AND is_owner = 0 AND ${none} AND NOT ${other}`),
    c.db.st(`DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles WHERE name = '${PARENT_ROLE}') AND user_id IN (SELECT id FROM users WHERE ${none} AND ${other})`)
  ]);
  return ((out[1] && out[1].meta && out[1].meta.changes) || 0);
}
jobs.five.push(closeParents);

register({
  ppHome: { rule: ['Parent Portal', 'view'], run: ppHome },
  ppGuardianSave: { rule: ['Parent Portal', 'edit'], run: ppGuardianSave },
  ppGuardianEdit: { rule: ['Parent Portal', 'edit'], run: ppGuardianEdit },
  ppGuardianRemove: { rule: ['Parent Portal', 'edit'], run: ppGuardianRemove },
  ppPassword: { rule: ['Parent Portal', 'edit'], run: ppPassword },
  /** For the checks: runs the closing of accounts now instead of waiting for the five-minute job. */
  ppCloseNow: { rule: 'dev', write: true, run: async (c) => ({ closed: await closeParents(c) }) }
});
