/* CAMPUS STATUS: for every campus, what was due today and whether it is in. Nothing is stored: each look works it out
 * from the attendance, the conduct scores and the class periods themselves.
 *
 * WHAT IS WATCHED (a "monitor"), for each campus that has it:
 *   Academic Coursework Attendance     its expected days (Monday to Thursday), by the Status Deadline
 *   each Personal Development kind     its own expected days, by the Status Deadline (a kind with two parts is in when both are)
 *   Behavior & Conduct                 on the 3rd and the 17th, by the Conduct Deadline: is the half that just started scored?
 *   Class Period Attendance            every class period that is switched on, on class days, by the Period Alert Time
 *
 * STATUS   OK it is in | PENDING due today, the deadline has not passed | MISSING the deadline has passed | OFF nothing is due
 *
 * THE PAGE ALSO SHOWS (getDashboard, statusItems with { history: true }):
 *   each line's last seven days     ok, late, missed, nothing due; days before the campus first took any attendance are not missed
 *   late                            handed in after the campus's own due time (records brought in from the old sheets never are)
 *   each campus's rates             this week and this month: of what was due (today once its deadline passed), how much came in
 *   who answers for it              the campus's Principal(s); Remind sends them a request (once a day per line per sender)
 *   today's absences                every student marked Absent today, and in what (staff who see the campus only)
 *   a day off                       said once on the card; nothing on it is due
 *
 * AUTOMATIC NOTICES (the Action Center shows them; nothing is emailed). Both kinds are off until the Developer turns them on:
 *   Campus Status     a monitor that is MISSING goes to the Principal of that campus. Missed days stay on that notice for
 *                     BACK_DAYS days, one notice per monitor naming its days; a day leaves it when it is entered or made a
 *                     day off. Older than that and still not entered, the day is written once to missed_log.
 *   Islamic Studies   a class period with no attendance after the alert time goes to the Principal and to its teachers.
 * Settings keys: Auto Notifications (Off | On), Auto Notify Campus Status, Auto Notify Islamic Studies, Auto Notify Off
 * (items switched off one by one:  mon:Campus|Monitor ; isl:Campus ).
 */
import { fail, clean, dayIn, timeIn, addDays, nowIso } from '../core/util.mjs';
import { portalTz } from '../core/school.mjs';
import { register, saveSettings, jobs } from '../core/api.mjs';
import { whoIs, can, myCampuses, hasFeature, roleData, allUsers, isAlumniRole, isStudentRole } from '../core/roles.mjs';
import { sendRequest, askableRoles } from './action.mjs';
import { daysOff, offLine, userMap, saveUserSetting } from './settings.mjs';
import { PROGS, prog, slotsOf, dueOn, campusTz, progCampuses, dayRule } from './programs.mjs';
import { periodOf } from './conduct.mjs';
import { classRows, myTeachingKeys } from './classes.mjs';
import { classDays, alertTime } from './attendance.mjs';
import { badgeCounters } from './session.mjs';
import { viewedId } from './planner.mjs';
import { absencesOf, absNotice } from './absences.mjs';
import { selfStudent } from './programs.mjs';

export const BACK_DAYS = 30, LOG_DAYS = 4;
const hhmm = (v, dflt) => { const m = /^\s*(\d{1,2}):(\d{2})\s*(am|pm)?\s*$/i.exec(String(v || '')); if (!m) return dflt; let h = +m[1]; if (m[3]) { h = h % 12 + (/pm/i.test(m[3]) ? 12 : 0); } return h > 23 || +m[2] > 59 ? dflt : String(h).padStart(2, '0') + ':' + m[2]; };
const clock = (t) => { const m = /^(\d{2}):(\d{2})$/.exec(t); if (!m) return t; const h = +m[1]; return ((h + 11) % 12 + 1) + ':' + m[2] + (h < 12 ? ' AM' : ' PM'); };
export const statusDeadline = (c) => hhmm((c.set || {})['Status Deadline'], '22:00');
export const conductDeadline = (c) => hhmm((c.set || {})['Conduct Deadline'], '21:00');
/** A campus's own due time for one kind of attendance (Settings 'Due Times': { 'Campus|key': 'HH:MM' }), on its own clock;
 *  without one, the standard time. Keys: 'ac:<kind>', 'pd:<kind>', 'bc', 'isl'. */
function dueTimes(c) { try { const d = JSON.parse((c.set || {})['Due Times'] || '{}'); return d && typeof d === 'object' ? d : {}; } catch (e) { return {}; } }
export function dueAt(c, campus, key, std) {
  const d = dueTimes(c), ok = (v) => /^\d{2}:\d{2}$/.test(v || '');
  return ok(d[campus + '|' + key]) ? d[campus + '|' + key] : ok(d['*|' + key]) ? d['*|' + key] : std;   // the campus's own time, else the time for every campus, else the standard
}
const CONDUCT_DAYS = [3, 17], weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
const AC_NAME = 'Academic Coursework Attendance', BC_NAME = 'Behavior & Conduct', ISL_NAME = 'Class Period Attendance';
/** The monitors of the two attendance programmes: one per kind. -> [{ prog, kind, name, slots }] */
function monitorsOf(c) {
  const out = [];
  ['ac', 'pd'].forEach((p) => { const P = prog(p, c), slots = slotsOf(P, c.set); P.types.forEach((t) => out.push({ prog: p, kind: t.key, name: p === 'ac' ? AC_NAME : t.label, jamiaOnly: P.jamiaOnly, off: P.off, slots: slots.filter((s) => s.kind === t.key) })); });
  // Other Attendance: every kind the Developer set up and switched on, at the campuses it is for
  const X = prog('xa', c), xs = slotsOf(X, c.set);
  X.types.forEach((t) => out.push({ prog: 'xa', kind: t.key, name: t.label, jamiaOnly: String(t.who).toLowerCase() === 'jamia', hifzOnly: String(t.who).toLowerCase() === 'hifz', campuses: (t.campuses || []).map((x) => String(x).toLowerCase()), off: X.off, slots: xs.filter((s) => s.kind === t.key) }));
  return out;
}
/** Which of a monitor's sittings are due on a day at a campus (none on a day off). */
const dueSlots = (m, hol, campus, day) => (offLine(hol, day, campus, m.off) ? [] : m.slots.filter((s) => dueOn(s, day)));

