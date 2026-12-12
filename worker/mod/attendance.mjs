/* CLASS ATTENDANCE, kept in the portal itself.
 *
 * For each class period and day there is one line in att_days (who took it, when, and the counts) and one line per student
 * in att_marks: P present, T tardy (with the time he arrived), A absent or E excused (with the reason).
 *
 *   - Whoever stands on the square of the teaching grid takes its attendance; a Principal and above may take any period of
 *     their campus. The page asks for a mark for every student, so a day is either taken whole or not at all.
 *   - Saving a day that was already taken replaces it. Every mark that changed is written to att_changes with who changed it,
 *     so a correction never hides what was there before.
 *   - A day that has not come yet cannot be taken. A holiday or an excused day shows as a day off: nothing is expected, and
 *     if attendance is taken anyway the reports leave it out.
 *   - A student sees his own marks and nothing else.
 */
import { fail, clean, isDay, dayIn, timeIn } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, myCampuses } from '../core/roles.mjs';
import { sameGrade, numOrd, today } from '../core/school.mjs';
import { classRows, myTeachingKeys } from './classes.mjs';
import { daysOff, offLine } from './settings.mjs';
import { dayRule } from './programs.mjs';
import { gbCfg, gbClasses, periodLabel, stamp } from './gradebook.mjs';

const CODE = { Present: 'P', Tardy: 'T', Absent: 'A', Excused: 'E' }, WORD = { P: 'Present', T: 'Tardy', A: 'Absent', E: 'Excused' };
/** After this time of day (the campus's own clock) a class that has not been taken counts as missing. Settings: Period Alert Time. */
export const alertTime = (c, campus) => {
  try { const d = JSON.parse(c.set['Due Times'] || '{}'), o = campus ? d[campus + '|isl'] : '', all = campus ? d['*|isl'] : ''; if (/^\d{2}:\d{2}$/.test(o || '')) return o; if (/^\d{2}:\d{2}$/.test(all || '')) return all; } catch (e) {}   // a campus's own time (Settings, Days & Deadlines)
  const v = String(c.set['Period Alert Time'] || '16:00').trim(); return /^\d{1,2}:\d{2}$/.test(v) ? ('0' + v).slice(-5) : '16:00';
};
/** The weekdays class periods run on. Settings key "Class Days" (for example Mon-Fri, the default, or Mon-Thu). */
export const classDays = (c) => (dayRule((c.set || {})['Class Days']) || {}).days || [1, 2, 3, 4, 5];
const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
const describe = (status, note) => WORD[status] + (note ? ' (' + (status === 'T' ? 'arrived ' : '') + note + ')' : '');

async function campusTz(c) { if (!c.campusTz) { const m = {}; (await c.db.all('SELECT name, tz FROM campuses')).forEach((r) => { m[r.name] = r.tz; }); c.campusTz = m; } return c.campusTz; }   // filled first, kept second: work that runs side by side never sees it half-filled
/** The classes this person may see here, each with what it is called. own: a student. */
async function myClasses(c) {
  const me = await whoIs(c), keys = await myTeachingKeys(c), camps = myCampuses(me);
  let rows = await classRows(c);
  if (keys) rows = rows.filter((r) => keys.indexOf(r.key) > -1);
  if (camps.length) rows = rows.filter((r) => camps.indexOf(r.campus) > -1);
  return { me: me, rows: rows, assigned: keys ? keys.length : -1, limited: !!keys, own: !me.isOwner || me.previewing ? me.rowScope === 'own' : false };
}
async function names(c, rows) {
  const out = {};
  try { const term = (await gbCfg(c)).term, by = {}; (await gbClasses(c)).forEach((x) => { if (x.term === term && x.status === 'open') (by[x.key] = by[x.key] || []).push(x); });
    rows.forEach((r) => { out[r.key] = periodLabel(String(r.name || '').trim(), by[r.key]); }); } catch (e) {}
  return out;
}
/** One class the person may open, or a refusal. */
async function need(c, key) {
  const m = await myClasses(c), r = m.rows.filter((x) => x.key === String(key || ''))[0];
  if (!r) fail('That class is not on your list.', 403);
  return { m: m, r: r };
}
const logOut = (d) => (d ? { by: d.taken_by, at: d.taken_at, updatedBy: d.updated_by || '', updatedAt: d.updated_at || '', present: d.present, tardy: d.tardy, absent: d.absent, excused: d.excused, total: d.total } : null);

