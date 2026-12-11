/* THE ACTION CENTER: one inbox for reminders and requests.
 *
 *   Automatic   built fresh on every look from the person's planner and to-do list (and, separately, the automatic notices
 *               about missing attendance, status.mjs). Nothing is stored except that a reminder was dismissed (notice_read).
 *   Requests    real lines in the requests table, sent to one person or to everyone holding a role.
 *
 * WHO SEES WHAT. A person sees requests sent to them or to a role they hold, the ones they sent, and - under Team - those of
 * anyone they outrank. They may write to anyone above, below or beside them; without "action.sendAny" (a tutor, a student)
 * only at their own campus. A graduate writes to Principals and above, and only they write to a graduate.
 */
import { fail, clean, cleanText, isDay, addDays } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, hasFeature, roleData, allUsers, outranks, isAlumniRole, isStudentRole, standing, mayPeek, mayPreviewRole, profile } from '../core/roles.mjs';
import { today } from '../core/school.mjs';
import { stamp } from './gradebook.mjs';
import { visibleEvents, viewedId, userNames, occursOn, MANAGED } from './planner.mjs';
import { noticesFor } from './status.mjs';
import { badgeCounters } from './session.mjs';

const STATUS = ['Open', 'Acknowledged', 'Done', 'Declined', 'Cancelled'], PRIORITY = ['Normal', 'High', 'Urgent'], OPEN = ['Open', 'Acknowledged'];
const mine = (q, me, myId) => (q.to_id && q.to_id === myId) || (!!q.to_role && me.roles.some((r) => r.toLowerCase() === q.to_role.toLowerCase()));

/** Everyone the person may write to, and how they relate: above, below or beside (peer). Each person counts as one role: their standing one. */
function peopleFor(me, rd, users) {
  const my = me.roles.map((n) => rd.byName[n.toLowerCase()]).filter(Boolean), anyone = hasFeature(me, 'action.sendAny'), myCamps = my.map((r) => r.campus).filter(Boolean), out = [];
  const stand = (u) => { const all = u.roles.map((n) => rd.byName[n.toLowerCase()]).filter((r) => r && r.active !== false), t = standing(all); return t ? { role: t, all: all, names: [t.role].concat(u.roles.filter((n) => n.toLowerCase() !== t.role.toLowerCase())) } : null; };
  const iAmAlum = my.length > 0 && my.every(isAlumniRole), myTop = my.length ? Math.min.apply(null, my.map((r) => r.level)) : 99;
  users.forEach((u) => {
    if (!u.active || u.email === me.email) return;
    const s = stand(u); if (!s) return; const t = s.role;
    if (iAmAlum) { if (isAlumniRole(t) || t.level > 4) return; out.push({ id: u.id, email: u.email, name: u.name || u.email, roles: s.names, rel: 'above', level: t.level, near: !t.campus || myCamps.indexOf(t.campus) > -1 }); return; }
    if (isAlumniRole(t)) { if (myTop <= 4) out.push({ id: u.id, email: u.email, name: u.name || u.email, roles: s.names, rel: 'below', level: 9 }); return; }
    let rel = '';
    if (my.some((m) => outranks(m, t))) rel = 'below';
    else if (my.some((m) => outranks(t, m))) rel = 'above';
    else if (my.some((m) => !isAlumniRole(m) && t.level === m.level && (!m.campus || !t.campus || t.campus === m.campus))) rel = 'peer';
    if (rel && !anyone && myCamps.length && !(t.campus && myCamps.indexOf(t.campus) > -1)) rel = '';   // no organisation-wide reach: their own campus only
    // Someone who stands higher than a campus role (a Supervisor who also teaches here) is still that campus's teacher to its students.
    if (!rel && s.all.some((r) => r !== t && !isAlumniRole(r) && !isStudentRole(r) && my.some((m) => outranks(r, m)) && (anyone || !myCamps.length || (!!r.campus && myCamps.indexOf(r.campus) > -1)))) rel = 'above';
    if (rel) out.push({ id: u.id, email: u.email, name: u.name || u.email, roles: s.names, rel: rel, level: t.level });
  });
  return out.sort((a, b) => (iAmAlum ? (a.near ? 0 : 1) - (b.near ? 0 : 1) : 0) || a.level - b.level || a.name.localeCompare(b.name));
}
/** The roles the person may address as a whole. A role nobody else holds is left out: a request to it would reach nobody. */
function rolesFor(me, rd, users) {
  const my = me.roles.map((n) => rd.byName[n.toLowerCase()]).filter(Boolean); if (!my.length) return [];
  const anyone = hasFeature(me, 'action.sendAny'), myCamps = my.map((r) => r.campus).filter(Boolean), iAmAlum = my.every(isAlumniRole), myTop = Math.min.apply(null, my.map((r) => r.level)), held = {};
  users.forEach((u) => { if (u.active && u.email !== me.email) u.roles.forEach((n) => { held[n.toLowerCase()] = 1; }); });
  return rd.roles.filter((t) => {
    if (!t.active || !held[t.role.toLowerCase()]) return false;
    if (iAmAlum) return t.level <= 4;
    if (isAlumniRole(t)) return myTop <= 4;
    const below = my.some((m) => outranks(m, t)), above = my.some((m) => outranks(t, m)), peer = my.some((m) => t.level === m.level && (!m.campus || !t.campus || t.campus === m.campus));
    return anyone ? below || above || peer : above && (!myCamps.length || (!!t.campus && myCamps.indexOf(t.campus) > -1));
  }).map((t) => t.role);
}
async function readMap(c, myId) { const out = {}; if (myId) (await c.db.all('SELECT key FROM notice_read WHERE user_id = ?1', myId)).forEach((r) => { out[r.key] = 1; }); return out; }

