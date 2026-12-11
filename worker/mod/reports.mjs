/* REPORTS AND TIERS: the figures. (The documents the page draws are built from them in reportdocs.mjs.)
 *
 * Everything is read from what the portal itself holds, at the moment it is asked for. Nothing is copied and nothing waits
 * for a weekly read.
 *
 * POINTS (1,200 in all), always from what was ENTERED, scaled to each programme's full points:
 *   Islamic Curriculum 600    final examination scores (the average of the semesters entered), or the Gradebook once the
 *                             Settings key "Tier Islamic Source" says Gradebook
 *   Academic Coursework 360   the tutor's monthly evaluations (out of 36): the average of the months entered
 *   Personal Development 180  its areas (Settings "PD Areas", six of 30 as standard), each its points x attended / (attended + absent). Tardy counts as attended, Excused is left
 *                             out, and an area with nothing entered gives the full 30
 *   Behavior & Conduct 60     the average of each area (1 to 10) times that area's share of the 60
 * TIER: 1100 Diamond, 900 Gold, 600 Silver, 240 Bronze. Any Islamic subject below 40% is no tier. Any Islamic subject
 * below 60%, or attendance below 90% in any class period, holds a student at Bronze. A Principal and above may adjust a
 * tier or a score, with a note; the student is told it was adjusted. Hifz students get reports without a tier.
 * EXCUSED DAYS are left out of every count; one that names its programs does that for those programs only.
 *
 * SPEED AND THE FREE PLAN. Counting a year of attendance mark by mark would read hundreds of thousands of lines for one
 * report. So each student's marks are kept counted month by month in att_roll, brought up to date for the month concerned
 * every time attendance is saved (and for the whole year when an excused day is added or removed). A report sums whole
 * months from there and reads single marks only for the odd days at the two ends of its dates.
 */
import { fail, clean, addDays } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, myCampuses, myPrograms, isDev } from '../core/roles.mjs';
import { sameGrade, gradeOrd, yearNow, today } from '../core/school.mjs';
import { daysOff, offLine, daysOffChanged } from './settings.mjs';
import { gbCfg, gbPeriods, gbClasses, weightsOf, calc, itemsOf, markOut, className, stamp, periodLabel } from './gradebook.mjs';
import { PD_TYPES, pdAreas, programSaved, progCampuses, selfStudent, monthDays } from './programs.mjs';
import { attendanceSaved } from './attendance.mjs';
import { CATEGORIES, weights as conductWeights } from './conduct.mjs';
import { yearMonths } from './evals.mjs';
import { myTeachingKeys } from './classes.mjs';

