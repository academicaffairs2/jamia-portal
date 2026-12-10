/* THE GRADEBOOK: marks for the Islamic Studies classes.
 *
 * WHAT A CLASS IS. One line on the teaching grid: a class period (campus, year, period) + a semester + a subject. A square
 * can hold one subject per semester, and more than one when a period is shared. The teachers of a class are the teachers
 * standing on that square. These lines are the gb_classes table.
 *
 * WHERE THE MARKS LIVE. gb_items is one line per graded column (type, maximum, date, linked assignment, published or not)
 * and gb_marks one line per student per column: a number, or E (excused), A (absent), M (missing), with an optional comment.
 * A column belongs to an academic year, so a new year starts with empty columns while last year's stay where they are.
 * gb_log keeps every change to a mark that was already there and every column removed. A first mark into an empty cell is
 * not a change and is not logged.
 *
 * WHO SEES WHAT (on top of the Gradebook column of the role grid: none, view, edit)
 *   a student            his own page only: published columns, as they stand now
 *   a teacher            the classes on his squares; he enters marks there
 *   Principal and up     every class of their campus (campus-free ranks: every campus); they look, they do not enter marks,
 *                        unless they stand on the square or hold the switch 'gradebook.editAll'
 *   'settings.gradebook' the set-up: semesters, grade types and percentages, the rules, subjects on the teaching grid
 *
 * THE RESULT. Inside a grade type a student's result is points earned over points possible. Types are then combined by
 * their percentages. Blank = not marked yet, left out. E and A are left out. M counts as zero (or is left out: a setting).
 * A type with nothing marked yet has its percentage shared among the others (or counts as zero: a setting).
 * calc() below is the one place this is worked out on the server; the Gradebook page carries the same function for the live
 * figures on the teacher's grid, and a test holds the two to the same answers.
 */
import { fail, clean, nowIso, dayIn, isDay } from '../core/util.mjs';
import { register, saveSettings as putShared } from '../core/api.mjs';
import { whoIs, can, hasFeature, myCampuses, allUsers } from '../core/roles.mjs';
import { sameGrade, gradeKey, numOrd, yearNow, today, portalTz } from '../core/school.mjs';
import { classRows, myTeachingKeys } from './classes.mjs';
import { daysOff, holFor, holCovers } from './settings.mjs';