/* ------------------------------------------------------------------ what was due on a day, and whether it came in on time */
const mins = (t) => +String(t).slice(0, 2) * 60 + +String(t).slice(3, 5);
/** Minutes after the deadline that a sitting was handed in, on the campus's own clock (0: on time, or not known). Records
 *  brought in from the old sheets carry no real time, so they are never called late. */
function lateBy(tz, rec, day, deadline, x) {
  if (!rec || /^Brought in/i.test(String(rec.taken_by || ''))) return 0;
  const raw = String(rec.taken_at || rec.at || ''), cache = x ? (x.offs = x.offs || {}) : {};
  /* a time zone's offset from UTC on a day, worked out once (formatting a time zone is the slow part) */
  const offOf = (z) => { const k = z + '|' + day; if (cache[k] === undefined) { const noon = Date.parse(day + 'T12:00:00Z'); cache[k] = Math.round((Date.parse(dayIn(z, noon) + 'T' + timeIn(z, noon) + ':00Z') - noon) / 60000); } return cache[k]; };
  let ms;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)) ms = Date.parse(raw.replace(' ', 'T') + (raw.length <= 16 ? ':00' : '') + 'Z') - offOf(x && x.ptz ? x.ptz : 'America/Chicago') * 60000;   // the portal writes its own clock
  else ms = Date.parse(raw);                                                                                         // a UTC time, brought in from elsewhere
  if (isNaN(ms)) return 0;
  const loc = new Date(ms + offOf(tz) * 60000).toISOString();                                                       // onto the campus's clock
  const d = loc.slice(0, 10); if (d < day) return 0;
  const gap = Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(day + 'T12:00:00Z')) / 86400000) * 1440 + mins(loc.slice(11, 16)) - mins(deadline);
  return gap > 0 ? gap : 0;
}
export const lateSay = (m) => (m >= 1440 ? Math.floor(m / 1440) + (m >= 2880 ? ' days' : ' day') : m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '') : m + 'm') + ' late';
const periodsBetween = (lo, hi) => { const out = []; for (let d = lo; d <= hi; d = addDays(d, 1)) { const p = periodOf(d); if (out.indexOf(p) < 0) out.push(p); } return out; };

