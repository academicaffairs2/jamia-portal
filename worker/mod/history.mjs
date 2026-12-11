/* THE OLD PORTAL'S HISTORY. The four programmes kept their records in sheets: a grid of marks for a month, a log of conduct
 * scores, a grid of evaluation scores. Each kind here takes one tab exactly as the sheet has it and files it where the
 * portal keeps the same record, so a past month reads like any month taken here.
 *
 *   kind          the tab                                      headings looked for                                   needs
 *   ac_month      Academic Coursework attendance, one month    Student Name, Grade, then one column for each day     opt.campus
 *                                                              ("Mon, Nov 2, 2026" and under it "Submitted ...")
 *   pd_month      Personal Development, one kind, one month    Grade, Student Name, then one column for each sitting opt.campus, opt.kind
 *                                                              ("2026-11-03 Maghrib | 17:56:10"); or the duty lists:
 *                                                              Date/Time, Grade, Name, Attendance
 *   conduct_log   Behavior & Conduct, Weekly Log               Timestamp, Entry Date, Student Name, Grade, the six   opt.campus
 *                                                              categories, Weekly Raw Total (/60), Submitted By
 *   eval_scores   Evaluations, one campus tab                  Student Name, Grade, then August to July              opt.campus, opt.year
 *
 * RULES THAT KEEP IT EXACT
 *   - A student is found by his name on that campus. A name that is not on the roster is left out and said so: nothing
 *     is guessed. Two students with one name are told apart by the Grade column, or left out.
 *   - Bringing the same tab in twice changes nothing the second time: a sitting already here is put back exactly as the
 *     tab has it, never doubled.
 *   - A conduct line whose six scores do not add up to the total written beside them is left out.
 *   - Every line left out is listed with its line number and the reason.
 */
import { fail, clean, nowIso } from '../core/util.mjs';
import { nm, yearNow } from '../core/school.mjs';
import { PROGS, prog } from './programs.mjs';
import { CATEGORIES, periodOf } from './conduct.mjs';
import { rollStatements } from './reports.mjs';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const p2 = (n) => ('0' + n).slice(-2);
const iso = (y, m, d) => { const s = y + '-' + p2(m) + '-' + p2(d), t = new Date(s + 'T00:00:00Z'); return m >= 1 && m <= 12 && d >= 1 && d <= 31 && !isNaN(t) && t.getUTCDate() === Number(d) ? s : ''; };
/** A day out of the words a sheet uses for it: 2026-11-02, 11/2/2026, 11/2/26, "Mon, Nov 2, 2026". '' when it is none of them. */
export function dayFrom(text) {
  const s = String(text == null ? '' : text).trim(); let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return iso(m[1], Number(m[2]), Number(m[3]));
  m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s); if (m && MON[m[1].toLowerCase()]) return iso(m[3], MON[m[1].toLowerCase()], Number(m[2]));
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/.exec(s); if (m) return iso(m[3].length === 2 ? '20' + m[3] : m[3], Number(m[1]), Number(m[2]));
  return '';
}
/** When a column was handed in, as the sheet wrote it under the day ("Submitted 11/2/26 2:52 PM", "| 17:56:10"). Kept as the sheet's own clock. */
function takenAt(text, day) {
  const s = String(text || ''); let m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})\s*([AP]M)?/i.exec(s.replace(/^[\s\S]*?Submitted/i, ''));
  if (/Submitted/i.test(s) && m) { let h = Number(m[4]) % 12; if (/PM/i.test(m[6] || '')) h += 12; if (!m[6]) h = Number(m[4]); const d = iso(m[3].length === 2 ? '20' + m[3] : m[3], Number(m[1]), Number(m[2])); if (d) return d + 'T' + p2(h) + ':' + m[5] + ':00Z'; }
  m = /\|\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s); if (m) return day + 'T' + p2(m[1]) + ':' + m[2] + ':' + (m[3] || '00') + 'Z';
  m = /(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s); if (m) return m[1] + 'T' + p2(m[2]) + ':' + m[3] + ':' + (m[4] || '00') + 'Z';
  return day + 'T00:00:00Z';
}
const MARK = { p: 'P', present: 'P', t: 'T', tardy: 'T', late: 'T', l: 'T', a: 'A', absent: 'A', e: 'E', excused: 'E' };
const markOf = (v) => MARK[String(v == null ? '' : v).trim().toLowerCase()] || '';
const letters = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
const cell = (row, ...names) => { const want = names.map((n) => n.toLowerCase()); for (const k of Object.keys(row)) if (want.indexOf(k.trim().toLowerCase()) > -1 && String(row[k] == null ? '' : row[k]).trim() !== '') return String(row[k]).trim(); return ''; };
const NAME_COLS = ['student name', 'name', 'student', 'grade', 'year'];