/** Today's entries, the next few days, unfinished to-dos and running announcements, rebuilt every time: exactly what the planner shows. */
async function autoItems(c, me, myId, days, read) {
  const t = today(c), soon = addDays(t, Math.max(1, Math.min(30, days || 7))), items = [], names = await userNames(c);
  const pri = String((c.set || {})['Priority Categories'] || 'Urgent, Deadline').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  (await visibleEvents(c, me, myId)).forEach((e) => {
    const start = String(e.start || '').slice(0, 10); if (!start || start < t || start > soon) return;
    const isAnn = String(e.id).indexOf('an_') === 0, cat = e.category || '', from = e.by_id && e.by_id !== myId ? (names[e.by_id] || '') : '';
    items.push({ key: 'ev|' + e.id + '|' + start, kind: isAnn ? 'announcement' : 'event', title: e.title || '(no title)', body: (e.notes || '') + (isAnn && e.by_id === myId ? '\n' + MANAGED : ''), due: start, category: cat, when: start, from: from,
      priority: pri.indexOf(cat.toLowerCase()) > -1 ? 'High' : 'Normal', source: (isAnn ? 'Announcements' : 'Planner') + (from ? ' - from ' + from : '') });
  });
  if (myId) (await c.db.all('SELECT id, text, date, category FROM todos WHERE user_id = ?1 AND done = 0', myId)).forEach((x) => {
    const day = String(x.date || '').slice(0, 10); if (day && day > soon) return;                 // far-off to-dos stay on the Planner
    items.push({ key: 'todo|' + x.id, kind: 'todo', title: x.text || '(no text)', body: '', due: day || t, category: x.category || '', when: day || t, priority: day && day < t ? 'High' : 'Normal', overdue: !!(day && day < t), source: 'Daily to-do' });
  });
  return items.filter((x) => !read[x.key]).map((x) => { x.read = false; return x; });
}
async function build(c, me, opts) {
  const t = today(c);
  if (!me.known) return { me: me, items: [], team: [], people: [], roles: [], counts: { inbox: 0, sent: 0, team: 0 }, today: t, unknown: true };
  const rd = await roleData(c), users = await allUsers(c), myId = await viewedId(c, me), people = peopleFor(me, rd, users), below = {}, byId = {};
  people.forEach((p) => { if (p.rel === 'below') below[p.id] = p; });
  users.forEach((u) => { byId[u.id] = u; });
  const label = (id) => (byId[id] ? byId[id].name || byId[id].email : ''), mail = (id) => (byId[id] ? byId[id].email : '');
  const inbox = [], sent = [], team = [];
  (await c.db.all(`SELECT * FROM requests WHERE status IN ('Open', 'Acknowledged') OR updated >= ?1 ORDER BY created DESC LIMIT 600`, addDays(t, -120))).forEach((q) => {
    const card = { key: 'req|' + q.id, kind: 'request', id: q.id, title: q.title, body: q.body, due: q.due, when: q.due || q.created.slice(0, 10), priority: q.priority, status: q.status, created: q.created, updated: q.updated, response: q.response,
      from: mail(q.from_id), fromName: label(q.from_id), to: mail(q.to_id), toName: q.to_role ? q.to_role : label(q.to_id), toRole: q.to_role, overdue: !!(q.due && q.due < t && OPEN.indexOf(q.status) > -1), source: 'Request' };
    if (mine(q, me, myId)) { card.can = ['Acknowledged', 'Done', 'Declined']; inbox.push(card); }
    else if (q.from_id === myId) { card.can = OPEN.indexOf(q.status) > -1 ? ['Cancelled'] : []; card.mineSent = true; sent.push(card); }
    else if (below[q.from_id] || below[q.to_id]) { card.can = []; card.who = label(below[q.from_id] ? q.from_id : q.to_id); team.push(card); }
  });
  const gone = await readMap(c, myId), auto = await autoItems(c, me, myId, opts && opts.days, gone), order = { Urgent: 0, High: 1, Normal: 2 };
  const sortKey = (a, b) => (a.overdue === b.overdue ? 0 : a.overdue ? -1 : 1) || (order[a.priority] - order[b.priority]) || String(a.when).localeCompare(String(b.when));
  const items = inbox.filter((k) => OPEN.indexOf(k.status) > -1).concat(auto).sort(sortKey), closed = (k) => OPEN.indexOf(k.status) < 0;
  const done = inbox.filter((k) => closed(k) && !gone[k.key]).sort((a, b) => String(b.updated).localeCompare(String(a.updated))), sentKept = sent.filter((k) => !(closed(k) && gone[k.key]));
  return { me: me, today: t, items: items, done: done, sent: sentKept.sort(sortKey), team: team.sort(sortKey), people: people.map((p) => { const o = Object.assign({}, p); delete o.id; return o; }), roles: rolesFor(me, rd, users),
    teamPeople: people.filter((p) => p.rel === 'below').map((p) => { const o = Object.assign({}, p); delete o.id; return o; }),
    counts: { inbox: items.length, sent: sent.filter((k) => OPEN.indexOf(k.status) > -1).length, team: team.length, done: done.length }, statuses: STATUS, priorities: PRIORITY };
}
async function getActionCenter(c, opts) { return build(c, await whoIs(c), opts || {}); }
/** The automatic notices, asked for separately so the inbox opens straight away. */
/** The roles the signed-in person may send a request to as a whole (Campus Status's Remind uses it). */
export async function askableRoles(c, me) { return rolesFor(me, await roleData(c), await allUsers(c)); }
async function getActionStatus(c) {
  const me = await whoIs(c), t = today(c);
  try { const gone = await readMap(c, await viewedId(c, me)), seen = {}; return { rows: (await noticesFor(c, me)).filter((x) => { if (gone[x.key] || seen[x.key]) return false; seen[x.key] = 1; return true; }), date: t }; }
  catch (e) { return { rows: [], date: t, error: String((e && e.message) || e) }; }
}
/** r: { id?, title, body, to (an email) | toRole, due, priority } */
export async function sendRequest(c, r) {
  const me = await whoIs(c), myId = await viewedId(c, me); r = r || {};
  if (!me.known || !myId) fail('Sign in as yourself to send requests.');
  const title = clean(r.title, 200), body = cleanText(r.body, 4000); if (!title) fail('Give the request a title.');
  const toRole = clean(r.toRole, 120), to = String(r.to || '').trim().toLowerCase();
  if (!to && !toRole) fail('Choose who this is for.');
  if (to && toRole) fail('Choose either one person or one role, not both.');
  const due = String(r.due || '').slice(0, 10); if (due && !isDay(due)) fail('That due date is not valid.');
  const priority = PRIORITY.indexOf(String(r.priority)) > -1 ? String(r.priority) : 'Normal', rd = await roleData(c), users = await allUsers(c);
  let toId = 0, role = '';
  if (toRole) {
    const target = rd.byName[toRole.toLowerCase()]; if (!target || !target.active) fail('That role is not on the role list.');
    if (me.alumni && target.level > 4) fail('Alumni can write to Principals and the ranks above them.');
    if (isAlumniRole(target) && !(me.level <= 4)) fail('Only Principals and the ranks above them can write to alumni.');
    if (!rolesFor(me, rd, users).some((x) => x.toLowerCase() === toRole.toLowerCase())) fail('You cannot send a request to everyone holding that role.', 403);
    role = target.role;
  } else if (to === me.email) toId = myId;                              // a plain reminder to oneself
  else { const p = peopleFor(me, rd, users).filter((x) => x.email === to)[0]; if (!p) fail('You cannot send a request to that person.', 403); toId = p.id; }
  const given = String(r.id || '');
  if (given && (await c.db.one('SELECT id FROM requests WHERE id = ?1', given))) return { id: given };   // the page sent twice, or a retry after a slow reply: the first one stands
  const id = /^r[0-9]{13,24}$/.test(given) ? given : 'r' + c.now + String(Math.floor(Math.random() * 900) + 100), now = stamp(c);
  await c.db.run('INSERT INTO requests (id, created, from_id, to_id, to_role, title, body, due, priority, status, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?2)', id, now, myId, toId, role, title, body, due, priority, 'Open');
  return { id: id };
}
async function updateRequest(c, id, status, response) {
  const want = STATUS.indexOf(String(status)) > -1 ? String(status) : ''; if (!want) fail('Unknown status.');
  const me = await whoIs(c), myId = await viewedId(c, me), q = await c.db.one('SELECT * FROM requests WHERE id = ?1', String(id || ''));
  if (!q) fail('That request no longer exists.');
  if (want === 'Cancelled' ? q.from_id !== myId : !mine(q, me, myId)) fail(want === 'Cancelled' ? 'Only the sender can cancel a request.' : 'Only the person it was sent to can answer this request.', 403);
  if (response !== undefined && response !== null) await c.db.run('UPDATE requests SET status = ?2, updated = ?3, closed_by = ?4, response = ?5 WHERE id = ?1', q.id, want, stamp(c), myId, cleanText(response, 2000));
  else await c.db.run('UPDATE requests SET status = ?2, updated = ?3, closed_by = ?4 WHERE id = ?1', q.id, want, stamp(c), myId);
  return { ok: true };
}
/** Dismisses (or brings back) one reminder for the signed-in person only. Dismissals over 60 days old are dropped as it goes; removed request cards stay removed. */
async function markNotice(c, key, read) {
  const me = await whoIs(c), myId = await viewedId(c, me), k = String(key || '').slice(0, 200); if (!k || !myId) return true;
  if (read === false) { await c.db.run('DELETE FROM notice_read WHERE user_id = ?1 AND key = ?2', myId, k); return true; }
  await c.db.batch([c.db.st('INSERT OR IGNORE INTO notice_read (user_id, key, read_at) VALUES (?1, ?2, ?3)', [myId, k, stamp(c)]),
    c.db.st(`DELETE FROM notice_read WHERE user_id = ?1 AND read_at < ?2 AND key NOT LIKE 'req|%'`, [myId, addDays(today(c), -60)])]);
  return true;
}