/** Everything the status lines are worked out from, for the campuses over the days lo..hi. */
async function statusCtx(c, camps, lo, hi) {
  const tzs = await campusTz(c), hol = await daysOff(c), jam = await progCampuses(c, true), mons = monitorsOf(c), classes = await classRows(c);
  const [pg, cd, att] = await c.db.batch([
    c.db.st('SELECT prog, campus, kind, session, day, present, tardy, total, taken_at, taken_by FROM pg_days WHERE day >= ?1 AND day <= ?2 AND campus IN (SELECT value FROM json_each(?3))', [lo, hi, JSON.stringify(camps)]),
    c.db.st('SELECT campus, period, COUNT(*) AS n, MIN(at) AS at FROM conduct WHERE period IN (SELECT value FROM json_each(?1)) GROUP BY campus, period', [JSON.stringify(periodsBetween(lo, hi))]),
    c.db.st('SELECT class_id, day, taken_at, taken_by FROM att_days WHERE day >= ?1 AND day <= ?2', [lo, hi])
  ]);
  const got = {}; (pg.results || []).forEach((d) => { got[[d.prog, d.campus, d.kind, d.session, d.day].join('|')] = d; });
  const scored = {}; (cd.results || []).forEach((r) => { scored[r.campus + '|' + r.period] = r; });
  const taken = {}; (att.results || []).forEach((r) => { taken[r.class_id + '|' + r.day] = r; });
  const hifz = {}; (await c.db.all(`SELECT campus FROM rosters WHERE program = 'Hifz' AND active = 1`)).forEach((r) => { hifz[r.campus] = true; });
  /* the first day each campus took any attendance: days before it are not counted as missed */
  const start = {}; (await c.db.all(`SELECT campus, MIN(day) AS d FROM (SELECT campus, MIN(day) AS day FROM pg_days GROUP BY campus UNION ALL SELECT k.campus, MIN(a.day) FROM att_days a JOIN classes k ON k.id = a.class_id GROUP BY k.campus) GROUP BY campus`)).forEach((r) => { start[String(r.campus).toLowerCase()] = r.d; });
  return { ptz: portalTz(c), start: start, tzs: tzs, hol: hol, jam: jam, mons: mons, classes: classes, got: got, scored: scored, taken: taken, hifz: hifz, dl: statusDeadline(c), cdl: conductDeadline(c) };
}
/** The lines a campus has: each attendance monitor that applies there, then (Jamia campuses) conduct and the class periods. */
function linesOf(c, x, campus) {
  const out = [];
  x.mons.forEach((m) => {
    if (m.jamiaOnly && x.jam.indexOf(campus) < 0) return;
    if (m.campuses && m.campuses.length && m.campuses.indexOf(campus.toLowerCase()) < 0) return;
    if (m.hifzOnly && !x.hifz[campus]) return;
    out.push({ type: 'mon', m: m, name: m.name, prog: m.prog, kind: m.kind, deadline: dueAt(c, campus, m.prog + ':' + m.kind, x.dl) });
  });
  if (x.jam.indexOf(campus) > -1) {
    out.push({ type: 'bc', name: BC_NAME, prog: 'bc', kind: '', deadline: dueAt(c, campus, 'bc', x.cdl) });
    const mine = x.classes.filter((r) => r.campus === campus && r.active);
    if (mine.length) out.push({ type: 'isl', name: ISL_NAME, prog: 'isl', kind: '', deadline: alertTime(c, campus), mine: mine });
  }
  return out;
}
/** One line on one day: { due, done, late (minutes, the latest sitting), off (the day off), n (for the words), sub } */
function lineDay(c, x, campus, L, day) {
  const memo = L.memo = L.memo || {}; if (memo[day]) return memo[day];
  return (memo[day] = lineDay0(c, x, campus, L, day));
}
function lineDay0(c, x, campus, L, day) {
  const tz = x.tzs[campus] || 'America/Chicago';
  if (L.type === 'mon') {
    const m = L.m, off = offLine(x.hol, day, campus, m.off), due = off ? [] : m.slots.filter((s) => dueOn(s, day));
    const recs = m.slots.map((s) => x.got[[m.prog, campus, s.kind, s.session, day].join('|')]).filter(Boolean);
    const inDue = due.map((s) => x.got[[m.prog, campus, s.kind, s.session, day].join('|')]);
    const late = Math.max.apply(null, [0].concat(inDue.filter(Boolean).map((r) => lateBy(tz, r, day, L.deadline, x))));
    return { due: due.length, done: inDue.filter(Boolean).length, any: recs.length, late: late, off: off, first: inDue[0] || recs[0], duty: due[0] && due[0].duty };
  }
  if (L.type === 'bc') {
    const dom = +day.slice(8, 10), period = periodOf(day), r = x.scored[campus + '|' + period], off = offLine(x.hol, period.slice(0, 7) + (period.slice(7) === 'a' ? '-01' : '-15'), campus, 'bc');
    const dueToday = CONDUCT_DAYS.indexOf(dom) > -1 && !off;
    return { due: dueToday ? 1 : 0, done: dueToday && r ? 1 : 0, any: r ? 1 : 0, n: r ? r.n : 0, late: dueToday && r ? lateBy(tz, { at: r.at }, day, L.deadline, x) : 0, off: off, conductDue: CONDUCT_DAYS.indexOf(dom) > -1 };
  }
  const off = offLine(x.hol, day, campus, 'isl'), noClass = classDays(c).indexOf(weekday(day)) < 0, due = !off && !noClass;
  const recs = L.mine.map((r) => x.taken[r.id + '|' + day]).filter(Boolean);
  return { due: due ? L.mine.length : 0, done: due ? recs.length : 0, any: recs.length, late: due ? Math.max.apply(null, [0].concat(recs.map((r) => lateBy(tz, r, day, L.deadline, x)))) : 0, off: off, noClass: noClass, of: L.mine.length };
}
/** What one day looks like in the seven-day strip: ok, late, miss, off (nothing due), or wait (today, before the deadline). */
function dayMark(D, today, t, deadline) {
  if (!D.due) return 'off';
  if (D.done >= D.due) return D.late ? 'late' : 'ok';
  return today && t < deadline ? 'wait' : 'miss';
}

/** Every monitor of every campus the person may see, for today (each campus's own today).
 *  opt.history: each line also gets its last seven days (week) and each campus a summary (statusCampuses). */