/** Everyone who has ever been on the campus's rosters, by name. find(name, grade): the student, or a reason he cannot be told. */
/** opt.elsewhere: names of students who were at this campus then and are on another campus's roster now ("Ali Khan, Umar Farooq").
 *  Only those names are looked for outside the campus, and only when exactly one student in the school has the name. */
async function people(c, campus, opt) {
  const else_ = {}; String((opt && opt.elsewhere) || '').split(/[,;\n]/).forEach((n) => { if (nm(n)) else_[nm(n).toLowerCase()] = 1; });
  const far = {}; if (Object.keys(else_).length) (await c.db.all('SELECT id, name, program, grade, active, campus FROM students WHERE campus <> ?1 AND lower(name) IN (SELECT value FROM json_each(?2))', campus, JSON.stringify(Object.keys(else_)))).forEach((s) => { (far[nm(s.name).toLowerCase()] = far[nm(s.name).toLowerCase()] || []).push(s); });
  const rows = await c.db.all('SELECT id, name, program, grade, active FROM students WHERE campus = ?1', campus), by = {};
  if (!rows.length) fail('There are no students at ' + (campus || 'that campus') + ' yet. Bring the rosters in first.');
  rows.forEach((s) => { const k = nm(s.name).toLowerCase(); (by[k] = by[k] || []).push(s); });
  const lv = (g) => { const m = /(\d)/.exec(String(g || '')); return /dora/i.test(g) ? '6' : /hifz/i.test(g) ? 'h' : m ? m[1] : ''; };
  return (name, grade) => {
    const k = nm(name).toLowerCase(), away = far[k] || [];
    if (!by[k] && away.length === 1) return { s: away[0] };
    if (!by[k] && away.length > 1) return { why: nm(name) + ': ' + away.length + ' students at other campuses have this name' };
    const list = by[k]; if (!list) return { why: nm(name) + ': not on the ' + campus + ' roster' + (else_[k] ? ', nor on another campus\'s' : '') };
    if (list.length === 1) return { s: list[0] };
    const same = list.filter((s) => lv(s.grade) === lv(grade) && lv(grade)); if (same.length === 1) return { s: same[0] };
    return { why: nm(name) + ': ' + list.length + ' students at ' + campus + ' have this name and the year does not tell them apart' };
  };
}
async function campusOf(c, opt) {
  const k = await c.db.one('SELECT name FROM campuses WHERE name = ?1', String(opt.campus || '')); if (!k) fail('Choose the campus these records belong to.');
  return k.name;
}

