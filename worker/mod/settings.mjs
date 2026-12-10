/* SETTINGS, HOLIDAYS AND EXCUSED DAYS.
 *
 * SETTINGS. Anything about the institution is one line in the settings table and needs edit rights on the Settings page.
 * Anything about how the portal LOOKS or sorts is personal: it lives in user_settings under that person, falling back to
 * the institution's value and then to the built-in default. So two people can run different colours over the same calendar.
 *
 * DAYS OFF. One list, kept here, that every part of the portal reads: the Planner shows the holidays, and everything that
 * counts days (attendance, notices, rates, scores, tiers) treats a holiday or an excused day as a day off.
 *   - a HOLIDAY covers every programme;
 *   - an EXCUSED DAY is not a holiday, so the Planner does not show it, but no attendance is expected on it and whatever
 *     was entered on it is left out of every rate and score. It may cover every programme or only the ones it names.
 *     Only the Developer adds or removes one.
 */
import { fail, clean, isDay, nowIso, validTz } from '../core/util.mjs';
import { register, audit, saveSettings as putShared } from '../core/api.mjs';
import { whoIs, can, hasFeature, requireFeature, isDev, FEATURE_KEYS } from '../core/roles.mjs';
import { today } from '../core/school.mjs';

/** What each person sets for themselves. */
export const PERSONAL_KEYS = ['Default View', 'Week Starts On', 'Refresh Seconds', 'Event Style', 'Max Events Per Day', 'Priority Order', 'Holiday Color', 'Show Holidays',
  'Category Colors', 'Extra Categories', 'Frame Height', 'Islamic Hidden', 'Campus Order'];
export const DEFAULTS = { 'Event Style': 'Comfortable', 'Max Events Per Day': 'All', 'Priority Categories': 'Urgent, Deadline', 'Holiday Color': '#b45309', 'Show Holidays': 'Yes', 'Priority Order': '',
  'Default View': 'Month', 'Week Starts On': 'Sunday', 'Refresh Seconds': 60, 'Digest Hour': 7, 'Your Time Zone': 'America/Chicago' };
/** Institution settings that have a box on the Settings page. */
export const SHARED_KEYS = ['Dashboard Title', 'Admin Email', 'Alert Subject', 'Alert Body', 'Escalation Note', 'Your Time Zone', 'Digest Hour', 'Academic Year'];
const TZ_LIST = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto', 'Europe/London', 'Asia/Karachi', 'UTC'];
/** Work other pages add to: more for the Settings page's answer. Each: async (c, me, cfg) => { key: value } */
export const settingsExtras = [];