/* ------------------------------------------------------------------ the quick look at someone's work */
/** Their planner for the next week and their Action Center, exactly as they would see them, without opening the portal as them.
 *  "role:<name>" in place of an address gives the same look for a role in general. The same rule as the preview decides who may look. */
async function peekWork(c, email) {
  const raw = String(email == null ? '' : email).trim(), real = await whoIs(c), rd = await roleData(c), users = await allUsers(c);
  if (real.previewing) fail('Leave the preview first.');
  let target = null, out = null;
  if (/^role:/i.test(raw)) {
    const hit = rd.byName[raw.slice(5).trim().toLowerCase()]; if (!hit) fail('That role is not on the role list.');
    if (can(real, 'Roles & Users') === 'none') fail('You do not have access to Roles & Users.', 403);
    if (!mayPreviewRole(real, hit, rd)) fail('You can only look at the roles you oversee.', 403);
    target = profile({ user: { id: 0, email: 'role@preview', name: hit.role, roles: [hit.role], active: true, tabs: [] }, pvUser: null, pvRole: '', activeRole: '', rd: rd });
    out = { name: hit.role, email: '', role: hit.role, active: hit.active !== false, planner: null, action: null };
  } else {
    const who = raw.toLowerCase(), u = users.filter((x) => x.email === who)[0];
    if (!mayPeek(real, who, rd, users)) fail('You can only look at people in the roles you oversee.', 403);
    if (!u) fail('That person is not on the people list.');
    target = profile({ user: u, pvUser: null, pvRole: '', activeRole: u.activeRole || '', rd: rd });
    out = { name: u.name || who, email: who, role: '', active: !!u.active, planner: null, action: null };
  }
  const keep = c.me; c.me = target; c.userMaps = null;                    // this one answer is worked out as them, and then they are forgotten
  try {
    const me = target, t = today(c), myId = await viewedId(c, me); out.roles = me.roles; out.today = t;
    if (!me.known) return out;
    if (me.tabs['Planner'] !== 'none') {
      try {
        const evs = await visibleEvents(c, me, myId), names = await userNames(c), days = [];
        for (let i = 0; i < 7; i++) {
          const dk = addDays(t, i), items = [];
          evs.forEach((e) => { if (occursOn(e, dk)) items.push({ title: e.title || '(no title)', category: e.category, time: e.all_day ? '' : String(e.start).slice(11, 16), shared: !e.owner_id, announcement: String(e.id).indexOf('an_') === 0, from: e.by_id && e.by_id !== myId ? (names[e.by_id] || '') : '' }); });
          items.sort((a, b) => ((a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : a.title.localeCompare(b.title)));
          days.push({ day: dk, items: items });
        }
        const todos = myId ? (await c.db.all('SELECT text, date, category FROM todos WHERE user_id = ?1 AND done = 0', myId)).map((x) => { const d = String(x.date || '').slice(0, 10); return { text: x.text || '(no text)', day: d, overdue: !!(d && d < t), category: x.category || '' }; })
          .sort((a, b) => String(a.day || '9').localeCompare(String(b.day || '9'))).slice(0, 40) : [];
        out.planner = { days: days, todos: todos, total: evs.length };
      } catch (e) { out.planner = { error: String((e && e.message) || e) }; }
    }
    if (me.tabs['Action Center'] !== 'none') {
      try {
        const a = await build(c, me, { days: 7 }), slim = (k) => ({ kind: k.kind, title: k.title, due: k.due || '', priority: k.priority || 'Normal', overdue: !!k.overdue, source: k.source || '', from: k.fromName || k.from || '', status: k.status || '' });
        let auto = [], autoError = '';
        try { const gone = await readMap(c, myId); auto = (await noticesFor(c, me)).filter((x) => !gone[x.key]).map((x) => ({ kind: 'status', title: x.title, due: '', priority: x.priority || 'High', overdue: true, source: x.source || 'Automatic', from: '', status: 'Automatic' })); }
        catch (e) { autoError = String((e && e.message) || e); }
        const counts = Object.assign({}, a.counts); counts.inbox = (counts.inbox || 0) + auto.length; counts.auto = auto.length;
        out.action = { counts: counts, items: auto.concat((a.items || []).slice(0, 40).map(slim)), autoError: autoError,
          sent: (a.sent || []).filter((k) => OPEN.indexOf(k.status) > -1).slice(0, 15).map((k) => { const o = slim(k); o.to = k.toName || ''; return o; }) };
      } catch (e) { out.action = { error: String((e && e.message) || e) }; }
    }
    return out;
  } finally { c.me = keep; c.userMaps = null; }
}

/** The menu circles: what needs the person now. */
badgeCounters.push(async (c, me) => {
  if (!me.known) return {};
  const out = {}, bump = (tab, n) => { if (n && can(me, tab) !== 'none') out[tab] = (out[tab] || 0) + n; }, myId = await viewedId(c, me), gone = await readMap(c, myId);
  const open = await c.db.all(`SELECT to_id, to_role FROM requests WHERE status IN ('Open', 'Acknowledged') AND (to_id = ?1 OR to_role != '')`, myId || -1);
  bump('Action Center', open.filter((q) => mine(q, me, myId)).length);
  const auto = await autoItems(c, me, myId, 1, gone);                    // only what is live today, so the circle means "needs me now"
  bump('Action Center', auto.length);
  bump('Planner', auto.filter((x) => x.kind === 'event' || x.kind === 'todo').length);
  bump('Announcements', auto.filter((x) => x.kind === 'announcement').length);
  try { bump('Action Center', (await noticesFor(c, me)).filter((x) => !gone[x.key]).length); } catch (e) {}
  return out;
});

register({
  getActionCenter: { rule: ['Action Center', 'view'], run: getActionCenter },
  getActionStatus: { rule: ['Action Center', 'view'], run: getActionStatus },
  markNotice: { rule: ['Action Center', 'view'], write: true, run: markNotice },
  sendRequest: { rule: ['Action Center', 'edit'], run: sendRequest },
  updateRequest: { rule: ['Action Center', 'edit'], run: updateRequest },
  peekWork: { rule: 'session', run: peekWork }
});
