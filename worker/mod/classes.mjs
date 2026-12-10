/* THE CLASSES AND WHO TEACHES THEM.
 *
 * A class is one campus, one year and one class period ("Houston, 1st Year, 2nd Period"). It is a line in the classes
 * table and needs nothing else: its attendance, its gradebook and its place on the teaching grid all hang from that line.
 * No class is ever deleted. One that is not running is switched off, and everything entered for it stays as it is.
 *
 * THE TEACHING GRID is the same list with the people in each square:
 *   - a teacher may sit in as many squares as you like, and a square may hold as many teachers as you like;
 *   - whoever is in a square sees that period's attendance and gradebook in Islamic Studies, and nothing else;
 *   - a Principal and everyone above always sees every period of their campus; below that, seeing every period
 *     regardless is the switch 'periods.allAssigned'.
 */
import { fail, clean, lower, randomHex } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, roleData, allUsers, can, isDev, hasFeature, myGrade, bumpRoles } from '../core/roles.mjs';
import { gradesOf, yearName, sameGrade, numOrd } from '../core/school.mjs';
import { setupHooks } from '../core/auth.mjs';

const same = (a, b) => String(a == null ? '' : a).trim().toLowerCase() === String(b == null ? '' : b).trim().toLowerCase();
const nth = (n) => { const t = n % 100, u = n % 10; return n + (t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th') + ' Period'; };
const numOf = (s) => { const m = /^\s*(\d+)/.exec(String(s || '')); return m ? Number(m[1]) : 1e9; };
const newKey = () => randomHex(8);
const clsName = (r) => [r.campus, r.year, r.period].join(' ');

/** Every class, in campus order, then year, then period. */
export async function classRows(c) {
  if (c.classRows) return c.classRows.slice();
  const rows = await c.db.all(`SELECT k.*, COALESCE(p.sort, 999) AS cs FROM classes k LEFT JOIN campuses p ON p.name = k.campus`);
  c.classRows = rows.sort((a, b) => a.cs - b.cs || String(a.campus).localeCompare(String(b.campus)) || numOrd(a.year, b.year) || numOrd(a.period, b.period));
  return c.classRows.slice();
}
/** The periods a new class may be given: the ones in use, and the next two after the highest ("7th Period", "8th Period"). */
function periodChoices(rows) {
  const have = []; let top = 0;
  rows.forEach((r) => { const p = String(r.period || '').trim(); if (!p) return; if (have.indexOf(p) < 0) have.push(p); const n = numOf(p); if (n < 1e9 && n > top) top = n; });
  have.sort(numOrd);
  const more = [nth(top + 1), nth(top + 2)].filter((p) => !have.some((h) => same(h, p)));
  return { have: have, all: have.concat(more).sort(numOrd) };
}
/** The years a class can be for, and the roster grade each one draws its students from: { '1st Year': '1st Grade', ... } */
export function yearGrades(c) { const o = {}; gradesOf(c, 'Jamia').forEach((g) => { o[yearName(g)] = g; }); return o; }

/** The classes a new site starts with: every Jamia campus, each year, six periods, all switched off. Adds only what is missing. */
export async function seedClasses(c) {
  const have = await c.db.one('SELECT COUNT(*) AS n FROM classes'); if (have.n) return 0;
  const camps = (await c.db.all(`SELECT campus FROM rosters WHERE program = 'Jamia' AND active = 1`)).map((r) => r.campus), yg = yearGrades(c), rows = [];
  camps.forEach((cp) => Object.keys(yg).forEach((y) => { for (let p = 1; p <= 6; p++) rows.push([newKey(), cp, y, nth(p), yg[y]]); }));
  if (!rows.length) return 0;
  await c.db.run(`INSERT OR IGNORE INTO classes (key, campus, year, period, grade, active) SELECT value->>0, value->>1, value->>2, value->>3, value->>4, 0 FROM json_each(?1)`, JSON.stringify(rows));
  return rows.length;
}

/* ------------------------------------------------------------------ the Classes card (Settings, the Developer alone) */
async function devOnly(c) { const me = await whoIs(c); if (!isDev(me)) fail('Only the Developer can add or change classes.', 403); return me; }
async function getClasses(c) {
  await devOnly(c);
  const rows = await classRows(c), per = periodChoices(rows), jamia = {};
  (await c.db.all(`SELECT campus FROM rosters WHERE program = 'Jamia' AND active = 1`)).forEach((r) => { jamia[r.campus] = 1; });
  const camps = await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id');
  return { rows: rows.map((r) => ({ key: r.key, campus: r.campus, year: r.year, period: r.period, on: !!r.active, check: '' })), have: per.have, periods: per.all, years: Object.keys(yearGrades(c)), account: '',
    campuses: camps.map((k) => ({ name: k.name, roster: !!jamia[k.name], archive: true })) };
}
/** Switches classes on or off (one, or the classes of one year together). */
async function setClassOn(c, keys, on) {
  await devOnly(c);
  keys = (Array.isArray(keys) ? keys : [keys]).map((k) => String(k || '')).filter((k, i, a) => k && a.indexOf(k) === i); on = on === true;
  if (!keys.length) fail('Choose a class.');
  if (keys.length > 12) fail('Switch the classes of one year at a time.');
  const found = await c.db.all('SELECT k.id, k.key, k.active FROM classes k JOIN json_each(?1) j ON k.key = j.value', JSON.stringify(keys));
  if (found.length !== keys.length) fail('One of those classes is no longer in the list. Reload the page.');
  const r = await c.db.run('UPDATE classes SET active = ?2 WHERE key IN (SELECT value FROM json_each(?1)) AND active <> ?2', JSON.stringify(keys), on ? 1 : 0);
  c.classRows = null;
  await audit(c, on ? 'class.on' : 'class.off', 'classes', '', null, { keys: keys }, r.changes + ' changed');
  await bumpRoles(c);
  return { on: on, changed: r.changes, checks: [], note: '', list: await getClasses(c) };
}
/** Adds a class that is not in the list yet. o: { campus, year, period }. It starts switched on. */
async function addClass(c, o) {
  await devOnly(c); o = o || {};
  const camp = await c.db.one('SELECT name FROM campuses WHERE name = ?1 AND active = 1', clean(o.campus, 60)); if (!camp) fail('Choose the campus.');
  const yg = yearGrades(c), year = Object.keys(yg).filter((y) => same(y, o.year))[0]; if (!year) fail('Choose the year.');
  const rows = await classRows(c), period = periodChoices(rows).all.filter((p) => same(p, String(o.period || '').replace(/\s+/g, ' ')))[0]; if (!period) fail('Choose the period.');
  const dup = rows.filter((r) => same(r.campus, camp.name) && same(r.year, year) && same(r.period, period))[0];
  if (dup) fail(clsName(dup) + ' is already in the list' + (dup.active ? '.' : ' and is switched off. Switch it on in the list instead.'));
  if (!(await c.db.one(`SELECT id FROM rosters WHERE campus = ?1 AND program = 'Jamia' AND active = 1`, camp.name))) fail(camp.name + ' has no Jamia roster, so a class there would have no students. The roster has to exist first.');
  const key = newKey();
  try { await c.db.run('INSERT INTO classes (key, campus, year, period, grade, active) VALUES (?1, ?2, ?3, ?4, ?5, 1)', key, camp.name, year, period, yg[year]); }
  catch (e) { fail('That class was added a moment ago. Reload the page.'); }
  c.classRows = null;
  await audit(c, 'class.add', 'classes', key, null, { campus: camp.name, year: year, period: period }, '');
  await bumpRoles(c);
  return { name: [camp.name, year, period].join(' '), key: key, ok: true, check: 'Ready. Its students are the ' + yg[year] + ' students on the ' + camp.name + ' roster.', archive: true, list: await getClasses(c) };
}

/* ------------------------------------------------------------------ the teaching grid */
/** Everyone who could stand in front of a class: staff ranks, never students. */
function teacherPool(rd, users) {
  return users.filter((u) => u.active).map((u) => {
    const mine = u.roles.map((n) => rd.byName[n.toLowerCase()]).filter(Boolean);
    const level = mine.length ? Math.min.apply(null, mine.map((r) => r.level)) : 99;
    const camps = mine.some((r) => !r.campus) ? [] : Array.from(new Set(mine.map((r) => r.campus).filter(Boolean)));
    return { email: u.email, name: u.name || u.email, level: level, campuses: camps, role: mine.length ? mine[0].role : '', short: mine.length ? String(mine[0].role).split('(')[0].trim() : '' };
  }).filter((p) => p.level >= 2 && p.level <= 7).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}
async function getTeachingGrid(c) {
  const me = await whoIs(c), rd = await roleData(c), users = await allUsers(c), rows = await classRows(c);
  const mailOf = {}; users.forEach((u) => { mailOf[u.id] = u.email; });
  const by = {}; (await c.db.all('SELECT class_id, user_id FROM class_teachers')).forEach((t) => { if (mailOf[t.user_id]) (by[t.class_id] = by[t.class_id] || []).push(mailOf[t.user_id]); });
  const campuses = [], years = [], periods = [], cells = {}, counts = {};
  rows.forEach((r) => {
    if (campuses.indexOf(r.campus) < 0) campuses.push(r.campus);
    if (years.indexOf(r.year) < 0) years.push(r.year);
    if (periods.indexOf(r.period) < 0) periods.push(r.period);
    const list = by[r.id] || [];
    cells[r.key] = { key: r.key, campus: r.campus, year: r.year, period: r.period, teachers: list, active: !!r.active, grade: r.grade, name: r.name || '' };
    list.forEach((e) => { counts[e] = (counts[e] || 0) + 1; });
  });
  years.sort(numOrd); periods.sort(numOrd);
  return { campuses: campuses, years: years, periods: periods, cells: cells, teachers: teacherPool(rd, users).map((p) => Object.assign({ slots: counts[p.email] || 0 }, p)),
    canEdit: can(me, 'Roles & Users') === 'edit', me: me };
}
/** Adds or removes one person in one square, which is what a drag or an X does. */
async function assignTeacher(c, key, email, on) {
  const e = lower(email); if (!e) fail('Which person?');
  const k = await c.db.one('SELECT id, key FROM classes WHERE key = ?1', String(key || '')); if (!k) fail('That period is not in the list of classes.');
  const u = await c.db.one('SELECT id FROM users WHERE email = ?1', e); if (!u) fail('That person is not on the people list.');
  if (on === false) await c.db.run('DELETE FROM class_teachers WHERE class_id = ?1 AND user_id = ?2', k.id, u.id);
  else await c.db.run('INSERT OR IGNORE INTO class_teachers (class_id, user_id) VALUES (?1, ?2)', k.id, u.id);
  await bumpRoles(c);
  const next = (await c.db.all('SELECT u.email FROM class_teachers t JOIN users u ON u.id = t.user_id WHERE t.class_id = ?1 ORDER BY u.name COLLATE NOCASE', k.id)).map((r) => r.email);
  return { key: k.key, teachers: next };
}
/** The class keys this person may open, or null when they may open all of them (their campus filter still applies). */
export async function myTeachingKeys(c) {
  const me = await whoIs(c);
  if (me.isOwner && !me.previewing) return null;
  if (me.level && me.level <= 4) return null;                            // a Principal and everyone above sees every period
  if (hasFeature(me, 'periods.allAssigned')) return null;
  if (!me.email) return [];
  const grade = myGrade(me);
  if (grade) {                                                          // a student: the class periods of his own year
    const camp = me.campuses || [];
    return (await classRows(c)).filter((r) => sameGrade(r.grade, grade) && (!camp.length || camp.indexOf(r.campus) > -1)).map((r) => r.key);
  }
  return (await c.db.all('SELECT k.key FROM class_teachers t JOIN classes k ON k.id = t.class_id JOIN users u ON u.id = t.user_id WHERE u.email = ?1', me.email)).map((r) => r.key);
}

register({
  getClasses: { rule: 'session', run: getClasses },
  setClassOn: { rule: 'session', write: true, run: setClassOn },
  addClass: { rule: 'session', write: true, run: addClass },
  getTeachingGrid: { rule: ['Roles & Users', 'view'], run: getTeachingGrid },
  assignTeacher: { rule: ['Roles & Users', 'edit'], run: assignTeacher }
});
setupHooks.push(seedClasses);
