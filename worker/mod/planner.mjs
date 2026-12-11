/* THE PLANNER: each person's own calendar and to-do list, and the entries shared with others.
 *
 *   - An entry with an owner is that person's alone. A SHARED entry (owner_id 0) is seen by its maker and by everyone in its
 *     audience, as long as their role may see shared entries at all.
 *   - AUDIENCE is a short text of parts joined by | : role:A,B   campus:X,Y   program:Jamia   grade:1st Grade   fromlevel:4
 *     students   also:someone@x  . Every part must fit the reader (audienceOk). A person named under also: always sees it.
 *     A shared entry made on the Planner can only name roles within its maker's reach.
 *   - Only the maker of a shared entry, or someone in a higher role, may change or remove it.
 *   - Nothing is archived away: finished months simply stay in the table.
 */
import { fail, clean, cleanText, nowIso } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, hasFeature, requireFeature, roleData, allUsers, levelOf } from '../core/roles.mjs';
import { sameGrade, today } from '../core/school.mjs';
import { cfgFor, userMap, saveUserSetting, daysOff, holOnly, settingsExtras, DEFAULTS } from './settings.mjs';
import { reachOf, purgeHooks } from './rolesadmin.mjs';

/* ------------------------------------------------------------------ categories: the shared list, recoloured and extended by each person */
const pairs = (v) => { const out = {}; String(v || '').split('|').forEach((p) => { const i = p.indexOf('='); if (i < 1) return; const k = p.slice(0, i).trim(), col = p.slice(i + 1).trim(); if (k && /^#[0-9a-fA-F]{3,8}$/.test(col)) out[k] = col; }); return out; };
export async function sharedCats(c) { if (!c.sharedCats) { const m = {}; (await c.db.all('SELECT name, color FROM categories ORDER BY sort, name')).forEach((r) => { m[r.name] = r.color; }); c.sharedCats = m; } return c.sharedCats; }   // filled first, kept second: work that runs side by side never sees it half-filled
export async function catsFor(c, cfg) {
  const base = Object.assign({}, await sharedCats(c)), extra = pairs(cfg['Extra Categories']), mine = pairs(cfg['Category Colors']);
  Object.keys(extra).forEach((k) => { base[k] = extra[k]; });
  Object.keys(mine).forEach((k) => { if (base[k] !== undefined) base[k] = mine[k]; });
  return base;
}
settingsExtras.push(async (c, me, cfg) => ({ cats: await catsFor(c, cfg), sharedCats: await sharedCats(c) }));
/** list: [{ name, color, old }]. With "settings.categoriesShared" the shared list is replaced (and a renamed category follows on every entry);
 *  otherwise the person's own colours and extra categories are kept, over the shared names. */
async function saveCategories(c, list) {
  const me = await whoIs(c); list = (Array.isArray(list) ? list : []).map((x) => ({ name: clean(x && x.name, 60), color: String((x && x.color) || '').trim(), old: clean(x && x.old, 60) })).filter((x) => x.name);
  if (list.length > 60) fail('That is too many categories.');
  if (list.some((x) => !/^#[0-9a-fA-F]{3,8}$/.test(x.color))) fail('Choose a colour for every category.');
  if (list.some((x) => /[|=]/.test(x.name))) fail('A category name cannot contain | or =.');
  const seen = {}; list.forEach((x) => { const k = x.name.toLowerCase(); if (seen[k]) fail('"' + x.name + '" is in the list twice.'); seen[k] = 1; });
  if (!hasFeature(me, 'settings.categoriesShared')) {
    requireFeature(me, 'settings.categories', 'changing categories');
    const base = await sharedCats(c), mine = [], extra = [];
    list.forEach((x) => { if (base[x.name] !== undefined) { if (base[x.name] !== x.color) mine.push(x.name + '=' + x.color); } else extra.push(x.name + '=' + x.color); });
    await saveUserSetting(c, { 'Category Colors': mine.join('|'), 'Extra Categories': extra.join('|') });
    return true;
  }
  if (can(me, 'Settings') !== 'edit') fail('You can only view Settings, not change it.', 403);
  const st = [c.db.st('DELETE FROM categories')];
  if (list.length) st.push(c.db.st(`INSERT INTO categories (name, color, sort) SELECT value->>'name', value->>'color', key FROM json_each(?1)`, [JSON.stringify(list)]));
  const ren = list.filter((x) => x.old && x.old !== x.name);
  if (ren.length) st.push(c.db.st(`UPDATE events SET category = (SELECT value->>'name' FROM json_each(?1) WHERE value->>'old' = events.category) WHERE category IN (SELECT value->>'old' FROM json_each(?1))`, [JSON.stringify(ren)]),
    c.db.st(`UPDATE todos SET category = (SELECT value->>'name' FROM json_each(?1) WHERE value->>'old' = todos.category) WHERE category IN (SELECT value->>'old' FROM json_each(?1))`, [JSON.stringify(ren)]));
  await c.db.batch(st); c.sharedCats = null;
  return true;
}

/* ------------------------------------------------------------------ who may see a shared entry */
export function audienceOk(spec, me) {
  const s = String(spec || '').trim(), alum = !!(me && me.alumni); if (!s) return !alum;
  const mail = String((me && me.email) || '').toLowerCase(), parts = s.split('|');
  const also = parts.filter((p) => /^\s*also:/i.test(p))[0];
  if (also && mail && also.replace(/^\s*also:/i, '').split(',').some((x) => x.trim().toLowerCase() === mail)) return true;   // named by the poster
  const part = (k) => { const p = parts.filter((x) => x.trim().toLowerCase().indexOf(k + ':') === 0)[0]; return p ? p.slice(p.indexOf(':') + 1).split(',').map((x) => x.trim()).filter(Boolean) : null; };
  if (alum) {                                                           // a graduate sees a shared entry only when it is addressed to Alumni by name (and reaches their campus)
    const g = part('grade'), k = part('campus');
    if (!g || !g.some((x) => x.toLowerCase() === 'alumni')) return false;
    return !k || !me.campuses.length || me.campuses.some((x) => k.indexOf(x) > -1);
  }
  return parts.every((p) => {
    if (p.trim().toLowerCase() === 'students') return me.rowScope === 'own';   // for students only: staff are not in it unless named
    const i = p.indexOf(':'); if (i < 1) return true;
    const kind = p.slice(0, i).trim().toLowerCase(), list = p.slice(i + 1).split(',').map((x) => x.trim()).filter(Boolean);
    if (kind === 'also') return true;
    if (kind === 'fromlevel') return me.level >= (Number(list[0]) || 0);       // the poster's rank and everything under it
    if (kind === 'campus') return !me.campuses.length || me.campuses.some((x) => list.indexOf(x) > -1);
    if (kind === 'program') return !me.programs.length || me.programs.some((x) => list.indexOf(x) > -1);
    if (kind === 'role') return me.roles.some((r) => list.some((x) => x.toLowerCase() === r.toLowerCase()));
    if (kind === 'grade') return !(me.rowScope === 'own' && me.grade) || list.some((g) => sameGrade(g, me.grade));   // only a student is narrowed by year
    return true;
  });
}
/** The id of the person whose planner is being shown (the previewed person during a preview; 0 when a role is previewed). */
export async function viewedId(c, me) {
  if (c.user && c.user.email === me.email) return c.user.id;
  const u = await c.db.one('SELECT id FROM users WHERE email = ?1', me.email); return u ? u.id : 0;
}
/** May the signed-in person change something this person made? Their own, or anyone's from a higher role. -> (userId) => boolean */
export async function changeTest(c) {
  const me = await whoIs(c), myId = await viewedId(c, me), top = me.isOwner || me.level <= 1; let levels = null;
  return async (byId) => {
    if (byId && byId === myId) return true;
    if (top) return true;
    if (!byId) return false;
    if (!levels) { const rd = await roleData(c), by = {}; (await allUsers(c)).forEach((u) => { by[u.id] = levelOf(u, rd); }); levels = by; }
    return me.level < (levels[byId] === undefined ? 99 : levels[byId]);
  };
}
export async function userNames(c) { if (!c.userNames) { const m = {}; (await c.db.all('SELECT id, name, email FROM users')).forEach((u) => { m[u.id] = u.name || u.email; }); c.userNames = m; } return c.userNames; }   // filled first, kept second: work that runs side by side never sees it half-filled
/** Every entry this person's planner shows: their own, the shared ones they made, and the shared ones that are for them. */
export async function visibleEvents(c, me, myId) {
  const sharedOk = hasFeature(me, 'planner.shared');
  const rows = await c.db.all('SELECT * FROM events WHERE owner_id = ?1 OR owner_id = 0', myId || -1);
  return rows.filter((e) => (e.owner_id ? true : (myId && e.by_id === myId) || (sharedOk && audienceOk(e.audience, me))));
}
/* Does a repeating entry fall on a day? The same reading of the repeat rule the calendar on the page makes. dayMs, startMs: UTC midnight. */
function dayHit(m, startMs, dayMs) {
  if (dayMs < startMs) return false;
  const d = new Date(dayMs), s = new Date(startMs), n = +m.INTERVAL || 1, DOW = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  if (m.UNTIL && dayMs > Date.UTC(+m.UNTIL.slice(0, 4), +m.UNTIL.slice(4, 6) - 1, +m.UNTIL.slice(6, 8))) return false;
  const days = Math.round((dayMs - startMs) / 864e5), dom = d.getUTCDate(), dim = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const mdiff = (d.getUTCFullYear() - s.getUTCFullYear()) * 12 + d.getUTCMonth() - s.getUTCMonth();
  const by = (m.BYDAY || '').split(',').filter(Boolean), bmd = (m.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const byHit = by.some((x) => { const g = x.match(/^(-?\d+)?([A-Z]{2})$/); if (!g || g[2] !== DOW[d.getUTCDay()]) return false; if (!g[1]) return true; const k = +g[1]; return k > 0 ? Math.ceil(dom / 7) === k : Math.floor((dim - dom) / 7) + 1 === -k; });
  if (m.FREQ === 'DAILY') return days % n === 0;
  if (m.FREQ === 'WEEKLY') return Math.floor((days + s.getUTCDay()) / 7) % n === 0 && (by.length ? byHit : d.getUTCDay() === s.getUTCDay());
  if (m.FREQ === 'MONTHLY') { if (mdiff % n) return false; if (bmd.length) return bmd.some((k) => (k > 0 ? dom === k : dom === dim + k + 1)); return by.length ? byHit : dom === s.getUTCDate(); }
  if (m.FREQ === 'YEARLY') return (d.getUTCFullYear() - s.getUTCFullYear()) % n === 0 && d.getUTCMonth() === s.getUTCMonth() && dom === s.getUTCDate();
  return false;
}
/** e: an events line. day: 'yyyy-mm-dd'. */
export function occursOn(e, day) {
  const s = String(e.start || '').slice(0, 10); if (!s) return false;
  const ms = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)), end = String(e.end || '').slice(0, 10);
  if (!e.rrule) return end && end > s ? (e.all_day ? s <= day && day < end : s <= day && day <= end) : s === day;
  if (String(e.exceptions || '').split(',').filter(Boolean).some((x) => x.slice(0, 10) === day)) return false;
  const m = {}; String(e.rrule).split(';').filter(Boolean).forEach((x) => { const p = x.split('='); m[p[0]] = p[1]; });
  const startMs = ms(s), dayMs = ms(day);
  if (!m.COUNT) return dayHit(m, startMs, dayMs);
  let n = 0; for (let t = startMs; t <= dayMs && n <= +m.COUNT; t += 864e5) if (dayHit(m, startMs, t) && ++n > +m.COUNT) return false;
  return dayHit(m, startMs, dayMs);
}
export const MANAGED = '(Managed in the Announcements tab. Edit or delete it there.)';

async function getPlanner(c) {
  const me = await whoIs(c), myId = await viewedId(c, me), canShare = hasFeature(me, 'planner.editShared'), events = [];
  // The Planner is asked for more often than anything else. Its separate lists are fetched side by side, so the answer
  // takes as long as the slowest of them and not all of them added together.
  const [cfg, names, may, rows, todos, off] = await Promise.all([cfgFor(c), userNames(c), changeTest(c), visibleEvents(c, me, myId),
    myId ? c.db.all('SELECT id, text, done, sort, date, category FROM todos WHERE user_id = ?1 ORDER BY sort, id', myId) : [], daysOff(c), sharedCats(c)]);
  for (const e of rows) {
    const shared = !e.owner_id, mine = e.by_id === myId;
    let notes = e.notes || ''; if (String(e.id).indexOf('an_') === 0 && mine) notes = notes.replace(/\s+$/, '') + '\n' + MANAGED;
    events.push({ ID: e.id, Title: e.title, Category: e.category, Start: e.start, End: e.end, AllDay: !!e.all_day, RRULE: e.rrule, Exceptions: e.exceptions, Notes: notes, Owner: shared ? 'ALL' : me.email, Audience: e.audience,
      From: e.by_id && !mine ? (names[e.by_id] || '') : '', Lock: shared && !(canShare && (await may(e.by_id))) ? true : undefined });
  }
  const g = (k) => ((cfg[k] !== undefined && cfg[k] !== '') ? cfg[k] : DEFAULTS[k]);
  const out = { view: g('Default View') || 'Month', weekStart: g('Week Starts On') || 'Sunday', refresh: +g('Refresh Seconds') || 60, style: g('Event Style'), maxEvents: g('Max Events Per Day'),
    priority: cfg['Priority Order'] || '', legacyPriority: g('Priority Categories'), holidayColor: g('Holiday Color'), showHolidays: g('Show Holidays') };
  return { events: events, cats: await catsFor(c, cfg), todos: todos.map((t) => ({ ID: t.id, Text: t.text, Done: !!t.done, Order: t.sort, Date: t.date, Category: t.category })), cfg: out,
    me: { email: me.email, level: me.level, canShare: canShare, tools: hasFeature(me, 'planner.tools'), sharedOk: hasFeature(me, 'planner.shared'), roles: me.roles, readOnly: !!me.readOnly, canEdit: can(me, 'Planner') === 'edit',
      previewing: me.previewing || '', reach: reachOf(me, await roleData(c)) },
    holidays: holOnly(off), holBad: 0, today: today(c) };
}
/** A shared entry may only name roles within the sender's reach. With no role: part, it goes to everyone within reach, never to everyone. */
async function clampAudience(c, spec, me) {
  const s = String(spec || '').trim(), ok = {}; reachOf(me, await roleData(c)).forEach((r) => { ok[r.role.toLowerCase()] = r.role; });
  let touched = false;
  const parts = (s ? s.split('|') : []).map((part) => {
    const i = part.indexOf(':'); if (i < 1 || part.slice(0, i).trim().toLowerCase() !== 'role') return part;
    touched = true;
    const kept = part.slice(i + 1).split(',').map((x) => ok[x.trim().toLowerCase()]).filter(Boolean);
    if (!kept.length) fail('None of the chosen roles are within your reach.');
    return 'role:' + kept.join(',');
  }).filter((p) => !/^\s*(also|fromlevel|students)\b/i.test(p));     // those parts belong to announcements, which work them out themselves
  return touched ? parts.join('|') : ['role:' + Object.keys(ok).map((k) => ok[k]).join(',')].concat(parts).join('|');
}
const okWhen = (v) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(v || ''));
async function owned(c, me, myId, e) {
  if (e.owner_id) { if (e.owner_id !== myId) fail('That planner entry belongs to someone else.', 403); return; }
  if (String(e.id).indexOf('an_') === 0) fail('That entry belongs to an announcement. Change it on the Announcements page.');
  requireFeature(me, 'planner.editShared', 'changing shared planner entries');
  if (!(await (await changeTest(c))(e.by_id))) fail('That entry was shared by ' + ((await userNames(c))[e.by_id] || 'someone else') + '. Only they, or someone in a higher role, can change it.', 403);
}
/** e: { ID, Title, Category, Start, End, AllDay, RRULE, Exceptions, Notes, Shared | Owner 'ALL', Audience } */
async function saveEvent(c, e) {
  const me = await whoIs(c), myId = await viewedId(c, me); e = e || {};
  const id = clean(e.ID, 60); if (!/^[A-Za-z0-9_-]{4,60}$/.test(id) || id.indexOf('an_') === 0) fail('That entry has no usable id. Open the form again.');
  const title = clean(e.Title, 200); if (!title) fail('Give the entry a title.');
  const start = String(e.Start || ''), end = String(e.End || '');
  if (!okWhen(start)) fail('Choose when it starts.'); if (end && !okWhen(end)) fail('The end is not a valid date.');
  const rrule = clean(e.RRULE, 300); if (rrule && !/^[A-Z]+=[A-Z0-9,+-]+(;[A-Z]+=[A-Z0-9,+-]+)*$/.test(rrule)) fail('The repeat rule is not valid.');
  const wantShared = e.Shared === true || String(e.Owner || '').toLowerCase() === 'all';
  let aud = '';
  if (wantShared) { requireFeature(me, 'planner.editShared', 'adding shared planner entries'); aud = (await clampAudience(c, String(e.Audience || '').slice(0, 2000), me)); }
  const old = await c.db.one('SELECT * FROM events WHERE id = ?1', id), at = nowIso(c.now);
  if (old) await owned(c, me, myId, old);
  const vals = [id, title, clean(e.Category, 60), start, end, e.AllDay === true || e.AllDay === 'TRUE' ? 1 : 0, rrule, clean(e.Exceptions, 4000), cleanText(e.Notes, 5000), wantShared ? 0 : myId, aud];
  if (old) await c.db.run('UPDATE events SET title = ?2, category = ?3, start = ?4, end = ?5, all_day = ?6, rrule = ?7, exceptions = ?8, notes = ?9, owner_id = ?10, audience = ?11, updated_at = ?12 WHERE id = ?1', ...vals, at);
  else await c.db.run('INSERT INTO events (id, title, category, start, end, all_day, rrule, exceptions, notes, owner_id, audience, by_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)', ...vals, myId, at);
  return null;
}
async function deleteEvent(c, id) {
  const me = await whoIs(c), myId = await viewedId(c, me), old = await c.db.one('SELECT * FROM events WHERE id = ?1', String(id || ''));
  if (!old) return null;
  await owned(c, me, myId, old); await c.db.run('DELETE FROM events WHERE id = ?1', old.id);
  return null;
}
/** Takes one day out of a repeating entry. */
async function addException(c, id, key) {
  const me = await whoIs(c), myId = await viewedId(c, me), old = await c.db.one('SELECT * FROM events WHERE id = ?1', String(id || ''));
  if (!old) return null;
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(key || ''))) fail('That day is not valid.');
  await owned(c, me, myId, old);
  const list = String(old.exceptions || '').split(',').filter(Boolean); if (list.indexOf(key) < 0) list.push(key);
  await c.db.run('UPDATE events SET exceptions = ?2, updated_at = ?3 WHERE id = ?1', old.id, list.join(',').slice(0, 4000), nowIso(c.now));
  return null;
}
/** Replaces the signed-in person's own to-do list. list: [{ ID, Text, Done, Date, Category }] in order. */
async function saveTodos(c, list) {
  const me = await whoIs(c), myId = await viewedId(c, me); if (!myId) fail('Sign in as yourself to keep a to-do list.');
  const rows = (Array.isArray(list) ? list : []).slice(0, 500).map((t, i) => ({ id: clean(t && t.ID, 60) || 't' + i, text: clean(t && t.Text, 500), done: t && t.Done === true ? 1 : 0, sort: i, date: clean(t && t.Date, 20), cat: clean(t && t.Category, 60) })).filter((t) => t.text);
  const js = JSON.stringify(rows);
  await c.db.batch([
    c.db.st(`DELETE FROM todos WHERE user_id = ?2 AND id NOT IN (SELECT value->>'id' FROM json_each(?1))`, [js, myId]),
    c.db.st(`INSERT INTO todos (user_id, id, text, done, sort, date, category) SELECT ?2, value->>'id', value->>'text', value->>'done', value->>'sort', value->>'date', value->>'cat' FROM json_each(?1) WHERE true
      ON CONFLICT(user_id, id) DO UPDATE SET text = excluded.text, done = excluded.done, sort = excluded.sort, date = excluded.date, category = excluded.category`, [js, myId])
  ]);
  return null;
}
/** Finished to-dos the person cleared away are kept in a list of their own. items: [{ Text, Date }] */
async function archiveTodos(c, items) {
  const me = await whoIs(c), myId = await viewedId(c, me); if (!myId) return null;
  const rows = (Array.isArray(items) ? items : []).slice(0, 500).map((t) => ({ text: clean(t && t.Text, 500), date: clean(t && t.Date, 10) })).filter((t) => t.text);
  if (rows.length) await c.db.run(`INSERT INTO todo_archive (user_id, text, date, archived_at) SELECT ?2, value->>'text', value->>'date', ?3 FROM json_each(?1)`, JSON.stringify(rows), myId, nowIso(c.now));
  return null;
}
/** Nothing needs saving away any more: every month stays where it is. Kept so an old button gets a plain answer. */
async function archiveNow() { return 'Nothing to do: every past month stays on the Planner.'; }

// a person who is removed takes their own entries and to-dos with them; what they shared stays, under the name of nobody
purgeHooks.push(async (c, u) => {
  const a = await c.db.batch([c.db.st('DELETE FROM events WHERE owner_id = ?1', [u.id]), c.db.st('DELETE FROM todos WHERE user_id = ?1', [u.id]), c.db.st('DELETE FROM todo_archive WHERE user_id = ?1', [u.id])]);
  return { planner: ((a[0].meta || {}).changes || 0) + ((a[1].meta || {}).changes || 0) };
});

register({
  getPlanner: { rule: ['Planner', 'view'], run: getPlanner },
  saveEvent: { rule: ['Planner', 'edit'], run: saveEvent },
  deleteEvent: { rule: ['Planner', 'edit'], run: deleteEvent },
  addException: { rule: ['Planner', 'edit'], run: addException },
  saveTodos: { rule: ['Planner', 'edit'], run: saveTodos },
  archiveTodos: { rule: ['Planner', 'edit'], run: archiveTodos },
  archiveNow: { rule: ['Planner', 'view'], run: archiveNow },
  saveCategories: { rule: ['Settings', 'view'], write: true, run: saveCategories }
});