const TYPES_DEFAULT = [['Participation', 10, 10], ['Homework', 15, 10], ['Quizzes', 20, 10], ['Projects', 15, 10], ['Exams', 40, 100]];   // name, percent, the points a new column of that type starts with
const STATES = { E: 1, A: 1, M: 1 };
const txt = (v, n) => clean(v, n || 200);
const day10 = (v) => { const m = String(v == null ? '' : v).match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : ''; };
const newId = (p) => p + Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
/** Where a moment is shown to people: "2026-12-10 09:30" in the portal's own time zone. */
export const stamp = (c) => dayIn(portalTz(c), c.now) + ' ' + new Intl.DateTimeFormat('en-GB', { timeZone: portalTz(c), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(c.now));
export const skey = (id) => 's' + id;
export const sid = (key) => { const m = /^s(\d+)$/.exec(String(key || '')); return m ? Number(m[1]) : 0; };

/* ------------------------------------------------------------------ the set-up everyone reads */
/** "Mumtaz=80; Jayyid=60" -> [{name, min}] highest first. Empty when no named grades are used. */
function scaleOf(v) {
  return String(v || '').split(/[;\n]+/).map((p) => { const m = p.split('='); return { name: txt(m[0], 40), min: Number(m[1]) }; }).filter((x) => x.name && isFinite(x.min)).sort((a, b) => b.min - a.min);
}
export async function gbCfg(c) {
  if (c.gbCfg) return c.gbCfg;
  let [tr, ty, ov] = await c.db.batch([c.db.st('SELECT * FROM gb_terms ORDER BY sort, id'), c.db.st('SELECT * FROM gb_types ORDER BY sort, id'), c.db.st('SELECT * FROM gb_weights')]);
  if (!(tr.results || []).length && !(ty.results || []).length) {       // the first time the gradebook is asked for: two semesters and the standard grade types
    await c.db.batch([
      c.db.st(`INSERT OR IGNORE INTO gb_terms (name, current, sort) VALUES ('Semester 1', 1, 1), ('Semester 2', 0, 2)`),
      c.db.st(`INSERT OR IGNORE INTO gb_types (name, weight, sort, active, points) SELECT value->>0, value->>1, key + 1, 1, value->>2 FROM json_each(?1)`, [JSON.stringify(TYPES_DEFAULT)])
    ]);
    [tr, ty] = await c.db.batch([c.db.st('SELECT * FROM gb_terms ORDER BY sort, id'), c.db.st('SELECT * FROM gb_types ORDER BY sort, id')]);
  }
  const s = c.set, t = today(c);
  const terms = (tr.results || []).map((r) => ({ name: r.name, start: r.start || '', end: r.end || '', current: !!r.current, locked: !!r.locked }));
  const types = (ty.results || []).map((r, i) => ({ name: r.name, weight: Math.max(0, Number(r.weight) || 0), order: r.sort || i + 1, active: !!r.active, points: Number(r.points) > 0 ? Number(r.points) : (/exam/i.test(r.name) ? 100 : 10) }));
  const over = {}; (ov.results || []).forEach((r) => { (over[r.subject] = over[r.subject] || {})[r.type] = Math.max(0, Number(r.weight) || 0); });
  const dated = terms.filter((x) => x.start && x.end && x.start <= t && t <= x.end)[0], cur = dated || terms.filter((x) => x.current)[0] || terms[0];
  const has = (k) => s[k] !== undefined && String(s[k]) !== '';
  return (c.gbCfg = { terms: terms, term: cur ? cur.name : '', types: types, over: over, year: yearNow(c).name,
    pass: has('GB Pass Mark') && isFinite(Number(s['GB Pass Mark'])) ? Number(s['GB Pass Mark']) : 50,
    missingZero: String(s['GB Missing Counts As'] || 'Zero').trim().toLowerCase() !== 'left out',
    emptySpread: String(s['GB Empty Type'] || 'Spread').trim().toLowerCase() !== 'zero',
    hour: 6, scale: scaleOf(s['GB Scale']), scaleText: String(s['GB Scale'] || '') });
}
/** {type: percent} for one subject: the subject's own percentages when it has them, the standard ones otherwise. */
export function weightsOf(cfg, subject) {
  const own = cfg.over[subject], out = {};
  cfg.types.filter((t) => t.active).forEach((t) => { out[t.name] = own && own[t.name] !== undefined ? own[t.name] : t.weight; });
  return out;
}
/** THE RESULT for one student in one class. items: [{id,type,max}], marks: {itemId: value}, w: {type: percent}.
 *  -> { pct (null when nothing is marked), byType: {type: {pct, got, max, n}}, counted, blank, missing, excused }
 *  Keep in step with gbCalc in src/views/gradebook.html (test/calc.mjs compares them). */
export function calc(items, marks, w, missingZero, emptySpread) {
  const by = {}; let counted = 0, blank = 0, missing = 0, excused = 0;
  items.forEach((it) => {
    const v = marks[it.id], max = Number(it.max) || 0;
    if (v === undefined || v === null || v === '') { blank++; return; }
    if (v === 'E' || v === 'A') { excused++; return; }
    let got;
    if (v === 'M') { missing++; if (!missingZero) return; got = 0; } else { got = Number(v); if (!isFinite(got)) { blank++; return; } }
    if (max <= 0) return;
    const b = by[it.type] || (by[it.type] = { got: 0, max: 0, n: 0, pct: 0 });
    b.got += got; b.max += max; b.n++; counted++;
  });
  let num = 0, den = 0;
  Object.keys(w).forEach((t) => {
    const wt = Number(w[t]) || 0, b = by[t]; if (wt <= 0) return;
    if (b && b.max > 0) { b.pct = Math.round(b.got / b.max * 1000) / 10; num += wt * (b.got / b.max); den += wt; }
    else if (!emptySpread) den += wt;
  });
  Object.keys(by).forEach((t) => { const b = by[t]; if (b.max > 0) b.pct = Math.round(b.got / b.max * 1000) / 10; });
  return { pct: den > 0 && counted > 0 ? Math.round(num / den * 1000) / 10 : null, byType: by, counted: counted, blank: blank, missing: missing, excused: excused };
}
/** A mark as it is kept ('' | 'E' | 'A' | 'M' | a number as text) turned back into what the page works with. */
const markOut = (v) => (v === '' || v === null || v === undefined ? undefined : STATES[v] ? v : Number(v));

/* ------------------------------------------------------------------ the periods, the classes, and who is asking */
/** Every class period with the people on its square: { key: { id, key, campus, year, period, grade, teachers: [emails], names: [names], active, name } } */
export async function gbPeriods(c) {
  if (c.gbPeriods) return c.gbPeriods;
  const out = {}, byId = {};
  (await classRows(c)).forEach((r) => { byId[r.id] = out[r.key] = { id: r.id, key: r.key, campus: r.campus, year: r.year, period: r.period, grade: r.grade || r.year, teachers: [], names: [], active: !!r.active, name: String(r.name || '').trim() }; });
  (await c.db.all('SELECT t.class_id, u.email, u.name FROM class_teachers t JOIN users u ON u.id = t.user_id ORDER BY u.name COLLATE NOCASE')).forEach((t) => { const p = byId[t.class_id]; if (p) { p.teachers.push(String(t.email).toLowerCase()); p.names.push(t.name || t.email); } });
  return (c.gbPeriods = out);
}
/** What one class is called: the period name when the period has one (with the subject added when the square holds several), the subject otherwise. */
const label = (pname, subject, many) => (pname ? (many ? pname + ': ' + subject : pname) : String(subject || ''));
/** What one PERIOD is called in a list (attendance, reports): its name, or the subjects taught in it this semester. */
export const periodLabel = (pname, list) => pname || (list || []).map((x) => x.subject).filter((x, i, a) => x && a.indexOf(x) === i).join(', ');
export async function gbClasses(c) {
  if (c.gbClasses) return c.gbClasses;
  const per = await gbPeriods(c), rows = await c.db.all('SELECT id, class_key, term, subject, status FROM gb_classes ORDER BY created, id'), n = {};
  rows.forEach((r) => { const k = r.class_key + '|' + r.term; n[k] = (n[k] || 0) + 1; });
  return (c.gbClasses = rows.filter((r) => per[r.class_key]).map((r) => {
    const p = per[r.class_key], many = n[r.class_key + '|' + r.term] > 1;
    return { id: r.id, key: r.class_key, campus: p.campus, year: p.year, period: p.period, term: r.term, subject: r.subject, book: p.name, many: many, name: label(p.name, r.subject, many), status: r.status === 'closed' ? 'closed' : 'open' };
  }));
}
const cname = (x) => String((x && (x.name || label(x.book, x.subject, x.many))) || '');
export async function gbAccess(c) {
  if (c.gbAccess) return c.gbAccess;
  const me = await whoIs(c), boss = me.isOwner && !me.previewing;
  return (c.gbAccess = { me: me, boss: boss, email: String(me.email || '').toLowerCase(), name: me.name || me.email, student: !boss && me.rowScope === 'own', grade: boss ? '' : String(me.grade || ''),
    campuses: myCampuses(me), keys: await myTeachingKeys(c), edit: can(me, 'Gradebook') === 'edit', editAll: boss || hasFeature(me, 'gradebook.editAll'), setup: boss || hasFeature(me, 'settings.gradebook') });
}
const sees = (a, x) => !a.student && (!a.campuses.length || a.campuses.indexOf(x.campus) > -1) && (a.keys === null || a.keys.indexOf(x.key) > -1);
const seesKey = (a, p) => (!a.campuses.length || a.campuses.indexOf(p.campus) > -1) && (a.keys === null || a.keys.indexOf(p.key) > -1);
const mayEdit = (a, x, per) => a.edit && sees(a, x) && (a.editAll || ((per[x.key] || {}).teachers || []).indexOf(a.email) > -1);
async function classFor(c, id, a) {
  const x = (await gbClasses(c)).filter((k) => k.id === String(id))[0];
  if (!x || !sees(a, x)) fail('That class is not on your list.', 403);
  return x;
}
async function needSetup(c) { const a = await gbAccess(c); if (!a.setup) fail('Your role does not allow changing the gradebook set-up.', 403); return a; }
/** The students of a class: every enrolled Jamia student of that campus and year. */
export async function classStudents(c, campus, grade) {
  c.gbRoster = c.gbRoster || {};
  if (!c.gbRoster[campus]) c.gbRoster[campus] = await c.db.all(`SELECT id, name, grade, active FROM students WHERE campus = ?1 AND program = 'Jamia' AND status = 'enrolled' ORDER BY name COLLATE NOCASE`, campus);
  return c.gbRoster[campus].filter((s) => sameGrade(s.grade, grade)).map((s) => ({ email: skey(s.id), sid: s.id, name: s.name, active: !!s.active }));
}
/** The columns of one class this academic year (or of several classes: ids), oldest date first. */
async function itemsOf(c, ids, year) {
  const list = [].concat(ids); if (!list.length) return [];
  const rows = await c.db.all('SELECT i.* FROM gb_items i JOIN json_each(?1) j ON i.cls = j.value WHERE i.year = ?2', JSON.stringify(list), year);
  return rows.map((r) => ({ id: r.id, cls: r.cls, title: r.title, type: r.type, max: Number(r.max) || 0, date: r.day || '', assignment: r.assignment || '', published: !!r.published, order: r.sort || 0, kind: r.kind || '' }))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.order - b.order || a.id.localeCompare(b.id));
}
/** { marks: {itemId: {skey: value}}, notes: {itemId: {skey: text}} } for these columns. */
async function marksOf(c, itemIds) {
  const marks = {}, notes = {}; itemIds.forEach((i) => { marks[i] = {}; notes[i] = {}; });
  if (!itemIds.length) return { marks: marks, notes: notes };
  (await c.db.all('SELECT m.item_id, m.student_id, m.v, m.note FROM gb_marks m JOIN json_each(?1) j ON m.item_id = j.value', JSON.stringify(itemIds))).forEach((m) => {
    const v = markOut(m.v); if (v !== undefined) marks[m.item_id][skey(m.student_id)] = v; if (m.note) notes[m.item_id][skey(m.student_id)] = m.note;
  });
  return { marks: marks, notes: notes };
}