/** sits: [{ kind, session, day, at, marks: { studentId: 'P' } }]. Files them as sittings of prog, replacing any already here for the same sitting. */
async function fileSittings(c, prog, campus, sits, out) {
  sits = sits.filter((s) => Object.keys(s.marks).length);
  out.sittings = sits.length; out.marks = 0; out.days = sits.length ? [sits.map((s) => s.day).sort()[0], sits.map((s) => s.day).sort().slice(-1)[0]] : [];
  if (!sits.length) return;
  const have = {}; (await c.db.all(`SELECT kind, session, day FROM pg_days WHERE prog = ?1 AND campus = ?2 AND day >= ?3 AND day <= ?4`, prog, campus, out.days[0], out.days[1])).forEach((d) => { have[[d.kind, d.session, d.day].join('|')] = 1; });
  const days = [], marks = [];
  sits.forEach((s) => {
    const n = { P: 0, T: 0, A: 0, E: 0 }, key = [s.kind, s.session, s.day].join('|'); Object.keys(s.marks).forEach((id) => { n[s.marks[id]]++; marks.push([key, Number(id), s.marks[id]]); });
    if (have[key]) out.update++; else out.add++;
    days.push([s.kind, s.session, s.day, s.at, n.P, n.T, n.A, n.E, n.P + n.T + n.A + n.E, key]); out.marks += n.P + n.T + n.A + n.E;
  });
  if (out.check) return;
  const by = 'Brought in from the old sheets', D = JSON.stringify(days), w = { from: out.days[0], to: out.days[1], campus: campus };
  await c.db.batch([
    c.db.st(`INSERT INTO pg_days (prog, campus, kind, session, day, taken_by, taken_at, present, tardy, absent, excused, total)
      SELECT ?2, ?3, value->>0, value->>1, value->>2, ?4, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8 FROM json_each(?1) WHERE true
      ON CONFLICT(prog, campus, kind, session, day) DO UPDATE SET present = excluded.present, tardy = excluded.tardy, absent = excluded.absent, excused = excluded.excused, total = excluded.total,
        updated_by = excluded.taken_by, updated_at = ?5`, [D, prog, campus, by, nowIso(c.now)]),
    c.db.st(`DELETE FROM pg_marks WHERE day_id IN (SELECT d.id FROM pg_days d JOIN json_each(?1) j ON d.kind = j.value->>0 AND d.session = j.value->>1 AND d.day = j.value->>2 WHERE d.prog = ?2 AND d.campus = ?3)`, [D, prog, campus]),
    c.db.st(`INSERT INTO pg_marks (day_id, student_id, status, note) SELECT d.id, m.value->>1, m.value->>2, '' FROM json_each(?1) m
      JOIN pg_days d ON d.prog = ?2 AND d.campus = ?3 AND (d.kind || '|' || d.session || '|' || d.day) = m.value->>0`, [JSON.stringify(marks), prog, campus])
  ].concat(rollStatements(c, prog, w)));
}

