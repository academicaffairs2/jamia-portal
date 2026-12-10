/* STUDENT EVALUATIONS (Academic Coursework), kept in the portal itself.
 *
 * Once a month a tutor evaluates each student of his campus. There are two forms:
 *
 *   standard   six ratings out of 5 (30) plus Checkpoint Completion out of 6: an overall out of 36
 *   college    for college and alternative learners: three ratings out of 10 (30), weighted by 1.2 to the same 36
 *
 *   - One evaluation per student per month. Saving again for the same student and month replaces it.
 *   - Every rating must be chosen, and the tutor signs with his name.
 *   - "Expected" for a month is the number of active students when that month's first evaluation was saved (kept on each
 *     line), so a roster that changes later does not rewrite an old month. A month with nothing saved uses today's roster.
 *   - The year runs August to July, like the academic year.
 *   - Evaluations are for staff. A student does not see them here.
 */
import { fail, clean, cleanText, isDay } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { yearNow } from '../core/school.mjs';
import { stamp } from './gradebook.mjs';
import { reach, hereDay, campusStudents, monthOf } from './programs.mjs';

const TAB = 'Academic Coursework';
export const EVAL_FORMS = {
  standard: { label: 'Standard', ratings: ['Academic', 'Checkpoint Quality', 'Attendance', 'Behavior', 'Communication', 'Effort'], max: 5, checkpoints: 6, factor: 1 },
  college: { label: 'College / Alternative Learners', ratings: ['Academic Progress', 'Communication', 'Consistency / Self-Motivation'], max: 10, checkpoints: 0, factor: 1.2 }
};
export const EVAL_MAX = 36;
const KINDS = ['Jamia tul Madinah', 'Hifz', 'Other'];
async function who(c) { const r = await reach(c, TAB, false); if (r.own) fail('Evaluations are for staff.', 403); return r; }
function needCampus(r, campus) { campus = String(campus || ''); if (r.campuses.indexOf(campus) < 0) fail('That campus is not on your list.', 403); return campus; }
/** The twelve months of an academic year, August first. a: the year it starts in. */
export const yearMonths = (a) => [8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7].map((m) => (m >= 8 ? a : a + 1) + '-' + String(m).padStart(2, '0'));
const lineOut = (e) => ({ id: e.id, student: e.student_id, month: e.month, form: e.form, ratings: JSON.parse(e.ratings || '[]'), checkpoints: e.checkpoints, overall: e.overall, kind: e.kind, school: e.school, level: e.level,
  comments: e.comments, goals: e.goals, tutor: e.tutor, signed: e.signed, at: e.at, updatedAt: e.updated_at || '' });

