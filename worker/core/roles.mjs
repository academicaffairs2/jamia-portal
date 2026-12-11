/* ROLES: who exists, what rank they hold, and which pages they may open.
 *
 * Carried over rule for rule from the Apps Script portal (Roles.gs), with three differences:
 *   - the rules always apply (there is no "enforcement off"),
 *   - the "owner" is the account made when the site was set up (users.is_owner), always treated as a Developer,
 *   - the data comes from tables instead of sheet tabs.
 *
 * HIERARCHY. Role A stands over role B when A's level is lower AND A has no campus (so it covers all of them) or the
 * same campus as B. So a Houston Principal stands over Houston teachers but never Baltimore ones.
 */
import { fail, lower } from './util.mjs';

export const TABS = ['Action Center', 'Planner', 'Campus Status', 'Rosters', 'Islamic Studies', 'Academic Coursework',
  'Personal Development', 'Behavior & Conduct', 'Announcements', 'Progress Reports', 'Resource Center',
  'Roles & Users', 'Settings', 'Admissions', 'Alumni', 'Gradebook', 'Help Center', 'Other Attendance', 'Parent Portal'];
/** A parent's account: one role for the whole school. What it reaches is decided by the students linked to it (mod/parents.mjs), never by a campus. */
export const PARENT_ROLE = 'Parent', PARENT_LEVEL = 10;
export const SCOPES = ['all', 'campus', 'own'];
export const PROGRAMS = ['Jamia', 'Hifz'];
/** What a role may see or do INSIDE a page it already has access to. */
export const FEATURES = [
  { key: 'planner.personal', tab: 'Planner', label: 'Has a planner of their own' },
  { key: 'planner.shared', tab: 'Planner', label: 'Sees shared and campus events' },
  { key: 'planner.editShared', tab: 'Planner', label: 'Can add or change shared events' },
  { key: 'planner.tools', tab: 'Planner', label: 'Planner buttons beyond Refresh' },
  { key: 'roster.move', tab: 'Rosters', label: 'Can drag students between rows' },
  { key: 'announce.push', tab: 'Announcements', label: 'Their announcements land on other planners' },
  { key: 'announce.includeOwnRole', tab: 'Announcements', label: 'Those announcements also reach their own rank, not only the ranks below' },
  { key: 'status.tools', tab: 'Campus Status', label: 'Campus Status buttons beyond Refresh (run alerts, reorder)' },
  { key: 'periods.allAssigned', tab: 'Islamic Studies', label: 'Sees every class period, not only the squares they hold on the teaching grid (a Principal and above always do)' },
  { key: 'programs.tools', tab: 'Islamic Studies', label: 'Tools and buttons in the programme pages (off shows the bare table only)' },
  { key: 'gradebook.editAll', tab: 'Gradebook', label: 'Can enter and change marks in any class they can see, not only the classes on their own squares' },
  { key: 'settings.gradebook', tab: 'Gradebook', label: 'Gradebook set-up: semesters, grade types and percentages, the rules, and the subjects on the teaching grid' },
  { key: 'action.sendAny', tab: 'Action Center', label: 'Can write to anyone, not only their own line' },
  { key: 'settings.appearance', tab: 'Settings', label: 'Appearance card' },
  { key: 'settings.priority', tab: 'Settings', label: 'Priority order card' },
  { key: 'settings.categories', tab: 'Settings', label: 'Categories and colours card' },
  { key: 'settings.categoriesShared', tab: 'Settings', label: 'Edits the shared category list, not just their own colours' },
  { key: 'settings.timing', tab: 'Settings', label: 'Time and notifications card' },
  { key: 'settings.programs', tab: 'Settings', label: 'Programme setup cards' },
  { key: 'settings.alerts', tab: 'Settings', label: 'Alert emails card' },
  { key: 'settings.holidays', tab: 'Settings', label: 'Holidays card: adds and removes holidays for every campus' }
];
export const FEATURE_KEYS = FEATURES.map((f) => f.key);
/** [name, time zone, the campus number in a Student ID]. New USA campuses continue from 105; another country starts at 201. */
export const SEED_CAMPUSES = [['Houston', 'America/Chicago', 101], ['Baltimore', 'America/New_York', 102], ['Sacramento', 'America/Los_Angeles', 103], ['Chicago', 'America/Chicago', 104]];
/** The rosters a new site starts with: [campus, programme]. */
export const SEED_ROSTERS = [['Houston', 'Jamia'], ['Houston', 'Hifz'], ['Baltimore', 'Jamia'], ['Baltimore', 'Hifz'], ['Sacramento', 'Jamia'], ['Sacramento', 'Hifz'], ['Chicago', 'Hifz']];
const ROLE_CAMPUSES = ['Houston', 'Baltimore', 'Sacramento'];
/** The starting hierarchy: [name, level, campus, scope, programs, readOnly]. Order here is the order in every role list. */
export const ROLE_SEED = (() => {
  const out = [['Developer', 1, '', 'all', '', false],
    ['Jamia tul Madinah USA Supervisor', 2, '', 'all', 'Jamia', false],
    ['Taleemi Umoor Representative', 3, '', 'all', 'Jamia', false]];
  ROLE_CAMPUSES.forEach((c) => {
    out.push(['Principal (Jamia tul Madinah ' + c + ')', 4, c, 'campus', 'Jamia', false]);
    out.push(['Teacher (Jamia tul Madinah ' + c + ')', 5, c, 'campus', 'Jamia', false]);
    out.push(['Staff (Jamia tul Madinah ' + c + ')', 6, c, 'campus', 'Jamia', false]);
    out.push(['Tutor (Jamia tul Madinah ' + c + ')', 7, c, 'campus', 'Jamia', false]);
    out.push(['Student (Jamia tul Madinah ' + c + ')', 8, c, 'own', 'Jamia', false]);
    out.push(['Alumni (Jamia tul Madinah ' + c + ')', 9, c, 'campus', 'Jamia', false]);
  });
  out.push(['Parent', 10, '', 'own', '', true]);                                // one role for every parent; see mod/parents.mjs
  return out;
})();