export const RP_MAX = { ic: 600, ac: 360, pd: 180, bc: 60 };
export const RP_TIERS = [[4, 'Diamond', 1100], [3, 'Gold', 900], [2, 'Silver', 600], [1, 'Bronze', 240]];
/** The areas that count, with their points (Personal Development's Set Up). RP_PD below is the standard six, kept for old imports. */
export const rpPdAreas = (set) => pdAreas(set).filter((a) => a.on).map((a) => ({ k: a.key, name: a.label, max: a.points }));
export const RP_PD = [
  { k: 'muzakara', name: 'Madani Muzakara' }, { k: 'qafila', name: 'Qafilah, One Day in the Path' }, { k: 'dars_attendance', name: 'Dars and Tilawat Attendance' },
  { k: 'dars_schedule', name: 'Dars and Tilawat Schedule' }, { k: 'ijtima', name: 'Weekly Ijtima' }, { k: 'risala', name: 'Weekly Risala and Neik Amaal' }
];
export const RP_MONTHS = ['August', 'September', 'October', 'November', 'December', 'January', 'February', 'March', 'April', 'May', 'June', 'July'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const nice = (day, short) => { const p = String(day).split('-').map(Number), m = MONTH[p[1] - 1] || ''; return short ? p[2] + ' ' + m.slice(0, 3) : p[2] + ' ' + m + ' ' + p[0]; };
export const r1 = (n) => Math.round(n * 10) / 10;
export const pctTxt = (p) => (p === null || p === undefined ? 'none' : Math.round(p * 100) + '%');
export const numOr = (v) => { if (v === '' || v === null || v === undefined) return null; const n = Number(v); return isFinite(n) ? n : null; };
export const yrOf = (g) => (/hifz/i.test(String(g || '')) ? 'Hifz' : String(g || '').replace(/^(\d+(?:st|nd|rd|th))\s+Grade$/i, '$1 Year'));
const lastOf = (month) => { const d = new Date(month + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
export const yearSpan = (c) => { const y = yearNow(c); return { name: y.name, a: y.a, start: y.a + '-08-01', end: (y.a + 1) + '-07-31' }; };

/* ------------------------------------------------------------------ the month-by-month count (att_roll) */
/** Marks on an excused day for that programme are not counted. h: the days_off line, x: the mark's day, k: the campus. */
const NOT_EXCUSED = (day, campus, prog) => `NOT EXISTS (SELECT 1 FROM days_off h WHERE h.kind = 'excused' AND ${day} >= h.day AND ${day} <= (CASE WHEN h.last_day = '' THEN h.day ELSE h.last_day END)
  AND (h.campuses = '' OR h.campuses = ${campus} COLLATE NOCASE) AND (h.programs = '' OR instr(',' || h.programs || ',', ',${prog},') > 0))`;
const SUMS = (col) => `SUM(${col} = 'P') AS p, SUM(${col} = 'T') AS t, SUM(${col} = 'A') AS a, SUM(${col} = 'E') AS e`;
/** Counts again, from the marks themselves. where: { campus?, from, to (days), classId?, prog?, kind? }. One statement to clear, one to count. */
export function rollStatements(c, what, w) {
  const m0 = w.from.slice(0, 7), m1 = w.to.slice(0, 7), d0 = m0 + '-01', d1 = m1 + '-31', st = [];
  if (what === 'isl') {
    const one = w.classId ? ' AND ref = ?4' : '', a = [m0, m1, w.campus || ''].concat(w.classId ? [String(w.classId)] : []);
    st.push(c.db.st(`DELETE FROM att_roll WHERE kind = 'isl' AND month >= ?1 AND month <= ?2 AND (?3 = '' OR campus = ?3)` + one, a));
    st.push(c.db.st(`INSERT INTO att_roll (kind, campus, ref, student_id, month, p, t, a, e) SELECT 'isl', k.campus, CAST(m.class_id AS TEXT), m.student_id, substr(m.day, 1, 7), ${SUMS('m.status')}
      FROM att_marks m JOIN classes k ON k.id = m.class_id WHERE m.day >= ?1 AND m.day <= ?2 AND (?3 = '' OR k.campus = ?3)` + (w.classId ? ' AND m.class_id = ?4' : '') + ` AND ${NOT_EXCUSED('m.day', 'k.campus', 'isl')}
      GROUP BY m.class_id, m.student_id, substr(m.day, 1, 7)`, [d0, d1, w.campus || ''].concat(w.classId ? [Number(w.classId)] : [])));
  } else {
    const kind = w.kind === undefined || w.kind === null ? null : String(w.kind), a = [what, m0, m1, w.campus || ''].concat(kind === null ? [] : [kind]);
    st.push(c.db.st(`DELETE FROM att_roll WHERE kind = ?1 AND month >= ?2 AND month <= ?3 AND (?4 = '' OR campus = ?4)` + (kind === null ? '' : ' AND ref = ?5'), a));
    st.push(c.db.st(`INSERT INTO att_roll (kind, campus, ref, student_id, month, p, t, a, e) SELECT d.prog, d.campus, d.kind, m.student_id, substr(d.day, 1, 7), ${SUMS('m.status')}
      FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.prog = ?1 AND d.day >= ?2 AND d.day <= ?3 AND (?4 = '' OR d.campus = ?4)` + (kind === null ? '' : ' AND d.kind = ?5') + ` AND ${NOT_EXCUSED('d.day', 'd.campus', what)}
      GROUP BY d.campus, d.kind, m.student_id, substr(d.day, 1, 7)`, [what, d0, d1, w.campus || ''].concat(kind === null ? [] : [kind])));
  }
  return st;
}
attendanceSaved.push(async (c, cls, day) => { await c.db.batch(rollStatements(c, 'isl', { campus: cls.campus, from: day, to: day, classId: cls.id })); });
programSaved.push(async (c, p, campus, day, kind) => { await c.db.batch(rollStatements(c, p, { campus: campus, from: day, to: day, kind: kind || '' })); });
/** An excused day added or removed changes what counts: this academic year is counted again, every campus, in one go. */
export async function rollAll(c) {
  const y = yearSpan(c), w = { from: y.start, to: y.end };
  await c.db.batch(rollStatements(c, 'isl', w).concat(rollStatements(c, 'ac', w), rollStatements(c, 'pd', w)));
}
daysOffChanged.push(async (c, excused) => { if (excused) await rollAll(c); });

/* ------------------------------------------------------------------ who is asking */
/** Reports are for Teachers and above. keys: a teacher's own class periods (null: everyone's). */
export async function rpWho(c) {
  const me = await whoIs(c), boss = me.isOwner && !me.previewing, level = boss ? 1 : (me.level || 99);
  if (level > 5) fail('Reports are for Teachers and above.', 403);
  const progs = myPrograms(me);
  return { me: me, boss: boss, level: level, campuses: myCampuses(me), keys: level <= 4 ? null : ((await myTeachingKeys(c)) || []), hifz: !progs.length || progs.indexOf('Hifz') > -1, name: me.name || me.email || 'Owner',
    edit: boss || can(me, 'Progress Reports') === 'edit', dev: isDev(me) };
}
export async function rpCampusOk(c, w, campus) {
  if ((await progCampuses(c, false)).indexOf(campus) < 0) fail('That campus is not on the list.');
  if (w.campuses.length && w.campuses.indexOf(campus) < 0) fail('Your role only covers ' + w.campuses.join(', ') + '.', 403);
}
/** The active students of a campus in report order: Jamia by year, then Hifz. id is the student's own number, as text. */
export async function rpStudents(c, campus, withHifz, onlyId) {
  const rows = await c.db.all(`SELECT s.id, s.name, s.grade, s.program, u.email FROM students s LEFT JOIN users u ON u.id = s.user_id WHERE s.campus = ?1 AND s.status = 'enrolled' AND s.active = 1` + (onlyId ? ' AND s.id = ?2' : '') + ' ORDER BY s.name COLLATE NOCASE', ...(onlyId ? [campus, onlyId] : [campus]));
  return rows.map((s) => { const hifz = s.program === 'Hifz'; return { id: String(s.id), sid: s.id, key: s.id, name: s.name, grade: hifz ? 'Hifz' : s.grade, year: yrOf(hifz ? 'Hifz' : s.grade), hifz: hifz, email: s.email || '' }; })
    .filter((s) => withHifz !== false || !s.hifz).sort((a, b) => (a.hifz ? 60 : gradeOrd(a.grade)) - (b.hifz ? 60 : gradeOrd(b.grade)));
}

/* ------------------------------------------------------------------ everything a report of one campus needs, read once */
const blank = () => ({ P: 0, T: 0, A: 0, E: 0, n: 0, pct: null });
const done = (o) => { o.n = o.P + o.T + o.A; o.pct = o.n ? (o.P + o.T) / o.n : null; return o; };
/** opts: { student: id } keeps every read to that one student (a student's own page). range: { from, to } to count attendance for. */
export async function rpCtx(c, campus, opts) {
  opts = opts || {};
  const yr = yearSpan(c), t = today(c), one = opts.student ? Number(opts.student) : 0, hol = await daysOff(c), end = t > yr.end ? yr.end : t;
  const perAll = await gbPeriods(c), per = Object.keys(perAll).map((k) => perAll[k]).filter((p) => p.campus === campus && p.active).sort((a, b) => gradeOrd(a.grade) - gradeOrd(b.grade) || String(a.period).localeCompare(String(b.period), undefined, { numeric: true }));
  let cfg = { term: '', terms: [], year: yr.name, pass: 60 }; try { cfg = await gbCfg(c); } catch (e) {}
  const cls = (await gbClasses(c)).filter((x) => x.campus === campus), m0 = yr.start.slice(0, 7), m1 = yr.end.slice(0, 7);
  const [roll, exams, adj, conduct, evs, users] = await c.db.batch([
    /* The counts follow the student: someone who moved here keeps what was taken at his old campus. */
    c.db.st('SELECT r.kind, r.ref, r.student_id, r.month, r.p, r.t, r.a, r.e, r.campus AS taken_at FROM students s JOIN att_roll r ON r.student_id = s.id WHERE s.campus = ?1 AND r.month >= ?2 AND r.month <= ?3' + (one ? ' AND s.id = ?4' : ''), one ? [campus, m0, m1, one] : [campus, m0, m1]),
    c.db.st('SELECT student_id, sem, cls, subject, score, out_of FROM exam_scores WHERE campus = ?1 AND year = ?2' + (one ? ' AND student_id = ?3' : ''), one ? [campus, yr.name, one] : [campus, yr.name]),
    c.db.st('SELECT * FROM tier_adjust WHERE campus = ?1 AND year = ?2' + (one ? ' AND student_id = ?3' : ''), one ? [campus, yr.name, one] : [campus, yr.name]),
    c.db.st('SELECT student_id, period, day, s1, s2, s3, s4, s5, s6 FROM conduct WHERE campus = ?1 AND period >= ?2 AND period <= ?3' + (one ? ' AND student_id = ?4' : ''), one ? [campus, m0 + 'a', m1 + 'b', one] : [campus, m0 + 'a', m1 + 'b']),
    c.db.st('SELECT student_id, month, overall FROM evaluations WHERE campus = ?1 AND month >= ?2 AND month <= ?3' + (one ? ' AND student_id = ?4' : ''), one ? [campus, m0, m1, one] : [campus, m0, m1]),
    c.db.st(`SELECT u.name, u.email, r.level FROM users u JOIN user_roles x ON x.user_id = u.id JOIN roles r ON r.id = x.role_id WHERE u.active = 1 AND r.active = 1 AND r.campus = ?1 AND r.level IN (4, 6, 7) ORDER BY u.name COLLATE NOCASE`, [campus])
  ]);
  // attendance: { 'kind|ref|student': { month: [p, t, a, e] } }
  const R = {}, moved = {}; (roll.results || []).forEach((x) => { const o = (R[x.kind + '|' + x.ref + '|' + x.student_id] = R[x.kind + '|' + x.ref + '|' + x.student_id] || {}), was = o[x.month] || [0, 0, 0, 0]; o[x.month] = [was[0] + x.p, was[1] + x.t, was[2] + x.a, was[3] + x.e]; if (String(x.taken_at).toLowerCase() !== campus.toLowerCase()) moved[x.student_id] = 1; });
  const labels = {}; cls.forEach((x) => { const g = (perAll[x.key] || {}).grade, n = className(x); labels[x.id] = cls.some((y) => y.id !== x.id && y.term === x.term && className(y) === n && sameGrade((perAll[y.key] || {}).grade, g)) ? n + ', ' + x.period : n; });
  const E = {}; (exams.results || []).forEach((x) => { if (!x.out_of) return; ((E[x.student_id] = E[x.student_id] || {})[x.sem] = E[x.student_id][x.sem] || {})[x.cls] = [x.score, x.out_of, labels[x.cls] || x.subject]; });
  const A = {}; (adj.results || []).forEach((x) => { A[x.student_id] = { tier: x.tier, ic: x.ic, ac: x.ac, pd: x.pd, bc: x.bc, note: x.note || '', by: x.by_name || '', at: x.at || '' }; });
  const C = {}; (conduct.results || []).forEach((x) => { (C[x.student_id] = C[x.student_id] || []).push({ day: x.day, period: x.period, v: [x.s1, x.s2, x.s3, x.s4, x.s5, x.s6] }); });
  const V = {}; (evs.results || []).forEach((x) => { (V[x.student_id] = V[x.student_id] || {})[x.month] = x.overall; });
  const people = { 4: [], 6: [], 7: [] }; (users.results || []).forEach((u) => { const n = u.name || u.email; if (people[u.level] && people[u.level].indexOf(n) < 0) people[u.level].push(n); });
  const s = c.set || {}, minMarks = numOr(s['Tier Min Marks']), minDays = numOr(s['Tier Min Attendance Days']);
  const ctx = { c: c, campus: campus, yr: yr, today: t, end: end, per: per, cls: cls, labels: labels, term: cfg.term, terms: cfg.terms || [], cfg: cfg, exams: E, adj: A, conduct: C, evals: V, roll: R, movers: Object.keys(moved).map(Number), people: people, hol: hol, one: one,
    gradebook: /gradebook/i.test(String(s['Tier Islamic Source'] || '')), minMarks: minMarks === null ? 3 : minMarks, minDays: minDays === null ? 5 : minDays, weights: conductWeights(c), range: null, rangeMap: null, gb: null };
  /** Attendance of one student in one thing (kind isl + class id, ac + '', pd + kind) for the year so far, or for one month. */
  ctx.count = (kind, ref, sid, month, span) => { const o = blank(), r = R[kind + '|' + ref + '|' + sid]; if (!r) return o; Object.keys(r).forEach((m) => { if (month && m !== month) return; if (span && (m < span[0] || m > span[1])) return; if (m > end.slice(0, 7)) return; const x = r[m]; o.P += x[0]; o.T += x[1]; o.A += x[2]; o.E += x[3]; }); return done(o); };
  /** ... and for the dates of the report (set by ctx.setRange). */
  ctx.inRange = (kind, ref, sid) => { const x = ctx.rangeMap && ctx.rangeMap[kind + '|' + ref + '|' + sid]; return x ? done({ P: x[0], T: x[1], A: x[2], E: x[3] }) : blank(); };
  /* A report for one semester scores that semester alone; any other dates give the year: the semesters averaged. */
  ctx.setRange = async (range) => { ctx.range = range; ctx.sem = range.sem ? semesters(ctx).filter((x) => x.name === range.sem)[0] || null : null; ctx.rangeMap = await rangeCounts(ctx, range.from, range.to); };
  return ctx;
}
/** Whole months come from att_roll; the odd days at either end are counted from the marks themselves. */
async function rangeCounts(ctx, from, to) {
  const c = ctx.c, out = {}, add = (k, x) => { const o = out[k] || (out[k] = [0, 0, 0, 0]); o[0] += x[0]; o[1] += x[1]; o[2] += x[2]; o[3] += x[3]; };
  const whole = {}, parts = []; let m = from.slice(0, 7);
  for (let i = 0; i < 14 && m <= to.slice(0, 7); i++) {
    const a = m + '-01' < from ? from : m + '-01', last = lastOf(m), b = last > to ? to : last;
    if (a === m + '-01' && (b === last || b >= ctx.today)) whole[m] = 1; else parts.push([a, b]);
    const d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); m = d.toISOString().slice(0, 7);
  }
  Object.keys(ctx.roll).forEach((k) => { const r = ctx.roll[k]; Object.keys(r).forEach((mo) => { if (whole[mo]) add(k, r[mo]); }); });
  for (const p of parts) {
    const one = ctx.one ? ' AND m.student_id = ?4' : '', args = [ctx.campus, p[0], p[1]].concat(ctx.one ? [ctx.one] : []);
    const [isl, pg] = await c.db.batch([
      c.db.st(`SELECT m.class_id AS ref, m.student_id, ${SUMS('m.status')} FROM att_marks m JOIN classes k ON k.id = m.class_id WHERE k.campus = ?1 AND m.day >= ?2 AND m.day <= ?3${one} AND ${NOT_EXCUSED('m.day', 'k.campus', 'isl')} GROUP BY m.class_id, m.student_id`, args),
      c.db.st(`SELECT d.prog, d.kind AS ref, m.student_id, ${SUMS('m.status')} FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.campus = ?1 AND d.day >= ?2 AND d.day <= ?3${one}
        AND ((d.prog = 'ac' AND ${NOT_EXCUSED('d.day', 'd.campus', 'ac')}) OR (d.prog = 'pd' AND ${NOT_EXCUSED('d.day', 'd.campus', 'pd')})) GROUP BY d.prog, d.kind, m.student_id`, args)
    ]);
    const vals = (x) => [x.p || 0, x.t || 0, x.a || 0, x.e || 0];
    (isl.results || []).forEach((x) => add('isl|' + x.ref + '|' + x.student_id, vals(x)));
    (pg.results || []).forEach((x) => add(x.prog + '|' + x.ref + '|' + x.student_id, vals(x)));
    if ((ctx.movers || []).length) {                                    // the odd days of those who came from another campus, taken there
      const ids = JSON.stringify(ctx.movers), a2 = [ctx.campus, p[0], p[1], ids];
      const [isl2, pg2] = await c.db.batch([
        c.db.st(`SELECT m.class_id AS ref, m.student_id, ${SUMS('m.status')} FROM att_marks m JOIN classes k ON k.id = m.class_id WHERE k.campus <> ?1 AND m.day >= ?2 AND m.day <= ?3 AND m.student_id IN (SELECT value FROM json_each(?4)) AND ${NOT_EXCUSED('m.day', 'k.campus', 'isl')} GROUP BY m.class_id, m.student_id`, a2),
        c.db.st(`SELECT d.prog, d.kind AS ref, m.student_id, ${SUMS('m.status')} FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.campus <> ?1 AND d.day >= ?2 AND d.day <= ?3 AND m.student_id IN (SELECT value FROM json_each(?4))
          AND ((d.prog = 'ac' AND ${NOT_EXCUSED('d.day', 'd.campus', 'ac')}) OR (d.prog = 'pd' AND ${NOT_EXCUSED('d.day', 'd.campus', 'pd')})) GROUP BY d.prog, d.kind, m.student_id`, a2)
      ]);
      (isl2.results || []).forEach((x) => add('isl|' + x.ref + '|' + x.student_id, vals(x)));
      (pg2.results || []).forEach((x) => add(x.prog + '|' + x.ref + '|' + x.student_id, vals(x)));
    }
  }
  return out;
}
/** The Gradebook of the campus this year: every class's result for every student, the columns of this semester, and what is still unmarked.
 *  Read only when a report needs it. -> { res: { student: { classId: { pct, counted } } }, pages: { student: [subjects] }, todo: { classId: [left, due] } } */
export async function rpGradebook(ctx) {
  if (ctx.gb) return ctx.gb;
  const c = ctx.c, cfg = ctx.cfg, cls = ctx.cls, out = { res: {}, pages: {}, todo: {} };
  if (!cls.length) return (ctx.gb = out);
  const perAll = await gbPeriods(c), items = await itemsOf(c, cls.map((x) => x.id), cfg.year || ctx.yr.name), byCls = {}; items.forEach((i) => { (byCls[i.cls] = byCls[i.cls] || []).push(i); });
  const marks = {};
  if (items.length) (await c.db.all(`SELECT m.item_id, m.student_id, m.v FROM gb_marks m JOIN gb_items i ON i.id = m.item_id JOIN json_each(?1) j ON i.cls = j.value WHERE i.year = ?2 AND m.v <> ''` + (ctx.one ? ' AND m.student_id = ?3' : ''),
    ...[JSON.stringify(cls.map((x) => x.id)), cfg.year || ctx.yr.name].concat(ctx.one ? [ctx.one] : []))).forEach((m) => { (marks[m.item_id] = marks[m.item_id] || {})[m.student_id] = markOut(m.v); });
  const students = await rpStudents(c, ctx.campus, false, ctx.one || 0);
  cls.forEach((x) => {
    const p = perAll[x.key] || { grade: x.year }, its = (byCls[x.id] || []), pub = its.filter((i) => i.published), w = weightsOf(cfg, x.subject), roster = students.filter((s) => sameGrade(s.grade, p.grade));
    let left = 0;
    roster.forEach((s) => {
      const mine = {}; pub.forEach((i) => { const v = (marks[i.id] || {})[s.sid]; if (v !== undefined) mine[i.id] = v; });
      const r = calc(pub, mine, w, cfg.missingZero, cfg.emptySpread);
      (out.res[s.sid] = out.res[s.sid] || {})[x.id] = { pct: r.pct, counted: r.counted || 0 };
      left += its.filter((i) => (marks[i.id] || {})[s.sid] === undefined && (!i.date || i.date <= ctx.today)).length;
      if (x.term === ctx.term) (out.pages[s.sid] = out.pages[s.sid] || []).push({ id: x.id, key: x.key, subject: x.subject, name: className(x), period: x.period, pct: r.pct, counted: r.counted || 0,
        items: pub.map((i) => ({ title: i.title, type: i.type, max: i.max, date: i.date, mark: mine[i.id] === undefined ? '' : mine[i.id] })) });
    });
    if (x.status === 'open') out.todo[x.id] = [left, its.filter((i) => !i.date || i.date <= ctx.today).length * roster.length];
  });
  return (ctx.gb = out);
}

/* ------------------------------------------------------------------ the points */
function islamic(st, ctx, only) {
  const subs = {}, sems = [];
  if (ctx.gradebook) {
    const mine = (ctx.gb && ctx.gb.res[st.sid]) || {}, byTerm = {};
    ctx.cls.forEach((x) => { const r = mine[x.id]; if (!r || r.pct === null || r.pct === undefined) return; (byTerm[x.term] = byTerm[x.term] || {})[ctx.labels[x.id]] = [r.pct, r.counted]; });
    Object.keys(byTerm).forEach((term) => {
      if (only && term !== only) return;
      const names = Object.keys(byTerm[term]); if (!names.length) return; let sum = 0;
      names.forEach((n) => { sum += byTerm[term][n][0]; const x = subs[n] || (subs[n] = { name: n, sum: 0, n: 0, counted: 0 }); x.sum += byTerm[term][n][0]; x.n++; x.counted += byTerm[term][n][1]; });
      sems.push(sum / names.length / 100);
    });
  } else {
    const e = ctx.exams[st.sid] || {};
    Object.keys(e).forEach((sem) => {
      if (only && sem !== only) return;
      let a = 0, b = 0; Object.keys(e[sem]).forEach((id) => { const x = e[sem][id], n = x[2] || id; a += x[0]; b += x[1]; const y = subs[n] || (subs[n] = { name: n, sum: 0, n: 0, counted: 0 }); y.sum += x[0] / x[1] * 100; y.n++; y.counted += 99; });
      if (b) sems.push(a / b);
    });
  }
  const list = Object.keys(subs).map((n) => ({ name: n, pct: subs[n].sum / subs[n].n / 100, counted: ctx.gradebook ? subs[n].counted : null, rule: !ctx.gradebook || subs[n].counted >= ctx.minMarks })).sort((a, b) => a.name.localeCompare(b.name));
  return { pts: sems.length ? sems.reduce((a, b) => a + b, 0) / sems.length * RP_MAX.ic : null, sems: sems.length, subjects: list, src: ctx.gradebook ? 'Gradebook' : 'Final examinations' };
}
export function rpConduct(ctx, sid, from, to) {
  const w = ctx.weights, lines = (ctx.conduct[sid] || []).filter((e) => e.day >= from && e.day <= to), out = { pts: null, n: lines.length, cats: [] };
  if (!lines.length) { out.cats = CATEGORIES.map((n, j) => ({ name: n, avg: null, weight: w[j], pts: null })); return out; }
  let pts = 0;
  out.cats = CATEGORIES.map((n, j) => { const avg = lines.reduce((a, e) => a + e.v[j], 0) / lines.length, p = Math.min(avg, 10) / 10 * w[j]; pts += p; return { name: n, avg: avg, weight: w[j], pts: p }; });
  out.pts = pts;
  return out;
}
export function rpEval(ctx, sid, from, to) {
  const out = { pts: null, avg: null, n: 0, months: [] }, r = ctx.evals[sid] || {}; let sum = 0;
  yearMonths(ctx.yr.a).forEach((mk, i) => { if (mk < from.slice(0, 7) || mk > to.slice(0, 7)) return; const v = r[mk] === undefined ? null : r[mk]; out.months.push({ m: RP_MONTHS[i].slice(0, 3), k: mk, v: v }); if (v !== null) { sum += v; out.n++; } });
  if (out.n) { out.avg = sum / out.n; out.pts = Math.min(out.avg, 36) / 36 * RP_MAX.ac; }
  return out;
}
export const tierName = (n) => { const t = RP_TIERS.filter((x) => x[0] === n)[0]; return t ? 'Tier ' + n + ', ' + t[1] : 'No tier'; };
/** The two semesters of the year, as the months each covers. From the Gradebook's semesters when both carry dates; otherwise August to December and January to July. */
export function semesters(ctx) {
  const y = ctx.yr.a, t = (ctx.terms || []).filter((x) => x.start && x.end).slice(0, 2);
  return t.length === 2 ? t.map((x) => ({ name: x.name, a: x.start.slice(0, 7), b: x.end.slice(0, 7) })) : [{ name: 'Semester 1', a: y + '-08', b: y + '-12' }, { name: 'Semester 2', a: (y + 1) + '-01', b: (y + 1) + '-07' }];
}
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
/** One stretch of whole months (a to b, 'yyyy-mm'), each programme scored on its own full scale from what was entered in it. */
function stretch(st, ctx, a, b) {
  const from = a + '-01', to = lastOf(b) < ctx.today ? lastOf(b) : ctx.today, span = [a, b]; let pd = 0, any = false;
  const areas = (ctx.pdAreas = ctx.pdAreas || rpPdAreas(ctx.c && ctx.c.set)).map((x) => { const k = ctx.count('pd', x.k, st.sid, '', span), pts = k.pct === null ? x.max : k.pct * x.max; if (k.P + k.T + k.A + k.E > 0) any = true; pd += pts; return { name: x.name, max: x.max, P: k.P, T: k.T, A: k.A, E: k.E, n: k.n, pct: k.pct, pts: pts }; });
  return { areas: areas, pd: pd, anyPd: any, conduct: rpConduct(ctx, st.sid, from, to), evals: rpEval(ctx, st.sid, from, to) };
}
/** One student's points, the rules that bind, and the tier they lead to.
 *    month 'yyyy-mm'      that month alone
 *    ctx.sem set          that semester alone (a report asked for one semester)
 *    neither              THE YEAR: each semester that has begun is scored on its own full scale, and the semesters with
 *                         something entered are averaged, programme by programme. Until the second semester begins the
 *                         year is the first semester. */
export function rpScore(st, ctx, month) {
  const o = { ic: null, ac: null, pd: null, bc: null }, one = !month && ctx.sem ? ctx.sem : null, cur = ctx.end.slice(0, 7);
  const begun = semesters(ctx).filter((x) => x.a <= cur), parts = month ? [stretch(st, ctx, month, month)] : one ? [stretch(st, ctx, one.a, one.b)] : begun.map((x) => stretch(st, ctx, x.a, x.b));
  if (parts.length < 2) {
    const x = parts[0] || stretch(st, ctx, ctx.yr.start.slice(0, 7), cur);
    o.areas = x.areas; o.pd = x.pd; o.conduct = x.conduct; o.bc = x.conduct.pts; o.evals = x.evals; o.ac = x.evals.pts;
  } else {
    const whole = stretch(st, ctx, begun[0].a, begun[begun.length - 1].b), withPd = parts.filter((x) => x.anyPd), withC = parts.filter((x) => x.conduct.pts !== null), withE = parts.filter((x) => x.evals.pts !== null);
    o.areas = whole.areas.map((ar, i) => Object.assign({}, ar, { pts: withPd.length ? mean(withPd.map((x) => x.areas[i].pts)) : ar.max })); o.pd = o.areas.reduce((a, b) => a + b.pts, 0);
    o.conduct = Object.assign({}, whole.conduct, { cats: whole.conduct.cats.map((k, j) => Object.assign({}, k, { pts: withC.length ? mean(withC.map((x) => x.conduct.cats[j].pts)) : null })), pts: withC.length ? mean(withC.map((x) => x.conduct.pts)) : null }); o.bc = o.conduct.pts;
    o.evals = Object.assign({}, whole.evals, { pts: withE.length ? mean(withE.map((x) => x.evals.pts)) : null }); o.ac = o.evals.pts;
    o.sems = begun.map((x, i) => ({ name: x.name, ac: parts[i].evals.pts, pd: parts[i].anyPd ? parts[i].pd : null, bc: parts[i].conduct.pts, ic: st.hifz ? null : islamic(st, ctx, x.name).pts }));
  }
  o.sem = one ? one.name : '';
  o.isl = st.hifz ? { pts: null, sems: 0, subjects: [], src: '' } : islamic(st, ctx, one ? one.name : null); o.ic = o.isl.pts;
  o.att = st.hifz ? [] : ctx.per.filter((p) => sameGrade(p.grade, st.grade)).map((p) => Object.assign({ key: p.key, period: p.period }, ctx.count('isl', String(p.id), st.sid, month, one ? [one.a, one.b] : null)));
  const a = ctx.adj[st.sid] || null; o.calc = { ic: o.ic, ac: o.ac, pd: o.pd, bc: o.bc }; o.adj = null;
  if (a && !ctx.noAdjust && !one) {                                     // an adjustment is for the year, not for one semester
    o.adj = { tier: a.tier, note: a.note, by: a.by, at: a.at, parts: [] };
    ['ic', 'ac', 'pd', 'bc'].forEach((k) => { if (a[k] !== null && a[k] !== undefined) { o[k] = Math.max(0, Math.min(RP_MAX[k], a[k])); o.adj.parts.push(k); } });
  }
  o.tcs = (o.ic || 0) + (o.ac || 0) + (o.pd || 0) + (o.bc || 0);
  o.tier = tierOf(o, st, ctx);
  return o;
}
function tierOf(o, st, ctx) {
  if (st.hifz) return { n: null, kind: 'hifz', label: 'No tier', why: 'Hifz students have reports without a tier.', rules: [] };
  const rules = [], byPct = (a, b) => a.pct - b.pct, low = o.isl.subjects.filter((s) => s.rule && s.pct < 0.6).sort(byPct);
  const lowAtt = o.att.filter((a) => a.pct !== null && a.n >= ctx.minDays && a.pct < 0.9).sort(byPct);
  const worstS = o.isl.subjects.slice().sort(byPct)[0], worstA = o.att.filter((a) => a.pct !== null).sort(byPct)[0];
  const failed = o.isl.subjects.filter((s) => s.rule && s.pct < 0.4).sort(byPct), exam = ctx.gradebook ? '' : ' final examination';
  rules.push({ ok: !worstS ? null : !failed.length, title: 'Every Islamic subject at 40% or above', text: !worstS ? 'No subject results yet. Below 40% in any subject means no tier.' : failed.length ? failed.map((s) => s.name + ', ' + pctTxt(s.pct)).join('; ') + '. Below 40% in any subject means no tier.' : 'Lowest: ' + worstS.name + ', ' + pctTxt(worstS.pct) + '. Below 40% in any subject means no tier.' });
  rules.push({ ok: !worstS ? null : !low.length, title: 'Every Islamic subject at 60% or above', text: !worstS ? 'No subject results yet. Below 60% in a subject holds a student at Tier 1.' : 'Lowest: ' + worstS.name + ', ' + pctTxt(worstS.pct) + '. Below 60% in a subject holds a student at Tier 1.' });
  rules.push({ ok: !worstA ? null : !lowAtt.length, title: 'Attendance at 90% or above in every class', text: !worstA ? 'No class attendance entered yet. Below 90% places a student in Tier 1 unless an exception is given.' : 'Lowest: ' + worstA.period + ', ' + pctTxt(worstA.pct) + '. Below 90% places a student in Tier 1 unless an exception is given.' });
  let t;
  if (o.ic === null) t = { n: null, kind: 'pending', label: 'Tier pending', why: 'The Islamic Curriculum scores are not entered yet.' };
  else if (failed.length) t = { n: 0, kind: 'none', label: 'No tier', why: failed[0].name + exam + ' is ' + pctTxt(failed[0].pct) + ', below 40%' + (failed.length > 1 ? ' (and ' + (failed.length - 1) + ' more)' : '') + '.' };
  else {
    const base = (RP_TIERS.filter((x) => o.tcs >= x[2])[0] || RP_TIERS[3])[0];
    t = { n: base, kind: 'score', label: tierName(base), why: '', base: base };
    if (base > 1 && low.length) t = { n: 1, kind: 'rule', rule: 'subject', label: tierName(1), base: base, why: low[0].name + ' is at ' + pctTxt(low[0].pct) + ', below 60%.' };
    else if (base > 1 && lowAtt.length) t = { n: 1, kind: 'rule', rule: 'attendance', label: tierName(1), base: base, why: 'Attendance in ' + lowAtt[0].period + ' is ' + pctTxt(lowAtt[0].pct) + ', below 90%.' };
  }
  if (o.adj && o.adj.tier !== null && o.adj.tier !== undefined) t = { n: o.adj.tier, kind: 'adjusted', label: tierName(o.adj.tier), base: t.n, was: t.label, why: (o.adj.tier === 0 ? 'No tier: adjusted by the administration' : 'Adjusted by the administration') + (o.adj.at ? ' on ' + nice(o.adj.at.slice(0, 10)) : '') + '.' };
  t.rules = rules; t.adjusted = !!o.adj;
  if (t.n !== null && t.n > 0 && t.n < 4 && t.kind === 'score') { const nx = RP_TIERS.filter((x) => x[0] === t.n + 1)[0]; t.next = Math.ceil(nx[2] - o.tcs) + ' points to ' + nx[1] + '.'; }
  return t;
}

/* ------------------------------------------------------------------ the tier list and its adjustments */
/** One student's line: what the entries work out to (calc), and what stands after an adjustment (the top-level figures). */
function tierRow(ctx, st) {
  const sc = rpScore(st, ctx), t = sc.tier, a = ctx.adj[st.sid] || null; let base = sc;
  if (a) { ctx.noAdjust = true; try { base = rpScore(st, ctx); } finally { ctx.noAdjust = false; } }
  return { id: st.id, name: st.name, year: st.year, ic: sc.ic, ac: sc.ac, pd: sc.pd, bc: sc.bc, tcs: sc.tcs, tier: t.n, kind: t.kind, label: t.label, why: t.why,
    calc: { ic: base.ic, ac: base.ac, pd: base.pd, bc: base.bc, tcs: base.tcs, tier: base.tier.n, kind: base.tier.kind, label: base.tier.label, why: base.tier.why },
    need: base.tier.kind === 'rule' && base.tier.rule === 'attendance' && !a, adj: a ? { tier: a.tier, ic: a.ic, ac: a.ac, pd: a.pd, bc: a.bc, note: a.note, by: a.by, at: a.at } : null };
}
async function rpTiers(c, campus) {
  const w = await rpWho(c); if (w.level > 4) fail('The tier list is for Principals and above.', 403);
  campus = String(campus || ''); await rpCampusOk(c, w, campus);
  const ctx = await rpCtx(c, campus); if (ctx.gradebook) await rpGradebook(ctx);
  return { campus: campus, year: ctx.yr.name, canAdjust: w.edit, canRefresh: false, read: stamp(c), live: true, rows: (await rpStudents(c, campus, false)).map((st) => tierRow(ctx, st)) };
}
/** q: { id, tier, ic, ac, pd, bc, note }. A blank leaves that figure as worked out; all blank removes the adjustment. */
async function rpAdjustSave(c, q) {
  const w = await rpWho(c); if (w.level > 4) fail('Tiers and scores are adjusted by Principals and above.', 403); q = q || {};
  const row = await c.db.one(`SELECT id, campus, name FROM students WHERE id = ?1 AND status = 'enrolled' AND active = 1 AND program = 'Jamia'`, Number(q.id) || 0); if (!row) fail('That student is not on the roster.');
  await rpCampusOk(c, w, row.campus);
  const num = (v, max, what) => { const n = numOr(v); if (n === null) return null; if (n < 0 || n > max) fail(what + ' must be between 0 and ' + max + '.'); return n; };
  const tier = numOr(q.tier); if (tier !== null && [0, 1, 2, 3, 4].indexOf(tier) < 0) fail('Choose a tier from the list.');
  const vals = [tier, num(q.ic, 600, 'Islamic Curriculum'), num(q.ac, 360, 'Academic Coursework'), num(q.pd, 180, 'Personal Development'), num(q.bc, 60, 'Behavior & Conduct')];
  const note = clean(q.note, 400), any = vals.some((v) => v !== null), yr = yearSpan(c).name;
  if (any && !note) fail('Add a short note saying why, so the change can be understood later.');
  if (any) await c.db.run(`INSERT INTO tier_adjust (year, student_id, campus, tier, ic, ac, pd, bc, note, by_name, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
      ON CONFLICT(year, student_id) DO UPDATE SET campus = excluded.campus, tier = excluded.tier, ic = excluded.ic, ac = excluded.ac, pd = excluded.pd, bc = excluded.bc, note = excluded.note, by_name = excluded.by_name, at = excluded.at`,
    yr, row.id, row.campus, vals[0], vals[1], vals[2], vals[3], vals[4], note, w.name, stamp(c));
  else await c.db.run('DELETE FROM tier_adjust WHERE year = ?1 AND student_id = ?2', yr, row.id);
  const ctx = await rpCtx(c, row.campus); if (ctx.gradebook) await rpGradebook(ctx);
  return { ok: true, removed: !any, row: tierRow(ctx, (await rpStudents(c, row.campus, false, row.id))[0]) };
}

/* ------------------------------------------------------------------ final examination scores */
/** The classes whose examination is entered for one year in one semester: one column for each class on the teaching grid, in period order. */
async function examCols(c, campus, grade, sem) {
  let cfg = { terms: [] }; try { cfg = await gbCfg(c); } catch (e) {}
  const terms = cfg.terms || [], t = terms.filter((x) => String(x.name).replace(/\D/g, '') === String(sem))[0] || terms[+sem - 1], per = await gbPeriods(c); if (!t) return [];
  const all = (await gbClasses(c)).filter((x) => x.campus === campus), label = (x) => { const n = className(x), g = (per[x.key] || {}).grade; return all.some((y) => y.id !== x.id && y.term === x.term && className(y) === n && sameGrade((per[y.key] || {}).grade, g)) ? n + ', ' + x.period : n; };
  return all.filter((x) => x.term === t.name && per[x.key] && sameGrade(per[x.key].grade, grade)).sort((a, b) => String(a.period).localeCompare(String(b.period), undefined, { numeric: true }) || className(a).localeCompare(className(b)))
    .map((x) => ({ id: x.id, name: label(x), subject: x.subject, period: x.period }));
}
async function examOk(c, w, campus, grade) {
  await rpCampusOk(c, w, campus);
  if (w.keys !== null) { const per = await gbPeriods(c); if (!w.keys.some((k) => per[k] && per[k].campus === campus && sameGrade(per[k].grade, grade))) fail('That year is not one of your classes.', 403); }
}
/** The scores of one year at one campus for one semester. A student whose tier or score was adjusted is locked: the adjustment has to be removed first. */
async function rpExamGet(c, campus, grade, sem) {
  const w = await rpWho(c); campus = String(campus || ''); grade = String(grade || ''); sem = String(sem || '1').replace(/\D/g, '') || '1'; await examOk(c, w, campus, grade);
  const yr = yearSpan(c).name, students = (await rpStudents(c, campus, false)).filter((s) => sameGrade(s.grade, grade)), cols = await examCols(c, campus, grade, sem), scores = {}, out = {}, adj = {};
  (await c.db.all('SELECT student_id, cls, score, out_of FROM exam_scores WHERE year = ?1 AND campus = ?2 AND sem = ?3', yr, campus, sem)).forEach((r) => { if (!cols.some((x) => x.id === r.cls)) return; (scores[r.student_id] = scores[r.student_id] || {})[r.cls] = r.score; if (r.out_of) out[r.cls] = r.out_of; });
  (await c.db.all('SELECT student_id FROM tier_adjust WHERE year = ?1 AND campus = ?2', yr, campus)).forEach((r) => { adj[r.student_id] = 1; });
  return { campus: campus, grade: grade, year: yrOf(grade), sem: sem, academicYear: yr, canEdit: w.edit, cols: cols.map((x) => ({ id: x.id, name: x.name, period: x.period, outOf: out[x.id] || 100 })),
    students: students.map((s) => ({ id: s.id, name: s.name, scores: scores[s.sid] || {}, locked: !!adj[s.sid] })) };
}
/** q: { campus, grade, sem, cols: [{ id, outOf }], scores: { studentId: { classId: score } } }. Replaces that year's scores for that semester.
 *  A student with an adjustment keeps the scores already saved, whatever is sent. */
async function rpExamSave(c, q) {
  const w = await rpWho(c); q = q || {}; const campus = String(q.campus || ''), grade = String(q.grade || ''), sem = String(q.sem || '1').replace(/\D/g, '') || '1'; await examOk(c, w, campus, grade);
  const students = (await rpStudents(c, campus, false)).filter((s) => sameGrade(s.grade, grade)), yr = yearSpan(c).name, now = stamp(c), add = [], adj = {}, outOf = {};
  const cols = await examCols(c, campus, grade, sem); if (!cols.length) fail('No class is on the teaching grid for ' + yrOf(grade) + ' in Semester ' + sem + '. Add the subjects there first.');
  (Array.isArray(q.cols) ? q.cols : []).forEach((x) => { outOf[String(x.id)] = numOr(x.outOf); });
  cols.forEach((x) => { x.outOf = outOf[x.id] === undefined ? 100 : outOf[x.id]; if (!x.outOf || x.outOf <= 0) fail('"Out of" for ' + x.name + ' must be more than 0.'); });
  (await c.db.all('SELECT student_id FROM tier_adjust WHERE year = ?1 AND campus = ?2', yr, campus)).forEach((r) => { adj[r.student_id] = 1; });
  let locked = 0; const open = [];
  students.forEach((st) => {
    if (adj[st.sid]) { locked++; return; } open.push(st.sid);
    const mine = (q.scores || {})[st.id] || {};
    cols.forEach((x) => { const v = numOr(mine[x.id]); if (v === null) return; if (v < 0 || v > x.outOf) fail(st.name + ', ' + x.name + ': the score must be between 0 and ' + x.outOf + '.'); add.push({ s: st.sid, c: x.id, n: x.name, v: v, o: x.outOf }); });
  });
  await c.db.batch([
    c.db.st(`DELETE FROM exam_scores WHERE year = ?1 AND campus = ?2 AND sem = ?3 AND student_id IN (SELECT value FROM json_each(?4)) AND cls IN (SELECT value->>'id' FROM json_each(?5))`, [yr, campus, sem, JSON.stringify(open), JSON.stringify(cols)]),
    c.db.st(`INSERT INTO exam_scores (year, campus, student_id, sem, cls, subject, score, out_of, by_name, at) SELECT ?2, ?3, value->>'s', ?4, value->>'c', value->>'n', value->>'v', value->>'o', ?5, ?6 FROM json_each(?1)`, [JSON.stringify(add), yr, campus, sem, w.name, now])
  ]);
  return { ok: true, saved: add.length, locked: locked };
}

/** One score of one student, changed from the report card's preview. q: { id, cls, sem, score }; an empty score removes it.
 *  The same rules as the whole grid: the class must be one of the year's for that semester, and an adjusted student is locked. */
async function rpExamOne(c, q) {
  const w = await rpWho(c); q = q || {}; const sem = String(q.sem || '1').replace(/\D/g, '') || '1', yr = yearSpan(c).name;
  const st = await c.db.one(`SELECT id, name, campus, grade, program FROM students WHERE id = ?1 AND status = 'enrolled' AND active = 1`, Number(q.id) || 0); if (!st || st.program === 'Hifz') fail('That student is not on the roster.');
  await examOk(c, w, st.campus, st.grade);
  const col = (await examCols(c, st.campus, st.grade, sem)).filter((x) => String(x.id) === String(q.cls))[0]; if (!col) fail('That class is not one of the year\'s classes in Semester ' + sem + '.');
  if (await c.db.one('SELECT 1 AS x FROM tier_adjust WHERE year = ?1 AND campus = ?2 AND student_id = ?3', yr, st.campus, st.id)) fail(st.name + '\'s tier or score was adjusted, so the scores are locked. Remove the adjustment first.');
  const had = await c.db.one('SELECT out_of FROM exam_scores WHERE year = ?1 AND campus = ?2 AND sem = ?3 AND cls = ?4 LIMIT 1', yr, st.campus, sem, String(col.id)), outOf = had ? had.out_of : 100, v = numOr(q.score);
  if (v !== null && (v < 0 || v > outOf)) fail(st.name + ', ' + col.name + ': the score must be between 0 and ' + outOf + '.');
  const list = [c.db.st('DELETE FROM exam_scores WHERE year = ?1 AND campus = ?2 AND sem = ?3 AND student_id = ?4 AND cls = ?5', [yr, st.campus, sem, st.id, String(col.id)])];
  if (v !== null) list.push(c.db.st('INSERT INTO exam_scores (year, campus, student_id, sem, cls, subject, score, out_of, by_name, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)', [yr, st.campus, st.id, sem, String(col.id), col.name, v, outOf, w.name, stamp(c)]));
  await c.db.batch(list);
  return { ok: true, score: v, outOf: outOf };
}

/* ------------------------------------------------------------------ a student's own overview */
/** Their tier and their four programmes for the year, worked out now from their own lines only. Anyone else gets null. */
async function rpMine(c) {
  const me = await whoIs(c); if ((me.isOwner && !me.previewing) || me.rowScope !== 'own' || !me.email) return null;
  const s = await selfStudent(c, me); if (!s) return null;
  return overviewOf(c, s);
}
/** The same overview for one student: his own, or his parent's look at it (the caller has checked who is asking). s: { id, campus }. */
export async function overviewOf(c, s) {
  const st = (await rpStudents(c, s.campus, true, s.id))[0]; if (!st) return null;
  const ctx = await rpCtx(c, s.campus, { student: s.id }); if (ctx.gradebook && !st.hifz) await rpGradebook(ctx);
  const sc = rpScore(st, ctx), t = sc.tier, adjd = (k) => !!(sc.adj && sc.adj.parts.indexOf(k) > -1), g = [];
  if (!st.hifz) g.push({ name: 'Islamic Curriculum', pts: sc.ic, max: 600, note: sc.ic === null ? 'Scores not entered yet' : sc.isl.src, adjusted: adjd('ic') });
  g.push({ name: 'Academic Coursework', pts: sc.ac, max: 360, note: sc.evals.n ? sc.evals.n + (sc.evals.n === 1 ? ' monthly evaluation entered' : ' monthly evaluations entered') : 'No evaluation entered yet', adjusted: adjd('ac') });
  g.push({ name: 'Personal Development', pts: sc.pd, max: 180, note: pdNote(sc.areas), adjusted: adjd('pd') });
  g.push({ name: 'Behavior & Conduct', pts: sc.bc, max: 60, note: sc.conduct.n ? sc.conduct.n + (sc.conduct.n === 1 ? ' entry' : ' entries') : 'No entry yet', adjusted: adjd('bc') });
  return { name: st.name, year: st.year, campus: s.campus, academicYear: ctx.yr.name, hifz: st.hifz, tcs: Math.round(sc.tcs), as: stamp(c), live: true,
    tier: { n: t.n, kind: t.kind, label: t.label, why: t.why, next: t.next || '', adjusted: t.kind === 'adjusted' || !!(sc.adj && sc.adj.parts.length) }, gauges: g, rules: st.hifz ? [] : t.rules };
}

register({
  rpTiers: { rule: ['Progress Reports', 'view'], run: rpTiers },
  rpAdjustSave: { rule: ['Progress Reports', 'edit'], run: rpAdjustSave },
  rpExamGet: { rule: ['Progress Reports', 'view'], run: rpExamGet },
  rpExamSave: { rule: ['Progress Reports', 'edit'], run: rpExamSave },
  rpExamOne: { rule: ['Progress Reports', 'edit'], write: true, run: rpExamOne },
  rpMine: { rule: 'session', run: rpMine }
});
/** 'Six areas, 30 points each', or how the points are shared when the areas were changed. */
export function pdNote(areas) { const l = areas || [], same = l.length && l.every((a) => a.max === l[0].max); return l.length ? (same ? l.length + ' areas, ' + l[0].max + ' points each' : l.length + ' areas, ' + l.map((a) => a.max).join(' + ') + ' points') : ''; }
export { lastOf, offLine, addDays, PD_TYPES, monthDays, periodLabel, tierRow, examCols };