/* ------------------------------------------------------------------ personal settings */
async function idOf(c, email) { if (c.user && c.user.email === email) return c.user.id; const u = await c.db.one('SELECT id FROM users WHERE email = ?1', email); return u ? u.id : 0; }
/** One person's own settings. The person whose world is being shown: the previewed person during a preview. */
export async function userMap(c, userId) {
  c.userMaps = c.userMaps || {};
  if (c.userMaps[userId]) return c.userMaps[userId];
  const out = {}; (await c.db.all('SELECT key, value FROM user_settings WHERE user_id = ?1', userId)).forEach((r) => { if (r.value !== '') out[r.key] = r.value; });
  return (c.userMaps[userId] = out);
}
/** The institution's settings with the viewed person's own choices laid over the top. */
export async function cfgFor(c) {
  const me = await whoIs(c), mine = await userMap(c, await idOf(c, me.email)), out = Object.assign({}, c.set);
  PERSONAL_KEYS.forEach((k) => { if (mine[k] !== undefined && mine[k] !== '') out[k] = mine[k]; });
  return out;
}
/** obj: { 'Priority Order': '...', ... } for the signed-in person. Only the personal keys are taken. */
export async function saveUserSetting(c, obj) {
  const m = {}; Object.keys(obj || {}).forEach((k) => { if (PERSONAL_KEYS.indexOf(k) > -1) m[k] = String(obj[k] === null || obj[k] === undefined ? '' : obj[k]).slice(0, 4000); });
  if (!Object.keys(m).length) return;
  await c.db.run(`INSERT INTO user_settings (user_id, key, value) SELECT ?2, j.key, j.value FROM json_each(?1) j WHERE true ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, JSON.stringify(m), c.user.id);
  if (c.userMaps) delete c.userMaps[c.user.id];
}

async function getSettings(c) {
  const me = await whoIs(c), cfg = await cfgFor(c), s = {};
  SHARED_KEYS.forEach((k) => { s[k] = cfg[k] === undefined ? '' : cfg[k]; });
  Object.keys(DEFAULTS).forEach((k) => { s[k] = (cfg[k] !== undefined && cfg[k] !== '') ? cfg[k] : DEFAULTS[k]; });
  if (!s['Dashboard Title']) s['Dashboard Title'] = 'Jamia tul Madinah Portal';
  const feats = {}; FEATURE_KEYS.forEach((k) => { feats[k] = hasFeature(me, k); });
  const out = { s: s, url: '', holidays: holOnly(await daysOff(c)).length, archLast: '', cats: {}, sharedCats: {}, personalKeys: PERSONAL_KEYS, features: feats, canEditShared: can(me, 'Settings') === 'edit', tz: TZ_LIST, dev: isDev(me) };
  for (const f of settingsExtras) Object.assign(out, (await f(c, me, cfg)) || {});
  return out;
}
/** Personal keys go to the person's own line; anything about the institution needs edit rights on Settings. */
async function saveSettings(c, obj) {
  const me = await whoIs(c), personal = {}, shared = {};
  Object.keys(obj || {}).forEach((k) => { if (PERSONAL_KEYS.indexOf(k) > -1) personal[k] = obj[k]; else if (SHARED_KEYS.indexOf(k) > -1 || extraShared[k]) shared[k] = String(obj[k] === null || obj[k] === undefined ? '' : obj[k]).slice(0, 4000); });
  if (Object.keys(shared).length) {
    if (can(me, 'Settings') !== 'edit') fail('You can only view Settings, not change it.', 403);
    if (shared['Your Time Zone'] !== undefined && !validTz(shared['Your Time Zone'])) fail('Choose a time zone from the list.');
    if (shared['Academic Year'] !== undefined) fail('The academic year is changed only by closing the year (Roles & Users, Close The Academic Year).');
    if (shared['Digest Hour'] !== undefined && !(Number(shared['Digest Hour']) >= 0 && Number(shared['Digest Hour']) <= 23)) fail('The digest hour is a number from 0 to 23.');
    await putShared(c, shared);
    await audit(c, 'settings.save', 'settings', '', null, shared, '');
  }
  if (Object.keys(personal).length) await saveUserSetting(c, personal);
  return true;
}
/** Institution settings other pages own and let the Settings page save: { 'Key': true }. */
export const extraShared = {};

/* ------------------------------------------------------------------ days off */
export const HOL_PROGS = [['isl', 'Islamic Studies'], ['ac', 'Academic Coursework'], ['pd', 'Personal Development'], ['bc', 'Behavior & Conduct']];
const progText = (progs) => (progs && progs.length ? HOL_PROGS.filter((p) => progs.indexOf(p[0]) > -1).map((p) => p[1]).join(', ') : '');
/** Every line: { id, start, end, campus ('ALL' or a campus), note, kind ('holiday' | 'excused'), progs (null: every programme) } */
export async function daysOff(c) {
  if (c.daysOff) return c.daysOff;
  const rows = await c.db.all('SELECT id, day, last_day, name, kind, campuses, programs FROM days_off ORDER BY day DESC, id DESC');
  return (c.daysOff = rows.map((r) => {
    const progs = String(r.programs || '').split(',').map((x) => x.trim()).filter(Boolean);
    return { id: r.id, start: r.day, end: r.last_day && r.last_day >= r.day ? r.last_day : r.day, campus: r.campuses || 'ALL', note: r.name || (r.kind === 'excused' ? 'Excused day' : 'Holiday'), kind: r.kind === 'excused' ? 'excused' : 'holiday',
      progs: r.kind === 'excused' && progs.length && progs.length < HOL_PROGS.length ? progs : null };
  }));
}
export const holOnly = (list) => (list || []).filter((h) => h.kind !== 'excused');
/** Does this line make the day off for that programme? prog '': only a line that covers everything does. */
export const holCovers = (h, prog) => h.kind !== 'excused' || !h.progs || (!!prog && h.progs.indexOf(prog) > -1);
export const holFor = (list, campus) => { const k = String(campus || '').trim().toUpperCase(); return list.filter((h) => { const x = String(h.campus || 'ALL').trim().toUpperCase(); return x === 'ALL' || x === '' || x === k; }); };
/** Why a day is off for a campus and programme: the line that makes it so, or null. prog: 'isl' | 'ac' | 'pd' | 'bc' | '' */
export function offLine(list, day, campus, prog) { return holFor(list, campus).filter((h) => h.start <= day && day <= h.end && holCovers(h, prog))[0] || null; }

async function holCampuses(c) { return (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY name')).map((r) => r.name); }
async function getHolidayList(c) {
  const me = await whoIs(c); requireFeature(me, 'settings.holidays', 'changing the holidays');
  const dev = isDev(me), rows = [], excused = [];
  (await daysOff(c)).forEach((h) => {
    const line = { row: h.id, start: h.start, end: h.end, campus: h.campus, note: h.note };
    if (h.kind === 'excused') { if (dev) { line.progs = h.progs; line.programs = progText(h.progs); excused.push(line); } }   // excused days are the Developer's: nobody else is sent them
    else rows.push(line);
  });
  const t = today(c), y = +t.slice(0, 4), m = +t.slice(5, 7);
  return { rows: rows, excused: excused, dev: dev, programs: HOL_PROGS.map((p) => ({ k: p[0], label: p[1] })), campuses: await holCampuses(c), synced: '', from: (m >= 7 ? y : y - 1) + '-07-01' };
}
/** h: { start, end, campus, note, kind, programs }. kind 'excused' adds an EXCUSED DAY instead of a holiday, and only the Developer may. */
async function addHoliday(c, h) {
  const me = await whoIs(c); requireFeature(me, 'settings.holidays', 'changing the holidays'); h = h || {};
  const excused = /^\s*exc/i.test(String(h.kind || '')), what = excused ? 'An excused stretch' : 'A holiday';
  if (excused && !isDev(me)) fail('Only the Developer can add or remove excused days.', 403);
  const a = String(h.start || ''), b = String(h.end || '');
  if (!isDay(a) || (b && !isDay(b))) fail('Choose a valid start date, and an end date if it lasts more than one day.');
  if (b && b < a) fail('The end date is before the start date.');
  if (b && (Date.parse(b) - Date.parse(a)) / 864e5 > 61) fail(what + ' can be at most 62 days long. Add a longer one in parts.');
  const campus = clean(h.campus || 'ALL', 60), list = await holCampuses(c);
  if (campus !== 'ALL' && list.indexOf(campus) < 0) fail('Choose a campus from the list, or All campuses.');
  const note = clean(h.note, 120);
  if (!note) fail(excused ? 'Give the reason, for example Staff Training Day.' : 'Give the holiday a name, for example Eid al-Adha.');
  const end = b && b > a ? b : ''; let ptext = '';
  if (excused) {
    const asked = Array.isArray(h.programs) ? h.programs.map(String) : null, known = HOL_PROGS.map((p) => p[0]);
    if (asked && asked.some((k) => known.indexOf(k) < 0)) fail('Choose the programs from the list.');
    if (asked && !asked.length) fail('Choose at least one program, or leave them all ticked.');
    ptext = asked && asked.length < known.length ? known.filter((k) => asked.indexOf(k) > -1).join(',') : '';   // all of them: every programme, kept as an empty cell
    const twin = await c.db.one(`SELECT id FROM days_off WHERE kind = 'excused' AND day = ?1 AND last_day = ?2 AND campuses = ?3 COLLATE NOCASE AND programs = ?4`, a, end, campus === 'ALL' ? '' : campus, ptext);
    if (twin) fail('Those days are already on the excused list for ' + (campus === 'ALL' ? 'all campuses' : campus) + (ptext ? ' (' + progText(ptext.split(',')) + ')' : '') + '.');
  }
  const made = await c.db.run('INSERT INTO days_off (day, last_day, name, kind, campuses, programs, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)', a, end, note, excused ? 'excused' : 'holiday', campus === 'ALL' ? '' : campus, ptext, me.email, nowIso(c.now));
  await audit(c, excused ? 'excused.add' : 'holiday.add', 'days_off', String(made.id), null, { start: a, end: end, campus: campus, note: note, programs: ptext }, '');
  c.daysOff = null; for (const f of daysOffChanged) await f(c, excused);
  return { sync: null };
}
async function deleteHoliday(c, row, start) {
  const me = await whoIs(c); requireFeature(me, 'settings.holidays', 'changing the holidays');
  const h = await c.db.one('SELECT * FROM days_off WHERE id = ?1', Number(row) || 0);
  if (!h || h.day !== String(start)) fail('That line was changed by someone else a moment ago. Refresh and try again.');
  if (h.kind === 'excused' && !isDev(me)) fail('Only the Developer can add or remove excused days.', 403);
  await c.db.run('DELETE FROM days_off WHERE id = ?1', h.id);
  await audit(c, h.kind === 'excused' ? 'excused.delete' : 'holiday.delete', 'days_off', String(h.id), { start: h.day, end: h.last_day, campus: h.campuses || 'ALL', note: h.name, programs: h.programs }, null, '');
  c.daysOff = null; for (const f of daysOffChanged) await f(c, h.kind === 'excused');
  return { sync: null };
}
/** Work other pages add to: what must be worked out again when the list of days off changes. Each: async (c, excused) => ... */
export const daysOffChanged = [];

register({
  getSettings: { rule: ['Settings', 'view'], run: getSettings },
  saveSettings: { rule: ['Settings', 'view'], write: true, run: saveSettings },
  getHolidayList: { rule: ['Settings', 'view'], run: getHolidayList },
  addHoliday: { rule: ['Settings', 'view'], write: true, run: addHoliday },
  deleteHoliday: { rule: ['Settings', 'view'], write: true, run: deleteHoliday },
  syncHolidaysNow: { rule: ['Settings', 'view'], write: true, run: async (c) => { requireFeature(await whoIs(c), 'settings.holidays', 'changing the holidays'); return null; } }
});
