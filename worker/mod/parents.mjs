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
// Besides the released cards a parent may LOOK at their child as the child sees himself: the live overview and the full report
// of every program (ppChild, ppChildReport). Looking only: a parent's role is read only and no function here changes a mark.
//
// A parent writes to the Principal of the child's campus, and the Principal writes to a parent, through the same `requests`
// the Action Center uses: the Principal answers a parent in his Action Center like any other request; the parent reads and
// answers on this page, since a parent has no Action Center.
//
// ANNOUNCEMENTS FOR PARENTS (parent_news) are separate from the school's Announcements page, which speaks to staff and students
// and fills their Planners. The Principal and above post them here, for their campus (or every campus, for a role over all of
// them) and, if they choose, only some years; a parent sees those that reach one of their children, until the date set.
//
// The page has two faces. Staff with the Parent Portal page (the Principal and above by standard) see the accounts of their
// campuses and issue them. A parent sees their children.
import { makeFor } from './codes.mjs';
import { fail, clean, cleanText, lower, nowIso, addDays } from '../core/util.mjs';
import { register, audit, jobs } from '../core/api.mjs';
import { whoIs, can, isDev, myCampuses, roleData, PARENT_ROLE, PARENT_LEVEL } from '../core/roles.mjs';
import { putPassword, endSessions, authLog } from '../core/auth.mjs';
import { gradeOrd, sameGrade, JAMIA_GRADES } from '../core/school.mjs';
import { yrOf, overviewOf } from './reports.mjs';
import { overviewDoc } from './reportdocs.mjs';
import { badgeCounters } from './session.mjs';
import { stamp } from './gradebook.mjs';
import { absencesOf, absNotice } from './absences.mjs';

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
  const abs = await absencesOf(c, kids), seen = {};
  (await c.db.all(`SELECT key FROM notice_read WHERE user_id = ?1 AND key LIKE 'abs|%'`, uid)).forEach((r) => { seen[r.key] = 1; });
  kids.forEach((s) => { by[s.id].absences = (abs[s.id] || []).map((a) => { const n = absNotice(s, a); return { key: n.key, day: a.day, items: a.items, fresh: !seen[n.key] }; }); });
  return { parent: true, name: me.name || '', children: out };
}

/* ------------------------------------------------------------------ a parent's look at their child, and requests */
async function asParent(c) {
  const me = await whoIs(c), boss = me.isOwner && !me.previewing;
  if (boss || (me.level || 99) < PARENT_LEVEL) fail('That is for a parent\'s own account.', 403);
  return me;
}
/** The student, if he is on the roster and linked to this parent. Everything a parent asks about a child goes through here. */
async function childFor(c, me, id) {
  const s = await c.db.one(`SELECT s.id, s.name, s.campus, s.grade, s.program FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1 AND s.id = ?2 AND s.status = 'enrolled'`, await myId(c, me), Number(id) || 0);
  if (!s) fail('That student is not linked to your account.', 403);
  return s;
}
/** The child's standing as of this moment: tier, score and the four programs. */
async function ppChild(c, id) { const me = await asParent(c); return overviewOf(c, await childFor(c, me, id)); }
/** The child's full report for a stretch of dates (0 this month, 1 three months, 2 this semester, 3 the full year). */
async function ppChildReport(c, id, i) { const me = await asParent(c); return overviewDoc(c, await childFor(c, me, id), i); }