/* ------------------------------------------------------------------ the standard for each rank */
/** What each page is worth to a rank. Only the starting point: the saved grid wins once a role has one. */
export function defaultAccess(level) {
  const m = {}, set = (list, v) => { list.forEach((t) => { if (TABS.indexOf(t) > -1) m[t] = v; }); };
  TABS.forEach((t) => { m[t] = 'none'; });
  const programs = ['Islamic Studies', 'Academic Coursework', 'Personal Development', 'Behavior & Conduct', 'Other Attendance'];
  const everything = ['Campus Status', 'Rosters', 'Announcements', 'Progress Reports', 'Resource Center', 'Admissions', 'Alumni', 'Gradebook', 'Help Center', 'Parent Portal'].concat(programs);
  set(['Action Center', 'Planner'], 'edit');                                   // everyone: their own planner and inbox
  set(['Settings', 'Announcements', 'Resource Center', 'Help Center'], 'view');
  if (level >= PARENT_LEVEL) { TABS.forEach((t) => { m[t] = 'none'; }); set(['Parent Portal', 'Settings', 'Help Center'], 'view'); return m; }   // Parent: their own children's released cards, nothing else
  if (level <= 1) { set(TABS, 'edit'); return m; }                             // Developer: everything, everywhere
  if (level === 2) { set(everything, 'edit'); set(['Roles & Users'], 'view'); set(['Settings'], 'view'); return m; }   // USA Supervisor
  if (level === 3) { set(everything, 'view'); set(['Announcements'], 'edit'); set(['Roles & Users'], 'none'); return m; }   // watches everything, changes only announcements
  if (level === 4) { set(everything, 'edit'); set(['Roles & Users'], 'none'); return m; }                              // Principal: their own campus, in full
  if (level === 5) {                                                           // Teacher: owns Islamic Studies, watches the other three
    set(['Islamic Studies', 'Announcements', 'Progress Reports', 'Gradebook', 'Resource Center', 'Help Center'], 'edit');
    set(['Academic Coursework', 'Personal Development', 'Behavior & Conduct', 'Other Attendance', 'Rosters'], 'view');
    return m;
  }
  if (level === 6) {                                                           // Staff: owns the other three, watches Islamic Studies
    set(['Academic Coursework', 'Personal Development', 'Behavior & Conduct', 'Other Attendance', 'Announcements'], 'edit');
    set(['Islamic Studies', 'Rosters', 'Progress Reports', 'Gradebook', 'Resource Center', 'Help Center'], 'view');
    return m;
  }
  if (level === 7) {                                                           // Tutor: owns coursework, watches the rest, no reports
    set(['Academic Coursework', 'Announcements'], 'edit');
    set(['Islamic Studies', 'Personal Development', 'Behavior & Conduct', 'Other Attendance', 'Rosters', 'Resource Center', 'Help Center'], 'view');
    set(['Progress Reports', 'Gradebook'], 'none');
    return m;
  }
  if (level === 9) { set(['Announcements'], 'none'); set(['Alumni'], 'view'); return m; }   // Alumni
  set(programs.concat(['Rosters', 'Gradebook', 'Resource Center', 'Help Center']), 'view');   // Student: their own rows only
  set(['Announcements', 'Progress Reports'], 'none');
  return m;
}
/** What each rank may do inside the pages it can open. */
export function defaultFeatures(level, readOnly) {
  const m = {}, on = (list) => { list.forEach((k) => { if (FEATURE_KEYS.indexOf(k) > -1) m[k] = true; }); };
  FEATURE_KEYS.forEach((k) => { m[k] = false; });
  on(['planner.personal', 'settings.appearance', 'settings.priority', 'settings.categories', 'planner.shared']);
  if (level <= 1) { on(FEATURE_KEYS); return m; }
  if (level <= 7) on(['programs.tools', 'announce.push', 'announce.includeOwnRole']);
  if (level <= 6) on(['planner.tools', 'action.sendAny']);
  if (level === 7) on(['planner.tools']);
  if (level <= 2) on(['gradebook.editAll', 'settings.gradebook', 'settings.holidays']);
  if (level <= 4) { on(['periods.allAssigned']); if (level !== 3) on(['planner.editShared', 'roster.move']); }
  if (readOnly) ['planner.editShared', 'planner.tools', 'roster.move', 'announce.push', 'status.tools'].forEach((k) => { m[k] = false; });
  return m;
}