/* ------------------------------------------------------------------ the grid for one day: which periods are in, which are missing */
async function getPeriods(c, dateKey) {
  const m = await myClasses(c), tzs = await campusTz(c), t = today(c), day = isDay(dateKey) ? String(dateKey) : t, hol = await daysOff(c), at = alertTime(c), noClass = classDays(c).indexOf(weekday(day)) < 0;
  const taken = {}; (await c.db.all('SELECT * FROM att_days WHERE day = ?1', day)).forEach((d) => { taken[d.class_id] = d; });
  const nm = await names(c, m.rows), camps = [], years = [], periods = [];
  const out = m.rows.map((r) => {
    if (camps.indexOf(r.campus) < 0) camps.push(r.campus); if (years.indexOf(r.year) < 0) years.push(r.year); if (periods.indexOf(r.period) < 0) periods.push(r.period);
    const tz = tzs[r.campus] || 'America/Chicago', here = dayIn(tz, c.now), hhmm = timeIn(tz, c.now), line = offLine(hol, day, r.campus, 'isl'), L = taken[r.id] || null;
    const late = day < here || (day === here && hhmm >= alertTime(c, r.campus));
    const state = L ? 'done' : line || (noClass && r.active) ? 'off' : !r.active ? 'inactive' : day > here ? 'waiting' : late ? 'missing' : 'waiting';
    return { key: r.key, campus: r.campus, year: r.year, period: r.period, active: !!r.active, state: state, off: line ? line.note : noClass ? 'No classes' : '', log: logOut(L), grade: r.grade, name: nm[r.key] || '', mail: m.own ? '' : (r.alert_email || '') };
  });
  years.sort(numOrd); periods.sort(numOrd);
  return { assignedOnly: m.limited, assignedCount: m.assigned, date: day, today: t, alertTime: at, rows: out, campuses: camps, years: years, periods: periods, ownOnly: m.own, canEdit: can(m.me, 'Islamic Studies') === 'edit' };
}