export const HISTORY = {
  /* Academic Coursework: one month's grid. */
  async ac_month(c, rows, opt, out) {
    const campus = await campusOf(c, opt), find = await people(c, campus, opt), cols = {}, order = [];
    rows.forEach((row, i) => {
      const name = cell(row, 'Student Name', 'Name', 'Student'); if (!name || /timestamp/i.test(name)) return;
      const hit = find(name, cell(row, 'Grade', 'Year')); if (!hit.s) return out.skip(i, hit.why);
      Object.keys(row).forEach((h) => {
        if (NAME_COLS.indexOf(h.trim().toLowerCase()) > -1) return;
        const v = String(row[h] == null ? '' : row[h]).trim(); if (!v) return;
        const day = dayFrom(h); if (!day) { if (!cols['?' + h]) { cols['?' + h] = 1; out.note(i, 'The column "' + clean(h, 60) + '" is not a day: left out'); } return; }
        const m = markOf(v); if (!m) return out.skip(i, name + ', ' + day + ': "' + clean(v, 30) + '" is not Present, Tardy, Absent or Excused');
        if (!cols[day]) { cols[day] = { kind: '', session: '', day: day, at: takenAt(h, day), marks: {} }; order.push(day); }
        cols[day].marks[hit.s.id] = m;
      });
    });
    await fileSittings(c, 'ac', campus, order.map((d) => cols[d]), out);
  },

  /* Personal Development: one kind for one month, as a grid of sittings or as a duty list. */
  async pd_month(c, rows, opt, out) {
    const campus = await campusOf(c, opt), want = letters(opt.kind), type = prog('pd', c).types.filter((t) => t.key === String(opt.kind || '') || letters(t.label) === want || letters(t.key) === want)[0];
    if (!type) fail('Choose which Personal Development record this is: ' + prog('pd', c).types.map((t) => t.label).join(', ') + '.');
    const find = await people(c, campus, opt), sessions = type.sessions ? type.sessions.map((s) => s[0]) : null, cols = {}, order = [], bad = {};
    /* "2026-11-03 Maghrib | 17:56:10": the day, and which sitting of the day when the kind has more than one. */
    const slot = (h) => {
      const day = dayFrom(h); if (!day) return { why: 'not a day' };
      if (!sessions) return { day: day, session: '' };
      const rest = letters(String(h).replace(/\|[\s\S]*$/, '').replace(/\d{4}-\d{1,2}-\d{1,2}/, '')), s = sessions.filter((x) => letters(x) === rest)[0] || sessions.filter((x) => rest && (letters(x).indexOf(rest) > -1 || rest.indexOf(letters(x)) > -1))[0];
      return s ? { day: day, session: s } : { why: 'it does not say which sitting (' + sessions.join(' or ') + ')' };
    };
    const gone = {};
    const put = (i, name, hit, h, v) => {
      const k = slot(h); if (!k.day) { if (!bad[h]) { bad[h] = 1; out.note(i, 'The column "' + clean(h, 60) + '" is left out: ' + k.why); } return; }
      const m = markOf(v); if (!m) return out.skip(i, name + ', ' + k.day + ': "' + clean(v, 30) + '" is not Present, Tardy, Absent or Excused');
      const key = k.session + '|' + k.day; if (!cols[key]) { cols[key] = { kind: type.key, session: k.session, day: k.day, at: takenAt(h, k.day), marks: {} }; order.push(key); }
      cols[key].marks[hit.s.id] = m;
    };
    /* One line about a student who is not on the roster, not one for each of his sittings. */
    const who = (i, name, grade) => { const hit = find(name, grade); if (!hit.s && !gone[name.toLowerCase()]) { gone[name.toLowerCase()] = 1; out.skip(i, hit.why); } return hit.s ? hit : null; };
    rows.forEach((row, i) => {
      const when = cell(row, 'Date/Time', 'Date', 'Sitting');
      if (when) {
        const name = cell(row, 'Name', 'Student Name'), v = cell(row, 'Attendance', 'Status', 'Mark'); if (!name || !v) return;
        const hit = who(i, name, cell(row, 'Grade', 'Year')); if (hit) put(i, name, hit, when + (cell(row, 'Timestamp') ? ' | ' + cell(row, 'Timestamp').replace(/^\S+\s+/, '') : ''), v);
        return;
      }
      const name = cell(row, 'Student Name', 'Name', 'Student'); if (!name || /timestamp/i.test(name)) return;
      const hit = who(i, name, cell(row, 'Grade', 'Year')); if (!hit) return;
      Object.keys(row).forEach((h) => { if (NAME_COLS.indexOf(h.trim().toLowerCase()) > -1) return; const v = String(row[h] == null ? '' : row[h]).trim(); if (v) put(i, name, hit, h, v); });
    });
    out.record = type.label;
    await fileSittings(c, 'pd', campus, order.map((k) => cols[k]), out);
  },

  /* Behavior & Conduct: the weekly log. A student has one line for each half of a month; the latest one written wins. */
  async conduct_log(c, rows, opt, out) {
    const campus = await campusOf(c, opt), find = await people(c, campus, opt), keep = {}, known = ['timestamp', 'entry date', 'date', 'student name', 'name', 'grade', 'year', 'submitted by', 'by'];
    rows.forEach((row, i) => {
      const name = cell(row, 'Student Name', 'Name'); if (!name) return;
      const day = dayFrom(cell(row, 'Entry Date', 'Date')); if (!day) return out.skip(i, name + ': "' + clean(cell(row, 'Entry Date', 'Date'), 30) + '" is not a date');
      const heads = Object.keys(row).filter((h) => known.indexOf(h.trim().toLowerCase()) < 0 && !/total/i.test(h)), named = CATEGORIES.map((k) => heads.filter((h) => letters(h) === letters(k))[0]);
      const use = named.every(Boolean) ? named : heads.slice(0, 6), v = use.map((h) => Number(String(row[h]).trim()));
      if (use.length !== 6 || v.some((n) => !Number.isInteger(n) || n < 0 || n > 10)) return out.skip(i, name + ', ' + day + ': the six scores are not all whole numbers from 0 to 10');
      const sum = v.reduce((a, b) => a + b, 0), tk = Object.keys(row).filter((h) => /total/i.test(h))[0], written = tk && String(row[tk]).trim() !== '' ? Number(row[tk]) : sum;
      if (written !== sum) return out.skip(i, name + ', ' + day + ': the six scores add up to ' + sum + ' and the sheet says ' + written);
      const hit = find(name, cell(row, 'Grade', 'Year')); if (!hit.s) return out.skip(i, hit.why);
      const at = cell(row, 'Timestamp'), k = hit.s.id + '|' + periodOf(day), was = keep[k];
      if (was && was.at > at) return out.note(i, name + ', ' + day + ': a later line for the same half of the month is kept instead');
      if (was) out.note(was.i, was.name + ', ' + was.day + ': a later line for the same half of the month is kept instead');
      keep[k] = { i: i, name: name, id: hit.s.id, day: day, v: v, sum: sum, at: at, by: clean(cell(row, 'Submitted By', 'By'), 80) };
    });
    const list = Object.keys(keep).map((k) => keep[k]); out.lines = list.length; if (!list.length) return;
    const have = {}; (await c.db.all('SELECT student_id, period FROM conduct WHERE campus = ?1', campus)).forEach((x) => { have[x.student_id + '|' + x.period] = 1; });
    list.forEach((x) => { if (have[x.id + '|' + periodOf(x.day)]) out.update++; else out.add++; });
    if (out.check) return;
    await c.db.run(`INSERT INTO conduct (campus, period, day, student_id, s1, s2, s3, s4, s5, s6, total, by_name, at)
      SELECT ?2, value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, value->>6, value->>7, value->>8, value->>9, value->>10, value->>11 FROM json_each(?1) WHERE true
      ON CONFLICT(student_id, period) DO UPDATE SET campus = excluded.campus, day = excluded.day, s1 = excluded.s1, s2 = excluded.s2, s3 = excluded.s3, s4 = excluded.s4, s5 = excluded.s5, s6 = excluded.s6,
        total = excluded.total, by_name = excluded.by_name, at = excluded.at`,
      JSON.stringify(list.map((x) => [periodOf(x.day), x.day, x.id].concat(x.v, [x.sum, x.by || 'Brought in from the old sheets', takenAt(x.at, x.day)]))), campus);
  },

  /* Evaluations: the overall score for each month. The answers behind a score stayed in the old form's files, so a month
     already filled in here is never replaced by a bare score. */
  async eval_scores(c, rows, opt, out) {
    const campus = await campusOf(c, opt), find = await people(c, campus, opt), y0 = Number((/(20\d\d)/.exec(String(opt.year || '')) || [])[1]) || Number(String(yearNow(c)).slice(0, 4));
    if (!y0) fail('Say which academic year these scores are from, for example 2026-27.');
    const have = {}; (await c.db.all('SELECT student_id, month FROM evaluations WHERE campus = ?1', campus)).forEach((x) => { have[x.student_id + '|' + x.month] = 1; });
    const add = [], active = (await c.db.one('SELECT COUNT(*) AS n FROM students WHERE campus = ?1 AND active = 1', campus)).n;
    rows.forEach((row, i) => {
      const name = cell(row, 'Student Name', 'Name'); if (!name) return; let hit = null;
      Object.keys(row).forEach((h) => {
        const mo = MON[h.trim().slice(0, 3).toLowerCase()], v = String(row[h] == null ? '' : row[h]).trim(); if (!mo || !v || NAME_COLS.indexOf(h.trim().toLowerCase()) > -1) return;
        const n = Number(v), month = (mo >= 8 ? y0 : y0 + 1) + '-' + p2(mo); if (!isFinite(n) || n < 0 || n > 100) return out.skip(i, name + ', ' + h.trim() + ': "' + clean(v, 20) + '" is not a score');
        hit = hit || find(name, cell(row, 'Grade', 'Year')); if (!hit.s) return;
        if (have[hit.s.id + '|' + month]) return out.note(i, name + ', ' + h.trim() + ': an evaluation is already here and is left as it is');
        have[hit.s.id + '|' + month] = 1; add.push([hit.s.id, month, n]); out.add++;
      });
      if (hit && !hit.s) out.skip(i, hit.why);
    });
    out.scores = add.length; if (out.check || !add.length) return;
    await c.db.run(`INSERT INTO evaluations (student_id, campus, month, form, ratings, checkpoints, overall, comments, tutor, by_email, at, expected)
      SELECT value->>0, ?2, value->>1, 'standard', '[]', 0, value->>2, 'Score brought in from the old sheets. The answers behind it are in the old form''s files.', '', '', ?3, ?4 FROM json_each(?1) WHERE true
      ON CONFLICT(student_id, month) DO NOTHING`, JSON.stringify(add), campus, nowIso(c.now), active);
  }
};
export const HISTORY_KINDS = Object.keys(HISTORY);