async function evHome(c) {
  const r = await who(c), y = yearNow(c), today = {};
  for (const k of r.campuses) today[k] = await hereDay(c, k);
  return { canEdit: r.canEdit, campuses: r.campuses, today: today, year: y.name, months: yearMonths(y.a), forms: EVAL_FORMS, max: EVAL_MAX, kinds: KINDS, tutor: r.me.name || '' };
}
/** One campus and month: every active student, and the evaluation he has, if any. */
async function evList(c, campus, ym) {
  const r = await who(c); campus = needCampus(r, campus);
  const here = await hereDay(c, campus), month = monthOf(ym, here), got = {};
  (await c.db.all('SELECT e.id, e.student_id, e.form, e.overall, e.tutor, e.signed FROM evaluations e WHERE e.campus = ?1 AND e.month = ?2', campus, month)).forEach((e) => { got[e.student_id] = e; });
  const all = await campusStudents(c, campus, false);
  return { campus: campus, month: month, today: here, canEdit: r.canEdit,
    students: all.filter((s) => s.active || got[s.id]).map((s) => { const e = got[s.id]; return { id: s.id, name: s.name, group: s.group, program: s.program, grade: s.grade, active: !!s.active,
      done: e ? { form: e.form, overall: e.overall, tutor: e.tutor, signed: e.signed } : null }; }) };
}
/** One student's evaluation for a month (null when there is none yet), with last month's goals to follow up on. */
async function evGet(c, studentId, ym) {
  const r = await who(c), s = await c.db.one(`SELECT id, name, campus, program, grade FROM students WHERE id = ?1 AND status = 'enrolled'`, Number(studentId));
  if (!s) fail('That student is not on a roster.');
  needCampus(r, s.campus);
  const month = monthOf(ym, await hereDay(c, s.campus)), e = await c.db.one('SELECT * FROM evaluations WHERE student_id = ?1 AND month = ?2', s.id, month);
  const before = await c.db.one('SELECT month, goals, overall, school, level, form, kind FROM evaluations WHERE student_id = ?1 AND month < ?2 ORDER BY month DESC LIMIT 1', s.id, month);
  return { student: { id: s.id, name: s.name, campus: s.campus, program: s.program, grade: s.grade, kind: s.program === 'Hifz' ? 'Hifz' : 'Jamia tul Madinah' }, month: month, evaluation: e ? lineOut(e) : null,
    before: before ? { month: before.month, goals: before.goals, overall: before.overall, school: before.school, level: before.level, form: before.form, kind: before.kind } : null };
}
/** x: { student, month, form, ratings: [...], checkpoints, kind, school, level, comments, goals, tutor, signed } */
async function evSave(c, x) {
  const r = await who(c); x = x || {};
  const s = await c.db.one(`SELECT id, name, campus, program FROM students WHERE id = ?1 AND status = 'enrolled'`, Number(x.student));
  if (!s) fail('Choose the student.');
  const campus = needCampus(r, s.campus), here = await hereDay(c, campus);
  const month = String(x.month || ''); if (!/^\d{4}-\d{2}$/.test(month) || +month.slice(5) < 1 || +month.slice(5) > 12) fail('Choose the month the evaluation is for.');
  if (month > here.slice(0, 7)) fail('That month has not come yet.');
  const F = EVAL_FORMS[String(x.form || '')]; if (!F) fail('Choose the form: Standard, or College / Alternative Learners.');
  const v = Array.isArray(x.ratings) ? x.ratings.map(Number) : [];
  F.ratings.forEach((name, i) => { if (!Number.isInteger(v[i]) || v[i] < 1 || v[i] > F.max) fail('Choose a rating for ' + name + ', 1 to ' + F.max + '.'); });
  let cp = 0;
  if (F.checkpoints) { cp = Number(x.checkpoints); if (x.checkpoints === '' || x.checkpoints === null || x.checkpoints === undefined || !Number.isInteger(cp) || cp < 0 || cp > F.checkpoints) fail('Choose the Checkpoint Completion score, 0 to ' + F.checkpoints + '.'); }
  const tutor = clean(x.tutor, 120); if (!tutor) fail('Sign with your name before saving.');
  const signed = isDay(x.signed) ? String(x.signed) : here;
  const kind = KINDS.indexOf(String(x.kind || '')) > -1 ? String(x.kind) : (s.program === 'Hifz' ? 'Hifz' : 'Jamia tul Madinah');
  const total = v.slice(0, F.ratings.length).reduce((a, b) => a + b, 0), overall = Math.round((total * F.factor + cp) * 10) / 10, at = stamp(c);
  const had = await c.db.one('SELECT id, expected FROM evaluations WHERE student_id = ?1 AND month = ?2', s.id, month);
  let expected = had ? had.expected : 0;
  if (!expected) { const first = await c.db.one('SELECT MAX(expected) AS n FROM evaluations WHERE campus = ?1 AND month = ?2', campus, month); expected = (first && first.n) || (await campusStudents(c, campus, false)).filter((k) => k.active).length; }
  await c.db.run(`INSERT INTO evaluations (student_id, campus, month, form, ratings, checkpoints, overall, kind, school, level, comments, goals, tutor, signed, by_email, at, expected)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
      ON CONFLICT(student_id, month) DO UPDATE SET campus = excluded.campus, form = excluded.form, ratings = excluded.ratings, checkpoints = excluded.checkpoints, overall = excluded.overall, kind = excluded.kind,
        school = excluded.school, level = excluded.level, comments = excluded.comments, goals = excluded.goals, tutor = excluded.tutor, signed = excluded.signed, by_email = excluded.by_email, updated_at = excluded.at`,
    s.id, campus, month, String(x.form), JSON.stringify(v.slice(0, F.ratings.length)), cp, overall, kind, clean(x.school, 160), clean(x.level, 120), cleanText(x.comments, 4000), cleanText(x.goals, 4000), tutor, signed, r.me.email, at, expected);
  return { student: s.id, name: s.name, month: month, overall: overall, total: total, replaced: !!had, max: EVAL_MAX };
}
/** Exported: the reports read the same figures. One campus for one academic year: students down, months across. */
export async function evalYear(c, campus, a) {
  const months = yearMonths(a), rows = await c.db.all(`SELECT e.student_id, e.month, e.overall, e.form, e.expected, s.name, s.grade, s.program, s.active FROM evaluations e JOIN students s ON s.id = e.student_id
    WHERE e.campus = ?1 AND e.month >= ?2 AND e.month <= ?3`, campus, months[0], months[11]);
  const roster = (await campusStudents(c, campus, false)).filter((s) => s.active), by = {}, list = [];
  roster.forEach((s) => { by[s.id] = { id: s.id, name: s.name, group: s.group, scores: {}, forms: {} }; list.push(by[s.id]); });
  rows.forEach((e) => { if (!by[e.student_id]) { by[e.student_id] = { id: e.student_id, name: e.name, group: e.program === 'Hifz' ? 'Hifz' : e.grade, scores: {}, forms: {}, left: true }; list.push(by[e.student_id]); }
    by[e.student_id].scores[e.month] = e.overall; by[e.student_id].forms[e.month] = e.form; });
  const perMonth = months.map((m) => {
    const got = rows.filter((e) => e.month === m), expected = got.length ? Math.max.apply(null, got.map((e) => e.expected || 0)) || roster.length : roster.length;
    const sorted = got.slice().sort((x, y) => x.overall - y.overall), low = sorted[0], high = sorted[sorted.length - 1];
    return { month: m, submitted: got.length, expected: Math.max(expected, got.length), average: got.length ? Math.round(got.reduce((s, e) => s + e.overall, 0) / got.length * 10) / 10 : null,
      lowest: low ? { score: low.overall, names: got.filter((e) => e.overall === low.overall).map((e) => e.name) } : null, highest: high ? { score: high.overall, names: got.filter((e) => e.overall === high.overall).map((e) => e.name) } : null,
      missing: got.length ? roster.filter((s) => !got.some((e) => e.student_id === s.id)).map((s) => s.name) : [] };
  });
  return { months: months, students: list, perMonth: perMonth };
}
async function evYear(c, campus) {
  const r = await who(c); campus = needCampus(r, campus);
  const y = yearNow(c), out = await evalYear(c, campus, y.a), all = out.perMonth.filter((m) => m.submitted);
  const n = all.reduce((s, m) => s + m.submitted, 0), exp = all.reduce((s, m) => s + m.expected, 0);
  return Object.assign(out, { campus: campus, year: y.name, max: EVAL_MAX, today: await hereDay(c, campus),
    yearly: { submitted: n, expected: exp, pct: exp ? Math.round(n / exp * 100) : null, average: n ? Math.round(all.reduce((s, m) => s + m.average * m.submitted, 0) / n * 10) / 10 : null } });
}

register({
  evHome: { rule: [TAB, 'view'], run: evHome },
  evList: { rule: [TAB, 'view'], run: evList },
  evGet: { rule: [TAB, 'view'], run: evGet },
  evYear: { rule: [TAB, 'view'], run: evYear },
  evSave: { rule: [TAB, 'edit'], run: evSave }
});