const OPEN = ['Open', 'Acknowledged'], MAX_WAITING = 5, MAX_A_DAY = 10;
/** The role a parent's request goes to: the Principal of the campus, or the USA Supervisor where a campus has no Principal. */
async function principalRole(c, campus) {
  const rd = await roleData(c), held = {};
  (await c.db.all('SELECT DISTINCT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.active = 1 AND r.active = 1 AND r.level <= 4')).forEach((r) => { held[r.name.toLowerCase()] = 1; });
  const pick = rd.roles.filter((r) => r.active && r.level === 4 && r.campus === campus && held[r.role.toLowerCase()])[0] || rd.roles.filter((r) => r.active && r.level === 2 && held[r.role.toLowerCase()])[0];
  if (!pick) fail('Nobody is set up to receive requests for that campus yet, so it could not be sent.');
  return pick.role;
}
const newId = (c) => 'r' + c.now + String(Math.floor(Math.random() * 900) + 100);
/** A parent's requests and the Principal's messages to them, newest first. fresh: answered since the parent last looked. */
async function ppRequests(c) {
  const me = await asParent(c), uid = await myId(c, me), seen = {};
  (await c.db.all(`SELECT key FROM notice_read WHERE user_id = ?1 AND key LIKE 'req|%'`, uid)).forEach((r) => { seen[r.key] = 1; });
  const rows = await c.db.all(`SELECT q.id, q.created, q.updated, q.from_id, q.to_id, q.to_role, q.title, q.body, q.status, q.response, fu.name AS from_name, cu.name AS closed_name
    FROM requests q LEFT JOIN users fu ON fu.id = q.from_id LEFT JOIN users cu ON cu.id = q.closed_by WHERE (q.from_id = ?1 OR q.to_id = ?1) AND (q.status IN ('Open', 'Acknowledged') OR q.updated >= ?2) ORDER BY q.created DESC LIMIT 60`, uid, addDays(stamp(c).slice(0, 10), -180));
  return rows.map((q) => { const mine = q.from_id === uid, open = OPEN.indexOf(q.status) > -1; return { id: q.id, mine: mine, title: q.title, body: q.body, status: q.status, open: open, response: q.response || '', created: q.created, updated: q.updated,
    from: mine ? '' : (q.from_name || 'The Principal'), to: mine ? (q.to_role || '') : '', answeredBy: mine && !open ? (q.closed_name || '') : '', fresh: mine ? (!open && q.status !== 'Cancelled' && !seen['req|' + q.id]) : open }; });
}
/** The absence notices the parent has now seen. */
async function ppAbsSeen(c) {
  const me = await asParent(c), uid = await myId(c, me), kids = await c.db.all(`SELECT s.id, s.name, s.campus FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1 AND s.status = 'enrolled'`, uid);
  const abs = await absencesOf(c, kids), keys = []; kids.forEach((s) => (abs[s.id] || []).forEach((a) => keys.push(absNotice(s, a).key)));
  if (keys.length) await c.db.run(`INSERT OR IGNORE INTO notice_read (user_id, key, read_at) SELECT ?1, value, ?3 FROM json_each(?2)`, uid, JSON.stringify(keys), stamp(c));
  return true;
}
/** Marks the answers the parent has now seen, so the circle on the menu clears. */
async function ppSeen(c) {
  const me = await asParent(c), uid = await myId(c, me);
  await c.db.run(`INSERT OR IGNORE INTO notice_read (user_id, key, read_at) SELECT ?1, 'req|' || id, ?2 FROM requests WHERE from_id = ?1 AND status IN ('Done', 'Declined')`, uid, stamp(c));
  return true;
}
/** A parent writes to the Principal of their child's campus. q: { studentId, title, body }. */
async function ppRequestSend(c, q) {
  const me = await asParent(c), uid = await myId(c, me); q = q || {};
  const s = await childFor(c, me, q.studentId), title = clean(q.title, 120), body = cleanText(q.body, 2000);
  if (!title) fail('Say in a few words what the request is about.'); if (!body) fail('Write the request.');
  const now = stamp(c), n = await c.db.one(`SELECT SUM(CASE WHEN status IN ('Open', 'Acknowledged') THEN 1 ELSE 0 END) AS waiting, SUM(CASE WHEN created >= ?2 THEN 1 ELSE 0 END) AS today FROM requests WHERE from_id = ?1`, uid, now.slice(0, 10));
  if (n && n.waiting >= MAX_WAITING) fail('You have ' + MAX_WAITING + ' requests waiting for an answer. Please wait for the Principal to answer one before sending another.');
  if (n && n.today >= MAX_A_DAY) fail('That is the most requests that can be sent in one day. Please try again tomorrow.');
  const role = await principalRole(c, s.campus), id = newId(c);
  await c.db.run(`INSERT INTO requests (id, created, from_id, to_id, to_role, title, body, due, priority, status, updated) VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, '', 'Normal', 'Open', ?2)`, id, now, uid, role,
    'Parent of ' + s.name + ': ' + title, body + '\n\nFrom ' + (me.name || 'a parent') + ', parent of ' + s.name + ' (' + yrOf(s.program === 'Hifz' ? 'Hifz' : s.grade) + ', ' + s.campus + ').');
  return { id: id, to: role };
}
/** A parent takes back a request that has not been answered yet. */
async function ppRequestCancel(c, id) {
  const me = await asParent(c), uid = await myId(c, me);
  const r = await c.db.run(`UPDATE requests SET status = 'Cancelled', updated = ?3, closed_by = ?2 WHERE id = ?1 AND from_id = ?2 AND status IN ('Open', 'Acknowledged')`, String(id || ''), uid, stamp(c));
  if (!r.changes) fail('That request has already been answered or taken back.');
  return { ok: true };
}
/** A parent answers a message the Principal sent them. */
async function ppRequestAnswer(c, id, text) {
  const me = await asParent(c), uid = await myId(c, me), answer = cleanText(text, 2000); if (!answer) fail('Write your answer.');
  const r = await c.db.run(`UPDATE requests SET status = 'Done', updated = ?3, closed_by = ?2, response = ?4 WHERE id = ?1 AND to_id = ?2 AND status IN ('Open', 'Acknowledged')`, String(id || ''), uid, stamp(c), answer);
  if (!r.changes) fail('That message has already been answered.');
  return { ok: true };
}
/** The Principal (or above) writes to a parent about one of their children. q: { userId, studentId, title, body }.
 *  The parent's answer comes back to the sender's Action Center, under Sent. */