/* ------------------------------------------------------------------ rank */
/** A graduate: rank 9 and named "Alumni ...". Neither a student nor staff. */
export const isAlumniRole = (r) => !!r && Number(r.level) >= 9 && /^alumni\b/i.test(String(r.role || ''));
/** A student role is a campus role limited to its own rows. */
export const isStudentRole = (r) => !!r && !!r.campus && r.scope === 'own';
/** DOES ROLE a STAND OVER ROLE b? A higher rank, inside its own campus when it has one. A graduate stands over nobody,
 *  and only a Principal or above stands over a graduate. */
export function outranks(a, b) {
  if (!a || !b) return false;
  if (isAlumniRole(a)) return false;
  if (isAlumniRole(b)) return a.level <= 4 && (!a.campus || a.campus === b.campus);
  return a.level < b.level && (!a.campus || a.campus === b.campus);
}
/** A role's place in the order as one number: its level, except that a graduate sits between a tutor (7) and a student (8). */
export const rankNum = (r) => (!r ? 99 : isAlumniRole(r) ? 7.5 : (Number(r.level) || 99));
/** How everyone else sees a person with several roles: as one role, their highest; someone who is a student as well is a student. */
export function standing(roleObjs) {
  const rs = (roleObjs || []).filter((r) => r && r.active !== false);
  if (!rs.length) return null;
  return rs.filter(isStudentRole)[0] || rs.slice().sort((x, y) => rankNum(x) - rankNum(y))[0];
}