/* ------------------------------------------------------------------ opening the Gradebook */
async function getGradebook(c) {
  const a = await gbAccess(c), cfg = await gbCfg(c);
  const base = { terms: cfg.terms, term: cfg.term, types: cfg.types.filter((t) => t.active), pass: cfg.pass, scale: cfg.scale, missingZero: cfg.missingZero, emptySpread: cfg.emptySpread, hour: cfg.hour, year: cfg.year, canSetup: a.setup && !a.student, live: true };
  if (a.student) return Object.assign(base, { view: 'student', page: await ownPage(c, a) });
  const per = await gbPeriods(c);
  const classes = (await gbClasses(c)).filter((x) => sees(a, x)).map((x) => Object.assign({ teachers: (per[x.key] || {}).names || [], canEdit: mayEdit(a, x, per), weights: weightsOf(cfg, x.subject) }, x))
    .sort((x, y) => x.campus.localeCompare(y.campus) || numOrd(x.year, y.year) || numOrd(x.period, y.period) || x.subject.localeCompare(y.subject));
  return Object.assign(base, { view: 'staff', classes: classes, wide: a.keys === null, canEditAny: a.edit });
}
/** How often the students of a class period were there during a semester: present or tardy out of everyone marked, days excused for Islamic Studies left out. */
async function classAttendance(c, per, term) {
  const ex = holFor(await daysOff(c), per.campus).filter((h) => h.kind === 'excused' && holCovers(h, 'isl'));
  const rows = await c.db.all('SELECT day, present, tardy, total FROM att_days WHERE class_id = ?1 AND (?2 = \'\' OR day >= ?2) AND (?3 = \'\' OR day <= ?3)', per.id, term.start || '', term.end || '');
  let here = 0, all = 0, days = 0;
  rows.forEach((r) => { if (ex.some((h) => h.start <= r.day && r.day <= h.end)) return; here += (r.present || 0) + (r.tardy || 0); all += r.total || 0; days++; });
  return all > 0 ? { pct: Math.round(here / all * 100), days: days } : null;
}
/** One class, ready for the grid. */
async function gbOpenClass(c, id) {
  const a = await gbAccess(c), x = await classFor(c, id, a), cfg = await gbCfg(c), per = await gbPeriods(c), p = per[x.key];
  const canEdit = mayEdit(a, x, per), term = cfg.terms.filter((t) => t.name === x.term)[0] || {};
  const roster = await classStudents(c, x.campus, p.grade), items = await itemsOf(c, x.id, cfg.year), got = await marksOf(c, items.map((i) => i.id));
  const seen = {}, students = roster.map((s) => { seen[s.email] = 1; return { email: s.email, name: s.name, active: s.active }; });
  const extra = {}; items.forEach((i) => { Object.keys(got.marks[i.id]).concat(Object.keys(got.notes[i.id])).forEach((k) => { if (!seen[k]) extra[k] = 1; }); });
  if (Object.keys(extra).length) {                                       // a student with marks who has since left the year: kept on the grid, marked as left
    (await c.db.all('SELECT id, name FROM students WHERE id IN (SELECT value FROM json_each(?1))', JSON.stringify(Object.keys(extra).map(sid)))).forEach((s) => students.push({ email: skey(s.id), name: s.name, active: false, left: true }));
  }
  let att = null; try { att = await classAttendance(c, p, term); } catch (e) { att = null; }
  const asg = (await c.db.all('SELECT id, title, deadline, campus, grade, subject FROM assignments WHERE year = ?1', cfg.year))
    .filter((r) => !(r.campus && r.campus !== x.campus) && !(r.grade && !sameGrade(r.grade, p.grade)) && !(r.subject && r.subject !== x.subject)).map((r) => ({ id: r.id, title: r.title, deadline: day10(r.deadline) }));
  return { cls: Object.assign({ grade: p.grade }, x), students: students, items: items.map((i) => ({ id: i.id, title: i.title, type: i.type, max: i.max, date: i.date, assignment: i.assignment, published: i.published })),
    marks: got.marks, notes: got.notes, canEdit: canEdit && x.status === 'open' && (!term.locked || a.editAll), locked: !!term.locked, closed: x.status === 'closed',
    weights: weightsOf(cfg, x.subject), attendance: att, assignments: asg, at: stamp(c) };
}
async function editable(c, id) {
  const a = await gbAccess(c), x = await classFor(c, id, a), per = await gbPeriods(c), cfg = await gbCfg(c), term = cfg.terms.filter((t) => t.name === x.term)[0] || {};
  if (!mayEdit(a, x, per)) fail('You can look at this class but not change its marks.', 403);
  if (x.status === 'closed') fail('This class is closed. Its marks are kept as they are.');
  if (term.locked && !a.editAll) fail(x.term + ' is locked. To change a mark, ask your Principal. They will escalate it and get it taken care of.');
  return { a: a, c: x, per: per, cfg: cfg };
}
/** Writes new columns in one statement. list: [{title,type,max,date,assignment,published,kind}] -> the new ids */
async function addItems(c, cls, list, have, by, year) {
  const at = stamp(c), rows = list.map((it, k) => ({ id: newId('i') + k, cls: cls.id, year: year, title: it.title, type: it.type, max: it.max, day: it.date || '', assignment: it.assignment || '', published: it.published ? 1 : 0, sort: have + k + 1, by: by, at: at, kind: it.kind || '' }));
  await c.db.run(`INSERT INTO gb_items (id, cls, year, title, type, max, day, assignment, published, sort, by_name, at, kind)
    SELECT value->>'id', value->>'cls', value->>'year', value->>'title', value->>'type', value->>'max', value->>'day', value->>'assignment', value->>'published', value->>'sort', value->>'by', value->>'at', value->>'kind' FROM json_each(?1)`, JSON.stringify(rows));
  return rows.map((r) => r.id);
}
/** Adds a column or changes one. it: {id?, title, type, max, date, assignment, published, repeat (extra weekly copies, new columns only)} */
async function gbSaveItem(c, classId, it) {
  const g = await editable(c, classId), x = g.c; it = it || {};
  const title = txt(it.title, 120), type = txt(it.type, 60), max = Number(it.max), date = day10(it.date);
  if (!title) fail('Give the item a title.');
  if (!g.cfg.types.some((t) => t.active && t.name === type)) fail('Choose a grade type.');
  if (!isFinite(max) || max <= 0 || max > 10000) fail('The maximum must be a number above zero.');
  const items = await itemsOf(c, x.id, g.cfg.year), cur = it.id ? items.filter((i) => i.id === String(it.id))[0] : null;
  if (it.id && !cur) fail('That item is no longer there.');
  if (cur) {
    const over = (await c.db.one(`SELECT COUNT(*) AS n FROM gb_marks WHERE item_id = ?1 AND v NOT IN ('', 'E', 'A', 'M') AND CAST(v AS REAL) > ?2`, cur.id, max)).n;
    if (over) fail(over + ' mark(s) are above ' + max + '. Lower those first, or keep the maximum.');
    await c.db.run('UPDATE gb_items SET title = ?1, type = ?2, max = ?3, day = ?4, assignment = ?5, published = ?6 WHERE id = ?7', title, type, max, date, txt(it.assignment, 40), it.published ? 1 : 0, cur.id);
    return { id: cur.id };
  }
  const n = Math.max(0, Math.min(20, Math.floor(Number(it.repeat) || 0))), list = [];
  for (let k = 0; k <= n; k++) list.push({ title: n ? title + ' ' + (k + 1) : title, type: type, max: max, published: !!it.published, assignment: k ? '' : txt(it.assignment, 40),
    date: date && k ? new Date(Date.parse(date + 'T12:00:00Z') + k * 7 * 864e5).toISOString().slice(0, 10) : date });
  const made = await addItems(c, x, list, items.length, g.a.name, g.cfg.year);
  return { id: made[0], made: made.length };
}
/** A column taken away goes into the log: one line per mark and comment that went with it, then one line naming the column. */
async function logRemoved(c, by, it, what) {
  const at = stamp(c);
  await c.db.batch([
    c.db.st(`INSERT INTO gb_log (at, by_name, cls, item, item_title, student, old, now, note) SELECT ?1, ?2, ?3, ?4, ?5, (SELECT name FROM students WHERE id = m.student_id), m.v, '',
      CASE WHEN m.v <> '' THEN 'removed with the column' || CASE WHEN m.note <> '' THEN ' (comment: ' || m.note || ')' ELSE '' END ELSE 'comment removed with the column (was: ' || m.note || ')' END FROM gb_marks m WHERE m.item_id = ?4`, [at, by, it.cls, it.id, it.title]),
    c.db.st(`INSERT INTO gb_log (at, by_name, cls, item, item_title, student, old, now, note) VALUES (?1, ?2, ?3, ?4, ?5, '', ?5, '', ?6)`, [at, by, it.cls, it.id, it.title, what]),
    c.db.st('DELETE FROM gb_marks WHERE item_id = ?1', [it.id]),
    c.db.st('DELETE FROM gb_items WHERE id = ?1', [it.id])
  ]);
}
/** Removes a column and every mark in it. A column that came from an assignment is removed by removing the assignment, so the two never drift apart. */
async function gbDeleteItem(c, classId, itemId) {
  const g = await editable(c, classId), it = (await itemsOf(c, g.c.id, g.cfg.year)).filter((i) => i.id === String(itemId))[0]; if (!it) return true;
  if (it.assignment && await c.db.one('SELECT id FROM assignments WHERE id = ?1', it.assignment)) fail('"' + it.title + '" is an assignment. Remove the assignment and its column goes with it.');
  await logRemoved(c, g.a.name, it, 'item deleted');
  return true;
}
/** Copies the columns (not the marks) of one class into another: last semester's set-up, or the same subject in another year. */
async function gbCopyItems(c, fromId, toId) {
  const a = await gbAccess(c), from = await classFor(c, fromId, a), g = await editable(c, toId);
  const src = await itemsOf(c, from.id, g.cfg.year); if (!src.length) fail('That class has no items to copy.');
  const list = src.filter((it) => g.cfg.types.some((t) => t.active && t.name === it.type)).map((it) => ({ title: it.title, type: it.type, max: it.max, date: '', published: false, assignment: '' }));
  if (!list.length) fail('None of those items use a grade type that is switched on.');
  return { made: (await addItems(c, g.c, list, (await itemsOf(c, g.c.id, g.cfg.year)).length, g.a.name, g.cfg.year)).length };
}
/** Saves marks. changes: [{item, email, v, note}]  v: '' (clear) | a number from 0 to the column's maximum | 'E' | 'A' | 'M'.  note: text, or undefined to leave the comment alone.
 *  item may be 'new:<grade type>': the ready column of a type that has no column yet. It is made on the spot, once, and the answer
 *  carries made: {'new:Quizzes': '<the real id>'} so the page can carry on with the real column. */