async function ppMessage(c, q) {
  const w = await staff(c, true); q = q || {};
  const st = await studentFor(c, w, q.studentId), u = await accountFor(c, w, q.userId), title = clean(q.title, 120), body = cleanText(q.body, 2000);
  if (!u.active) fail('That account is closed.');
  if (!(await c.db.one('SELECT 1 AS x FROM guardians WHERE user_id = ?1 AND student_id = ?2', u.id, st.id))) fail('That account is not linked to ' + st.name + '.');
  if (!title) fail('Say in a few words what the message is about.'); if (!body) fail('Write the message.');
  const from = await myId(c, w.me); if (!from) fail('Sign in as yourself to send a message.');
  const id = newId(c), now = stamp(c);
  await c.db.run(`INSERT INTO requests (id, created, from_id, to_id, to_role, title, body, due, priority, status, updated) VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, '', 'Normal', 'Open', ?2)`, id, now, from, u.id, 'About ' + st.name + ': ' + title, body);
  return { id: id };
}
/* The circle on a parent's menu: messages from the Principal waiting for them, and answers they have not seen. */
badgeCounters.push(async (c, me) => {
  if (!me.known || (me.isOwner && !me.previewing) || (me.level || 99) < PARENT_LEVEL || can(me, 'Parent Portal') === 'none') return {};
  const uid = await myId(c, me);
  const r = await c.db.one(`SELECT (SELECT COUNT(*) FROM requests WHERE to_id = ?1 AND status IN ('Open', 'Acknowledged')) +
    (SELECT COUNT(*) FROM requests q WHERE q.from_id = ?1 AND q.status IN ('Done', 'Declined') AND NOT EXISTS (SELECT 1 FROM notice_read n WHERE n.user_id = ?1 AND n.key = 'req|' || q.id)) AS n`, uid);
  const kids = await kidsOf(c, uid), t = stamp(c).slice(0, 10), seen = {};
  (await c.db.all(`SELECT key FROM notice_read WHERE user_id = ?1 AND key LIKE 'pn|%'`, uid)).forEach((x) => { seen[x.key] = 1; });
  const news = (await c.db.all('SELECT id, campus, grades, until FROM parent_news ORDER BY posted DESC LIMIT 200')).filter((x) => !seen['pn|' + x.id] && reaches(x, kids, t)).length;
  const ks = await c.db.all(`SELECT s.id, s.name, s.campus FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1 AND s.status = 'enrolled'`, uid), ab = await absencesOf(c, ks), sa = {};
  (await c.db.all(`SELECT key FROM notice_read WHERE user_id = ?1 AND key LIKE 'abs|%'`, uid)).forEach((x) => { sa[x.key] = 1; });
  let absent = 0; ks.forEach((s0) => (ab[s0.id] || []).forEach((a) => { if (!sa[absNotice(s0, a).key]) absent++; }));
  const n = ((r && r.n) || 0) + news + absent;
  return n ? { 'Parent Portal': n } : {};
});