export async function statusItems(c, campuses, opt) {
  opt = opt || {};
  const all = await progCampuses(c, false), camps = all.filter((k) => !campuses || !campuses.length || campuses.indexOf(k) > -1); if (!camps.length) return [];
  const tzs = await campusTz(c), here = {}, now = {}; camps.forEach((k) => { const tz = tzs[k] || 'America/Chicago'; here[k] = dayIn(tz, c.now); now[k] = timeIn(tz, c.now); });
  const days = camps.map((k) => here[k]).sort(), hi = days[days.length - 1];
  const lo = opt.history ? (addDays(days[0], -6) < days[0].slice(0, 7) + '-01' ? addDays(days[0], -6) : days[0].slice(0, 7) + '-01') : days[0];
  const x = await statusCtx(c, camps, lo, hi), items = [], sums = {};
  camps.forEach((campus) => {
    const day = here[campus], t = now[campus], lines = linesOf(c, x, campus);
    lines.forEach((L) => {
      const D = lineDay(c, x, campus, L, day); let status, detail;
      if (L.type === 'mon') {
        if (!D.due) { status = D.any ? 'OK' : 'OFF'; detail = D.any ? 'Taken today (not expected)' : D.off ? 'Day off: ' + D.off.note : 'Not due today'; }
        else if (D.done >= D.due) { status = 'OK'; const r = D.first; detail = D.due > 1 ? 'Both taken' : D.duty ? r.total + ' on duty' : (r.present + r.tardy) + ' of ' + r.total + ' here'; }
        else { status = t >= L.deadline ? 'MISSING' : 'PENDING'; detail = (D.due > 1 ? D.done + ' of ' + D.due + ' taken. ' : '') + (t >= L.deadline ? 'Past the deadline' : 'Not in yet'); }
      } else if (L.type === 'bc') {
        status = D.any ? 'OK' : D.due ? (t >= L.deadline ? 'MISSING' : 'PENDING') : 'OFF';
        detail = D.any ? D.n + ' students scored for this half' : D.due ? (t >= L.deadline ? 'Past the deadline' : 'Not in yet') : D.off ? 'Day off: ' + D.off.note : 'Due on the 3rd and the 17th';
      } else {
        status = !D.due ? (D.any ? 'OK' : 'OFF') : D.done === D.due ? 'OK' : t >= L.deadline ? 'MISSING' : 'PENDING';
        detail = !D.due ? (D.off ? 'Day off: ' + D.off.note : 'No classes today') : D.done + ' of ' + D.due + ' periods taken';
      }
      const it = { campus: campus, monitor: L.name, prog: L.prog, kind: L.kind, status: status, detail: detail, deadline: D.due ? clock(L.deadline) : '', day: day };
      if (status === 'OK' && D.due && D.late) { it.late = D.late; it.detail = detail + '. ' + lateSay(D.late); }
      if (opt.history) {
        const began = x.start[campus.toLowerCase()] || '9999-12-31';      // before a campus's first attendance nothing counts as missed
        it.week = []; for (let i = 6; i >= 0; i--) { const d = addDays(day, -i), Dd = i ? lineDay(c, x, campus, L, d) : D; it.week.push({ day: d, s: d < began && !Dd.any ? 'off' : dayMark(Dd, !i, t, L.deadline), late: Dd.late && Dd.done >= Dd.due ? lateSay(Dd.late) : '', off: Dd.off ? Dd.off.note : '' }); }
        const S = sums[campus] = sums[campus] || { due: 0, done: 0, late: 0, wdue: 0, wdone: 0 };
        for (let d = day.slice(0, 7) + '-01' < began ? began : day.slice(0, 7) + '-01'; d <= day; d = addDays(d, 1)) {
          const Dd = d === day ? D : lineDay(c, x, campus, L, d); if (!Dd.due || (d === day && Dd.done < Dd.due && t < L.deadline)) continue;   // today counts once its deadline has passed, or once it is in
          S.due += 1; if (Dd.done >= Dd.due) { S.done += 1; if (Dd.late) S.late += 1; }
          if (d > addDays(day, -7)) { S.wdue += 1; if (Dd.done >= Dd.due) S.wdone += 1; }
        }
      }
      items.push(it);
    });
    if (opt.history) {
      const off = offLine(x.hol, day, campus, ''), S = sums[campus] = sums[campus] || { due: 0, done: 0, late: 0, wdue: 0, wdone: 0 };
      S.campus = campus; S.day = day; S.dayOff = off ? off.note || 'Day off' : '';
    }
  });
  if (opt.history) items.campuses = sums;
  return items;
}
/** Who answers for a campus's attendance: its Principal(s). -> { 'Campus': { role, names: [] } } */
async function responsible(c, camps) {
  const rd = await roleData(c), users = await allUsers(c), out = {};
  camps.forEach((campus) => {
    const roles = rd.roles.filter((r) => r.active !== false && r.level === 4 && String(r.campus || '').toLowerCase() === campus.toLowerCase() && !isAlumniRole(r) && !isStudentRole(r));
    const role = roles[0]; if (!role) return;
    out[campus] = { role: role.role, names: users.filter((u) => u.active && u.roles.some((n) => n.toLowerCase() === role.role.toLowerCase())).map((u) => u.name || u.email) };
  });
  return out;
}
/** Today's absences at each campus: everyone marked Absent today, and in what. Staff who see the campus only. */
async function absentToday(c, camps, here) {
  const days = camps.map((k) => here[k]).sort(); if (!days.length) return {};
  const [pg, cl] = await c.db.batch([
    c.db.st(`SELECT d.campus, d.day, d.prog, d.kind, d.session, s.id AS sid, s.name FROM pg_marks m JOIN pg_days d ON d.id = m.day_id JOIN students s ON s.id = m.student_id
      WHERE m.status IN ('A', 'Absent') AND d.day >= ?1 AND d.day <= ?2 AND d.campus IN (SELECT value FROM json_each(?3))`, [days[0], days[days.length - 1], JSON.stringify(camps)]),
    c.db.st(`SELECT k.campus, m.day, k.year, k.period, s.id AS sid, s.name FROM att_marks m JOIN classes k ON k.id = m.class_id JOIN students s ON s.id = m.student_id
      WHERE m.status IN ('A', 'Absent') AND m.day >= ?1 AND m.day <= ?2 AND k.campus IN (SELECT value FROM json_each(?3))`, [days[0], days[days.length - 1], JSON.stringify(camps)])
  ]);
  const out = {}, names = {};
  const label = (p, campus, kind, session) => { const k = p + '|' + campus; if (!names[k]) { names[k] = {}; const P = prog(p, c, campus); slotsOf(P, c.set).forEach((s) => { names[k][s.kind + '|' + s.session] = s.label; }); names[k][''] = P.tab; } const tab = names[k][''], what = names[k][kind + '|' + session]; return what && what !== tab ? what : tab; };
  const add = (campus, day, sid, name, what) => { if (here[campus] !== day) return; const C = out[campus] = out[campus] || {}; const s = C[sid] = C[sid] || { name: name, what: [] }; if (s.what.indexOf(what) < 0) s.what.push(what); };
  (pg.results || []).forEach((r) => add(r.campus, r.day, r.sid, r.name, label(r.prog, r.campus, r.kind, r.session)));
  (cl.results || []).forEach((r) => add(r.campus, r.day, r.sid, r.name, r.year + ' ' + r.period));
  const res = {}; Object.keys(out).forEach((k) => { res[k] = Object.keys(out[k]).map((id) => out[k][id]).sort((a, b) => a.name.localeCompare(b.name)); });
  return res;
}
async function getDashboard(c) {
  const me = await whoIs(c), mine = myCampuses(me), items = await statusItems(c, mine, { history: true }), id = await viewedId(c, me);
  const order = id ? String((await userMap(c, id))['Campus Order'] || '').split('|').filter(Boolean) : [];
  const sums = items.campuses || {}, camps = Object.keys(sums), here = {}; camps.forEach((k) => { here[k] = sums[k].day; });
  const [who, abs] = await Promise.all([responsible(c, camps), absentToday(c, camps, here)]);
  let ask = []; try { ask = me.known ? await askableRoles(c, me) : []; } catch (e) { ask = []; }
  const campuses = camps.map((k) => { const S = sums[k], W = who[k]; return { campus: k, dayOff: S.dayOff, month: S.due ? Math.round(S.done / S.due * 100) : null, week: S.wdue ? Math.round(S.wdone / S.wdue * 100) : null, monthDue: S.due, monthDone: S.done, monthLate: S.late,
    principal: W ? W.names : [], role: W ? W.role : '', canRemind: !!W && W.names.length > 0 && ask.some((r) => r.toLowerCase() === W.role.toLowerCase()), absent: abs[k] || [] }; });
  return { items: items.slice(), campuses: campuses, order: order, at: c.now, title: String(c.set['Dashboard Title'] || ''), refresh: 60, tools: hasFeature(me, 'status.tools'), deadline: clock(statusDeadline(c)) };
}
/** Remind: a request to the campus's Principal(s) to enter a line that is missing or not in yet. Sent once a day per line by the same person. */
async function remindCampus(c, campus, monitor) {
  const me = await whoIs(c); campus = clean(campus, 60); monitor = clean(monitor, 120);
  const items = await statusItems(c, myCampuses(me)), it = items.filter((i) => i.campus === campus && i.monitor === monitor)[0];
  if (!it) fail('That line is not on your Campus Status.');
  if (it.status !== 'MISSING' && it.status !== 'PENDING') fail(monitor + ' at ' + campus + ' is already in for today.');
  const W = (await responsible(c, [campus]))[campus]; if (!W || !W.names.length) fail(campus + ' has no Principal on the role list yet.');
  const title = 'Please enter today\'s ' + monitor + ', ' + campus, myId = await viewedId(c, me);
  const had = myId ? await c.db.one(`SELECT id FROM requests WHERE from_id = ?1 AND to_role = ?2 AND title = ?3 AND substr(created, 1, 10) = ?4 AND status IN ('Open', 'Acknowledged')`, myId, W.role, title, it.day) : null;
  if (had) return { id: had.id, again: true, to: W.names };
  const r = await sendRequest(c, { title: title, toRole: W.role, due: it.day, priority: 'High',
    body: monitor + ' at ' + campus + (it.deadline ? ' is due by ' + it.deadline + ' today' : ' is due today') + ' and has not been entered yet (' + it.detail + '). Sent from Campus Status.' });
  return { id: r.id, to: W.names };
}
/** The order a person keeps their campus cards in is their own. */
async function saveOrder(c, list) { await saveUserSetting(c, { 'Campus Order': (Array.isArray(list) ? list : []).map((x) => clean(x, 60)).filter(Boolean).slice(0, 40).join('|') }); return true; }