async function gbSaveMarks(c, classId, changes) {
  const g = await editable(c, classId), x = g.c, list = (Array.isArray(changes) ? changes : []).slice(0, 600);
  if (!list.length) return { saved: 0 };
  const made = {}, want = {}; list.forEach((ch) => { const m = /^new:(.+)$/.exec(String(ch.item)); if (m) want[m[1]] = 1; });
  let have = await itemsOf(c, x.id, g.cfg.year);
  for (const t of Object.keys(want)) {
    const ty = g.cfg.types.filter((k) => k.active && k.name === t)[0]; if (!ty) fail('"' + t + '" is not a grade type that is switched on.');
    const ex = have.filter((i) => i.type === t && i.kind === 'default')[0];
    made['new:' + t] = ex ? ex.id : (await addItems(c, x, [{ title: t, type: t, max: ty.points, date: '', published: true, assignment: '', kind: 'default' }], have.length + Object.keys(made).length, g.a.name, g.cfg.year))[0];
  }
  if (Object.keys(want).length) have = await itemsOf(c, x.id, g.cfg.year);
  const items = {}; have.forEach((i) => { items[i.id] = i; });
  const p = g.per[x.key], roster = {}; (await classStudents(c, x.campus, p.grade)).forEach((s) => { roster[s.sid] = s.name; });
  const tidy = list.map((ch) => {
    const it = items[made[String(ch.item)] || String(ch.item)], who = sid(ch.email); if (!it) fail('One of those items is no longer there. Refresh the class.');
    let v = ch.v;
    if (v === null || v === undefined || String(v).trim() === '') v = '';
    else if (STATES[String(v).trim().toUpperCase()]) v = String(v).trim().toUpperCase();
    else { v = Number(v); if (!isFinite(v) || v < 0 || v > it.max) fail('"' + clean(ch.v, 20) + '" is not a mark for ' + it.title + ' (0 to ' + it.max + ', or E, A, M).'); v = String(v); }
    return { it: it, sid: who, v: v, note: ch.note === undefined || ch.note === null ? undefined : txt(ch.note, 500) };
  });
  const ids = Array.from(new Set(tidy.map((t) => t.it.id))), cur = {};
  (await c.db.all('SELECT m.item_id, m.student_id, m.v, m.note, s.name FROM gb_marks m JOIN json_each(?1) j ON m.item_id = j.value LEFT JOIN students s ON s.id = m.student_id', JSON.stringify(ids))).forEach((m) => { cur[m.item_id + '|' + m.student_id] = m; });
  const at = stamp(c), put = {}, log = []; let n = 0;
  tidy.forEach((ch) => {
    const k = ch.it.id + '|' + ch.sid, old = put[k] || cur[k] || null;
    if (!old && !roster[ch.sid]) fail('That student is not in this class.');
    const was = old ? old.v : '', wasNote = old ? old.note : '', name = (old && old.name) || roster[ch.sid] || '';
    const next = { item_id: ch.it.id, student_id: ch.sid, v: was, note: wasNote, name: name };
    // The log keeps changes: a mark replaced or cleared, a comment changed or removed. A first mark or comment into an empty cell is not logged.
    if (was !== ch.v) { next.v = ch.v; n++; if (was !== '') log.push({ cls: x.id, item: ch.it.id, title: ch.it.title, student: name, old: was, now: ch.v, note: '' }); }
    if (ch.note !== undefined && ch.note !== wasNote) { next.note = ch.note; n++; if (wasNote) log.push({ cls: x.id, item: ch.it.id, title: ch.it.title, student: name, old: '', now: '', note: ch.note ? 'comment: ' + ch.note : 'comment removed (was: ' + wasNote + ')' }); }
    put[k] = next;
  });
  if (n) {
    const rows = Object.keys(put).map((k) => put[k]), st = [
      c.db.st(`INSERT INTO gb_marks (item_id, student_id, v, note) SELECT value->>'item_id', value->>'student_id', value->>'v', value->>'note' FROM json_each(?1) WHERE true
        ON CONFLICT(item_id, student_id) DO UPDATE SET v = excluded.v, note = excluded.note`, [JSON.stringify(rows)]),
      c.db.st(`DELETE FROM gb_marks WHERE v = '' AND note = '' AND item_id IN (SELECT value FROM json_each(?1))`, [JSON.stringify(ids)])
    ];
    if (log.length) st.push(c.db.st(`INSERT INTO gb_log (at, by_name, cls, item, item_title, student, old, now, note) SELECT ?2, ?3, value->>'cls', value->>'item', value->>'title', value->>'student', value->>'old', value->>'now', value->>'note' FROM json_each(?1)`, [JSON.stringify(log), at, g.a.name]));
    await c.db.batch(st);
  }
  return { saved: n, at: at, made: made };
}
/** The last changes to a class's marks, newest first. */
async function gbLog(c, classId) {
  const a = await gbAccess(c), x = await classFor(c, classId, a);
  return (await c.db.all('SELECT at, by_name, item_title, student, old, now, note FROM gb_log WHERE cls = ?1 ORDER BY id DESC LIMIT 80', x.id)).map((r) => ({ at: r.at, by: r.by_name, item: r.item_title, student: r.student, old: r.old, now: r.now, note: r.note }));
}

