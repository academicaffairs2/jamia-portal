/* ACADEMIC COURSEWORK and PERSONAL DEVELOPMENT ATTENDANCE, kept in the portal itself.
 *
 * Both are taken campus by campus, for the whole roster at once, and both work the same way:
 *
 *   - A SITTING is one thing attendance is taken for: Academic Coursework has one a day; Personal Development has several
 *     kinds (PD_TYPES), some of them twice a day or in two forms (their "sessions").
 *   - Each sitting is one line in pg_days (who took it, when, the counts) and one line per student in pg_marks:
 *     P present, T tardy (with the time he arrived), A absent or E excused (with the reason).
 *   - Most kinds list the whole roster and want a mark for everyone. A DUTY kind (the Dars/Tilawat schedule, the Qafila) is
 *     a rota of a few students: only those picked are saved.
 *   - Saving a sitting again replaces it. Every mark that changed is written to pg_changes with who changed it.
 *   - Each kind is EXPECTED on its own days (Monday to Thursday, Friday, the last day of the month ...). A holiday or an
 *     excused day for that programme means nothing is expected. Attendance can still be taken on any day.
 *   - A student sees his own marks and nothing else.
 *   - A STUDENT HELPER is a student the Principal (or above) has allowed to take one program's attendance, for all of its kinds
 *     or only some (att_helpers). He takes it at his own campus, for today only, and cannot change a sitting staff have taken.
 *     Everything else about him stays a student's: he sees his own marks, and no month, summary or list of changes.
 */
import { fail, clean, isDay, dayIn, addDays } from '../core/util.mjs';
import { register, saveSettings } from '../core/api.mjs';
import { whoIs, can, myCampuses, requireCampus, isDev } from '../core/roles.mjs';
import { gradeOrd } from '../core/school.mjs';
import { daysOff, offLine } from './settings.mjs';
import { stamp } from './gradebook.mjs';

const CODE = { Present: 'P', Tardy: 'T', Absent: 'A', Excused: 'E' }, WORD = { P: 'Present', T: 'Tardy', A: 'Absent', E: 'Excused' };
const describe = (status, note) => WORD[status] + (note ? ' (' + (status === 'T' ? 'arrived ' : '') + note + ')' : '');
const MON_THU = [1, 2, 3, 4];
/** days: the weekdays a kind is expected on (0 Sunday). lastDay: expected on the last day of the month instead.
 *  sessions: [name, { days | lastDay, weight }]. weight: how much one sitting counts toward "expected" and "filled".
 *  The days below are the ones Campus Status watched in the old portal. The Developer can change any of them without a new
 *  version: Settings key "Attendance Days", for example  {"muzakara":"Mon-Wed","risala|Weekly Risala":"Wed","ac":"Mon-Thu"}  (dayRule). */
export const PD_TYPES = [
  { key: 'dars_schedule', label: 'Dars/Tilawat Schedule', duty: true, sessions: [['Zuhr', { days: MON_THU, weight: 1 }], ['Maghrib', { days: MON_THU, weight: 2 }]] },
  { key: 'dars_attendance', label: 'Dars/Tilawat Attendance', sessions: [['Zuhr', { days: MON_THU }], ['Maghrib', { days: MON_THU }]] },
  { key: 'muzakara', label: 'Madani Muzakara', days: MON_THU },
  { key: 'ijtima', label: 'Weekly Ijtima', days: [5] },
  { key: 'risala', label: 'Weekly Risala/Neik Amaal', sessions: [['Weekly Risala', { days: [4] }], ['Neik Amaal', { lastDay: true }]] },
  { key: 'qafila', label: 'Qafila/One Day in the Path', duty: true, lastDay: true }
];
export const AC_TYPES = [{ key: '', label: 'Attendance', days: MON_THU }];
export const PROGS = {
  ac: { tab: 'Academic Coursework', off: 'ac', types: AC_TYPES, jamiaOnly: false },
  pd: { tab: 'Personal Development', off: 'pd', types: PD_TYPES, jamiaOnly: true }
};
/* OTHER ATTENDANCE: kinds the Developer adds himself (a morning roll call, a weekend class ...). They are kept as a list in
   the Settings key "Other Attendance", sit on their own page, work exactly like the kinds above, and carry no points.
   { key, label, days ('Mon-Fri', 'Fri', 'LAST'), sessions: [names], duty, campuses: [names] (none: every campus),
     who: 'all' | 'jamia' | 'hifz', on } */
PROGS.xa = { tab: 'Other Attendance', off: 'xa', types: [], jamiaOnly: false, custom: true };
export function otherList(set) { try { const l = JSON.parse(String((set || {})['Other Attendance'] || '[]')); return Array.isArray(l) ? l.filter((k) => k && k.key && k.label) : []; } catch (e) { return []; } }
export function otherKinds(set, campus) {
  return otherList(set).filter((k) => k.on !== false && (!campus || !(k.campuses || []).length || k.campuses.some((x) => String(x).toLowerCase() === String(campus).toLowerCase()))).map((k) => {
    const rule = dayRule(k.days) || { days: [1, 2, 3, 4, 5] }, sessions = (k.sessions || []).filter(Boolean), base = { key: String(k.key), label: String(k.label), duty: !!k.duty, campuses: k.campuses || [], who: k.who || 'all' };
    return Object.assign(base, sessions.length ? { sessions: sessions.map((n) => [String(n), rule]) } : rule);
  });
}
/** c and campus matter only for the page whose kinds are the Developer's own: the kinds in use, and those of that campus. */
/* PERSONAL DEVELOPMENT AREAS: the six areas the school started with (PD_TYPES, 30 points each) are the standard; the Developer
   can rename them, change their points, switch them off and add his own (Settings key "PD Areas", a JSON list
   { key, label, points, on, days?, sessions?, duty? }). The points of the areas switched on always add up to 180 (RP_MAX.pd);
   an area may carry 0 points (it is taken, shown and reported, but adds nothing). An area switched off leaves the forms and
   the scoring; what was taken under it stays in the database. The days of the standard six stay where they always were
   (Settings, Days & Deadlines); a new area brings its own. */
