/* BEHAVIOR & CONDUCT, kept in the portal itself.
 *
 * Twice a month the Night Administrator scores every Jamia student of his campus out of 10 in six categories (60 in all):
 * once for the 1st to the 14th, once for the 15th to the end of the month.
 *
 *   - One line per student per half-month in the conduct table. The half a date falls in decides the line: scoring again for
 *     the same half (on the same date or a later one) replaces it, and every score that changed goes to conduct_changes.
 *   - Every student needs all six scores before anything is saved.
 *   - A month's points for a student: each category's average over the halves entered, turned into that category's share of
 *     the 60 points (Settings key "Conduct Weights"; 10 each unless the Developer changes them).
 *   - A half whose first day (the 1st or the 15th) falls on a holiday or an excused day for this programme is not expected.
 *   - A student sees his own scores and nothing else.
 */
import { fail, isDay } from '../core/util.mjs';
import { register, saveSettings } from '../core/api.mjs';
import { whoIs, isDev } from '../core/roles.mjs';
import { daysOff, offLine } from './settings.mjs';
import { stamp } from './gradebook.mjs';
import { reach, hereDay, campusStudents, selfStudent, monthOf } from './programs.mjs';

export const CONDUCT_TAB = 'Behavior & Conduct';
export const CATEGORIES = ['Respect and Kindness toward Staff and Peers', 'Collaborative Leadership and Proactive Student Support', 'Punctuality & Preparedness',
  'Cooperation in Communal Responsibility', 'Personal Hygiene, Appearance & Space Upkeep', 'Adherence to Institutional Rules & Boundaries'];
const SHORT = ['Respect & Kindness', 'Leadership & Support', 'Punctuality', 'Communal Responsibility', 'Hygiene & Space', 'Rules & Boundaries'];
const DEFAULT_SCORE = 8, COLS = ['s1', 's2', 's3', 's4', 's5', 's6'];
/** '2026-12-09' -> '2026-12a'; the 15th on -> 'b' */
export const periodOf = (day) => day.slice(0, 7) + (Number(day.slice(8, 10)) <= 14 ? 'a' : 'b');
const dueDay = (period) => period.slice(0, 7) + (period.slice(7) === 'a' ? '-01' : '-15');
export function weights(c) {
  const w = String((c.set || {})['Conduct Weights'] || '').split(',').map((x) => Number(x.trim()));
  return w.length === 6 && w.every((x) => isFinite(x) && x >= 0) && Math.abs(w.reduce((a, b) => a + b, 0) - 60) < 1e-6 ? w : [10, 10, 10, 10, 10, 10];
}
async function who(c) { return reach(c, CONDUCT_TAB, true); }
function needCampus(r, campus) { campus = String(campus || ''); if (r.campuses.indexOf(campus) < 0) fail('That campus is not on your list.', 403); return campus; }