/* ------------------------------------------------------------------ announcements for parents */
const NEWS_GRADES = JAMIA_GRADES.concat(['Hifz']);
const gradeOf = (s) => (s.program === 'Hifz' ? 'Hifz' : s.grade);
const newsOut = (r) => ({ id: r.id, campus: r.campus, grades: r.grades ? r.grades.split('|') : [], title: r.title, body: r.body, until: r.until, posted: r.posted, updated: r.updated, by: r.by_name });
/** Does this announcement reach one of these children? */
function reaches(r, kids, t) {
  if (r.until && r.until < t) return false;
  const gs = r.grades ? r.grades.split('|') : [];
  return kids.some((k) => (r.campus === 'ALL' || r.campus.toLowerCase() === String(k.campus).toLowerCase()) && (!gs.length || gs.some((g) => sameGrade(g, gradeOf(k)))));
}
async function kidsOf(c, uid) { return c.db.all(`SELECT s.campus, s.grade, s.program FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1 AND s.status = 'enrolled'`, uid); }
/** A parent: what reaches their children, newest first, with fresh marked. Staff: what was posted for their campuses, and the choices. */
async function ppNews(c) {
  const me = await whoIs(c), boss = me.isOwner && !me.previewing, t = stamp(c).slice(0, 10);
  if (!boss && (me.level || 99) >= PARENT_LEVEL) {
    const uid = await myId(c, me), kids = await kidsOf(c, uid), seen = {};
    (await c.db.all(`SELECT key FROM notice_read WHERE user_id = ?1 AND key LIKE 'pn|%'`, uid)).forEach((r) => { seen[r.key] = 1; });
    const rows = (await c.db.all('SELECT * FROM parent_news ORDER BY posted DESC LIMIT 200')).filter((r) => reaches(r, kids, t)).slice(0, 60);
    return { parent: true, items: rows.map((r) => Object.assign(newsOut(r), { fresh: !seen['pn|' + r.id] })) };
  }
  const w = await staff(c, false), camps = (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id')).map((r) => r.name).filter((x) => !w.campuses.length || w.campuses.indexOf(x) > -1);
  const ours = (r) => !w.campuses.length || w.campuses.some((x) => x.toLowerCase() === r.campus.toLowerCase());
  const rows = (await c.db.all('SELECT * FROM parent_news ORDER BY posted DESC LIMIT 300')).filter((r) => r.campus === 'ALL' || ours(r));   // what every campus was sent is shown too, to read
  return { parent: false, canEdit: w.edit, campuses: w.campuses.length ? camps : ['ALL'].concat(camps), grades: NEWS_GRADES, today: t, items: rows.map((r) => Object.assign(newsOut(r), { ended: !!(r.until && r.until < t), locked: !ours(r) })) };
}
/** q: { id?, campus ('ALL' for a role over every campus), grades: [] for every year, title, body, until: '' | 'yyyy-mm-dd' } */
async function ppNewsSave(c, q) {
  const w = await staff(c, true); q = q || {};
  const title = clean(q.title, 160), body = cleanText(q.body, 4000), until = String(q.until || '').slice(0, 10), campus = clean(q.campus, 80);
  if (!title) fail('Give the announcement a title.'); if (!body) fail('Write the announcement.');
  if (until && !/^\d{4}-\d{2}-\d{2}$/.test(until)) fail('The last day to show it is not a valid date.');
  const camps = (await c.db.all('SELECT name FROM campuses WHERE active = 1')).map((r) => r.name);
  if (campus === 'ALL') { if (w.campuses.length) fail('Your role only covers ' + w.campuses.join(', ') + '. Choose that campus.', 403); }
  else if (camps.indexOf(campus) < 0) fail('Choose a campus.');
  else if (w.campuses.length && w.campuses.indexOf(campus) < 0) fail('Your role only covers ' + w.campuses.join(', ') + '.', 403);
  const grades = Array.from(new Set((Array.isArray(q.grades) ? q.grades : []).map(String))).filter((g) => NEWS_GRADES.indexOf(g) > -1);
  const now = stamp(c), id = Number(q.id) || 0;
  if (id) {
    const old = await c.db.one('SELECT campus FROM parent_news WHERE id = ?1', id); if (!old) fail('That announcement is no longer there.');
    if (w.campuses.length && w.campuses.indexOf(old.campus) < 0) fail('That announcement is not for your campus.', 403);
    await c.db.run('UPDATE parent_news SET campus = ?2, grades = ?3, title = ?4, body = ?5, until = ?6, updated = ?7 WHERE id = ?1', id, campus, grades.join('|'), title, body, until, now);
    await c.db.run(`DELETE FROM notice_read WHERE key = ?1`, 'pn|' + id);            // a changed announcement is new again for every parent
    return { id: id };
  }
  const r = await c.db.run('INSERT INTO parent_news (campus, grades, title, body, until, posted, by_id, by_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)', campus, grades.join('|'), title, body, until, now, (await myId(c, w.me)) || 0, w.name);
  return { id: r.id };
}
async function ppNewsDelete(c, id) {
  const w = await staff(c, true), old = await c.db.one('SELECT id, campus FROM parent_news WHERE id = ?1', Number(id) || 0); if (!old) return true;
  if (w.campuses.length && w.campuses.indexOf(old.campus) < 0) fail('That announcement is not for your campus.', 403);
  await c.db.batch([c.db.st('DELETE FROM parent_news WHERE id = ?1', [old.id]), c.db.st('DELETE FROM notice_read WHERE key = ?1', ['pn|' + old.id])]);
  return true;
}
/** A parent has seen the announcements now on their page. */
async function ppNewsSeen(c) {
  const me = await asParent(c), uid = await myId(c, me), kids = await kidsOf(c, uid), t = stamp(c).slice(0, 10);
  const ids = (await c.db.all('SELECT * FROM parent_news ORDER BY posted DESC LIMIT 200')).filter((r) => reaches(r, kids, t)).map((r) => 'pn|' + r.id);
  if (ids.length) await c.db.run(`INSERT OR IGNORE INTO notice_read (user_id, key, read_at) SELECT ?1, value, ?3 FROM json_each(?2)`, uid, JSON.stringify(ids), stamp(c));
  return true;
}

/* ------------------------------------------------------------------ what staff see */
async function accounts(c, w) {
  const all = await c.db.all(`SELECT id, name, campus, grade, program FROM students WHERE status = 'enrolled' ORDER BY name COLLATE NOCASE`);
  const mine = all.filter((s) => !w.campuses.length || w.campuses.indexOf(s.campus) > -1), ok = {}; mine.forEach((s) => { ok[s.id] = 1; });
  const links = await c.db.all(`SELECT g.student_id, u.id, u.name, u.email, u.username, u.active, cr.user_id AS pw, cr.must_change, u.last_seen, sc.expires AS code
    FROM guardians g JOIN users u ON u.id = g.user_id JOIN students s ON s.id = g.student_id LEFT JOIN creds cr ON cr.user_id = u.id LEFT JOIN signup_codes sc ON sc.user_id = u.id WHERE s.status = 'enrolled' ORDER BY g.id`);
  const by = {}; links.forEach((l) => { if (ok[l.student_id]) (by[l.student_id] = by[l.student_id] || []).push({ id: l.id, name: l.name, email: l.email, username: l.username, active: !!l.active, password: !!l.pw, mustChange: !!l.must_change, seen: l.last_seen || '', code: l.code && l.code > c.now ? nowIso(l.code) : '' }); });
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

/** A sign-up code for a parent: with it they choose their own username and password on the sign-in card. */
async function ppCode(c, userId) {
  const w = await staff(c, true), u = await accountFor(c, w, userId);
  if (!u.parentOnly && !isDev(w.me)) fail('This person also has a staff account. Their sign-up code is made in Roles & Users.');
  if (!u.active) fail('This account is closed. Link it to a student on the roster first.');
  const kids = await c.db.all('SELECT s.name, s.campus FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id = ?1 ORDER BY s.name', u.id);
  return makeFor(c, [{ id: u.id, name: u.name || u.email, campus: (kids[0] || {}).campus || '', grade: '', group: 'parents', groupName: 'Parents', role: kids.length ? 'Parent of ' + kids.map((k) => k.name).join(', ') : 'Parent' }]);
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
  ppCode: { rule: ['Parent Portal', 'edit'], write: true, run: ppCode },
  ppMessage: { rule: ['Parent Portal', 'edit'], run: ppMessage },
  ppNews: { rule: ['Parent Portal', 'view'], run: ppNews },
  ppNewsSave: { rule: ['Parent Portal', 'edit'], run: ppNewsSave },
  ppNewsDelete: { rule: ['Parent Portal', 'edit'], run: ppNewsDelete },
  ppNewsSeen: { rule: ['Parent Portal', 'view'], write: true, run: ppNewsSeen },
  ppChild: { rule: ['Parent Portal', 'view'], run: ppChild },
  ppChildReport: { rule: ['Parent Portal', 'view'], run: ppChildReport },
  ppRequests: { rule: ['Parent Portal', 'view'], run: ppRequests },
  ppSeen: { rule: ['Parent Portal', 'view'], write: true, run: ppSeen },
  ppAbsSeen: { rule: ['Parent Portal', 'view'], write: true, run: ppAbsSeen },
  ppRequestSend: { rule: ['Parent Portal', 'view'], write: true, run: ppRequestSend },
  ppRequestCancel: { rule: ['Parent Portal', 'view'], write: true, run: ppRequestCancel },
  ppRequestAnswer: { rule: ['Parent Portal', 'view'], write: true, run: ppRequestAnswer },
  /** For the checks: runs the closing of accounts now instead of waiting for the five-minute job. */
  ppCloseNow: { rule: 'dev', write: true, run: async (c) => ({ closed: await closeParents(c) }) }
});