export const PD_POINTS = 180;
export function pdAreas(set) {
  let list = null; try { list = JSON.parse(String((set || {})['PD Areas'] || 'null')); } catch (e) { list = null; }
  const std = {}; PD_TYPES.forEach((t) => { std[t.key] = t; });
  if (!Array.isArray(list) || !list.length) return PD_TYPES.map((t) => ({ key: t.key, label: t.label, points: 30, on: true, std: true, duty: !!t.duty }));
  return list.filter((a) => a && a.key && a.label).map((a) => ({ key: String(a.key), label: String(a.label), points: Math.max(0, Number(a.points) || 0), on: a.on !== false, std: !!std[a.key],
    duty: std[a.key] ? !!std[a.key].duty : !!a.duty, days: std[a.key] ? '' : String(a.days || 'Mon-Thu'), sessions: std[a.key] ? [] : (Array.isArray(a.sessions) ? a.sessions.map(String).filter(Boolean) : []) }));
}
/** The areas switched on, in the shape the forms and Campus Status read (the standard six keep their sittings and days). */
export function pdKinds(set) {
  const std = {}; PD_TYPES.forEach((t) => { std[t.key] = t; });
  return pdAreas(set).filter((a) => a.on).map((a) => {
    if (std[a.key]) return Object.assign({}, std[a.key], { label: a.label, points: a.points });
    const rule = dayRule(a.days) || { days: [1, 2, 3, 4] };
    return Object.assign({ key: a.key, label: a.label, duty: !!a.duty, points: a.points }, a.sessions.length > 1 ? { sessions: a.sessions.map((n) => [n, rule]) } : rule);
  });
}
export const prog = (p, c, campus) => { const P = PROGS[String(p || '')] || fail('That programme is not known.'); return P.custom ? Object.assign({}, P, { types: otherKinds(c && c.set, campus) }) : p === 'pd' ? Object.assign({}, P, { types: pdKinds(c && c.set) }) : P; };
const whoOf = (who, list) => (who === 'jamia' ? list.filter((s) => s.program !== 'Hifz') : who === 'hifz' ? list.filter((s) => s.program === 'Hifz') : list);
const typeOf = (P, kind) => P.types.filter((t) => t.key === String(kind || ''))[0] || fail('That kind of attendance is not known.');
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** 'Mon-Thu', 'Mon, Wed, Fri', 'Fri', 'LAST' -> { days: [...] } or { lastDay: true }; null when it cannot be read. */
export function dayRule(text) {
  const t = String(text || '').trim().toLowerCase(); if (!t) return null;
  if (t === 'last') return { lastDay: true };
  const days = [];
  for (const part of t.split(',')) {
    const m = /^([a-z]{3})[a-z]*(?:\s*-\s*([a-z]{3})[a-z]*)?$/.exec(part.trim()); if (!m) return null;
    const a = DAY_NAMES.indexOf(m[1]), b = m[2] ? DAY_NAMES.indexOf(m[2]) : a; if (a < 0 || b < 0) return null;
    for (let d = a; ; d = (d + 1) % 7) { if (days.indexOf(d) < 0) days.push(d); if (d === b) break; }
  }
  return { days: days.sort() };
}
function overrides(set) { try { const o = JSON.parse(String((set || {})['Attendance Days'] || '{}')); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
/** Every sitting of a programme, flat: { kind, session, label, duty, rule }. set: the settings, for the Developer's own days (see PD_TYPES). */
export function slotsOf(P, set) {
  const out = [], over = overrides(set), pick = (key, rule) => { const r = dayRule(over[key]); return r ? Object.assign({ weight: rule.weight }, r) : rule; };
  P.types.forEach((t) => {
    const k = t.key || P.off;
    if (t.sessions) t.sessions.forEach((s) => out.push({ kind: t.key, session: s[0], label: t.label + ', ' + s[0], type: t.label, who: t.who || 'all', duty: !!t.duty, rule: pick(k + '|' + s[0], pick(k, s[1])) }));
    else out.push({ kind: t.key, session: '', label: t.label, type: t.label, who: t.who || 'all', duty: !!t.duty, rule: pick(k, t) });
  });
  return out;
}
const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
const lastOfMonth = (day) => { const d = new Date(day.slice(0, 7) + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
/** Is this sitting expected on this day? (Days off are the caller's to leave out.) */
export const dueOn = (slot, day) => (slot.rule.lastDay ? day === lastOfMonth(day) : (slot.rule.days || []).indexOf(weekday(day)) > -1);
export const monthOf = (v, fallback) => (/^\d{4}-\d{2}$/.test(String(v || '')) ? String(v) : String(fallback).slice(0, 7));
export const monthDays = (month) => { const out = [], end = lastOfMonth(month + '-01'); for (let d = month + '-01'; d <= end; d = addDays(d, 1)) out.push(d); return out; };

export async function campusTz(c) { if (!c.campusTz) { const m = {}; (await c.db.all('SELECT name, tz FROM campuses')).forEach((r) => { m[r.name] = r.tz; }); c.campusTz = m; } return c.campusTz; }   // filled first, kept second: work that runs side by side never sees it half-filled
export async function hereDay(c, campus) { return dayIn((await campusTz(c))[campus] || 'America/Chicago', c.now); }
/** The campuses a programme runs at, in the usual order: those with a roster (a Jamia roster when the programme is for Jamia students). */
export async function progCampuses(c, jamiaOnly) {
  if (!c.progCamps) c.progCamps = await c.db.all('SELECT r.campus, r.program FROM rosters r JOIN campuses k ON k.name = r.campus WHERE r.active = 1 AND k.active = 1 ORDER BY k.sort, k.id');
  const out = []; c.progCamps.forEach((r) => { if ((!jamiaOnly || r.program === 'Jamia') && out.indexOf(r.campus) < 0) out.push(r.campus); });
  return out;
}
/** Who is asking, and what they may do in this programme. own: a student (his own marks only). */
export async function reach(c, tab, jamiaOnly) {
  const me = await whoIs(c), mine = myCampuses(me), all = await progCampuses(c, jamiaOnly);
  return { me: me, campuses: all.filter((x) => !mine.length || mine.indexOf(x) > -1), canEdit: can(me, tab) === 'edit', own: !me.isOwner || me.previewing ? me.rowScope === 'own' : false };
}
/** The student helper's grant for this programme, or null. -> { sid, campus, kinds: [] (empty: every kind) } */
async function helperOf(c, me, p) {
  if (me.rowScope !== 'own' || (me.isOwner && !me.previewing)) return null;
  const s = await selfStudent(c, me); if (!s) return null;
  const g = await c.db.one('SELECT kinds FROM att_helpers WHERE student_id = ?1 AND prog = ?2 AND campus = ?3', s.id, p, s.campus);
  return g ? { sid: s.id, name: s.name, campus: s.campus, kinds: g.kinds ? g.kinds.split('|') : [] } : null;
}
const helperMay = (hp, kind) => !hp.kinds.length || hp.kinds.indexOf(String(kind || '')) > -1;
/** For the day view, the form and saving: a member of staff on his campuses, or a helper at his own campus for his kinds, today. */
async function takerOf(c, p, P, campus, kind) {
  const r = await reach(c, P.tab, P.jamiaOnly);
  if (!r.own) return { r: r, campus: needCampus(r, campus), helper: null };
  const hp = await helperOf(c, r.me, p); if (!hp) fail('The attendance form is for staff.', 403);
  if (String(campus || '').toLowerCase() !== hp.campus.toLowerCase()) fail('You take attendance at ' + hp.campus + ' only.', 403);
  if (kind !== undefined && !helperMay(hp, kind)) fail('You have not been given that attendance to take. Ask your Principal.', 403);
  return { r: r, campus: hp.campus, helper: hp };
}
function needCampus(r, campus) {
  campus = String(campus || ''); requireCampus(r.me, campus);
  if (r.campuses.indexOf(campus) < 0) fail('That campus is not on your list.', 403);
  return campus;
}
/** The student a signed-in student is, or null. */
export async function selfStudent(c, me) {
  return c.db.one(`SELECT s.id, s.name, s.grade, s.campus, s.program FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'enrolled'`, me.email);
}
/** A campus's students in the order every form lists them: Jamia by year, then Hifz, each by name. */
export async function campusStudents(c, campus, jamiaOnly) {
  const rows = await c.db.all(`SELECT id, name, grade, program, active FROM students WHERE campus = ?1 AND status = 'enrolled'` + (jamiaOnly ? ` AND program = 'Jamia'` : '') + ' ORDER BY name COLLATE NOCASE', campus);
  const ord = (s) => (s.program === 'Hifz' ? 60 : gradeOrd(s.grade));
  return rows.map((s) => Object.assign(s, { group: s.program === 'Hifz' ? 'Hifz' : (s.grade || 'No year') })).sort((a, b) => ord(a) - ord(b));
}
const logOut = (d) => (d ? { id: d.id, by: d.taken_by, at: d.taken_at, updatedBy: d.updated_by || '', updatedAt: d.updated_at || '', present: d.present, tardy: d.tardy, absent: d.absent, excused: d.excused, total: d.total } : null);

/* ------------------------------------------------------------------ the page: campuses, kinds, one day */
async function prgHome(c, p) {
  const P = prog(p, c), r = await reach(c, P.tab, P.jamiaOnly), tzs = await campusTz(c), today = {};
  r.campuses.forEach((k) => { today[k] = dayIn(tzs[k] || 'America/Chicago', c.now); });
  const hp = r.own ? await helperOf(c, r.me, p) : null, kinds = hp ? P.types.filter((t) => helperMay(hp, t.key)) : P.types;
  if (hp) today[hp.campus] = dayIn(tzs[hp.campus] || 'America/Chicago', c.now);
  return { prog: p, canEdit: (r.canEdit && !r.own) || !!hp, ownOnly: r.own && !hp, helper: !!hp, campuses: hp ? [hp.campus] : r.own ? [] : r.campuses, today: today,
    types: kinds.map((t) => ({ key: t.key, label: t.label, duty: !!t.duty, campuses: t.campuses || [], sessions: t.sessions ? t.sessions.map((s) => s[0]) : null })), custom: !!P.custom, canSetUp: (!!P.custom || p === 'pd') && isDev(r.me) && !r.own,
    canHelpers: !r.own && r.canEdit && (r.me.isOwner && !r.me.previewing ? true : (r.me.level || 99) <= 4) };
}
/** Every sitting of one campus and day: is it expected, is it in. */
async function prgDay(c, p, campus, dateKey) {
  const P = prog(p, c, campus), t = await takerOf(c, p, P, campus), r = t.r, hp = t.helper; campus = t.campus;
  const here = await hereDay(c, campus), day = hp ? here : isDay(dateKey) ? String(dateKey) : here, line = offLine(await daysOff(c), day, campus, P.off);
  const got = {}; (await c.db.all('SELECT * FROM pg_days WHERE prog = ?1 AND campus = ?2 AND day = ?3', p, campus, day)).forEach((d) => { got[d.kind + '|' + d.session] = d; });
  const slots = slotsOf(P, c.set).filter((s) => !hp || helperMay(hp, s.kind)).map((s) => {
    const d = got[s.kind + '|' + s.session] || null, due = !line && dueOn(s, day);
    return { kind: s.kind, session: s.session, label: s.label, type: s.type, duty: s.duty, due: due, taken: logOut(d),
      state: d ? 'done' : !due ? 'off' : day < here ? 'missing' : day === here ? 'waiting' : 'later' };
  });
  return { prog: p, campus: campus, day: day, today: here, off: line ? { note: line.note, kind: line.kind } : null, slots: slots, canEdit: (r.canEdit && !r.own && day <= here) || !!hp, helper: !!hp };
}
async function sitting(c, p, campus, kind, session, day) {
  return c.db.one('SELECT * FROM pg_days WHERE prog = ?1 AND campus = ?2 AND kind = ?3 AND session = ?4 AND day = ?5', p, campus, kind, session, day);
}
function slotFor(P, kind, session, set) {
  const t = typeOf(P, kind), s = slotsOf(P, set).filter((x) => x.kind === t.key && x.session === String(session || ''))[0];
  if (!s) fail(t.sessions ? 'Choose which one: ' + t.sessions.map((x) => x[0]).join(' or ') + '.' : 'That kind of attendance has no parts.');
  return s;
}
/** The form for one sitting: the roster in order, with any marks already saved. */
async function prgOpen(c, p, campus, kind, session, dateKey) {
  const P = prog(p, c, campus), t = await takerOf(c, p, P, campus, kind), r = t.r, hp = t.helper; campus = t.campus;
  const slot = slotFor(P, kind, session, c.set), here = await hereDay(c, campus), day = hp ? here : isDay(dateKey) ? String(dateKey) : here;
  const d = await sitting(c, p, campus, slot.kind, slot.session, day), got = {};
  if (d) (await c.db.all('SELECT student_id, status, note FROM pg_marks WHERE day_id = ?1', d.id)).forEach((x) => { got[x.student_id] = x; });
  const all = whoOf(slot.who, await campusStudents(c, campus, P.jamiaOnly)), line = offLine(await daysOff(c), day, campus, P.off);
  return { prog: p, campus: campus, kind: slot.kind, session: slot.session, label: slot.label, duty: slot.duty, day: day, today: here, due: !line && dueOn(slot, day), off: line ? { note: line.note, kind: line.kind } : null,
    students: all.filter((s) => s.active || got[s.id]).map((s) => { const x = got[s.id]; return { id: s.id, name: s.name, group: s.group, active: !!s.active, status: x ? WORD[x.status] : '', time: x && x.status === 'T' ? x.note : '', reason: x && x.status !== 'T' ? x.note : '' }; }),
    taken: logOut(d), canEdit: hp ? !(d && !d.by_helper) : (r.canEdit && !r.own && day <= here), future: day > here, helper: !!hp,
    locked: !!(hp && d && !d.by_helper) };
}
/** Work other pages add to: what follows a saved sitting. Each: async (c, progKey, campus, day, kind) => ... */
export const programSaved = [];
/** x: { kind, session, day, records: [{ id, status, time, reason }] }. A whole-roster kind needs a mark for every active student; a duty kind takes only those picked. */
async function prgSave(c, p, campus, x) {
  x = x || {};
  const P = prog(p, c, campus), t = await takerOf(c, p, P, campus, x.kind), r = t.r, me = r.me, hp = t.helper; campus = t.campus;
  if (!hp && !r.canEdit) fail('You can only view ' + P.tab + ', not change it.', 403);
  const slot = slotFor(P, x.kind, x.session, c.set), here = await hereDay(c, campus), day = String(x.day || '');
  if (!isDay(day)) fail('Choose the day.');
  if (day > here) fail('That day has not come yet.');
  if (hp && day !== here) fail('Attendance can only be taken for today. Ask your Principal to change an earlier day.');
  if (!Array.isArray(x.records) || !x.records.length) fail(slot.duty ? 'Choose who was on it, and give each a mark.' : 'No students were sent.');
  if (x.records.length > 600) fail('That is too many students for one form.');
  const all = whoOf(slot.who, await campusStudents(c, campus, P.jamiaOnly)), byId = {}; all.forEach((s) => { byId[s.id] = s; });
  const d = await sitting(c, p, campus, slot.kind, slot.session, day), cur = {};
  if (hp && d && !d.by_helper) fail('This was already taken by ' + d.taken_by + '. Ask your Principal if something needs changing.');
  if (d) (await c.db.all('SELECT student_id, status, note FROM pg_marks WHERE day_id = ?1', d.id)).forEach((m) => { cur[m.student_id] = m; });
  const seen = {}, rows = [], counts = { Present: 0, Tardy: 0, Absent: 0, Excused: 0 }, changes = [];
  x.records.forEach((m) => {
    const id = Number(m && m.id), s = byId[id]; if (!s) fail('One of those students is no longer on the roster. Open the form again.');
    if (seen[id]) fail(s.name + ' is listed twice.'); seen[id] = 1;
    const code = CODE[String(m.status || '')]; if (!code) fail('Choose a mark for ' + s.name + '.');
    const note = code === 'T' ? clean(m.time, 20) : code === 'P' ? '' : clean(m.reason, 300);
    counts[WORD[code]]++;
    const old = cur[id];
    if (old && (old.status !== code || (old.note || '') !== note)) changes.push({ id: id, name: s.name, from: describe(old.status, old.note), to: describe(code, note) });
    rows.push({ id: id, s: code, n: note });
  });
  if (!slot.duty) { const left = all.filter((s) => s.active && !seen[s.id]); if (left.length) fail('Choose a mark for ' + left[0].name + (left.length > 1 ? ' and ' + (left.length - 1) + ' more' : '') + '.'); }
  else Object.keys(cur).forEach((id) => { if (!seen[id] && byId[id]) changes.push({ id: Number(id), name: byId[id].name, from: describe(cur[id].status, cur[id].note), to: 'Taken off' }); });
  const at = stamp(c), who = (me.name || me.email) + (hp ? ' (student)' : ''), js = JSON.stringify(rows), key = [p, campus, slot.kind, slot.session, day];
  const ID = '(SELECT id FROM pg_days WHERE prog = ?2 AND campus = ?3 AND kind = ?4 AND session = ?5 AND day = ?6)';
  const st = [
    c.db.st(`INSERT INTO pg_days (prog, campus, kind, session, day, taken_by, taken_at, present, tardy, absent, excused, total, by_helper) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
      ON CONFLICT(prog, campus, kind, session, day) DO UPDATE SET updated_by = excluded.taken_by, updated_at = excluded.taken_at, present = excluded.present, tardy = excluded.tardy, absent = excluded.absent, excused = excluded.excused, total = excluded.total, by_helper = excluded.by_helper`,
      key.concat([who, at, counts.Present, counts.Tardy, counts.Absent, counts.Excused, rows.length, hp ? 1 : 0])),
    c.db.st(`INSERT INTO pg_marks (day_id, student_id, status, note) SELECT ${ID}, value->>'id', value->>'s', value->>'n' FROM json_each(?1) WHERE true
      ON CONFLICT(day_id, student_id) DO UPDATE SET status = excluded.status, note = excluded.note`, [js].concat(key)),
    c.db.st(`DELETE FROM pg_marks WHERE day_id = ${ID} AND student_id NOT IN (SELECT value->>'id' FROM json_each(?1))`, [js].concat(key))
  ];
  if (changes.length) st.push(c.db.st(`INSERT INTO pg_changes (at, day_id, student_id, was, now, by_name) SELECT ?7, ${ID}, value->>'id', value->>'from', value->>'to', ?8 FROM json_each(?1)`, [JSON.stringify(changes)].concat(key, [at, who])));
  await c.db.batch(st);
  for (const f of programSaved) { try { await f(c, p, campus, day, slot.kind); } catch (e) {} }
  return { campus: campus, label: slot.label, day: day, overwrite: !!d, total: rows.length, counts: counts, changes: changes.map((m) => ({ name: m.name, from: m.from, to: m.to })), savedAt: at };
}

/* ------------------------------------------------------------------ looking back: a month of one kind, the month's figures, the changes */
/** One kind for one month: students down, each sitting across. */
async function prgMonth(c, p, campus, kind, ym) {
  const P = prog(p, c, campus), r = await reach(c, P.tab, P.jamiaOnly); if (r.own) fail('That page is for staff.', 403);
  campus = needCampus(r, campus);
  const t = typeOf(P, kind), here = await hereDay(c, campus), month = monthOf(ym, here);
  const [days, marks, months] = await c.db.batch([
    c.db.st('SELECT id, session, day, taken_by, taken_at, updated_by, updated_at FROM pg_days WHERE prog = ?1 AND campus = ?2 AND kind = ?3 AND day >= ?4 AND day <= ?5 ORDER BY day, session', [p, campus, t.key, month + '-01', month + '-31']),
    c.db.st('SELECT m.day_id, m.student_id, m.status, m.note FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.prog = ?1 AND d.campus = ?2 AND d.kind = ?3 AND d.day >= ?4 AND d.day <= ?5', [p, campus, t.key, month + '-01', month + '-31']),
    c.db.st('SELECT DISTINCT substr(day, 1, 7) AS m FROM pg_days WHERE prog = ?1 AND campus = ?2 ORDER BY m DESC', [p, campus])
  ]);
  const order = (t.sessions || []).map((s) => s[0]), cols = (days.results || []).slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : order.indexOf(a.session) - order.indexOf(b.session)));
  const by = {}, ids = {}; (marks.results || []).forEach((m) => { (by[m.student_id] = by[m.student_id] || {})[m.day_id] = m.note ? [m.status, m.note] : [m.status]; ids[m.student_id] = 1; });
  const all = whoOf(t.who, await campusStudents(c, campus, P.jamiaOnly)), seen = {};
  const students = all.filter((s) => (t.duty ? ids[s.id] : (s.active || ids[s.id]))).map((s) => { seen[s.id] = 1; return { id: s.id, name: s.name, group: s.group, active: !!s.active }; });
  const gone = Object.keys(ids).map(Number).filter((id) => !seen[id]);
  if (gone.length) (await c.db.all('SELECT id, name FROM students WHERE id IN (SELECT value FROM json_each(?1))', JSON.stringify(gone))).forEach((s) => students.push({ id: s.id, name: s.name, group: 'No longer on the roster', active: false, left: true }));
  const hol = await daysOff(c), list = (months.results || []).map((x) => x.m); if (list.indexOf(month) < 0) list.unshift(month);
  return { prog: p, campus: campus, kind: t.key, label: t.label, duty: !!t.duty, month: month, months: list,
    cols: cols.map((d) => { const line = offLine(hol, d.day, campus, P.off); return { id: d.id, day: d.day, session: d.session, by: d.taken_by, at: d.taken_at, updatedBy: d.updated_by || '', off: line ? line.note : '' }; }), students: students, marks: by };
}
/** What a month should hold and what it does: for each kind, sittings expected and taken; who was always there.
 *  Exported: Campus Status and the reports read the same figures. */
export async function monthFigures(c, p, campus, month, upTo) {
  const P = prog(p, c, campus), hol = await daysOff(c), slots = slotsOf(P, c.set), days = monthDays(month).filter((d) => !upTo || d <= upTo);
  const taken = await c.db.all('SELECT id, kind, session, day, present, tardy, absent, excused, total FROM pg_days WHERE prog = ?1 AND campus = ?2 AND day >= ?3 AND day <= ?4', p, campus, month + '-01', month + '-31');
  const offDay = {}; monthDays(month).forEach((d) => { if (offLine(hol, d, campus, P.off)) offDay[d] = 1; });
  const got = {}; taken.forEach((d) => { got[d.kind + '|' + d.session + '|' + d.day] = d; });
  const kinds = P.types.map((t) => {
    let expected = 0, filled = 0, ok = 0, n = 0; const missing = [];
    slots.filter((s) => s.kind === t.key).forEach((s) => {
      const w = s.rule.weight || 1;
      days.forEach((d) => {
        if (offDay[d]) return;
        const x = got[s.kind + '|' + s.session + '|' + d];
        if (dueOn(s, d)) { expected += w; if (x) filled += w; else missing.push(d + (s.session ? ' ' + s.session : '')); }
        else if (x) { expected += w; filled += w; }                      // taken on a day it was not expected: it counts as one more expected and filled
        if (x) { ok += x.present + x.tardy + x.excused; n += x.total; }
      });
    });
    return { key: t.key, label: t.label, duty: !!t.duty, expected: expected, filled: filled, pct: n ? Math.round(ok / n * 100) : null, missing: missing };
  });
  // who was always there: across the whole-roster kinds only (a rota does not expect everyone)
  const whole = P.types.filter((t) => !t.duty).map((t) => t.key), ids = taken.filter((d) => whole.indexOf(d.kind) > -1 && !offDay[d.day] && (!upTo || d.day <= upTo)).map((d) => d.id);
  let scores = [];
  if (ids.length) scores = await c.db.all(`SELECT m.student_id AS id, s.name, s.grade, s.program, SUM(m.status IN ('P', 'T', 'E')) AS ok, COUNT(*) AS n FROM pg_marks m JOIN students s ON s.id = m.student_id
    WHERE m.day_id IN (SELECT value FROM json_each(?1)) GROUP BY m.student_id`, JSON.stringify(ids));
  scores = scores.filter((s) => s.n > 0).map((s) => ({ id: s.id, name: s.name, group: s.program === 'Hifz' ? 'Hifz' : s.grade, pct: Math.round(s.ok / s.n * 100), n: s.n })).sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
  const perfect = scores.filter((s) => s.pct === 100);
  let top = [];
  if (!perfect.length) { const marks = []; scores.forEach((s) => { if (marks.indexOf(s.pct) < 0) marks.push(s.pct); }); top = marks.slice(0, 3).map((v, i) => ({ place: ['1st', '2nd', '3rd'][i], pct: v, names: scores.filter((s) => s.pct === v).map((s) => s.name) })); }
  const exp = kinds.reduce((a, k) => a + k.expected, 0), fil = kinds.reduce((a, k) => a + k.filled, 0), allOk = taken.filter((d) => !offDay[d.day]).reduce((a, d) => a + d.present + d.tardy + d.excused, 0), allN = taken.filter((d) => !offDay[d.day]).reduce((a, d) => a + d.total, 0);
  return { month: month, kinds: kinds, expected: exp, filled: fil, filledPct: exp ? Math.round(fil / exp * 100) : null, presentPct: allN ? Math.round(allOk / allN * 100) : null, perfect: perfect.map((s) => s.name), top: top, students: scores,
    daysOff: Object.keys(offDay).length };
}
async function prgSummary(c, p, campus, ym) {
  const P = prog(p, c, campus), r = await reach(c, P.tab, P.jamiaOnly); if (r.own) fail('That page is for staff.', 403);
  campus = needCampus(r, campus);
  const here = await hereDay(c, campus), month = monthOf(ym, here), f = await monthFigures(c, p, campus, month, month === here.slice(0, 7) ? here : (month > here.slice(0, 7) ? '0000-00-00' : ''));
  const months = (await c.db.all('SELECT DISTINCT substr(day, 1, 7) AS m FROM pg_days WHERE prog = ?1 AND campus = ?2 ORDER BY m DESC', p, campus)).map((x) => x.m); if (months.indexOf(month) < 0) months.unshift(month);
  delete f.students;                                                    // the page shows who was always there, never a ranking of everyone
  return Object.assign(f, { prog: p, campus: campus, months: months, today: here, soFar: month === here.slice(0, 7) });
}
/** The marks that were changed after they were first saved, newest first. */
async function prgLog(c, p, campus) {
  const P = prog(p, c, campus), r = await reach(c, P.tab, P.jamiaOnly); if (r.own) fail('That list is for staff.', 403);
  campus = needCampus(r, campus);
  const label = {}; slotsOf(P, c.set).forEach((s) => { label[s.kind + '|' + s.session] = s.label; });
  return (await c.db.all(`SELECT x.at, d.day, d.kind, d.session, x.was, x.now, x.by_name, s.name FROM pg_changes x JOIN pg_days d ON d.id = x.day_id LEFT JOIN students s ON s.id = x.student_id
    WHERE d.prog = ?1 AND d.campus = ?2 ORDER BY x.id DESC LIMIT 150`, p, campus)).map((x) => ({ at: x.at, day: x.day, what: label[x.kind + '|' + x.session] || '', student: x.name || '', from: x.was, to: x.now, by: x.by_name }));
}
/** A student's own marks for one month, kind by kind. */
async function prgMine(c, p, ym) {
  const P = prog(p, c), me = await whoIs(c), month = monthOf(ym, dayIn('America/Chicago', c.now)), s = await selfStudent(c, me);
  if (!s) return { name: me.name || '', month: month, months: [month], kinds: [], tally: {}, none: true };
  const rows = await c.db.all(`SELECT d.kind, d.session, d.day, m.status, m.note FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE m.student_id = ?1 AND d.prog = ?2 AND d.day >= ?3 AND d.day <= ?4 ORDER BY d.day`, s.id, p, month + '-01', month + '-31');
  const months = (await c.db.all('SELECT DISTINCT substr(d.day, 1, 7) AS m FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE m.student_id = ?1 AND d.prog = ?2 ORDER BY m DESC', s.id, p)).map((x) => x.m); if (months.indexOf(month) < 0) months.unshift(month);
  const tally = { Present: 0, Tardy: 0, Absent: 0, Excused: 0 }, by = {};
  rows.forEach((x) => { (by[x.kind] = by[x.kind] || []).push({ day: x.day, session: x.session, status: WORD[x.status], note: x.note || '' }); tally[WORD[x.status]]++; });
  return { name: s.name, grade: s.grade, campus: s.campus, program: s.program, month: month, months: months, tally: tally,
    kinds: P.types.filter((t) => by[t.key]).map((t) => ({ key: t.key, label: t.label, days: by[t.key] })) };
}

/* ---- the Developer's own kinds ---- */
async function xaKinds(c) {
  return { kinds: otherList(c.set).map((k) => ({ key: k.key, label: k.label, days: k.days || 'Mon-Fri', sessions: k.sessions || [], duty: !!k.duty, campuses: k.campuses || [], who: k.who || 'all', on: k.on !== false })), campuses: await progCampuses(c, false) };
}
/** list: the whole list as it should now be. A kind left out is only taken off the page: what was taken under it stays in the database. */
async function xaKindsSave(c, list) {
  if (!Array.isArray(list)) fail('Send the list of kinds.'); if (list.length > 20) fail('At most 20 kinds.');
  const camps = await progCampuses(c, false), was = {}, seen = {}, names = {}, out = []; otherList(c.set).forEach((k) => { was[k.key] = 1; });
  list.forEach((k) => {
    const label = clean(k && k.label, 60); if (label.length < 2) fail('Give every kind a name.');
    if (names[label.toLowerCase()]) fail('Two kinds are called ' + label + '.'); names[label.toLowerCase()] = 1;
    let key = was[String(k.key || '')] ? String(k.key) : label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'kind', n = 1; const base = key; while (seen[key]) key = base + '_' + (++n);
    seen[key] = 1;
    const days = clean(k.days, 40) || 'Mon-Fri'; if (!dayRule(days)) fail(label + ': "' + days + '" is not a way to write its days. Write them like Mon-Fri, or Mon, Wed, or Fri, or LAST for the last day of the month.');
    const sessions = []; (Array.isArray(k.sessions) ? k.sessions : String(k.sessions || '').split(',')).forEach((x) => { const v = clean(x, 30); if (v && sessions.map((y) => y.toLowerCase()).indexOf(v.toLowerCase()) < 0) sessions.push(v); });
    if (sessions.length === 1) fail(label + ': one sitting a day needs no sitting names. Leave them out, or give two or more.'); if (sessions.length > 4) fail(label + ': at most four sittings a day.');
    const at = (Array.isArray(k.campuses) ? k.campuses : []).map((x) => camps.filter((y) => y.toLowerCase() === String(x).toLowerCase())[0]).filter(Boolean);
    out.push({ key: key, label: label, days: days, sessions: sessions, duty: !!k.duty, campuses: at.length === camps.length ? [] : at, who: ['jamia', 'hifz'].indexOf(k.who) > -1 ? k.who : 'all', on: k.on !== false });
  });
  await saveSettings(c, { 'Other Attendance': JSON.stringify(out) });
  return { ok: true, kinds: out.length };
}

/* ---- Personal Development areas: the Developer's set-up ---- */
async function pdAreasGet(c) { return { areas: pdAreas(c.set), total: PD_POINTS }; }
/** list: every area as it should now be, in order. A standard area cannot be deleted, only switched off. */
async function pdAreasSave(c, list) {
  if (!Array.isArray(list)) fail('Send the list of areas.'); if (list.length > 16) fail('At most 16 areas.');
  const was = {}, std = {}, names = {}, seen = {}, out = []; pdAreas(c.set).forEach((a) => { was[a.key] = a; }); PD_TYPES.forEach((t) => { std[t.key] = 1; });
  list.forEach((a) => {
    const label = clean(a && a.label, 60); if (label.length < 2) fail('Give every area a name.');
    if (names[label.toLowerCase()]) fail('Two areas are called ' + label + '.'); names[label.toLowerCase()] = 1;
    const pts = Number(a.points); if (!(pts >= 0) || pts > PD_POINTS || Math.round(pts * 100) !== pts * 100) fail(label + ': the points must be a number from 0 to ' + PD_POINTS + '.');
    let key = was[String(a.key || '')] ? String(a.key) : 'pd_' + (label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'area'), n = 1; const base = key;
    while (seen[key] || (!was[String(a.key || '')] && (std[key] || was[key]))) key = base + '_' + (++n);
    seen[key] = 1;
    const row = { key: key, label: label, points: pts, on: a.on !== false };
    if (!std[key]) {
      const days = clean(a.days, 40) || 'Mon-Thu'; if (!dayRule(days)) fail(label + ': "' + days + '" is not a way to write its days. Write them like Mon-Thu, or Mon, Wed, or Fri, or LAST for the last day of the month.');
      const sessions = []; (Array.isArray(a.sessions) ? a.sessions : String(a.sessions || '').split(',')).forEach((x) => { const v = clean(x, 30); if (v && sessions.map((y) => y.toLowerCase()).indexOf(v.toLowerCase()) < 0) sessions.push(v); });
      if (sessions.length === 1) fail(label + ': one sitting a day needs no sitting names. Leave them out, or give two or more.'); if (sessions.length > 4) fail(label + ': at most four sittings a day.');
      Object.assign(row, { days: days, sessions: sessions, duty: !!a.duty });
    }
    out.push(row);
  });
  PD_TYPES.forEach((t) => { if (!seen[t.key]) fail('The standard area ' + (was[t.key] ? was[t.key].label : t.label) + ' cannot be deleted. Switch it off instead.'); });
  const on = out.filter((a) => a.on); if (!on.length) fail('Keep at least one area switched on.');
  const sum = Math.round(on.reduce((s, a) => s + a.points, 0) * 100) / 100;
  if (sum !== PD_POINTS) fail('The areas switched on add up to ' + sum + ' points. They must add up to ' + PD_POINTS + '.');
  await saveSettings(c, { 'PD Areas': JSON.stringify(out) });
  return { ok: true, areas: out.length };
}

/* ---- students who take attendance: the Principal and above choose them ---- */
async function helperBoss(c, p, campus) {
  const P = prog(p, c, campus), r = await reach(c, P.tab, P.jamiaOnly), boss = r.me.isOwner && !r.me.previewing;
  if (r.own || !r.canEdit || (!boss && (r.me.level || 99) > 4)) fail('Students who take attendance are chosen by the Principal and above.', 403);
  return { P: P, campus: needCampus(r, campus), me: r.me };
}
/** The campus's students, each with the kinds of this programme he may take (null: none). */
async function atHelpers(c, p, campus) {
  const b = await helperBoss(c, p, campus), got = {};
  (await c.db.all('SELECT student_id, kinds, by_name, at FROM att_helpers WHERE prog = ?1 AND campus = ?2', p, b.campus)).forEach((g) => { got[g.student_id] = g; });
  const kinds = b.P.types.filter((t) => !(t.campuses || []).length || t.campuses.some((x) => x.toLowerCase() === b.campus.toLowerCase())).map((t) => ({ key: t.key, label: t.label }));
  return { campus: b.campus, kinds: kinds, students: (await campusStudents(c, b.campus, b.P.jamiaOnly)).filter((s) => s.active).map((s) => { const g = got[s.id]; return { id: s.id, name: s.name, group: s.group, on: !!g, kinds: g && g.kinds ? g.kinds.split('|') : [], by: g ? g.by_name : '', at: g ? g.at : '' }; }) };
}
/** on false takes the permission away; kinds empty means every kind of the programme. */
async function atHelperSave(c, p, campus, studentId, on, kinds) {
  const b = await helperBoss(c, p, campus), s = await c.db.one(`SELECT id, name, campus FROM students WHERE id = ?1 AND status = 'enrolled' AND active = 1`, Number(studentId) || 0);
  if (!s || s.campus.toLowerCase() !== b.campus.toLowerCase()) fail('That student is not on the ' + b.campus + ' roster.');
  if (!on) { await c.db.run('DELETE FROM att_helpers WHERE student_id = ?1 AND prog = ?2', s.id, p); return { ok: true, on: false }; }
  const known = b.P.types.map((t) => t.key), list = Array.from(new Set((Array.isArray(kinds) ? kinds : []).map(String))).filter((k) => known.indexOf(k) > -1);
  await c.db.run(`INSERT INTO att_helpers (student_id, prog, campus, kinds, by_name, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(student_id, prog) DO UPDATE SET campus = excluded.campus, kinds = excluded.kinds, by_name = excluded.by_name, at = excluded.at`,
    s.id, p, s.campus, list.length === known.length ? '' : list.join('|'), b.me.name || b.me.email, stamp(c));
  const pw = await c.db.one('SELECT 1 AS x FROM students st JOIN users u ON u.id = st.user_id JOIN creds cr ON cr.user_id = u.id WHERE st.id = ?1 AND u.active = 1', s.id);
  return { ok: true, on: true, noPassword: !pw };
}

/** The page a programme belongs to decides who may call. */
const rule = (need) => (p) => [prog(p).tab, need];
register({
  prgHome: { rule: rule('view'), run: prgHome },
  prgDay: { rule: rule('view'), run: prgDay },
  prgOpen: { rule: rule('view'), run: prgOpen },
  prgMonth: { rule: rule('view'), run: prgMonth },
  prgSummary: { rule: rule('view'), run: prgSummary },
  prgLog: { rule: rule('view'), run: prgLog },
  prgMine: { rule: rule('view'), run: prgMine },
  prgSave: { rule: rule('view'), write: true, run: prgSave },          // a student helper has the page to view only: prgSave checks the rest itself
  atHelpers: { rule: rule('edit'), run: atHelpers },
  atHelperSave: { rule: rule('edit'), run: atHelperSave },
  xaKinds: { rule: 'dev', run: xaKinds },
  xaKindsSave: { rule: 'dev', write: true, run: xaKindsSave },
  pdAreasGet: { rule: 'dev', run: pdAreasGet },
  pdAreasSave: { rule: 'dev', write: true, run: pdAreasSave }
});