/* ------------------------------------------------------------------ taking a day */
async function roster(c, r) {
  return (await c.db.all(`SELECT id, name, grade, active FROM students WHERE campus = ?1 AND program = 'Jamia' AND status = 'enrolled' ORDER BY name COLLATE NOCASE`, r.campus)).filter((s) => sameGrade(s.grade, r.grade));
}
/** Everything the attendance form needs for one class and day: the students with any marks already saved. */
async function attOpen(c, key, dateKey) {
  const g = await need(c, key), r = g.r, tzs = await campusTz(c), here = dayIn(tzs[r.campus] || 'America/Chicago', c.now), day = isDay(dateKey) ? String(dateKey) : here;
  if (g.m.own) fail('The attendance form is for staff.', 403);
  const got = {}; (await c.db.all('SELECT student_id, status, note FROM att_marks WHERE class_id = ?1 AND day = ?2', r.id, day)).forEach((x) => { got[x.student_id] = x; });
  const d = await c.db.one('SELECT * FROM att_days WHERE class_id = ?1 AND day = ?2', r.id, day), all = await roster(c, r);
  const list = all.filter((s) => s.active || got[s.id]).map((s) => { const x = got[s.id]; return { id: s.id, name: s.name, active: !!s.active, status: x ? WORD[x.status] : '', time: x && x.status === 'T' ? x.note : '', reason: x && x.status !== 'T' ? x.note : '' }; });
  const line = offLine(await daysOff(c), day, r.campus, 'isl'), nm = await names(c, [r]);
  return { key: r.key, campus: r.campus, year: r.year, period: r.period, name: nm[r.key] || '', grade: r.grade, day: day, today: here, active: !!r.active, off: line ? { note: line.note, kind: line.kind } : null,
    students: list, taken: logOut(d), canEdit: can(g.m.me, 'Islamic Studies') === 'edit' && !!r.active && day <= here, future: day > here };
}
/** p: { day, records: [{ id, status ('Present' | 'Tardy' | 'Absent' | 'Excused'), time, reason }] }. Every active student must have a mark. */
async function attSave(c, key, p) {
  const g = await need(c, key), r = g.r, me = g.m.me; p = p || {};
  if (g.m.own) fail('The attendance form is for staff.', 403);
  if (!r.active) fail('This class is switched off, so its attendance is not taken. Ask your Principal. They will escalate it and get it taken care of.');
  const tzs = await campusTz(c), here = dayIn(tzs[r.campus] || 'America/Chicago', c.now), day = String(p.day || '');
  if (!isDay(day)) fail('Choose the day.');
  if (day > here) fail('That day has not come yet.');
  if (!Array.isArray(p.records) || !p.records.length) fail('No students were sent.');
  if (p.records.length > 400) fail('That is too many students for one class.');
  const all = await roster(c, r), byId = {}; all.forEach((s) => { byId[s.id] = s; });
  const cur = {}; (await c.db.all('SELECT student_id, status, note FROM att_marks WHERE class_id = ?1 AND day = ?2', r.id, day)).forEach((x) => { cur[x.student_id] = x; });
  const seen = {}, rows = [], counts = { Present: 0, Tardy: 0, Absent: 0, Excused: 0 }, flagged = [], changes = [];
  p.records.forEach((x) => {
    const id = Number(x && x.id), s = byId[id]; if (!s) fail('One of those students is no longer in this class. Open the form again.');
    if (seen[id]) fail(s.name + ' is listed twice.'); seen[id] = 1;
    const code = CODE[String(x.status || '')]; if (!code) fail('Choose a mark for ' + s.name + '.');
    const note = code === 'T' ? clean(x.time, 20) : code === 'P' ? '' : clean(x.reason, 300);
    counts[WORD[code]]++;
    if (code !== 'P') flagged.push({ name: s.name, status: WORD[code], detail: code === 'T' ? (note ? 'arrived ' + note : '') : note });
    const old = cur[id];
    if (old && (old.status !== code || (old.note || '') !== note)) changes.push({ id: id, name: s.name, from: describe(old.status, old.note), to: describe(code, note) });
    rows.push({ id: id, s: code, n: note });
  });
  const left = all.filter((s) => s.active && !seen[s.id]);
  if (left.length) fail('Choose a mark for ' + left[0].name + (left.length > 1 ? ' and ' + (left.length - 1) + ' more' : '') + '.');
  const had = await c.db.one('SELECT id FROM att_days WHERE class_id = ?1 AND day = ?2', r.id, day), at = stamp(c), who = me.name || me.email, js = JSON.stringify(rows);
  const st = [
    c.db.st(`INSERT INTO att_marks (class_id, day, student_id, status, note) SELECT ?2, ?3, value->>'id', value->>'s', value->>'n' FROM json_each(?1) WHERE true
      ON CONFLICT(class_id, day, student_id) DO UPDATE SET status = excluded.status, note = excluded.note`, [js, r.id, day]),
    c.db.st(`DELETE FROM att_marks WHERE class_id = ?2 AND day = ?3 AND student_id NOT IN (SELECT value->>'id' FROM json_each(?1))`, [js, r.id, day]),
    c.db.st(`INSERT INTO att_days (class_id, day, taken_by, taken_at, present, tardy, absent, excused, total) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
      ON CONFLICT(class_id, day) DO UPDATE SET updated_by = excluded.taken_by, updated_at = excluded.taken_at, present = excluded.present, tardy = excluded.tardy, absent = excluded.absent, excused = excluded.excused, total = excluded.total`,
      [r.id, day, who, at, counts.Present, counts.Tardy, counts.Absent, counts.Excused, rows.length])
  ];
  if (changes.length) st.push(c.db.st(`INSERT INTO att_changes (at, class_id, day, student_id, was, now, by_name) SELECT ?2, ?3, ?4, value->>'id', value->>'from', value->>'to', ?5 FROM json_each(?1)`, [JSON.stringify(changes), at, r.id, day, who]));
  await c.db.batch(st);
  for (const f of attendanceSaved) { try { await f(c, r, day); } catch (e) {} }
  return { campus: r.campus, year: r.year, period: r.period, day: day, overwrite: !!had, total: rows.length, counts: counts, flagged: flagged, changes: changes.map((x) => ({ name: x.name, from: x.from, to: x.to })), savedAt: at };
}
/** Work other pages add to: what follows a saved day (a notice that is no longer needed, for one). Each: async (c, classRow, day) => ... */
export const attendanceSaved = [];