async function cdHome(c) {
  const r = await who(c), today = {};
  for (const k of r.campuses) today[k] = await hereDay(c, k);
  return { canEdit: r.canEdit && !r.own, ownOnly: r.own, campuses: r.own ? [] : r.campuses, today: today, categories: CATEGORIES, short: SHORT, defaultScore: DEFAULT_SCORE, weights: weights(c), canSetWeights: isDev(r.me) };
}
/** The form for the half-month a date falls in: every active student with the scores already saved for that half. */
async function cdOpen(c, campus, dateKey) {
  const r = await who(c); if (r.own) fail('The scoring form is for staff.', 403);
  campus = needCampus(r, campus);
  const here = await hereDay(c, campus), day = isDay(dateKey) ? String(dateKey) : here, period = periodOf(day);
  const got = {}; (await c.db.all('SELECT * FROM conduct WHERE campus = ?1 AND period = ?2', campus, period)).forEach((x) => { got[x.student_id] = x; });
  const all = await campusStudents(c, campus, true), line = offLine(await daysOff(c), dueDay(period), campus, 'bc'), any = Object.keys(got).map((k) => got[k]);
  const last = any.slice().sort((a, b) => ((a.updated_at || a.at) < (b.updated_at || b.at) ? 1 : -1))[0];
  return { campus: campus, day: day, today: here, period: period, half: period.slice(7) === 'a' ? 1 : 2, off: line ? { note: line.note, kind: line.kind } : null,
    students: all.filter((s) => s.active || got[s.id]).map((s) => { const x = got[s.id]; return { id: s.id, name: s.name, group: s.group, active: !!s.active, values: x ? COLS.map((k) => x[k]) : null, day: x ? x.day : '' }; }),
    taken: last ? { by: last.updated_by || last.by_name, at: last.updated_at || last.at, count: any.length } : null, canEdit: r.canEdit && day <= here, future: day > here };
}
/** x: { day, scores: [{ id, values: [six whole numbers 1 to 10] }] } */
async function cdSave(c, campus, x) {
  const r = await who(c), me = r.me; x = x || {};
  if (r.own) fail('The scoring form is for staff.', 403);
  campus = needCampus(r, campus);
  const here = await hereDay(c, campus), day = String(x.day || '');
  if (!isDay(day)) fail('Choose the entry date.');
  if (day > here) fail('That day has not come yet.');
  if (!Array.isArray(x.scores) || !x.scores.length) fail('No students were sent.');
  if (x.scores.length > 600) fail('That is too many students for one form.');
  const period = periodOf(day), all = await campusStudents(c, campus, true), byId = {}; all.forEach((s) => { byId[s.id] = s; });
  const cur = {}; (await c.db.all('SELECT * FROM conduct WHERE campus = ?1 AND period = ?2', campus, period)).forEach((e) => { cur[e.student_id] = e; });
  const seen = {}, rows = [], changes = []; let added = 0, replaced = 0;
  x.scores.forEach((e) => {
    const id = Number(e && e.id), s = byId[id]; if (!s) fail('One of those students is no longer on the roster. Open the form again.');
    if (seen[id]) fail(s.name + ' is listed twice.'); seen[id] = 1;
    const v = Array.isArray(e.values) ? e.values.map(Number) : [];
    if (v.length !== 6 || v.some((n) => !Number.isInteger(n) || n < 1 || n > 10)) fail('Missing a score for ' + s.name + '. Fill in every category, 1 to 10, before saving.');
    const old = cur[id];
    if (old) { replaced++; COLS.forEach((k, i) => { if (old[k] !== v[i]) changes.push({ id: id, cat: CATEGORIES[i], from: String(old[k]), to: String(v[i]) }); }); } else added++;
    rows.push({ id: id, v: v, t: v.reduce((a, b) => a + b, 0) });
  });
  const left = all.filter((s) => s.active && !seen[s.id]);
  if (left.length) fail('Missing the scores for ' + left[0].name + (left.length > 1 ? ' and ' + (left.length - 1) + ' more' : '') + '.');
  const at = stamp(c), by = me.name || me.email;
  const st = [c.db.st(`INSERT INTO conduct (campus, period, day, student_id, s1, s2, s3, s4, s5, s6, total, by_name, at)
      SELECT ?2, ?3, ?4, value->>'id', value->'v'->>0, value->'v'->>1, value->'v'->>2, value->'v'->>3, value->'v'->>4, value->'v'->>5, value->>'t', ?5, ?6 FROM json_each(?1) WHERE true
      ON CONFLICT(student_id, period) DO UPDATE SET day = excluded.day, campus = excluded.campus, s1 = excluded.s1, s2 = excluded.s2, s3 = excluded.s3, s4 = excluded.s4, s5 = excluded.s5, s6 = excluded.s6,
        total = excluded.total, updated_by = excluded.by_name, updated_at = excluded.at`, [JSON.stringify(rows), campus, period, day, by, at])];
  if (changes.length) st.push(c.db.st(`INSERT INTO conduct_changes (at, campus, period, student_id, category, was, now, by_name) SELECT ?2, ?3, ?4, value->>'id', value->>'cat', value->>'from', value->>'to', ?5 FROM json_each(?1)`,
    [JSON.stringify(changes), at, campus, period, by]));
  await c.db.batch(st);
  return { campus: campus, day: day, period: period, half: period.slice(7) === 'a' ? 1 : 2, added: added, replaced: replaced, changed: changes.length, total: rows.length, savedAt: at };
}