/* ------------------------------------------------------------------ the days before today: due, and still not entered */
/** For the given campuses: { 'Campus|Monitor': [days, newest first] } over the days from..to (both before today). */
export async function missedDays(c, campuses, from, to) {
  const hol = await daysOff(c), jam = await progCampuses(c, true), all = await progCampuses(c, false), mons = monitorsOf(c), out = {};
  const camps = all.filter((k) => !campuses || !campuses.length || campuses.indexOf(k) > -1); if (!camps.length || from > to) return out;
  const [pg, cd] = await c.db.batch([
    c.db.st('SELECT prog, campus, kind, session, day FROM pg_days WHERE day >= ?1 AND day <= ?2 AND campus IN (SELECT value FROM json_each(?3))', [from, to, JSON.stringify(camps)]),
    c.db.st('SELECT DISTINCT campus, period FROM conduct WHERE period >= ?1 AND period <= ?2', [from.slice(0, 7) + 'a', to.slice(0, 7) + 'b'])
  ]);
  const got = {}; (pg.results || []).forEach((d) => { got[[d.prog, d.campus, d.kind, d.session, d.day].join('|')] = 1; });
  const scored = {}; (cd.results || []).forEach((r) => { scored[r.campus + '|' + r.period] = 1; });
  const add = (campus, name, day) => { (out[campus + '|' + name] = out[campus + '|' + name] || []).push(day); };
  for (let day = to; day >= from; day = addDays(day, -1)) {
    camps.forEach((campus) => {
      mons.forEach((m) => { if (m.jamiaOnly && jam.indexOf(campus) < 0) return; if (dueSlots(m, hol, campus, day).some((s) => !got[[m.prog, campus, s.kind, s.session, day].join('|')])) add(campus, m.name, day); });
      if (jam.indexOf(campus) > -1 && CONDUCT_DAYS.indexOf(+day.slice(8, 10)) > -1) { const p = periodOf(day); if (!scored[campus + '|' + p] && !offLine(hol, p.slice(0, 7) + (p.slice(7) === 'a' ? '-01' : '-15'), campus, 'bc')) add(campus, BC_NAME, day); }
    });
  }
  return out;
}
/** Hourly: a day that is more than BACK_DAYS old and was never entered is written, once, to missed_log. Starts from the day the first student was added, so an empty portal logs nothing. */
jobs.hourly.push(async (c) => {
  const first = await c.db.one('SELECT MIN(created_at) AS at FROM students'); if (!first || !first.at) return;
  const tzs = await campusTz(c), rows = [];
  for (const campus of await progCampuses(c, false)) {
    const here = dayIn(tzs[campus] || 'America/Chicago', c.now), from = addDays(here, -(BACK_DAYS + LOG_DAYS)), to = addDays(here, -(BACK_DAYS + 1)), start = String(first.at).slice(0, 10);
    const miss = await missedDays(c, [campus], from < start ? start : from, to);
    Object.keys(miss).forEach((k) => { const name = k.slice(campus.length + 1); miss[k].forEach((day) => rows.push({ c: campus, m: name, d: day })); });
  }
  if (rows.length) await c.db.run(`INSERT OR IGNORE INTO missed_log (logged_at, campus, monitor, day) SELECT ?2, value->>'c', value->>'m', value->>'d' FROM json_each(?1)`, JSON.stringify(rows), nowIso(c.now));
});