/* ------------------------------------------------------------------ looking back: a class's month, a student's own marks, the changes */
const monthOf = (v, fallback) => (/^\d{4}-\d{2}$/.test(String(v || '')) ? String(v) : fallback.slice(0, 7));
/** One class for one month: students down, the days attendance was taken across. */
async function attMonth(c, key, ym) {
  const g = await need(c, key), r = g.r, t = today(c), month = monthOf(ym, t), me = g.m.me;
  let mine = 0;
  if (g.m.own) { const s = await c.db.one(`SELECT s.id FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'enrolled'`, me.email); mine = s ? s.id : -1; }
  const [days, marks, months] = await c.db.batch([
    c.db.st('SELECT day, taken_by, taken_at, updated_by, updated_at, present, tardy, absent, excused, total FROM att_days WHERE class_id = ?1 AND day >= ?2 AND day <= ?3 ORDER BY day', [r.id, month + '-01', month + '-31']),
    c.db.st('SELECT m.day, m.student_id, m.status, m.note FROM att_marks m WHERE m.class_id = ?1 AND m.day >= ?2 AND m.day <= ?3' + (mine ? ' AND m.student_id = ?4' : ''), mine ? [r.id, month + '-01', month + '-31', mine] : [r.id, month + '-01', month + '-31']),
    c.db.st('SELECT DISTINCT substr(day, 1, 7) AS m FROM att_days WHERE class_id = ?1 ORDER BY m DESC', [r.id])
  ]);
  const by = {}, ids = {}; (marks.results || []).forEach((x) => { ((by[x.student_id] = by[x.student_id] || {})[x.day] = x.note ? [x.status, x.note] : [x.status]); ids[x.student_id] = 1; });
  const all = await roster(c, r), seen = {};
  const students = all.filter((s) => (mine ? s.id === mine : (s.active || ids[s.id]))).map((s) => { seen[s.id] = 1; return { id: s.id, name: s.name, active: !!s.active }; });
  const gone = Object.keys(ids).map(Number).filter((id) => !seen[id]);
  if (gone.length && !mine) (await c.db.all('SELECT id, name FROM students WHERE id IN (SELECT value FROM json_each(?1))', JSON.stringify(gone))).forEach((s) => students.push({ id: s.id, name: s.name, active: false, left: true }));
  const hol = await daysOff(c), off = {}; (days.results || []).forEach((d) => { const line = offLine(hol, d.day, r.campus, 'isl'); if (line) off[d.day] = line.note; });
  const nm = await names(c, [r]), list = (months.results || []).map((x) => x.m); if (list.indexOf(month) < 0) list.unshift(month);
  return { key: r.key, campus: r.campus, year: r.year, period: r.period, name: nm[r.key] || '', month: month, months: list, ownOnly: g.m.own,
    days: (days.results || []).map((d) => ({ day: d.day, by: mine ? '' : d.taken_by, at: d.taken_at, updatedBy: mine ? '' : (d.updated_by || ''), updatedAt: d.updated_at || '', off: off[d.day] || '' })), students: students, marks: by };
}
/** A student's own attendance across his class periods for one month. */
async function attMine(c, ym) {
  const me = await whoIs(c), t = today(c), month = monthOf(ym, t);
  const s = await c.db.one(`SELECT s.id, s.name, s.campus, s.grade FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'enrolled'`, me.email);
  if (!s) return { name: me.name || '', month: month, months: [month], classes: [], tally: {}, none: true };
  const rows = await c.db.all(`SELECT m.day, m.status, m.note, k.key, k.year, k.period, k.name FROM att_marks m JOIN classes k ON k.id = m.class_id WHERE m.student_id = ?1 AND m.day >= ?2 AND m.day <= ?3 ORDER BY m.day DESC`, s.id, month + '-01', month + '-31');
  const months = (await c.db.all('SELECT DISTINCT substr(day, 1, 7) AS m FROM att_marks WHERE student_id = ?1 ORDER BY m DESC', s.id)).map((x) => x.m); if (months.indexOf(month) < 0) months.unshift(month);
  const nm = await names(c, (await classRows(c)).filter((r) => r.campus === s.campus && sameGrade(r.grade, s.grade)));
  const by = {}, order = [], tally = { Present: 0, Tardy: 0, Absent: 0, Excused: 0 };
  rows.forEach((x) => { if (!by[x.key]) { by[x.key] = { key: x.key, period: x.period, name: nm[x.key] || '', days: [] }; order.push(x.key); } by[x.key].days.push({ day: x.day, status: WORD[x.status], note: x.note || '' }); tally[WORD[x.status]]++; });
  return { name: s.name, grade: s.grade, campus: s.campus, month: month, months: months, classes: order.map((k) => by[k]).sort((a, b) => numOrd(a.period, b.period)), tally: tally };
}
/** The marks of a class that were changed after they were first saved, newest first. Staff only. */
async function attLog(c, key) {
  const g = await need(c, key); if (g.m.own) fail('That list is for staff.', 403);
  return (await c.db.all('SELECT x.at, x.day, x.was, x.now, x.by_name, s.name FROM att_changes x LEFT JOIN students s ON s.id = x.student_id WHERE x.class_id = ?1 ORDER BY x.id DESC LIMIT 120', g.r.id))
    .map((x) => ({ at: x.at, day: x.day, student: x.name || '', from: x.was, to: x.now, by: x.by_name }));
}

register({
  getPeriods: { rule: ['Islamic Studies', 'view'], run: getPeriods },
  attOpen: { rule: ['Islamic Studies', 'view'], run: attOpen },
  attMonth: { rule: ['Islamic Studies', 'view'], run: attMonth },
  attMine: { rule: ['Islamic Studies', 'view'], run: attMine },
  attLog: { rule: ['Islamic Studies', 'view'], run: attLog },
  attSave: { rule: ['Islamic Studies', 'edit'], run: attSave }
});