/* ------------------------------------------------------------------ a month: both halves, the averages, who led */
/** One student's points for a set of his lines: each category's average, as its share of the 60. */
export function pointsOf(lines, w) {
  if (!lines.length) return null;
  let total = 0; COLS.forEach((k, i) => { total += (lines.reduce((a, e) => a + e[k], 0) / lines.length / 10) * w[i]; });
  return Math.round(total * 10) / 10;
}
/** Exported: Campus Status and the reports read the same figures. upTo: today, for a month still running. */
export async function conductMonth(c, campus, month, upTo) {
  const w = weights(c), hol = await daysOff(c);
  const rows = await c.db.all(`SELECT e.*, s.name, s.grade, s.active FROM conduct e JOIN students s ON s.id = e.student_id WHERE e.campus = ?1 AND e.period IN (?2, ?3) ORDER BY s.name COLLATE NOCASE`, campus, month + 'a', month + 'b');
  const roster = (await campusStudents(c, campus, true)).filter((s) => s.active);
  const halves = ['a', 'b'].map((h, i) => {
    const period = month + h, due = dueDay(period), n = rows.filter((e) => e.period === period).length, line = offLine(hol, due, campus, 'bc');
    const status = line ? (n ? 'Filled (not required)' : 'Not expected') : n ? 'Filled' : upTo && upTo < due ? 'Not due yet' : 'Missing';
    return { half: i + 1, period: period, due: due, count: n, status: status, expected: !line && !(upTo && upTo < due), off: line ? line.note : '' };
  });
  const by = {}; rows.forEach((e) => { (by[e.student_id] = by[e.student_id] || { id: e.student_id, name: e.name, grade: e.grade, lines: [] }).lines.push(e); });
  const students = Object.keys(by).map((k) => { const s = by[k], a = s.lines.filter((e) => e.period.slice(7) === 'a')[0], b = s.lines.filter((e) => e.period.slice(7) === 'b')[0];
    return { id: s.id, name: s.name, grade: s.grade, a: a ? COLS.map((x) => a[x]) : null, b: b ? COLS.map((x) => b[x]) : null, aTotal: a ? a.total : null, bTotal: b ? b.total : null, points: pointsOf(s.lines, w) }; });
  const catPct = rows.length ? COLS.map((k) => Math.round(rows.reduce((a, e) => a + e[k], 0) / (rows.length * 10) * 1000) / 10) : null;
  const pts = students.filter((s) => s.points !== null), campusPoints = pts.length ? Math.round(pts.reduce((a, s) => a + s.points, 0) / pts.length * 10) / 10 : null;
  const perfect = pts.filter((s) => s.points >= 60 - 1e-9).map((s) => s.name), marks = [];
  pts.slice().sort((a, b) => b.points - a.points).forEach((s) => { if (marks.indexOf(s.points) < 0) marks.push(s.points); });
  const places = perfect.length ? [] : marks.slice(0, 3).map((v, i) => ({ place: ['1st', '2nd', '3rd'][i], points: v, names: pts.filter((s) => s.points === v).map((s) => s.name) }));
  const expHalves = halves.filter((h) => h.expected).length;
  return { month: month, halves: halves, students: students, categoryPct: catPct, campusPoints: campusPoints, perfect: perfect, places: places, weights: w,
    submissionsExpected: expHalves, submissionsFilled: halves.filter((h) => h.expected && h.count).length, entriesExpected: expHalves * roster.length, entriesFilled: halves.filter((h) => h.expected).reduce((a, h) => a + h.count, 0) };
}
async function cdMonth(c, campus, ym) {
  const r = await who(c); if (r.own) fail('That page is for staff.', 403);
  campus = needCampus(r, campus);
  const here = await hereDay(c, campus), month = monthOf(ym, here), m = await conductMonth(c, campus, month, month === here.slice(0, 7) ? here : (month > here.slice(0, 7) ? '0000-00-00' : ''));
  const months = (await c.db.all('SELECT DISTINCT substr(period, 1, 7) AS m FROM conduct WHERE campus = ?1 ORDER BY m DESC', campus)).map((x) => x.m); if (months.indexOf(month) < 0) months.unshift(month);
  return Object.assign(m, { campus: campus, months: months, categories: CATEGORIES, short: SHORT, today: here });
}
async function cdLog(c, campus) {
  const r = await who(c); if (r.own) fail('That list is for staff.', 403);
  campus = needCampus(r, campus);
  return (await c.db.all('SELECT x.at, x.period, x.category, x.was, x.now, x.by_name, s.name FROM conduct_changes x LEFT JOIN students s ON s.id = x.student_id WHERE x.campus = ?1 ORDER BY x.id DESC LIMIT 150', campus))
    .map((x) => ({ at: x.at, period: x.period, student: x.name || '', category: x.category, from: x.was, to: x.now, by: x.by_name }));
}
/** A student's own scores, newest first. */
async function cdMine(c) {
  const me = await whoIs(c), s = await selfStudent(c, me);
  if (!s) return { name: me.name || '', lines: [], none: true, categories: CATEGORIES, short: SHORT };
  const rows = await c.db.all('SELECT * FROM conduct WHERE student_id = ?1 ORDER BY period DESC LIMIT 40', s.id), w = weights(c);
  return { name: s.name, grade: s.grade, campus: s.campus, categories: CATEGORIES, short: SHORT, points: pointsOf(rows, w),
    lines: rows.map((e) => ({ period: e.period, half: e.period.slice(7) === 'a' ? 1 : 2, day: e.day, values: COLS.map((k) => e[k]), total: e.total })) };
}
/** The Developer alone: how many of the 60 points each category carries. */
async function cdSaveWeights(c, list) {
  const w = Array.isArray(list) ? list.map(Number) : [];
  if (w.length !== 6 || w.some((x) => !isFinite(x) || x < 0)) fail('Give a number of points for each of the six categories.');
  const sum = w.reduce((a, b) => a + b, 0); if (Math.abs(sum - 60) > 1e-6) fail('The six add up to ' + (Math.round(sum * 10) / 10) + '. They must add up to 60.');
  await saveSettings(c, { 'Conduct Weights': w.join(', ') });
  return w;
}

register({
  cdHome: { rule: [CONDUCT_TAB, 'view'], run: cdHome },
  cdOpen: { rule: [CONDUCT_TAB, 'view'], run: cdOpen },
  cdMonth: { rule: [CONDUCT_TAB, 'view'], run: cdMonth },
  cdLog: { rule: [CONDUCT_TAB, 'view'], run: cdLog },
  cdMine: { rule: [CONDUCT_TAB, 'view'], run: cdMine },
  cdSave: { rule: [CONDUCT_TAB, 'edit'], run: cdSave },
  cdSaveWeights: { rule: 'dev', write: true, run: cdSaveWeights }
});