/* ------------------------------------------------------------------ the automatic notices */
export function notifyCfg(c) {
  const s = c.set || {}, on = (k, d) => /^(on|yes|true)$/i.test(String(s[k] === undefined || s[k] === '' ? d : s[k]).trim());
  return { on: on('Auto Notifications', 'Off'), campus: on('Auto Notify Campus Status', 'On'), islamic: on('Auto Notify Islamic Studies', 'On'), off: String(s['Auto Notify Off'] || '').split(';').map((x) => x.trim()).filter(Boolean) };
}
const niceDay = (day) => { const d = new Date(day + 'T12:00:00Z'); return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getUTCMonth()]; };
function backSay(days) {
  if (!days.length) return '';
  if (days.length === 1) return 'Missed on ' + niceDay(days[0]) + ' and still not entered.';
  const sh = (day) => { const d = new Date(day + 'T12:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; };
  const asc = days.slice().reverse();
  return 'Not entered for ' + days.length + ' days: ' + (asc.length <= 6 ? asc.map(sh).join(', ') : sh(asc[0]) + ' to ' + sh(asc[asc.length - 1])) + '.';
}
/** The automatic notices for one person (not yet filtered by what they dismissed). */
export async function noticesFor(c, me) {
  const cfg = notifyCfg(c), out = [];
  if (!cfg.on || !me || !me.known) return out;
  const camps = myCampuses(me), isPrincipal = me.level === 4 && camps.length > 0, isTeacher = me.level === 5, offSet = {}; cfg.off.forEach((k) => { offSet[k.toLowerCase()] = 1; });
  const tzs = await campusTz(c);
  if (cfg.campus && isPrincipal && can(me, 'Campus Status') !== 'none') {
    const items = await statusItems(c, camps), slots = {}, order = [];
    const slot = (campus, mon) => { const k = campus + '|' + mon; if (!slots[k]) { slots[k] = { campus: campus, mon: mon, now: '', days: [] }; order.push(k); } return slots[k]; };
    items.forEach((m) => { if (m.status !== 'MISSING' || m.prog === 'isl' || offSet[('mon:' + m.campus + '|' + m.monitor).toLowerCase()]) return; slot(m.campus, m.monitor).now = m.detail || 'Past the deadline'; });
    const first = await c.db.one('SELECT MIN(created_at) AS at FROM students'), start = first && first.at ? String(first.at).slice(0, 10) : '9999-12-31';
    for (const campus of camps) {
      const here = dayIn(tzs[campus] || 'America/Chicago', c.now), from = addDays(here, -BACK_DAYS), back = await missedDays(c, [campus], from < start ? start : from, addDays(here, -1));
      Object.keys(back).forEach((k) => { const mon = k.slice(campus.length + 1); if (!offSet[('mon:' + campus + '|' + mon).toLowerCase()]) slot(campus, mon).days = back[k]; });
    }
    order.forEach((k) => {
      const s = slots[k]; if (!s.now && !s.days.length) return;
      const today = dayIn(tzs[s.campus] || 'America/Chicago', c.now), last = s.now ? today : s.days[0], say = backSay(s.days);   // the key carries the latest missed day: dismissed, it stays away until a newer day is missed
      out.push({ key: 'mon|' + s.campus + '|' + s.mon + '|' + last, kind: 'status', title: s.mon + ' missing, ' + s.campus, body: s.now ? (say ? s.now + ' today. ' + say : s.now + ' today.') : say, when: last, priority: 'High', source: 'Campus Status', overdue: true,
        campus: s.campus, days: s.days.length + (s.now ? 1 : 0) });
    });
  }
  if (cfg.islamic && (isPrincipal || isTeacher) && can(me, 'Islamic Studies') !== 'none') {
    const hol = await daysOff(c), at = alertTime(c), keys = isTeacher ? ((await myTeachingKeys(c)) || []) : null, rows = (await classRows(c)).filter((r) => r.active && (!camps.length || camps.indexOf(r.campus) > -1) && (!keys || keys.indexOf(r.key) > -1));
    if (rows.length) {
      const here = {}; rows.forEach((r) => { if (!here[r.campus]) here[r.campus] = dayIn(tzs[r.campus] || 'America/Chicago', c.now); });
      const days = Object.keys(here).map((k) => here[k]).sort(), taken = {};
      (await c.db.all('SELECT class_id, day FROM att_days WHERE day >= ?1 AND day <= ?2', days[0], days[days.length - 1])).forEach((r) => { taken[r.class_id + '|' + r.day] = 1; });
      rows.forEach((r) => {
        const day = here[r.campus]; if (offSet[('isl:' + r.campus).toLowerCase()] || taken[r.id + '|' + day]) return;
        if (offLine(hol, day, r.campus, 'isl') || classDays(c).indexOf(weekday(day)) < 0 || timeIn(tzs[r.campus] || 'America/Chicago', c.now) < alertTime(c, r.campus)) return;
        out.push({ key: 'isl|' + r.key + '|' + day, kind: 'status', title: r.year + ' ' + r.period + ' attendance missing, ' + r.campus, body: 'No class period attendance has been taken yet.', when: day, priority: 'High', source: 'Islamic Studies', overdue: true, campus: r.campus });
      });
    }
  }
  if (me.rowScope === 'own' && !(me.isOwner && !me.previewing)) {         // a student: the days he was marked absent (absences.mjs)
    const s = await selfStudent(c, me);
    if (s) ((await absencesOf(c, [s]))[s.id] || []).forEach((a) => { const n = absNotice({ id: s.id, name: 'You', campus: s.campus }, a);
      out.push({ key: n.key, kind: 'status', title: 'You were marked absent, ' + n.title.replace(/^You was marked absent, /, ''), body: n.body, when: a.day, priority: 'Normal', source: 'Attendance', overdue: false, campus: s.campus }); });
  }
  return out;
}
/** The Developer's card: the switches, and every monitor and campus that can be switched off on its own. */
async function getAutoNotify(c) {
  const cfg = notifyCfg(c), jam = await progCampuses(c, true), all = await progCampuses(c, false), monitors = [];
  all.forEach((campus) => { monitorsOf(c).forEach((m) => { if (!m.jamiaOnly || jam.indexOf(campus) > -1) monitors.push({ id: 'mon:' + campus + '|' + m.name, campus: campus, name: m.name, active: true }); });
    if (jam.indexOf(campus) > -1) monitors.push({ id: 'mon:' + campus + '|' + BC_NAME, campus: campus, name: BC_NAME, active: true }); });
  const pc = []; (await classRows(c)).forEach((r) => { if (pc.indexOf(r.campus) < 0) pc.push(r.campus); });
  const s = c.set || {}, absences = /^(on|yes|true)$/i.test(String(s['Auto Notify Absences'] === undefined || s['Auto Notify Absences'] === '' ? 'On' : s['Auto Notify Absences']).trim());
  return { on: cfg.on, campus: cfg.campus, islamic: cfg.islamic, absences: absences, off: cfg.off, monitors: monitors, periodCampuses: pc.map((k) => ({ id: 'isl:' + k, campus: k })), absCampuses: all.map((k) => ({ id: 'abs:' + k, campus: k })) };
}
/** Switches a campus's automatic notifications off: used when a campus or a roster is added, so a campus that has not begun
 *  taking attendance does not tell its Principal every day that attendance is missing. The Developer switches them on. */
export async function notifyOffFor(c, campus) {
  c.progCamps = null; c.classRows = null;
  const ids = (await getAutoNotify(c)).monitors.filter((m) => m.campus.toLowerCase() === String(campus).toLowerCase()).map((m) => m.id).concat(['isl:' + campus, 'abs:' + campus]);
  const cur = notifyCfg(c).off, add = ids.filter((k) => cur.indexOf(k) < 0); if (!add.length) return 0;
  await saveSettings(c, { 'Auto Notify Off': cur.concat(add).map((k) => k.replace(/;/g, ',')).slice(0, 400).join(';') });
  return add.length;
}
async function saveAutoNotify(c, o) {
  const x = o || {}, yes = (v) => (v === true ? 'On' : 'Off');
  const off = (Array.isArray(x.off) ? x.off : []).map((k) => clean(k, 160).replace(/;/g, ',')).filter((k) => /^(mon|isl|abs):/.test(k)).slice(0, 400);
  await saveSettings(c, { 'Auto Notifications': yes(x.on), 'Auto Notify Campus Status': yes(x.campus), 'Auto Notify Islamic Studies': yes(x.islamic), 'Auto Notify Absences': x.absences === undefined ? (c.set || {})['Auto Notify Absences'] || 'On' : yes(x.absences), 'Auto Notify Off': off.join(';') });
  return getAutoNotify(c);
}
/* ------------------------------------------------------------------ the Developer's card: which days each kind is expected on, and the deadlines */
const DAY3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** { days: [1,2,3,4] } -> 'Mon-Thu';  [1,3] -> 'Mon, Wed';  { lastDay } -> 'LAST' */
function ruleText(rule) {
  if (!rule) return ''; if (rule.lastDay) return 'LAST';
  const d = (rule.days || []).slice().sort(), runs = [];
  d.forEach((x) => { const last = runs[runs.length - 1]; if (last && last[1] === x - 1) last[1] = x; else runs.push([x, x]); });
  return runs.map((r) => (r[1] - r[0] >= 2 ? DAY3[r[0]] + '-' + DAY3[r[1]] : r[0] === r[1] ? DAY3[r[0]] : DAY3[r[0]] + ', ' + DAY3[r[1]])).join(', ');
}
async function getSchedule(c) {
  const rows = [];
  ['ac', 'pd'].forEach((p) => { const P = prog(p, c), now = slotsOf(P, c.set), std = slotsOf(P, {}); now.forEach((s, i) => rows.push({ key: (s.kind || P.off) + (s.session ? '|' + s.session : ''), label: p === 'ac' ? AC_NAME : s.label, days: ruleText(s.rule), standard: ruleText(std[i].rule) })); });
  const sd = statusDeadline(c), cols = monitorsOf(c).map((m) => ({ key: m.prog + ':' + m.kind, label: m.name, std: clock(sd), jamiaOnly: !!m.jamiaOnly }))
    .concat([{ key: 'bc', label: BC_NAME, std: clock(conductDeadline(c)), jamiaOnly: true }, { key: 'isl', label: 'Class periods (Islamic Studies)', std: clock(alertTime(c)), jamiaOnly: true }]);
  const all = await progCampuses(c, false), jam = await progCampuses(c, true), tzs = await campusTz(c), d = dueTimes(c), due = {};
  Object.keys(d).forEach((k) => { if (/^\d{2}:\d{2}$/.test(d[k])) due[k] = clock(d[k]); });
  return { rows: rows, classDays: ruleText({ days: classDays(c) }), statusDeadline: clock(sd), conductDeadline: clock(conductDeadline(c)), periodAlert: clock(alertTime(c)),
    dueCols: cols, dueCampuses: all.map((k) => ({ campus: k, tz: tzs[k] || '', jamia: jam.indexOf(k) > -1 })), due: due };
}
/** o: { days: { key: 'Mon-Thu' | 'Fri' | 'LAST' }, classDays, statusDeadline, conductDeadline, periodAlert, due: { 'Campus|key': '9:00 PM' | '' } } */
async function saveSchedule(c, o) {
  o = o || {}; const cur = await getSchedule(c), over = {}, asked = o.days || {};
  cur.rows.forEach((r) => {
    const v = asked[r.key] === undefined ? r.days : String(asked[r.key] || '').trim();
    if (!dayRule(v)) fail('The days for ' + r.label + ' cannot be read. Write them like Mon-Thu, or Mon, Wed, or Fri, or LAST for the last day of the month.');
    if (ruleText(dayRule(v)) !== r.standard) over[r.key] = ruleText(dayRule(v));
  });
  const cd = dayRule(o.classDays === undefined ? cur.classDays : o.classDays); if (!cd || cd.lastDay || !cd.days.length) fail('The class days cannot be read. Write them like Mon-Fri.');
  const time = (v, was, what) => { if (v === undefined) return hhmm(was, ''); const t = hhmm(v, ''); if (!t) fail('The ' + what + ' cannot be read. Write a time like 10:00 PM or 22:00.'); return t; };
  await saveSettings(c, { 'Attendance Days': JSON.stringify(over), 'Class Days': ruleText(cd), 'Status Deadline': time(o.statusDeadline, cur.statusDeadline, 'attendance deadline'),
    'Conduct Deadline': time(o.conductDeadline, cur.conductDeadline, 'conduct deadline'), 'Period Alert Time': time(o.periodAlert, cur.periodAlert, 'class period time'),
    'Due Times': o.due === undefined ? ((c.set || {})['Due Times'] || '{}') : (() => {
      const out = {}, keys = cur.dueCols.map((x) => x.key), camps = cur.dueCampuses.map((x) => x.campus);
      Object.keys(o.due || {}).forEach((k) => {
        const i = k.indexOf('|'), campus = k.slice(0, i), key = k.slice(i + 1), v = String(o.due[k] || '').trim(); if (!v) return;
        if ((campus !== '*' && camps.indexOf(campus) < 0) || keys.indexOf(key) < 0) return;
        const t = hhmm(v, ''); if (!t) fail('The time for ' + cur.dueCols.filter((x) => x.key === key)[0].label + (campus === '*' ? ' at every campus' : ' at ' + campus) + ' cannot be read. Write a time like 9:30 PM.');
        out[campus + '|' + key] = t;
      });
      return JSON.stringify(out);
    })() });
  return getSchedule(c);
}
/** The Campus Status page's own circle: what is not in and not off, for the ranks that watch it. */
badgeCounters.push(async (c, me) => {
  if (can(me, 'Campus Status') === 'none' || me.level > 6) return {};
  const n = (await statusItems(c, myCampuses(me))).filter((m) => m.status === 'MISSING').length;
  return n ? { 'Campus Status': n } : {};
});

register({
  getDashboard: { rule: ['Campus Status', 'view'], run: getDashboard },
  saveOrder: { rule: ['Campus Status', 'view'], write: true, run: saveOrder },
  remindCampus: { rule: ['Campus Status', 'view'], write: true, run: remindCampus },
  getAutoNotify: { rule: 'dev', run: getAutoNotify },
  saveAutoNotify: { rule: 'dev', write: true, run: saveAutoNotify },
  getSchedule: { rule: 'dev', run: getSchedule },
  saveSchedule: { rule: 'dev', write: true, run: saveSchedule }
});