/* ------------------------------------------------------------------ reading roles and people */
const mem = { ver: '', data: null };
/** Roles, the access grid and the feature grid. Read once per version: any change to them bumps the version (bumpRoles). */
export async function roleData(c) {
  const ver = c.roleVer || '0';
  if (mem.data && mem.ver === ver) return mem.data;
  const [rs, acc, feat] = await c.db.batch([
    c.db.st('SELECT id, name, level, campus, scope, programs, read_only, active, sort, notes FROM roles ORDER BY sort, id'),
    c.db.st('SELECT role_id, tab, access FROM role_access'),
    c.db.st('SELECT role_id, feature, allowed FROM role_features')
  ]);
  const roles = (rs.results || []).map((r) => ({ id: r.id, role: r.name, level: Number(r.level) || 99, campus: r.campus || '', scope: SCOPES.indexOf(r.scope) > -1 ? r.scope : 'campus',
    programs: String(r.programs || '').split(',').map((s) => s.trim()).filter((p) => PROGRAMS.indexOf(p) > -1), readOnly: !!r.read_only, active: !!r.active, order: r.sort, notes: r.notes || '' }));
  const byId = {}, byName = {}; roles.forEach((r) => { byId[r.id] = r; byName[r.role.toLowerCase()] = r; });
  const access = {}, features = {};
  (acc.results || []).forEach((a) => { const r = byId[a.role_id]; if (!r) return; (access[r.role.toLowerCase()] = access[r.role.toLowerCase()] || {})[a.tab] = a.access; });
  (feat.results || []).forEach((f) => { const r = byId[f.role_id]; if (!r) return; (features[r.role.toLowerCase()] = features[r.role.toLowerCase()] || {})[f.feature] = !!f.allowed; });
  mem.ver = ver; mem.data = { roles: roles, byId: byId, byName: byName, access: access, features: features };
  return mem.data;
}
export async function bumpRoles(c) {
  const v = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await c.db.run(`INSERT INTO meta (k, v) VALUES ('role_ver', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, v);
  c.roleVer = v; mem.data = null; c.me = null;
  return v;
}
const USER_COLS = 'u.id, u.email, u.username, u.name, u.active, u.is_owner, u.campus, u.program, u.grade, u.tab_override, u.notes, u.theme, u.active_role, u.preview_role, u.preview_user';
function userOut(u, roleNames) {
  return { id: u.id, email: lower(u.email), username: u.username, name: u.name || '', active: !!u.active, isOwner: !!u.is_owner, campus: u.campus || '', program: u.program || '', grade: u.grade || '',
    tabs: String(u.tab_override || '').split(',').map((s) => s.trim()).filter(Boolean), notes: u.notes || '', theme: u.theme || '',
    activeRole: u.active_role || '', previewRole: u.preview_role || '', previewUser: lower(u.preview_user || ''), roles: roleNames || [] };
}
/** One person with their role names, by id or by email. null when there is no such person. */
export async function userBy(c, by, value) {
  const u = await c.db.one(`SELECT ${USER_COLS} FROM users u WHERE ${by === 'id' ? 'u.id = ?1' : 'u.email = ?1'}`, by === 'id' ? Number(value) : lower(value));
  if (!u) return null;
  const rd = await roleData(c), rows = await c.db.all('SELECT role_id FROM user_roles WHERE user_id = ?1', u.id);
  return userOut(u, rows.map((r) => rd.byId[r.role_id]).filter(Boolean).sort((a, b) => a.order - b.order).map((r) => r.role));
}
/** Everyone, each with their role names. For the pages that list people: never for a single lookup. */
export async function allUsers(c) {
  const rd = await roleData(c);
  const [us, ur] = await c.db.batch([c.db.st(`SELECT ${USER_COLS} FROM users u ORDER BY u.name COLLATE NOCASE, u.id`), c.db.st('SELECT user_id, role_id FROM user_roles')]);
  const names = {};
  (ur.results || []).forEach((x) => { const r = rd.byId[x.role_id]; if (r) (names[x.user_id] = names[x.user_id] || []).push(r); });
  return (us.results || []).map((u) => userOut(u, (names[u.id] || []).sort((a, b) => a.order - b.order).map((r) => r.role)));
}

/* ------------------------------------------------------------------ who is asking */
/** The whole access picture for one person, worked out from the tables alone, so the same code answers "who am I" and
 *  "what would she see". o: { user, pvUser, pvRole, activeRole, rd } with users in the shape of userBy. */
export function profile(o) {
  const rd = o.rd, byName = rd.byName, real = o.user || null, realEmail = real ? real.email : '';
  let user = real, email = realEmail;
  const isOwner = !!real && real.isOwner;
  const rolesOf = (u) => (u && u.active ? u.roles.map((n) => byName[String(n).toLowerCase()]).filter((r) => r && r.active) : []);
  let mine = rolesOf(user);
  if (isOwner && !mine.some((r) => r.level <= 1)) mine = [byName['developer'] || { role: 'Developer', level: 1, campus: '', programs: [], scope: 'all', active: true, readOnly: false, order: 0 }].concat(mine);

  const pvUser = o.pvUser && o.pvUser.email !== realEmail ? o.pvUser : null;      // previewing a person: everything is worked out as if THEY had signed in
  if (pvUser) { email = pvUser.email; user = pvUser; mine = pvUser.roles.map((n) => byName[String(n).toLowerCase()]).filter((r) => r && r.active); }

  // ONE ROLE AT A TIME. Someone with several roles works in one of them: their highest, unless they picked another.
  const choices = mine.slice().sort((a, b) => a.level - b.level);
  let active = null;
  if (choices.length > 1) {
    const want = pvUser ? '' : String(o.activeRole || '').trim().toLowerCase();
    active = choices.filter((r) => r.role.toLowerCase() === want)[0] || choices[0];
  }
  const preview = pvUser ? '' : String(o.pvRole || ''), pv = preview ? byName[preview.toLowerCase()] : null;
  const effective = pv ? [pv] : active ? [active] : mine;
  const ownerNow = isOwner && !pvUser && !(active && active.level > 1);          // the owner working as a lower role has that role's world
  const previewing = pvUser ? (pvUser.name || pvUser.email) + (effective.length ? ' (' + effective[0].role + ')' : '') : (pv ? pv.role : '');
  const tabs = {}, features = {};
  TABS.forEach((t) => { tabs[t] = 'none'; });
  FEATURE_KEYS.forEach((k) => { features[k] = false; });
  const readOnly = effective.length > 0 && effective.every((r) => r.readOnly);
  effective.forEach((r) => {
    const row = Object.assign({}, defaultAccess(r.level), rd.access[r.role.toLowerCase()] || {});   // a page added after a role's grid was saved keeps its standard until the grid is saved again
    TABS.forEach((t) => {
      let v = row[t] || 'none';
      if (r.readOnly && v === 'edit') v = 'view';                                // a read-only role never edits, whatever the grid says
      if (v === 'edit' || (v === 'view' && tabs[t] === 'none')) tabs[t] = v;
    });
    const fr = Object.assign({}, defaultFeatures(r.level, r.readOnly), rd.features[r.role.toLowerCase()] || {});
    FEATURE_KEYS.forEach((k) => { if (fr[k]) features[k] = true; });
  });
  if (readOnly) ['planner.editShared', 'planner.tools', 'roster.move', 'announce.push'].forEach((k) => { features[k] = false; });
  if (user && user.tabs.length && !pv) {                                         // a per-person list of pages replaces the role's list
    const keep = {}; user.tabs.forEach((t) => { keep[t.toLowerCase()] = 1; });
    TABS.forEach((t) => { if (!keep[t.toLowerCase()]) tabs[t] = 'none'; });
  }
  const level = effective.length ? Math.min.apply(null, effective.map((r) => r.level)) : 99;
  const campuses = effective.some((r) => !r.campus) ? [] : Array.from(new Set(effective.map((r) => r.campus).filter(Boolean)));
  const programs = effective.some((r) => !r.programs.length) ? [] : Array.from(new Set([].concat.apply([], effective.map((r) => r.programs))));
  const rowScope = effective.length && effective.every((r) => r.scope === 'own') ? 'own' : 'all';
  const scope = effective.some((r) => r.scope === 'all') ? 'all' : effective.some((r) => r.scope === 'campus') ? 'campus' : effective.length ? 'own' : 'none';
  return { email: email, realEmail: realEmail, name: (user && user.name) || '', username: (user && user.username) || '', known: !!user,
    grade: pv ? '' : String((user && user.grade) || ''), campus: (user && user.campus) || '', program: (user && user.program) || '',
    isOwner: ownerNow, realOwner: isOwner,
    roleChoices: !pvUser && !pv && choices.length > 1 ? choices.map((r) => r.role) : [], activeRole: active && !pvUser && !pv ? active.role : '',
    roles: effective.map((r) => r.role), realRoles: mine.map((r) => r.role),
    level: level, campuses: campuses, programs: programs, rowScope: rowScope, readOnly: readOnly,
    alumni: effective.length > 0 && effective.every(isAlumniRole),
    scope: scope, tabs: tabs, features: features, enforced: true, previewing: previewing, applyMenu: true,
    theme: (real && real.theme) || '', identityOk: !!email };
}
/** The signed-in person's profile for this request. Worked out once per request. */
export async function whoIs(c) {
  if (c.me) return c.me;
  const rd = await roleData(c), u = c.user;
  let pvUser = null;
  if (u && u.previewUser && u.previewUser !== u.email) pvUser = await userBy(c, 'email', u.previewUser);
  c.me = profile({ user: u, pvUser: pvUser, pvRole: u ? u.previewRole : '', activeRole: u ? u.activeRole : '', rd: rd });
  return c.me;
}

/* ------------------------------------------------------------------ guards for every other module */
/** 'none' | 'view' | 'edit' for a page. The owner outside a preview may do anything. */
export function can(me, tab) { return me.isOwner && !me.previewing ? 'edit' : (me.tabs[tab] || 'none'); }
export function requireView(me, tab) { if (can(me, tab) === 'none') fail('You do not have access to ' + tab + '.', 403); }
export function requireEdit(me, tab) {
  const v = can(me, tab);
  if (v === 'none') fail('You do not have access to ' + tab + '.', 403);
  if (v !== 'edit') fail('You can only view ' + tab + ', not change it.', 403);
}
/** [] means every campus. */
export const myCampuses = (me) => (me.isOwner && !me.previewing ? [] : me.campuses);
/** [] means every programme. */
export const myPrograms = (me) => (me.isOwner && !me.previewing ? [] : me.programs);
export const myGrade = (me) => (me.isOwner && !me.previewing ? '' : (me.rowScope === 'own' ? String(me.grade || '') : ''));
export const hasFeature = (me, key) => (me.isOwner && !me.previewing ? true : !!me.features[key]);
export function requireFeature(me, key, what) { if (!hasFeature(me, key)) fail('Your role does not allow ' + (what || key) + '.', 403); }
export function requireCampus(me, campus) {
  const mine = myCampuses(me); if (!mine.length || !campus) return;
  if (mine.indexOf(String(campus)) < 0) fail('Your role only covers ' + mine.join(', ') + '.', 403);
}
/** The Developer, as themselves: never through a preview, never while working as a lower role. */
export const isDev = (me) => !me.previewing && (me.isOwner || me.level <= 1);
export function requireDev(me, what) { if (!isDev(me)) fail('Only the Developer can ' + (what || 'do that') + '.', 403); }

/** A person's rank: the lowest level among their active roles. The owner is always 1. Unknown or inactive: 99. */
export function levelOf(u, rd) {
  if (!u || !u.active) return 99;
  if (u.isOwner) return 1;
  const lv = u.roles.map((n) => rd.byName[String(n).toLowerCase()]).filter((r) => r && r.active).map(rankNum);
  return lv.length ? Math.min.apply(null, lv) : 99;
}
/** May this person preview that ROLE? The Developer: any. Everyone else: only a role their own role stands over. */
export function mayPreviewRole(me, r, rd) {
  if (!r) return false;
  if (me.isOwner || me.level <= 1) return true;
  return (me.roles || []).some((n) => outranks(rd.byName[n.toLowerCase()], r));
}
/** Everyone the person stands over: each judged by their one standing role. */
export function subordinates(me, rd, users) {
  const mine = me.roles.map((n) => rd.byName[n.toLowerCase()]).filter(Boolean);
  return users.filter((u) => {
    if (u.email === me.email || !u.active) return false;
    const t = standing(u.roles.map((n) => rd.byName[String(n).toLowerCase()]));
    return !!t && mine.some((m) => outranks(m, t));
  });
}
/** May this person look at that one? The Developer may look at anyone; everyone else only below themselves. */
export function mayPeek(me, email, rd, users) {
  if (!email || email === me.email) return false;
  if (me.realOwner || me.isOwner || me.level <= 1) return true;
  return subordinates(me, rd, users).some((u) => u.email === email);
}

/* ------------------------------------------------------------------ the starting roles */
/** Puts the standard roles, campuses and grids into an empty database. Safe to call again: it only adds what is missing. */
export async function seedRoles(c) {
  const have = await c.db.all('SELECT name FROM roles'), names = {}; have.forEach((r) => { names[r.name.toLowerCase()] = 1; });
  const list = [];
  ROLE_SEED.forEach((r, i) => {
    if (names[r[0].toLowerCase()]) return;
    list.push(c.db.st('INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)', [r[0], r[1], r[2], r[3], r[4], r[5] ? 1 : 0, (i + 1) * 10]));
  });
  const camps = await c.db.all('SELECT name FROM campuses'), cn = {}; camps.forEach((x) => { cn[x.name.toLowerCase()] = 1; });
  SEED_CAMPUSES.forEach((x, i) => { if (!cn[x[0].toLowerCase()]) list.push(c.db.st('INSERT INTO campuses (name, tz, sort, active, number) VALUES (?1, ?2, ?3, 1, ?4)', [x[0], x[1], (i + 1) * 10, x[2]])); });
  if (!camps.length) SEED_ROSTERS.forEach((x, i) => list.push(c.db.st('INSERT OR IGNORE INTO rosters (campus, program, sort) VALUES (?1, ?2, ?3)', [x[0], x[1], (i + 1) * 10])));
  await c.db.batch(list);
  if (list.length) await bumpRoles(c);
  return list.length;
}
