// ABSENCE NOTICES: a student marked Absent, deliberately, is told, and so is his parent.
//
//   - Only a saved Absent mark counts: never a sitting nobody took, never Tardy or Excused.
//   - Every kind of attendance with a mark per student: class periods (Islamic Studies), Academic Coursework, Personal
//     Development, Other Attendance; Hifz included wherever it is taken.
//   - One notice per student per day, listing what was missed, given at the end of the campus's day (NOTICE_AT, local time),
//     so a teacher who fixes a mis-tap in the afternoon never alarms anyone. A day stays on for NOTICE_DAYS.
//   - Nothing is stored: the notice is worked out from the marks each time it is looked at, so a mark corrected to Present or
//     Excused takes its line away (and the whole notice, if nothing is left).
//   - The student finds it in his Action Center; a parent on the Parent Portal page, with a circle on the menu until seen.
//   - Switches: the master switch of automatic notifications, 'Auto Notify Absences' (On unless switched off), and one
//     'abs:<campus>' per campus in the list of what is switched off. A new campus starts switched off.
import { dayIn, timeIn, addDays } from '../core/util.mjs';
import { PROGS, prog, slotsOf, campusTz } from './programs.mjs';
import { classRows } from './classes.mjs';

export const NOTICE_AT = '20:00', NOTICE_DAYS = 7;
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const niceDay = (d) => { const x = new Date(d + 'T12:00:00Z'); return WD[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MO[x.getUTCMonth()]; };

/** Are absence notices on for this campus? */
export function absOn(c, campus) {
  const s = c.set || {}, yes = (k, d) => /^(on|yes|true)$/i.test(String(s[k] === undefined || s[k] === '' ? d : s[k]).trim());   // read as status.mjs reads them (no import: status imports this file)
  if (!yes('Auto Notifications', 'Off') || !yes('Auto Notify Absences', 'On')) return false;
  return !String(s['Auto Notify Off'] || '').split(';').some((k) => k.trim().toLowerCase() === ('abs:' + campus).toLowerCase());
}
/** The days each of these students was marked Absent, with what was missed. students: [{ id, name, campus }].
 *  -> { [id]: [{ day, items: ['2nd Period', 'Academic Coursework: Daily Attendance'] }] }, newest day first. */
export async function absencesOf(c, students) {
  const out = {}, list = (students || []).filter((s) => s && absOn(c, s.campus)); if (!list.length) return out;
  const tzs = await campusTz(c), upto = {}, from = {};
  list.forEach((s) => { const tz = tzs[s.campus] || 'America/Chicago', today = dayIn(tz, c.now); upto[s.id] = timeIn(tz, c.now) >= NOTICE_AT ? today : addDays(today, -1); from[s.id] = addDays(today, -NOTICE_DAYS); });
  const ids = JSON.stringify(list.map((s) => s.id)), lo = Object.keys(from).map((k) => from[k]).sort()[0];
  const [pg, cl] = await c.db.batch([
    c.db.st(`SELECT m.student_id AS sid, d.day, d.prog, d.kind, d.session, d.campus FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE m.student_id IN (SELECT value FROM json_each(?1)) AND m.status IN ('A', 'Absent') AND d.day >= ?2`, [ids, lo]),
    c.db.st(`SELECT m.student_id AS sid, m.day, m.class_id FROM att_marks m WHERE m.student_id IN (SELECT value FROM json_each(?1)) AND m.status IN ('A', 'Absent') AND m.day >= ?2`, [ids, lo])
  ]);
  const names = {}, label = (p, campus, kind, session) => {
    const k = p + '|' + campus; if (!names[k]) { names[k] = {}; const P = prog(p, c, campus); slotsOf(P, c.set).forEach((s) => { names[k][s.kind + '|' + s.session] = s.label; }); names[k][''] = P.tab; }
    const tab = names[k][''], what = names[k][kind + '|' + session]; return what && what !== tab ? tab + ': ' + what : tab;
  };
  const cls = {}; ((cl.results || []).length ? await classRows(c) : []).forEach((r) => { cls[r.id] = r; });
  const add = (sid, day, item, order) => {
    if (day > upto[sid] || day < from[sid]) return;
    const days = out[sid] = out[sid] || {}, d = days[day] = days[day] || [];
    if (!d.some((x) => x[1] === item)) d.push([order, item]);
  };
  (cl.results || []).forEach((m) => { const r = cls[m.class_id]; add(m.sid, m.day, r ? 'Islamic Studies: ' + r.period : 'Islamic Studies: a class period', '0' + (r ? r.period : '')); });
  (pg.results || []).forEach((m) => { if (!PROGS[m.prog] && m.prog !== 'xa') return; add(m.sid, m.day, label(m.prog, m.campus, m.kind, m.session), '1' + m.prog + m.kind + m.session); });
  Object.keys(out).forEach((sid) => { const days = out[sid]; out[sid] = Object.keys(days).sort().reverse().map((day) => ({ day: day, items: days[day].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]) })); });
  return out;
}
/** The notice for one day, in calm words. */
export function absNotice(s, a) {
  return { key: 'abs|' + s.id + '|' + a.day, title: s.name + ' was marked absent, ' + niceDay(a.day), body: 'Marked absent for: ' + a.items.join('; ') + '. If this is a mistake, please tell the campus office.', when: a.day, items: a.items, day: a.day };
}
