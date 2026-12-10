/* ANNOUNCEMENTS. Each one is a line in the announcements table and also writes its own entries into the Planner, tied to it
 * by the id prefix an_<id>_ . Changing an announcement rebuilds those entries; removing it removes them.
 *
 * WHO IT REACHES (the Planner, the Action Center and this list all use the same audience text):
 *   All years      everyone at the chosen campuses from the poster's rank down, staff and students.
 *   Some years     only the students of those years at those campuses. Staff are not in it unless named.
 *   Also show to   people the poster names: they see it whatever the rest says, above the poster too.
 * The poster always sees their own. A poster tied to a campus never reaches past it.
 * Only the poster, or someone in a higher role, may change or remove an announcement.
 */
import { fail, clean, cleanText, isDay, addDays } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, hasFeature, myCampuses, myGrade, roleData, allUsers, isStudentRole } from '../core/roles.mjs';
import { sameGrade, today, JAMIA_GRADES } from '../core/school.mjs';
import { stamp } from './gradebook.mjs';
import { audienceOk, changeTest, viewedId, userNames, sharedCats } from './planner.mjs';

const CAT = 'Announcements', COLOR = '#0f766e';
const split = (s) => String(s || '').split('|').map((x) => x.trim()).filter(Boolean);
/** [[start, end], ...] from a list of single days: days that follow each other become one stretch. */
function ranges(keys) {
  const u = Array.from(new Set(keys)).sort(), out = [];
  u.forEach((k) => { const last = out[out.length - 1]; if (last && addDays(last[1], 1) === k) last[1] = k; else out.push([k, k]); });
  return out;
}
/** The days an announcement runs. With no dates chosen: from the day it was saved until the deadline, or just that day. */
function rangesFor(dates, deadline, savedKey) {
  if (dates.length) return ranges(dates);
  const dl = String(deadline || '').slice(0, 10);
  if (dl && dl > savedKey) return [[savedKey, dl]];
  return [[dl || savedKey, dl || savedKey]];
}
const statusOf = (rs, t) => (rs.some((r) => t >= r[0] && t <= r[1]) ? 'running' : rs.some((r) => r[0] > t) ? 'upcoming' : 'ended');
async function campusList(c) { return (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id')).map((r) => r.name); }
const gradeList = () => JAMIA_GRADES.concat(['Alumni']);                // "Alumni" is an audience of its own: graduates only see what names them

/** Staff the poster may add by name: active people who are not students, at the poster's campus or over every campus. */
async function people(c, me) {
  const rd = await roleData(c), mine = myCampuses(me), out = [];
  (await allUsers(c)).forEach((u) => {
    if (!u.active || u.email === me.email || u.email === me.realEmail) return;
    const rs = u.roles.map((n) => rd.byName[n.toLowerCase()]).filter((r) => r && r.active);
    if (!rs.length || rs.every(isStudentRole)) return;
    if (mine.length && !rs.some((r) => !r.campus || mine.indexOf(r.campus) > -1)) return;
    const top = rs.slice().sort((a, b) => a.level - b.level)[0];
    out.push({ email: u.email, name: u.name || u.email, role: top.role, level: top.level });
  });
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}
function audienceFor(a, me) {
  const level = me.level || 1, ownToo = hasFeature(me, 'announce.includeOwnRole'), mine = myCampuses(me);
  const parts = ['fromlevel:' + (ownToo ? level : level + 1)];
  let camps = a.campuses.length === 1 && a.campuses[0] === 'ALL' ? [] : a.campuses.slice();
  if (mine.length) camps = camps.length ? camps.filter((x) => mine.indexOf(x) > -1) : mine.slice();
  if (camps.length) parts.push('campus:' + camps.join(','));
  const grades = a.grades.filter((g) => g && g !== 'ALL');
  if (grades.length && !(a.grades.length === 1 && a.grades[0] === 'ALL')) parts.push('grade:' + grades.join(','), 'students');   // only those students: staff see it when named below
  if (a.also.length) parts.push('also:' + a.also.join(','));
  return parts.join('|');
}
function expand(dates) {
  const out = [];
  split(dates).forEach((p) => { const a = p.split('..'), s = a[0], e = a[1] || a[0]; if (!isDay(s) || !isDay(e)) return; for (let d = s, n = 0; d <= e && n < 400; d = addDays(d, 1), n++) out.push(d); });
  return out;
}
async function getAnnouncements(c) {
  const me = await whoIs(c), t = today(c), myId = await viewedId(c, me), may = await changeTest(c), names = await userNames(c), mine = myCampuses(me), grade = myGrade(me), top = me.isOwner || me.level <= 1;
  const byMail = {}; (await c.db.all('SELECT email, name FROM users')).forEach((u) => { byMail[String(u.email).toLowerCase()] = u.name || u.email; });
  const items = [];
  for (const r of await c.db.all('SELECT * FROM announcements ORDER BY posted DESC')) {
    const campuses = split(r.campuses), grades = split(r.grades), dates = expand(r.dates), rs = rangesFor(dates, r.deadline, (r.updated || r.posted || t).slice(0, 10)), also = split(r.also).map((x) => x.toLowerCase());
    if (mine.length && campuses.indexOf('ALL') < 0 && !campuses.some((x) => mine.indexOf(x) > -1)) continue;                       // a campus role: what reaches its campus
    if (grade && grades.length && grades.indexOf('ALL') < 0 && !grades.some((g) => sameGrade(g, grade))) continue;                 // a student: what is for his year
    if (!top && r.audience && r.by_id !== myId && !audienceOk(r.audience, me)) continue;                                           // the same audience the Planner uses
    const locked = !(await may(r.by_id)), o = { id: r.id, title: r.title, message: r.message, campuses: campuses, grades: grades, deadline: r.deadline, dates: dates, ranges: rs, status: statusOf(rs, t), posted: r.posted, updated: r.updated,
      locked: locked, postedBy: r.by_id ? (names[r.by_id] || '') : '', alsoNames: also.map((e) => byMail[e] || e) };
    if (!locked) o.also = also;                                         // the addresses only go to someone who may change it
    items.push(o);
  }
  const all = await campusList(c), out = { today: t, scoped: !!(mine.length || grade), grade: grade, campuses: mine.length ? all.filter((x) => mine.indexOf(x) > -1) : all,
    grades: grade ? gradeList().filter((g) => sameGrade(g, grade)) : gradeList(), items: items, bad: [] };
  if (can(me, 'Announcements') === 'edit') out.people = await people(c, me);
  return out;
}
/** a: { id?, title, message, campuses: [...] | ['ALL'], grades: [...] | ['ALL'], deadline: '' | 'yyyy-mm-dd' | 'yyyy-mm-ddThh:mm', dates: [...], also: [emails] } */
async function saveAnnouncement(c, a) {
  const me = await whoIs(c), myId = await viewedId(c, me); a = a || {};
  const title = clean(a.title, 200), msg = cleanText(a.message, 5000), dl = clean(a.deadline, 20);
  if (!title) fail('Give the announcement a title.');
  if (!msg) fail('Write the announcement message.');
  if (dl && (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(dl) || !isDay(dl.slice(0, 10)))) fail('The deadline is not a valid date.');
  const campusOk = await campusList(c), gradeOk = gradeList(), myScope = myCampuses(me);
  let campuses = (Array.isArray(a.campuses) ? a.campuses : []).map(String); const grades = (Array.isArray(a.grades) ? a.grades : []).map(String);
  if (myScope.length && campuses.indexOf('ALL') >= 0) campuses = myScope.slice();       // "All campuses" from a campus role means that campus, nothing wider
  const allC = campuses.indexOf('ALL') >= 0, allG = grades.indexOf('ALL') >= 0;
  if (!allC && !campuses.length) fail('Choose at least one campus.');
  if (!allG && !grades.length) fail('Choose at least one grade.');
  if (!allC && campuses.some((x) => campusOk.indexOf(x) < 0)) fail('One of the campuses is not on the campus list.');
  if (myScope.length && !allC) { const outside = campuses.filter((x) => myScope.indexOf(x) < 0); if (outside.length) fail('Your role only covers ' + myScope.join(', ') + ', so you cannot post to ' + outside.join(', ') + '.', 403); }
  if (!allG && grades.some((g) => gradeOk.indexOf(g) < 0)) fail('One of the grades is not on the list.');
  const dates = Array.from(new Set((Array.isArray(a.dates) ? a.dates : []).map(String))).sort();
  if (dates.length > 366) fail('That is more than a year of days. Choose fewer dates.');
  if (dates.some((k) => !isDay(k))) fail('One of the dates is not valid.');
  const known = {}; (await people(c, me)).forEach((p) => { known[p.email] = 1; });
  const also = Array.from(new Set((Array.isArray(a.also) ? a.also : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean)));
  const stray = also.filter((x) => !known[x]); if (stray.length) fail('Only staff you can see in the list can be added: ' + stray.join(', '));
  if (also.length > 60) fail('Add at most 60 people by name.');
  const now = stamp(c), savedKey = now.slice(0, 10), one = { title: title, message: msg, campuses: allC ? ['ALL'] : campuses, grades: allG ? ['ALL'] : grades, deadline: dl, dates: dates, also: also };
  const dateText = ranges(dates).map((r) => (r[0] === r[1] ? r[0] : r[0] + '..' + r[1])).join('|');
  let id = /^n[0-9]{13,24}$/.test(String(a.id || '')) ? String(a.id) : '', old = id ? await c.db.one('SELECT * FROM announcements WHERE id = ?1', id) : null;
  // An identical announcement that already exists is updated, never added a second time, whatever the page sent.
  if (!old) { const same = await c.db.one('SELECT * FROM announcements WHERE title = ?1 AND message = ?2 AND campuses = ?3 AND grades = ?4 AND deadline = ?5 AND dates = ?6', title, msg, one.campuses.join('|'), one.grades.join('|'), dl, dateText); if (same) { old = same; id = same.id; } }
  if (old && !(await (await changeTest(c))(old.by_id))) fail('That announcement was posted by ' + ((await userNames(c))[old.by_id] || 'someone else') + '. Only they, or someone in a higher role, can change it.', 403);
  if (!id) id = 'n' + c.now + String(Math.floor(Math.random() * 900) + 100);
  const aud = audienceFor(one, me), by = old ? old.by_id : myId;
  // its Planner entries: one for each stretch of days, and one on the deadline when the days were chosen by hand
  const cats = await sharedCats(c), find = (n) => Object.keys(cats).filter((k) => k.toLowerCase() === n.toLowerCase())[0];
  const cat = find(CAT) || CAT, dueCat = find('Deadline') || cat, dlKey = dl.slice(0, 10), dlTime = dl.length > 10 ? dl.slice(11, 16) : '';
  const who = (allC ? 'All campuses' : campuses.join(', ')) + ' | ' + (allG ? 'All grades' : grades.join(', '));
  const notes = msg + '\n\nFor: ' + who + (dl ? '\nDeadline: ' + dlKey + (dlTime ? ' ' + dlTime : '') : ''), evs = [];
  rangesFor(dates, dl, savedKey).forEach((r, i) => evs.push({ id: 'an_' + id + '_' + (i + 1), t: 'Announcement: ' + title, c: cat, s: r[0], e: r[1] > r[0] ? addDays(r[1], 1) : '' }));   // an all-day span ends the day after its last day
  if (dates.length && dlKey) evs.push({ id: 'an_' + id + '_d', t: 'Due: ' + title + (dlTime ? ' (' + dlTime + ')' : ''), c: dueCat, s: dlKey, e: '' });
  const st = [
    c.db.st(`INSERT INTO announcements (id, title, message, campuses, grades, deadline, dates, posted, by_id, also, audience) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, message = excluded.message, campuses = excluded.campuses, grades = excluded.grades, deadline = excluded.deadline, dates = excluded.dates, updated = excluded.posted,
        also = excluded.also, audience = excluded.audience`, [id, title, msg, one.campuses.join('|'), one.grades.join('|'), dl, dateText, now, by, also.join('|'), aud]),
    c.db.st(`DELETE FROM events WHERE id LIKE ?1 ESCAPE '\\'`, ['an\\_' + id + '\\_%']),
    c.db.st(`INSERT INTO events (id, title, category, start, end, all_day, notes, owner_id, audience, by_id, created_at) SELECT value->>'id', value->>'t', value->>'c', value->>'s', value->>'e', 1, ?2, 0, ?3, ?4, ?5 FROM json_each(?1)`, [JSON.stringify(evs), notes, aud, by, now])
  ];
  if (!find(CAT)) st.push(c.db.st('INSERT OR IGNORE INTO categories (name, color, sort) VALUES (?1, ?2, 99)', [CAT, COLOR]));
  await c.db.batch(st); c.sharedCats = null; c.userNames = null;
  return { id: id, all: await getAnnouncements(c) };
}
async function deleteAnnouncement(c, id) {
  id = String(id || ''); const old = await c.db.one('SELECT id, by_id FROM announcements WHERE id = ?1', id);
  if (old && !(await (await changeTest(c))(old.by_id))) fail('That announcement was posted by ' + ((await userNames(c))[old.by_id] || 'someone else') + '. Only they, or someone in a higher role, can remove it.', 403);
  if (!/^[A-Za-z0-9]+$/.test(id)) return true;
  await c.db.batch([c.db.st('DELETE FROM announcements WHERE id = ?1', [id]), c.db.st(`DELETE FROM events WHERE id LIKE ?1 ESCAPE '\\'`, ['an\\_' + id + '\\_%'])]);   // its Planner entries go too
  return true;
}

register({
  getAnnouncements: { rule: ['Announcements', 'view'], run: getAnnouncements },
  saveAnnouncement: { rule: ['Announcements', 'edit'], run: saveAnnouncement },
  deleteAnnouncement: { rule: ['Announcements', 'edit'], run: deleteAnnouncement }
});