/* ------------------------------------------------------------------ a student's page, and the campus overview */
const mondayOf = (day) => { const d = new Date(Date.parse(day + 'T12:00:00Z')); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
/** Everything one student's page shows, worked out now from the marks: each subject of the current semester with its
 *  published columns, the overall result, what is due, the trend. only: class ids to keep (a teacher sees his own subjects). */
async function buildPage(c, st, only) {
  const cfg = await gbCfg(c), per = await gbPeriods(c), t = today(c);
  const mine = (await gbClasses(c)).filter((x) => x.campus === st.campus && x.term === cfg.term && sameGrade((per[x.key] || {}).grade, st.grade) && (!only || only[x.id]));
  const items = await itemsOf(c, mine.map((x) => x.id), cfg.year), pub = items.filter((i) => i.published);
  const got = {}, notes = {};
  if (pub.length) (await c.db.all('SELECT m.item_id, m.v, m.note FROM gb_marks m JOIN json_each(?1) j ON m.item_id = j.value WHERE m.student_id = ?2', JSON.stringify(pub.map((i) => i.id)), st.id))
    .forEach((m) => { const v = markOut(m.v); if (v !== undefined) got[m.item_id] = v; if (m.note) notes[m.item_id] = m.note; });
  const linked = {}; pub.forEach((i) => { if (i.assignment) linked[i.assignment] = 1; });
  const pg = { name: st.name, grade: st.grade, subjects: [], as: stamp(c), term: cfg.term, pass: cfg.pass, live: true };
  mine.sort((x, y) => numOrd(x.period, y.period) || x.subject.localeCompare(y.subject)).forEach((x) => {
    const p = per[x.key] || { names: [] }, w = weightsOf(cfg, x.subject), list = pub.filter((i) => i.cls === x.id), shown = {};
    list.forEach((i) => { if (got[i.id] !== undefined) shown[i.id] = got[i.id]; });
    const res = calc(list, shown, w, cfg.missingZero, cfg.emptySpread);
    pg.subjects.push({ id: x.id, subject: x.subject, name: cname(x), period: x.period, teachers: p.names || [], pct: res.pct, counted: res.counted, total: list.length, byType: res.byType, weights: w,
      missing: list.filter((i) => shown[i.id] === 'M').map((i) => ({ title: i.title, date: i.date, type: i.type })),       // only what the teacher marked M: a blank is the teacher's to enter, not the student's fault
      due: list.filter((i) => shown[i.id] === undefined && i.date && i.date >= t).map((i) => ({ title: i.title, date: i.date, type: i.type })),
      items: list.map((i) => ({ title: i.title, type: i.type, max: i.max, date: i.date, mark: shown[i.id] === undefined ? '' : shown[i.id], note: notes[i.id] || '', a: i.assignment || undefined })) });
  });
  const done = pg.subjects.filter((s) => s.pct !== null);
  pg.overall = done.length ? Math.round(done.reduce((s, x) => s + x.pct, 0) / done.length * 10) / 10 : null;
  pg.none = !pg.subjects.length;
  if (only) { pg.partial = true; pg.trend = []; pg.upcoming = []; return pg; }
  pg.upcoming = (await c.db.all('SELECT id, title, deadline, campus, grade, subject FROM assignments WHERE year = ?1 AND substr(deadline, 1, 10) >= ?2 ORDER BY deadline LIMIT 60', cfg.year, t))
    .filter((r) => !linked[r.id] && (!r.campus || r.campus === st.campus) && (!r.grade || sameGrade(r.grade, st.grade))).slice(0, 8).map((r) => ({ id: r.id, title: r.title, grade: r.grade, subject: r.subject, deadline: day10(r.deadline) }));
  /* the trend: one point a week. This week's point follows the latest result until the week is over. */
  const week = mondayOf(t), trend = {};
  (await c.db.all('SELECT week, pct FROM gb_history WHERE student_id = ?1 ORDER BY week DESC LIMIT 12', st.id)).forEach((r) => { trend[r.week] = r.pct; });
  if (pg.overall !== null) {
    if (trend[week] !== pg.overall) { try { await c.db.run('INSERT INTO gb_history (student_id, week, pct) VALUES (?1, ?2, ?3) ON CONFLICT(student_id, week) DO UPDATE SET pct = excluded.pct', st.id, week, pg.overall); } catch (e) {} }
    trend[week] = pg.overall;
  }
  pg.trend = Object.keys(trend).sort().slice(-12).map((w) => ({ w: w, pct: trend[w] }));
  return pg;
}
async function ownPage(c, a) {
  const st = await c.db.one(`SELECT s.id, s.name, s.campus, s.grade FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'enrolled' AND s.program = 'Jamia'`, a.email);
  if (!st) return { name: a.name || '', subjects: [], overall: null, trend: [], upcoming: [], as: '', none: true };
  return buildPage(c, st, null);
}
/** A student's page. A student always gets his own. Staff name the student (the key from the class grid). */
async function gbStudentPage(c, key) {
  const a = await gbAccess(c);
  if (a.student) return ownPage(c, a);
  const st = await c.db.one(`SELECT id, name, campus, grade FROM students WHERE id = ?1 AND program = 'Jamia'`, sid(key));
  if (!st || !st.grade) fail('That student is not on the list.');
  if (a.campuses.length && a.campuses.indexOf(st.campus) < 0) fail('That student is at another campus.', 403);
  let only = null;
  if (a.keys !== null) {                                                // a teacher sees a student's subjects only where he teaches them
    const per = await gbPeriods(c);
    if (!a.keys.some((k) => { const p = per[k]; return p && p.campus === st.campus && sameGrade(p.grade, st.grade); })) fail('That student is not in one of your classes.', 403);
    only = {}; (await gbClasses(c)).forEach((x) => { if (a.keys.indexOf(x.key) > -1) only[x.id] = 1; });
  }
  return buildPage(c, st, only);
}
/** A student's own marks by assignment: { assignmentId: { mark, max, note } }. For the Assignments list. */
export async function marksForStudent(c) {
  const a = await gbAccess(c), out = {}; if (!a.student) return out;
  const pg = await ownPage(c, a);
  (pg.subjects || []).forEach((s) => (s.items || []).forEach((i) => { if (i.a) out[i.a] = { mark: i.mark, max: i.max, note: i.note || '' }; }));
  return out;
}
/** For each class given: the average, how many have a result, how many are below the pass mark, how many marks are still to enter. */
async function classStats(c, list) {
  const cfg = await gbCfg(c), per = await gbPeriods(c), t = today(c), out = {};
  if (!list.length) return out;
  const items = await itemsOf(c, list.map((x) => x.id), cfg.year), byCls = {}; items.forEach((i) => { (byCls[i.cls] = byCls[i.cls] || []).push(i); });
  const marks = {};                                                     // { itemId: { studentId: value } }
  if (items.length) (await c.db.all(`SELECT m.item_id, m.student_id, m.v FROM gb_marks m JOIN gb_items i ON i.id = m.item_id JOIN json_each(?1) j ON i.cls = j.value WHERE i.year = ?2 AND m.v <> ''`, JSON.stringify(list.map((x) => x.id)), cfg.year))
    .forEach((m) => { (marks[m.item_id] = marks[m.item_id] || {})[m.student_id] = markOut(m.v); });
  for (const x of list) {
    const p = per[x.key] || { grade: x.year }, its = byCls[x.id] || [], w = weightsOf(cfg, x.subject), roster = (await classStudents(c, x.campus, p.grade)).filter((s) => s.active);
    let sum = 0, n = 0, below = 0, todo = 0;
    roster.forEach((s) => {
      const mine = {}; its.forEach((i) => { const v = (marks[i.id] || {})[s.sid]; if (v !== undefined) mine[i.id] = v; });
      const r = calc(its, mine, w, cfg.missingZero, cfg.emptySpread);
      if (r.pct !== null) { sum += r.pct; n++; if (r.pct < cfg.pass) below++; }
      todo += its.filter((i) => mine[i.id] === undefined && (!i.date || i.date <= t)).length;
    });
    out[x.id] = { as: stamp(c), avg: n ? Math.round(sum / n * 10) / 10 : null, withResult: n, students: roster.length, below: below, todo: todo, items: its.length, published: its.filter((i) => i.published).length };
  }
  return out;
}
/** One row per class the person may see, with its figures as they stand now. */
async function gbCampus(c) {
  const a = await gbAccess(c); if (a.student) fail('That page is for staff.', 403);
  const cfg = await gbCfg(c), per = await gbPeriods(c), list = (await gbClasses(c)).filter((x) => x.term === cfg.term && sees(a, x)), stats = await classStats(c, list);
  return { term: cfg.term, pass: cfg.pass, last: stamp(c), live: true, rows: list.map((x) => ({ id: x.id, campus: x.campus, year: x.year, period: x.period, subject: x.subject, name: cname(x), status: x.status, teachers: (per[x.key] || {}).names || [], stat: stats[x.id] || null }))
    .sort((x, y) => x.campus.localeCompare(y.campus) || numOrd(x.year, y.year) || numOrd(x.period, y.period)) };
}

/* ------------------------------------------------------------------ the set-up card (Settings page) */
async function subjectNames(c) { return (await c.db.all('SELECT name FROM subjects ORDER BY sort, id')).map((r) => r.name); }
async function gbGetSetup(c) {
  await needSetup(c);
  const cfg = await gbCfg(c);
  return { terms: cfg.terms, term: cfg.term, types: cfg.types, over: cfg.over, pass: cfg.pass, missingZero: cfg.missingZero, emptySpread: cfg.emptySpread, hour: cfg.hour, year: cfg.year, yearSet: cfg.year, yearFixed: true,
    scale: cfg.scaleText, subjects: await subjectNames(c), last: stamp(c), live: true, folder: null, folderSet: '', backup: true, lastBackup: '', folderErr: '', books: [] };
}
/** o: { terms:[{name,start,end,current,locked}], types:[{name,weight,active,points}], over:{subject:{type:weight}}, pass, missingZero, emptySpread, scale } */
async function gbSaveSetup(c, o) {
  await needSetup(c); o = o || {};
  const terms = (o.terms || []).map((t) => ({ name: txt(t.name, 60), start: day10(t.start), end: day10(t.end), current: !!t.current, locked: !!t.locked })).filter((t) => t.name);
  const types = (o.types || []).map((t) => ({ name: txt(t.name, 60), weight: Number(t.weight) || 0, active: t.active !== false, points: Number(t.points) > 0 ? Math.min(10000, Number(t.points)) : (/exam/i.test(String(t.name)) ? 100 : 10) })).filter((t) => t.name);
  const uniq = (list, what) => { const s = {}; list.forEach((x) => { const k = x.name.toLowerCase(); if (s[k]) fail('"' + x.name + '" is listed twice under ' + what + '.'); s[k] = 1; }); };
  if (!terms.length) fail('Keep at least one semester.');
  if (!types.filter((t) => t.active).length) fail('Keep at least one grade type switched on.');
  uniq(terms, 'semesters'); uniq(types, 'grade types');
  terms.forEach((t) => { if (t.start && t.end && t.end < t.start) fail(t.name + ' ends before it starts.'); if ((t.start && !isDay(t.start)) || (t.end && !isDay(t.end))) fail('The dates of ' + t.name + ' are not real dates.'); });
  if (terms.filter((t) => t.current).length > 1) fail('Only one semester can be the current one.');
  if (types.some((t) => t.weight < 0 || t.weight > 100)) fail('A percentage is between 0 and 100.');
  const total = Math.round(types.filter((t) => t.active).reduce((s, t) => s + t.weight, 0) * 100) / 100;
  if (total !== 100) fail('The percentages add up to ' + total + '. They must add up to 100.');
  const on = {}; types.forEach((t) => { if (t.active) on[t.name] = 1; });
  const wrows = [];
  Object.keys(o.over || {}).forEach((sub) => {
    const m = o.over[sub] || {}, keys = Object.keys(m).filter((t) => on[t]); if (!keys.length) return;
    const sum = Math.round(keys.reduce((s, t) => s + (Number(m[t]) || 0), 0) * 100) / 100;
    if (keys.length !== Object.keys(on).length || sum !== 100) fail('The percentages for ' + sub + ' add up to ' + sum + '. They must add up to 100, with every type filled in.');
    keys.forEach((t) => wrows.push([txt(sub), t, Number(m[t]) || 0]));
  });
  const pass = Number(o.pass);
  if (!isFinite(pass) || pass < 0 || pass > 100) fail('The pass mark is between 0 and 100.');
  await c.db.batch([
    c.db.st('DELETE FROM gb_terms'), c.db.st('DELETE FROM gb_types'), c.db.st('DELETE FROM gb_weights'),
    c.db.st(`INSERT INTO gb_terms (name, start, end, current, locked, sort) SELECT value->>'name', value->>'start', value->>'end', value->>'current', value->>'locked', key + 1 FROM json_each(?1)`, [JSON.stringify(terms.map((t) => Object.assign({}, t, { current: t.current ? 1 : 0, locked: t.locked ? 1 : 0 })))]),
    c.db.st(`INSERT INTO gb_types (name, weight, sort, active, points) SELECT value->>'name', value->>'weight', key + 1, value->>'active', value->>'points' FROM json_each(?1)`, [JSON.stringify(types.map((t) => Object.assign({}, t, { active: t.active ? 1 : 0 })))]),
    c.db.st(`INSERT INTO gb_weights (subject, type, weight) SELECT value->>0, value->>1, value->>2 FROM json_each(?1)`, [JSON.stringify(wrows)])
  ]);
  await putShared(c, { 'GB Pass Mark': String(pass), 'GB Missing Counts As': o.missingZero === false ? 'Left out' : 'Zero', 'GB Empty Type': o.emptySpread === false ? 'Zero' : 'Spread', 'GB Scale': scaleOf(o.scale).map((x) => x.name + '=' + x.min).join('; ') });
  c.gbCfg = null;
  return gbGetSetup(c);
}

/* ------------------------------------------------------------------ subjects on the teaching grid */
/** For one semester: every square with its subject lines, and the subjects that year studies (Islamic Studies, Subjects & Books). */
async function gbGrid(c, term) {
  const a = await gbAccess(c); if (a.student) fail('That page is for staff.', 403);
  const cfg = await gbCfg(c), t = cfg.terms.some((x) => x.name === term) ? term : cfg.term, per = await gbPeriods(c), lines = {}, choices = {}, names = {}, campuses = [], where = {};
  (await gbClasses(c)).filter((x) => x.term === t).forEach((x) => { if (per[x.key] && seesKey(a, per[x.key])) (lines[x.key] = lines[x.key] || []).push({ id: x.id, subject: x.subject, name: cname(x), status: x.status }); });
  const cur = await c.db.all('SELECT DISTINCT campus, grade, subject FROM curriculum');
  Object.keys(per).forEach((k) => {
    const p = per[k]; if (!seesKey(a, p)) return;
    if (p.name) names[k] = p.name;
    if (campuses.indexOf(p.campus) < 0) campuses.push(p.campus);
    where[k] = p.campus;
    choices[k] = cur.filter((r) => r.campus === p.campus && sameGrade(r.grade, p.grade) && r.subject).map((r) => r.subject).filter((s, i, arr) => arr.indexOf(s) === i);
  });
  return { term: t, terms: cfg.terms.map((x) => x.name), lines: lines, choices: choices, canSetup: a.setup, names: names, campuses: campuses, where: where, all: await subjectNames(c) };
}
const lineOut = (x) => ({ id: x.id, subject: x.subject, name: cname(x), status: x.status });
async function gbAddLine(c, key, term, subject) {
  const a = await needSetup(c), per = (await gbPeriods(c))[String(key)], cfg = await gbCfg(c), sub = txt(subject, 120);
  if (!per || !seesKey(a, per)) fail('That period is not on your grid.', 403);
  if (!cfg.terms.some((t) => t.name === term)) fail('Choose a semester.');
  if (!sub) fail('Choose a subject.');
  if (!(await c.db.one('SELECT id FROM subjects WHERE name = ?1', sub))) fail(sub + ' is not on the subject list. Add it under Islamic Studies, Subjects & Books first.');
  if ((await gbClasses(c)).some((x) => x.key === per.key && x.term === term && x.subject === sub && x.status === 'open')) fail(sub + ' is already in that square for ' + term + '.');
  const id = newId('c');
  await c.db.run(`INSERT INTO gb_classes (id, class_key, term, subject, status, created) VALUES (?1, ?2, ?3, ?4, 'open', ?5)`, id, per.key, term, sub, stamp(c));
  c.gbClasses = null;
  try { for (const x of await asgRows(c)) { if (x.subject === sub && (!x.campus || x.campus === per.campus) && (!x.grade || sameGrade(per.grade, x.grade))) await syncAssignment(c, x); } } catch (e) {}   // assignments already posted for this subject get their column in the new class
  return { id: id, subject: sub, name: sub, status: 'open' };
}
/** how: 'rename' (the wrong subject was chosen: the marks stay with the class) | 'close' (the subject is finished: marks kept, no more entry) | 'reopen' | 'remove' (only while it has no columns) */
async function gbChangeLine(c, id, how, subject) {
  const a = await needSetup(c), x = (await gbClasses(c)).filter((k) => k.id === String(id))[0];
  if (!x) fail('That line is no longer there.');
  const per = (await gbPeriods(c))[x.key]; if (!per || !seesKey(a, per)) fail('That period is not on your grid.', 403);
  if (how === 'remove') {
    if ((await c.db.one('SELECT COUNT(*) AS n FROM gb_items WHERE cls = ?1', x.id)).n) fail('This class already has graded items. Close it instead, so its marks are kept.');
    await c.db.run('DELETE FROM gb_classes WHERE id = ?1', x.id); c.gbClasses = null;
    return { removed: true };
  }
  if (how === 'close') { await c.db.run(`UPDATE gb_classes SET status = 'closed', closed = ?1 WHERE id = ?2`, stamp(c), x.id); c.gbClasses = null; return lineOut(Object.assign({}, x, { status: 'closed' })); }
  if (how === 'reopen') { await c.db.run(`UPDATE gb_classes SET status = 'open', closed = '' WHERE id = ?1`, x.id); c.gbClasses = null; return lineOut(Object.assign({}, x, { status: 'open' })); }
  if (how === 'rename') {
    const sub = txt(subject, 120);
    if (!sub) fail('Choose the subject from the list.');
    if (!(await c.db.one('SELECT id FROM subjects WHERE name = ?1', sub))) fail(sub + ' is not on the subject list.');
    if ((await gbClasses(c)).some((k) => k.id !== x.id && k.key === x.key && k.term === x.term && k.subject === sub && k.status === 'open')) fail(sub + ' is already in that square.');
    await c.db.run('UPDATE gb_classes SET subject = ?1 WHERE id = ?2', sub, x.id); c.gbClasses = null;
    return lineOut(Object.assign({}, x, { subject: sub, name: label(x.book, sub, x.many) }));
  }
  fail('Choose what to do with the line.');
}
/** THE PERIOD NAME: one name for one square, whatever subjects are in it and in every semester. It is shown in place of the subject wherever the
 *  period or its classes are listed: attendance, lists, reports and exam score columns. Blank goes back to the subject. */
async function gbNamePeriod(c, key, name) {
  const a = await needSetup(c), all = await gbPeriods(c), per = all[String(key)], nmv = txt(name, 60);
  if (!per || !seesKey(a, per)) fail('That period is not on your grid.', 403);
  if (nmv && Object.keys(all).some((k) => { const x = all[k]; return x.key !== per.key && x.campus === per.campus && sameGrade(x.grade, per.grade) && x.name.toLowerCase() === nmv.toLowerCase(); }))
    fail('Another period of ' + per.year + ' is already called ' + nmv + '. Each period needs its own name.');
  await c.db.run('UPDATE classes SET name = ?1 WHERE key = ?2', nmv, per.key);
  c.gbPeriods = null; c.classRows = null; c.gbClasses = null;
  return { key: per.key, name: nmv };
}
/** Carries the open subject lines of one semester into another, for squares that have none there yet. */
async function gbCopyTerm(c, from, to, campus) {
  const a = await needSetup(c), cfg = await gbCfg(c), per = await gbPeriods(c);
  if (from === to || !cfg.terms.some((t) => t.name === from) || !cfg.terms.some((t) => t.name === to)) fail('Choose two different semesters.');
  const all = await gbClasses(c), have = {}; all.forEach((x) => { if (x.term === to) have[x.key] = 1; });
  const at = stamp(c), rows = [];
  all.forEach((x) => { const p = per[x.key]; if (x.term !== from || x.status !== 'open' || have[x.key] || !p || !seesKey(a, p) || (campus && x.campus !== campus)) return; rows.push([newId('c') + rows.length, x.key, to, x.subject, at]); });
  if (rows.length) { await c.db.run(`INSERT INTO gb_classes (id, class_key, term, subject, status, created) SELECT value->>0, value->>1, value->>2, value->>3, 'open', value->>4 FROM json_each(?1)`, JSON.stringify(rows)); c.gbClasses = null; }
  return { copied: rows.length };
}
/** Carries the subjects of one campus's squares to the same year and period of another campus, for one semester. A subject already in the
 *  square is left alone; a square the other campus does not have is skipped. A period name comes along where the other campus's period
 *  has none (and no period of that year already uses it). Nothing is ever removed. */
async function gbCopyCampus(c, from, to, term) {
  const a = await needSetup(c), cfg = await gbCfg(c), per = await gbPeriods(c), src = String(from || ''), dst = String(to || '');
  if (!src || !dst || src === dst) fail('Choose two different campuses.');
  if (!cfg.terms.some((t) => t.name === term)) fail('Choose a semester.');
  const list = Object.keys(per).map((k) => per[k]).filter((p) => seesKey(a, p)), there = list.filter((p) => p.campus === dst), here = list.filter((p) => p.campus === src);
  if (!here.length || !there.length) fail('Both campuses need to be on your teaching grid.');
  const slot = (p) => gradeKey(p.grade) + '|' + String(p.period).trim().toLowerCase(), bySlot = {}; there.forEach((p) => { bySlot[slot(p)] = p; });
  const all = await gbClasses(c), used = {}, rows = [], names = [], subs = {}, at = stamp(c); let squares = 0, missing = 0;
  there.forEach((p) => { if (p.name) used[gradeKey(p.grade) + '|' + p.name.toLowerCase()] = 1; });
  here.forEach((p) => {
    const mine = all.filter((x) => x.key === p.key && x.term === term && x.status === 'open'); if (!mine.length && !p.name) return;
    const q = bySlot[slot(p)]; if (!q) { missing++; return; }
    const have = all.filter((x) => x.key === q.key && x.term === term && x.status === 'open').map((x) => x.subject); let any = false;
    mine.forEach((x) => { if (have.indexOf(x.subject) > -1) return; have.push(x.subject); any = true; rows.push([newId('c') + rows.length, q.key, term, x.subject, at]); (subs[x.subject] = subs[x.subject] || []).push(q); });
    if (any) squares++;
    const u = gradeKey(q.grade) + '|' + p.name.toLowerCase();
    if (p.name && !q.name && !used[u]) { used[u] = 1; names.push([q.key, p.name]); }
  });
  const st = [];
  if (rows.length) st.push(c.db.st(`INSERT INTO gb_classes (id, class_key, term, subject, status, created) SELECT value->>0, value->>1, value->>2, value->>3, 'open', value->>4 FROM json_each(?1)`, [JSON.stringify(rows)]));
  if (names.length) st.push(c.db.st(`UPDATE classes SET name = j.value->>1 FROM json_each(?1) AS j WHERE classes.key = j.value->>0`, [JSON.stringify(names)]));
  if (st.length) { await c.db.batch(st); c.gbClasses = null; c.gbPeriods = null; c.classRows = null; }
  if (rows.length) { try { let n = 0; for (const x of await asgRows(c)) { const qs = subs[x.subject]; if (n < 12 && qs && (!x.campus || x.campus === dst) && qs.some((q) => !x.grade || sameGrade(q.grade, x.grade))) { await syncAssignment(c, x); n++; } } } catch (e) {} }
  return { copied: rows.length, squares: squares, names: names.length, missing: missing };
}

/* ------------------------------------------------------------------ assignments are gradebook columns */
/** The grade types an assignment can count as, with the points a new column starts with. */
export async function typeList(c) { try { return (await gbCfg(c)).types.filter((t) => t.active).map((t) => ({ name: t.name, points: t.points })); } catch (e) { return []; } }
const keysOf = (v) => String(v == null ? '' : v).split(/[,\s]+/).filter(Boolean);
/** Every posted assignment of this academic year that counts in the gradebook: it has a grade type and a subject. */
async function asgRows(c) {
  const cfg = await gbCfg(c);
  return (await c.db.all(`SELECT id, title, campus, grade, subject, category, points, deadline, periods FROM assignments WHERE year = ?1 AND category <> '' AND subject <> ''`, cfg.year))
    .map((r) => ({ id: r.id, title: r.title, campus: r.campus || '', grade: r.grade || '', subject: r.subject, category: r.category, points: Number(r.points) || 0, day: day10(r.deadline), keys: keysOf(r.periods) }));
}
/** The open classes an assignment goes into: its subject, its campus (or every campus), its year (or every year), in the semester its deadline
 *  falls in. When the form named the periods it counts in (a.keys), only those. */
async function asgClasses(c, a) {
  const cfg = await gbCfg(c), per = await gbPeriods(c);
  const dated = cfg.terms.filter((t) => t.start && t.end && t.start <= a.day && a.day <= t.end)[0], term = dated ? dated.name : cfg.term;
  return (await gbClasses(c)).filter((x) => x.status === 'open' && x.term === term && x.subject === a.subject && (!a.campus || x.campus === a.campus) &&
    (!a.grade || sameGrade((per[x.key] || { grade: x.year }).grade, a.grade)) && (!a.keys || !a.keys.length || a.keys.indexOf(x.key) > -1));
}
/** Keeps the gradebook in step with one assignment. a: { id, title, campus, grade, subject, category, points, day, keys } (posted or edited).
 *  goneId: the id of an assignment that was deleted or no longer counts. A column is made in every class the assignment goes into and
 *  follows its title, type, points and date. A column the assignment no longer goes into is taken away. If marks were entered in it:
 *  with force (the assignment was deleted, and the person was asked first) it goes with its marks, each one logged; without force (the
 *  post was edited) it stays as a column of its own, no longer tied to the assignment. -> { columns, kept, removed, marks } */
export async function syncAssignment(c, a, goneId, force) {
  const cfg = await gbCfg(c), out = { columns: 0, kept: 0, removed: 0, marks: 0 }, id = a ? a.id : String(goneId || ''); if (!id) return out;
  const type = a ? cfg.types.filter((t) => t.active && t.name === a.category)[0] : null;
  const targets = a && type ? await asgClasses(c, a) : [], want = {}; targets.forEach((x) => { want[x.id] = x; });
  let by = ''; try { by = (await gbAccess(c)).name; } catch (e) {}
  const cur = await c.db.all(`SELECT i.id, i.cls, i.title, i.type, i.max, i.day, (SELECT COUNT(*) FROM gb_marks m WHERE m.item_id = i.id AND m.v <> '') AS n, (SELECT COUNT(*) FROM gb_marks m WHERE m.item_id = i.id) AS any,
    (SELECT MAX(CAST(m.v AS REAL)) FROM gb_marks m WHERE m.item_id = i.id AND m.v NOT IN ('', 'E', 'A', 'M')) AS top FROM gb_items i WHERE i.assignment = ?1`, id);
  for (const it of cur) {
    if (want[it.cls]) {
      const max = Math.max(a.points > 0 ? a.points : type.points, Number(it.top) || 0);   // never below a mark already given
      if (it.title !== a.title || it.type !== type.name || Number(it.max) !== max || it.day !== a.day) await c.db.run('UPDATE gb_items SET title = ?1, type = ?2, max = ?3, day = ?4 WHERE id = ?5', a.title, type.name, max, a.day, it.id);
      out.columns++; delete want[it.cls];
    } else if (!force && it.any) { out.kept++; await c.db.run(`UPDATE gb_items SET assignment = '' WHERE id = ?1`, it.id); }
    else { await logRemoved(c, by, { id: it.id, cls: it.cls, title: it.title }, 'item deleted with its assignment' + (it.n ? ' (' + it.n + ' marks)' : '')); out.removed++; out.marks += it.n; }
  }
  for (const k of Object.keys(want)) {
    const x = want[k], have = (await c.db.one('SELECT COUNT(*) AS n FROM gb_items WHERE cls = ?1 AND year = ?2', x.id, cfg.year)).n;
    await addItems(c, x, [{ title: a.title, type: type.name, max: a.points > 0 ? a.points : type.points, date: a.day, published: true, assignment: a.id }], have, by, cfg.year);
    out.columns++;
  }
  return out;
}
/** MARKS TO ENTER. Every column of the classes the person sees: what it is, when it is due, how many students are marked, and whether the
 *  person may enter marks. */
async function gbWork(c) {
  const a = await gbAccess(c); if (a.student) fail('That page is for staff.', 403);
  const cfg = await gbCfg(c), per = await gbPeriods(c), classes = {}, locked = {}, sizes = {}, out = [];
  cfg.terms.forEach((t) => { locked[t.name] = !!t.locked; });
  (await gbClasses(c)).forEach((x) => { if (sees(a, x)) classes[x.id] = x; });
  const ids = Object.keys(classes); if (!ids.length) return { rows: [], at: stamp(c), last: stamp(c), hour: cfg.hour, live: true };
  const rows = await c.db.all(`SELECT i.id, i.cls, i.title, i.type, i.max, i.day, i.assignment, i.published, (SELECT COUNT(*) FROM gb_marks m WHERE m.item_id = i.id AND m.v <> '') AS marked
    FROM gb_items i JOIN json_each(?1) j ON i.cls = j.value WHERE i.year = ?2`, JSON.stringify(ids), cfg.year);
  for (const i of rows) {
    const x = classes[i.cls], p = per[x.key] || { grade: x.year }, k = x.campus + '|' + gradeKey(p.grade);
    if (sizes[k] === undefined) sizes[k] = (await classStudents(c, x.campus, p.grade)).filter((s) => s.active).length;
    out.push({ cls: x.id, item: i.id, title: i.title, type: i.type, max: Number(i.max) || 0, date: i.day || '', asg: i.assignment || '', published: !!i.published, marked: i.marked, total: sizes[k],
      canEdit: mayEdit(a, x, per) && x.status === 'open' && (!locked[x.term] || a.editAll) });
  }
  return { rows: out, at: stamp(c), last: stamp(c), hour: cfg.hour, live: true };
}
/** For the assignment form: the open classes of the person's campuses, so the form can show where a graded assignment will land before
 *  it is posted. mine: the person is on that square of the teaching grid. */
export async function classList(c) {
  const a = await gbAccess(c), cfg = await gbCfg(c), per = await gbPeriods(c);
  return { term: cfg.term, terms: cfg.terms.map((t) => ({ name: t.name, start: t.start, end: t.end, locked: !!t.locked })),
    classes: (await gbClasses(c)).filter((x) => x.status === 'open' && (!a.campuses.length || a.campuses.indexOf(x.campus) > -1)).map((x) => {
      const p = per[x.key] || { teachers: [], names: [] };
      return { key: x.key, campus: x.campus, grade: p.grade || x.year, year: x.year, period: x.period, subject: x.subject, name: cname(x), term: x.term, teachers: p.names || [], mine: (p.teachers || []).indexOf(a.email) > -1 }; }) };
}

register({
  getGradebook: { rule: ['Gradebook', 'view'], run: getGradebook },
  gbOpenClass: { rule: ['Gradebook', 'view'], run: gbOpenClass },
  gbStudentPage: { rule: ['Gradebook', 'view'], run: gbStudentPage },
  gbCampus: { rule: ['Gradebook', 'view'], run: gbCampus },
  gbLog: { rule: ['Gradebook', 'view'], run: gbLog },
  gbGrid: { rule: ['Gradebook', 'view'], run: gbGrid },
  gbGetSetup: { rule: ['Gradebook', 'view'], run: gbGetSetup },
  gbWork: { rule: ['Gradebook', 'view'], run: gbWork },
  gbSaveMarks: { rule: ['Gradebook', 'edit'], run: gbSaveMarks },
  gbSaveItem: { rule: ['Gradebook', 'edit'], run: gbSaveItem },
  gbDeleteItem: { rule: ['Gradebook', 'edit'], run: gbDeleteItem },
  gbCopyItems: { rule: ['Gradebook', 'edit'], run: gbCopyItems },
  gbSaveSetup: { rule: ['Gradebook', 'edit'], run: gbSaveSetup },
  gbAddLine: { rule: ['Gradebook', 'edit'], run: gbAddLine },
  gbChangeLine: { rule: ['Gradebook', 'edit'], run: gbChangeLine },
  gbNamePeriod: { rule: ['Gradebook', 'edit'], run: gbNamePeriod },
  gbCopyTerm: { rule: ['Gradebook', 'edit'], run: gbCopyTerm },
  gbCopyCampus: { rule: ['Gradebook', 'edit'], run: gbCopyCampus },
  /** Students see a published column as soon as it is published, so there is nothing to send. Kept so an older page that still asks gets an answer. */
  gbSendNow: { rule: ['Gradebook', 'edit'], run: async (c) => ({ students: 0, classes: 0, at: stamp(c), live: true }) },
  gbRebuild: { rule: ['Gradebook', 'edit'], run: async (c) => { await needSetup(c); return { done: {}, left: [], at: stamp(c), live: true }; } }
});
export { allUsers, itemsOf, markOut, cname as className };
