/* ROLES & USERS: the hierarchy, what each role may open and do, the people, and looking at the portal as someone else.
 *
 * WHO MAY CHANGE WHOM. The page's own rule (edit Roles & Users) opens these calls. On top of it:
 *   - the Developer may change anyone and anything;
 *   - everyone else may only change people who stand below them, and may only hand out roles that stand below their own,
 *     so nobody can lift themselves or a friend above their own rank;
 *   - the hierarchy itself (roles, their pages, their switches) is the Developer's alone to change.
 */
import { fail, clean, lower, nowIso } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, roleData, userBy, allUsers, bumpRoles, can, isDev, levelOf, standing, rankNum, profile, mayPeek, mayPreviewRole, isStudentRole, isAlumniRole,
  defaultAccess, defaultFeatures, TABS, SCOPES, PROGRAMS, FEATURES, FEATURE_KEYS, ROLE_SEED } from '../core/roles.mjs';
import { gradesOf, nm, slug, numOrd } from '../core/school.mjs';
import { endSessions, authLog, putPasswords } from '../core/auth.mjs';
import { STU_NOTE, issueIds, rosterList } from './students.mjs';

const TEST_NOTE = 'Test user - delete when real logins start';
/** Work other pages add to: what else must go when a person is removed. Each: async (c, user) => { 'planner entries': 3 } */
export const purgeHooks = [];
/** Work other pages add to: what else must follow when a person is saved. Each: async (c, user, before) => something for the answer, or nothing */
export const saveHooks = [];

const clampLevel = (v) => Math.max(1, Math.min(99, Math.floor(Number(v)) || 9));
async function campusNames(c) { return (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id')).map((r) => r.name); }
async function devOnly(c, what) { const me = await whoIs(c); if (!isDev(me)) fail('Only the Developer can ' + what + '.', 403); return me; }

/* ------------------------------------------------------------------ the page */
/** Who a person may reach with a shared planner entry or a request: every active role at or below their own rank, on their campuses. */
export function reachOf(me, rd) {
  const mine = me.campuses || [];
  return rd.roles.filter((r) => r.active && r.level >= (me.level || 99)).filter((r) => !mine.length || !r.campus || mine.indexOf(r.campus) > -1)
    .map((r) => ({ role: r.role, level: r.level, campus: r.campus, kind: String(r.role).split('(')[0].trim() }));
}
async function getRolesPage(c) {
  const me = await whoIs(c), rd = await roleData(c), users = await allUsers(c), camps = await campusNames(c);
  const count = {}; users.forEach((u) => u.roles.forEach((r) => { count[r.toLowerCase()] = (count[r.toLowerCase()] || 0) + 1; }));
  const rosterPrograms = {}; (await rosterList(c)).forEach((r) => { (rosterPrograms[r.campus] = rosterPrograms[r.campus] || []).push(r.program); });
  const linked = {}; (await c.db.all(`SELECT user_id FROM students WHERE user_id IS NOT NULL AND status = 'enrolled'`)).forEach((s) => { linked[s.user_id] = 1; });
  return { me: me, tabsList: TABS, scopes: SCOPES, campuses: camps, programsList: PROGRAMS, featureList: FEATURES,
    previewable: users.filter((u) => mayPeek(me, u.email, rd, users)).map((u) => u.email),
    previewRoles: rd.roles.filter((r) => r.active && mayPreviewRole(me, r, rd)).map((r) => r.role),
    roles: rd.roles.map((r) => Object.assign({ users: count[r.role.toLowerCase()] || 0, access: Object.assign({}, defaultAccess(r.level), rd.access[r.role.toLowerCase()] || {}),
      features: Object.assign({}, defaultFeatures(r.level, r.readOnly), rd.features[r.role.toLowerCase()] || {}), seeded: !!rd.access[r.role.toLowerCase()] }, r)),
    users: users.map((u) => { const t = standing(u.roles.map((n) => rd.byName[n.toLowerCase()]));
      return { email: u.email, username: u.username, name: u.name, roles: u.roles, active: u.active, tabs: u.tabs, notes: u.notes, campus: u.campus, program: u.program, grade: u.grade,
        isOwner: u.isOwner, standing: t ? t.role : '', onRoster: !!linked[u.id] }; }),
    owner: (users.filter((u) => u.isOwner)[0] || {}).email || '', enforced: true, grades: gradesOf(c, 'Jamia'), stuNote: STU_NOTE, rosterPrograms: rosterPrograms,
    studentRoles: rd.roles.filter(isStudentRole).map((r) => r.role), alumniRoles: rd.roles.filter(isAlumniRole).map((r) => r.role), alumniNote: 'Alumni', canHierarchy: isDev(me) };
}

/* ------------------------------------------------------------------ roles */
async function saveRole(c, r) {
  await devOnly(c, 'change the hierarchy'); r = r || {};
  const name = clean(r.role, 120); if (!name) fail('Give the role a name.');
  const level = clampLevel(r.level), campus = clean(r.campus, 60), scope = SCOPES.indexOf(String(r.scope)) > -1 ? String(r.scope) : 'campus';
  if (campus && (await campusNames(c)).indexOf(campus) < 0) fail('That campus is not on the list of campuses.');
  const rd = await roleData(c), old = clean(r.oldRole, 120), cur = old ? rd.byName[old.toLowerCase()] : null;
  if (old && !cur) fail('That role is no longer there. Refresh the page.');
  const clash = rd.byName[name.toLowerCase()]; if (clash && (!cur || clash.id !== cur.id)) fail('A role with that name already exists.');
  if (cur && cur.role.toLowerCase() === 'developer' && (name.toLowerCase() !== 'developer' || level !== 1 || r.active === false)) fail('The Developer role keeps its name, stays at level 1 and stays active.');
  const programs = (r.programs || []).map(String).filter((p) => PROGRAMS.indexOf(p) > -1).join(',');
  if (cur) {
    await c.db.batch([
      c.db.st('UPDATE roles SET name = ?1, level = ?2, campus = ?3, scope = ?4, programs = ?5, read_only = ?6, active = ?7, notes = ?8 WHERE id = ?9', [name, level, campus, scope, programs, r.readOnly === true ? 1 : 0, r.active === false ? 0 : 1, clean(r.notes, 200), cur.id]),
      c.db.st('UPDATE users SET active_role = ?1 WHERE active_role = ?2 COLLATE NOCASE', [name, cur.role]),      // people working in it keep working in it under its new name
      c.db.st('UPDATE users SET preview_role = ?1 WHERE preview_role = ?2 COLLATE NOCASE', [name, cur.role])
    ]);
    await audit(c, 'role.save', 'roles', String(cur.id), { name: cur.role, level: cur.level, campus: cur.campus, scope: cur.scope }, { name: name, level: level, campus: campus, scope: scope }, '');
  } else {
    const top = rd.roles.length ? Math.max.apply(null, rd.roles.map((x) => x.order)) + 10 : 10;
    const made = await c.db.run('INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort, notes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)', name, level, campus, scope, programs, r.readOnly === true ? 1 : 0, r.active === false ? 0 : 1, top, clean(r.notes, 200));
    await audit(c, 'role.add', 'roles', String(made.id), null, { name: name, level: level, campus: campus, scope: scope }, '');
  }
  await bumpRoles(c);
  return { ok: true };
}
/** Removing a role also takes it off every person and out of the grids, so no dangling names are left. */
async function deleteRole(c, name) {
  await devOnly(c, 'change the hierarchy');
  const rd = await roleData(c), r = rd.byName[lower(name)]; if (!r) return true;
  if (r.role.toLowerCase() === 'developer') fail('The Developer role cannot be deleted.');
  await c.db.batch([
    c.db.st('DELETE FROM user_roles WHERE role_id = ?1', [r.id]), c.db.st('DELETE FROM role_access WHERE role_id = ?1', [r.id]), c.db.st('DELETE FROM role_features WHERE role_id = ?1', [r.id]),
    c.db.st(`UPDATE users SET active_role = '' WHERE active_role = ?1 COLLATE NOCASE`, [r.role]), c.db.st(`UPDATE users SET preview_role = '' WHERE preview_role = ?1 COLLATE NOCASE`, [r.role]),
    c.db.st('DELETE FROM roles WHERE id = ?1', [r.id])
  ]);
  await audit(c, 'role.delete', 'roles', String(r.id), { name: r.role, level: r.level, campus: r.campus, scope: r.scope }, null, '');
  await bumpRoles(c);
  return true;
}
/** names in the new top-to-bottom order; levels are left alone. */
async function reorderRoles(c, names) {
  await devOnly(c, 'change the hierarchy');
  const want = (Array.isArray(names) ? names : []).slice(0, 300).map((x) => String(x));
  await c.db.run(`UPDATE roles SET sort = COALESCE((SELECT (j.key + 1) * 10 FROM json_each(?1) j WHERE j.value = roles.name COLLATE NOCASE LIMIT 1), 9000 + roles.id)`, JSON.stringify(want));
  await bumpRoles(c);
  return true;
}
async function putGrid(c, table, col, role, map) {
  const keys = Object.keys(map); if (!keys.length) return;
  await c.db.run(`INSERT INTO ${table} (role_id, ${col}, ${table === 'role_access' ? 'access' : 'allowed'}) SELECT ?2, j.key, j.value FROM json_each(?1) j WHERE true
    ON CONFLICT(role_id, ${col}) DO UPDATE SET ${table === 'role_access' ? 'access' : 'allowed'} = excluded.${table === 'role_access' ? 'access' : 'allowed'}`, JSON.stringify(map), role.id);
}
/** access: { 'Planner': 'edit', ... } for one role. Only the pages given are changed. */
async function saveAccess(c, role, access) {
  await devOnly(c, 'change what a role may open');
  const rd = await roleData(c), r = rd.byName[lower(role)]; if (!r) fail('Which role?');
  const m = {}; TABS.forEach((t) => { const v = (access || {})[t]; if (v !== undefined) m[t] = ['none', 'view', 'edit'].indexOf(String(v).toLowerCase()) > -1 ? String(v).toLowerCase() : 'none'; });
  if (!rd.access[r.role.toLowerCase()]) { const d = defaultAccess(r.level); TABS.forEach((t) => { if (m[t] === undefined) m[t] = d[t] || 'none'; }); }   // the first save writes the whole line
  if (r.role.toLowerCase() === 'developer' && (m['Roles & Users'] !== undefined && m['Roles & Users'] !== 'edit')) fail('The Developer role always keeps Roles & Users.');
  await putGrid(c, 'role_access', 'tab', r, m);
  await audit(c, 'role.access', 'roles', String(r.id), null, m, r.role);
  await bumpRoles(c);
  return { ok: true };
}
/** features: { 'planner.tools': true, ... } for one role. Only the keys given are changed. */
async function saveFeatures(c, role, features) {
  await devOnly(c, 'change what a role may do');
  const rd = await roleData(c), r = rd.byName[lower(role)]; if (!r) fail('Which role?');
  const m = {}; FEATURE_KEYS.forEach((k) => { if ((features || {})[k] !== undefined) m[k] = features[k] ? 1 : 0; });
  await putGrid(c, 'role_features', 'feature', r, m);
  await audit(c, 'role.features', 'roles', String(r.id), null, m, r.role);
  await bumpRoles(c);
  return { ok: true };
}
/** Puts one role back to the standard for its rank. */
async function resetRoleToDefault(c, role) {
  await devOnly(c, 'change the hierarchy');
  const rd = await roleData(c), r = rd.byName[lower(role)]; if (!r) fail('That role is not in the list of roles.');
  await c.db.batch([c.db.st('DELETE FROM role_access WHERE role_id = ?1', [r.id]), c.db.st('DELETE FROM role_features WHERE role_id = ?1', [r.id])]);
  await audit(c, 'role.reset', 'roles', String(r.id), null, null, r.role);
  await bumpRoles(c);
  return { ok: true, role: r.role };
}
/** Adds whichever standard roles are missing. withTestUsers: also one example person per rank (@example.test), with no password. */
async function seedRolesCall(c, withTestUsers) {
  await devOnly(c, withTestUsers ? 'add test people' : 'add the standard roles');
  let rd = await roleData(c); const top = rd.roles.length ? Math.max.apply(null, rd.roles.map((x) => x.order)) : 0;
  const add = ROLE_SEED.filter((s) => !rd.byName[s[0].toLowerCase()]);
  if (add.length) {
    await c.db.run(`INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort) SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, 1, ?2 + (key + 1) * 10 FROM json_each(?1)`,
      JSON.stringify(add.map((x) => [x[0], x[1], x[2], x[3], x[4] || '', x[5] ? 1 : 0])), top);
    await bumpRoles(c); rd = await roleData(c);
  }
  let testUsers = 0;
  if (withTestUsers) {
    const pick = [['supervisor@example.test', 'Test USA Supervisor', 'Jamia tul Madinah USA Supervisor'], ['taleemi@example.test', 'Test Taleemi Umoor Rep', 'Taleemi Umoor Representative']];
    Array.from(new Set(rd.roles.map((r) => r.campus).filter(Boolean))).forEach((cp) => {
      const s = cp.slice(0, 3).toLowerCase();
      [['principal', 'Principal'], ['teacher', 'Teacher'], ['staff', 'Staff'], ['tutor', 'Tutor'], ['student', 'Student']].forEach((k) => pick.push([s + '.' + k[0] + '@example.test', 'Test ' + k[1] + ' ' + cp, k[1] + ' (Jamia tul Madinah ' + cp + ')']));
    });
    const have = {}; (await c.db.all(`SELECT email, username FROM users`)).forEach((u) => { have[u.email.toLowerCase()] = 1; have[String(u.username).toLowerCase()] = 1; });
    const rows = pick.filter((p) => !have[p[0]] && !have[p[0].split('@')[0]] && rd.byName[p[2].toLowerCase()]).map((p) => {
      const m = /^Student \(Jamia tul Madinah (.+)\)$/.exec(p[2]);
      return { email: p[0], username: p[0].split('@')[0], name: p[1], role: rd.byName[p[2].toLowerCase()].id, campus: m ? m[1] : '', program: m ? 'Jamia' : '', grade: m ? '1st Grade' : '' };
    });
    if (rows.length) {
      const js = JSON.stringify(rows);
      await c.db.batch([
        c.db.st(`INSERT INTO users (email, username, name, active, campus, program, grade, notes, created_at) SELECT value->>'email', value->>'username', value->>'name', 1, value->>'campus', value->>'program', value->>'grade', ?2, ?3 FROM json_each(?1)`, [js, TEST_NOTE, nowIso(c.now)]),
        c.db.st(`INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT u.id, j.value->>'role' FROM json_each(?1) j JOIN users u ON u.email = j.value->>'email'`, [js])
      ]);
      await bumpRoles(c);
    }
    testUsers = rows.length;
  }
  return { rolesAdded: add.length, accessRows: 0, featureRows: 0, testUsers: testUsers };
}

/* ------------------------------------------------------------------ people */
/** q: { oldEmail, email, name, roles: [names], active, tabs: [pages], notes, grade, campus, program, student: { program, roster } } */
async function saveUser(c, q) {
  q = q || {};
  const me = await whoIs(c), rd = await roleData(c), dev = isDev(me);
  const roleObjs = (q.roles || []).map(String).filter(Boolean).map((n) => rd.byName[n.toLowerCase()]);
  const bad = (q.roles || []).filter((n, i) => n && !roleObjs[i]); if (bad.length) fail('Not a role in the list of roles: ' + bad.map((b) => clean(b, 60)).join(', '));
  const old = lower(q.oldEmail), before = old ? await userBy(c, 'email', old) : null;
  if (old && !before) fail('That person is no longer on the list. Refresh the page.');
  if (!dev) {                                                           // nobody lifts anyone to their own rank or above
    if (before && (before.isOwner || levelOf(before, rd) <= me.level)) fail('You can only change people in the roles you oversee.', 403);
    if (roleObjs.some((r) => rankNum(r) <= me.level)) fail('You can only give roles that stand below your own.', 403);
  }
  if (before && before.isOwner && !roleObjs.some((r) => r.level <= 1) && q.roles !== undefined) roleObjs.unshift(rd.byName['developer']);   // the owner is always a Developer
  if (before && before.email === me.realEmail && q.active === false) fail('You cannot switch your own account off.');
  const name = nm(q.name).slice(0, 120);
  const stuRole = q.student ? roleObjs.filter(isStudentRole)[0] : null;
  let email = lower(q.email), stu = null;
  if (stuRole) {
    const program = clean((q.student || {}).program || 'Jamia', 20);
    if (PROGRAMS.indexOf(program) < 0) fail('Choose Jamia or Hifz.');
    stu = { campus: stuRole.campus, program: program, grade: clean(q.grade, 40), roster: !!q.student.roster };
    if (stu.roster && !stu.grade) fail('Choose their year, so they can go on the roster in the right class.');
    if (stu.roster && !name) fail('Enter their name as it should appear on the roster.');
    if (!name) fail('Enter their name.');
    if (!email) email = slug(name) + '@' + slug(stu.campus) + '.student';
    else if (email.indexOf('@') < 0) email = slug(email) + '@' + slug(stu.campus) + '.student';
  }
  if (!email || !/^[^@\s]+@[^@\s]+$/.test(email)) fail('Enter a valid email address.');
  const tabs = (q.tabs || []).map(String).filter((t) => TABS.indexOf(t) > -1);
  const at = nowIso(c.now);
  /* a made-up student address that is taken gets .2, .3 ...; a typed address that is taken is refused */
  const taken = async (e) => !!(await c.db.one('SELECT id FROM users WHERE email = ?1 AND id <> ?2', e, before ? before.id : 0));
  if (await taken(email)) {
    if (stuRole && !lower(q.email)) { const base = email; for (let n = 2; n < 60 && await taken(email); n++) email = base.replace('@', '.' + n + '@'); if (await taken(email)) fail('Too many people share that name. Type a username for them.'); }
    else fail('That email is already on the list.');
  }
  let id, roster = null;
  if (before) {
    id = before.id;
    await c.db.run('UPDATE users SET email = ?1, name = ?2, active = ?3, tab_override = ?4, notes = ?5 WHERE id = ?6', email, name, q.active === false ? 0 : 1, tabs.join(','), clean(q.notes, 200), id);
  } else {
    let uname = email.split('@')[0].replace(/[^a-z0-9._-]/g, '.').replace(/^[._-]+/, '').slice(0, 40); if (uname.length < 3) uname = (uname + '.user').slice(0, 40);
    for (let n = 2; n < 60 && await c.db.one('SELECT id FROM users WHERE username = ?1', uname); n++) uname = uname.replace(/\.\d+$/, '').slice(0, 36) + '.' + n;
    try { id = (await c.db.run('INSERT INTO users (email, username, name, active, tab_override, notes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)', email, uname, name, q.active === false ? 0 : 1, tabs.join(','), clean(q.notes, 200), at)).id; }
    catch (e) { fail('That email or username is already on the list.'); }
  }
  /* roles: the set given replaces the set held */
  if (q.roles !== undefined) {
    await c.db.batch([c.db.st('DELETE FROM user_roles WHERE user_id = ?1', [id]),
      c.db.st('INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?2, value FROM json_each(?1)', [JSON.stringify(roleObjs.map((r) => r.id)), id])]);
  }
  /* the student side: campus, programme and year, and the roster line that stands for him */
  const line = await c.db.one(`SELECT id, name, grade, campus, program FROM students WHERE user_id = ?1 AND status = 'enrolled'`, id);
  if (stu) {
    await c.db.run('UPDATE users SET campus = ?1, program = ?2, grade = ?3 WHERE id = ?4', stu.campus, stu.program, stu.grade, id);
    if (line) {                                                         // already a roster student: the roster line follows the account
      if (name.toLowerCase() !== line.name.toLowerCase() && await c.db.one(`SELECT id FROM students WHERE campus = ?1 AND program = ?2 AND name = ?3 COLLATE NOCASE AND status = 'enrolled' AND id <> ?4`, line.campus, line.program, name, line.id))
        roster = { found: true, error: 'another student on the roster already has that name, so the roster line was left as it was' };
      else { await c.db.run('UPDATE students SET name = ?1, grade = ?2, active = ?3, updated_at = ?4 WHERE id = ?5', name || line.name, stu.grade || line.grade, q.active === false ? 0 : 1, at, line.id); roster = { found: true }; }
    } else if (stu.roster) {
      if (!(await c.db.one('SELECT id FROM rosters WHERE campus = ?1 AND program = ?2 AND active = 1', stu.campus, stu.program))) roster = { error: 'there is no ' + stu.program + ' roster for ' + stu.campus };
      else {
        const hit = await c.db.one(`SELECT id, user_id FROM students WHERE campus = ?1 AND program = ?2 AND name = ?3 COLLATE NOCASE AND status = 'enrolled'`, stu.campus, stu.program, name);
        if (hit && hit.user_id && hit.user_id !== id) roster = { error: 'a student of that name on the roster already has another account' };
        else if (hit) { await c.db.run('UPDATE students SET user_id = ?1, grade = ?2, updated_at = ?3 WHERE id = ?4', id, stu.grade, at, hit.id); roster = { linked: true, found: true }; }
        else {
          const made = await c.db.run('INSERT INTO students (name, campus, program, grade, active, user_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)', name, stu.campus, stu.program, stu.grade, q.active === false ? 0 : 1, id, at);
          if (stu.program === 'Jamia') await issueIds(c, stu.campus, [{ id: made.id, name: name, grade: stu.grade }]);
          roster = { added: true, found: true };
        }
        if (roster.found) await c.db.run('UPDATE users SET notes = ?1 WHERE id = ?2 AND notes = ?3', STU_NOTE, id, '');
      }
    }
  } else {
    const set = [], args = [];
    ['grade', 'campus', 'program'].forEach((k) => { if (q[k] !== undefined) { set.push(k + ' = ?' + (args.push(clean(q[k], 40)))); } });
    if (set.length) { args.push(id); await c.db.run('UPDATE users SET ' + set.join(', ') + ' WHERE id = ?' + args.length, ...args); }
    if (line && before && name && name !== before.name) { await c.db.run('UPDATE students SET name = ?1, updated_at = ?2 WHERE id = ?3', name, at, line.id); roster = { found: true }; }
  }
  if (q.active === false) await endSessions(c, id, '');
  await bumpRoles(c);
  const after = await userBy(c, 'id', id);
  const extra = {};
  for (const h of saveHooks) { try { Object.assign(extra, (await h(c, after, before, roleObjs)) || {}); } catch (e) { extra.alumni = { error: String((e && e.message) || e) }; } }
  await audit(c, before ? 'person.save' : 'person.add', 'users', String(id), before ? { email: before.email, name: before.name, roles: before.roles, active: before.active } : null,
    { email: after.email, name: after.name, roles: after.roles, active: after.active }, '');
  if (before && before.email !== email) await authLog(c, after.username, 'ADDRESS CHANGED', before.email + ' to ' + email + ' by ' + c.user.username);
  return Object.assign({ ok: true, moved: null, roster: roster, email: email, username: after.username, alumni: null }, extra);
}
/** REMOVING A PERSON removes what was theirs, so nothing of them is left on the website: their sign-in, sessions and
 *  personal settings, their squares on the teaching grid, and whatever the other pages add (planner entries, to-dos,
 *  announcements, requests). A student's line stays on the roster; only the account goes. What the person was is kept in
 *  the record of changes, so a mistake can be put back by hand.
 *  Only someone in a higher role may remove a person; the owner cannot be removed at all. */
async function deleteUser(c, email) {
  const me = await whoIs(c), rd = await roleData(c), u = await userBy(c, 'email', lower(email));
  if (!u) return { removed: {}, alerts: 0 };
  if (u.isOwner) fail('The owner of the portal cannot be removed.');
  if (u.email === me.realEmail) fail('You cannot remove yourself.');
  if (!isDev(me) && !(me.level < levelOf(Object.assign({}, u, { active: true }), rd))) fail('You can only remove people in the roles you oversee.', 403);
  return removeAccount(c, u);
}
/** Takes one account and everything that was its own off the portal. The caller has already decided that it may go. */
export async function removeAccount(c, u) {
  const removed = {};
  for (const h of purgeHooks) { try { const r = (await h(c, u)) || {}; Object.keys(r).forEach((k) => { if (r[k]) removed[k] = (removed[k] || 0) + r[k]; }); } catch (e) { console.error('purge hook failed', e && e.stack ? e.stack : e); } }
  const res = await c.db.batch([
    c.db.st('DELETE FROM class_teachers WHERE user_id = ?1', [u.id]), c.db.st('DELETE FROM user_settings WHERE user_id = ?1', [u.id]),
    c.db.st('DELETE FROM creds WHERE user_id = ?1', [u.id]), c.db.st('DELETE FROM sessions WHERE user_id = ?1', [u.id]), c.db.st('DELETE FROM user_roles WHERE user_id = ?1', [u.id]),
    c.db.st('UPDATE students SET user_id = NULL WHERE user_id = ?1', [u.id]),
    c.db.st(`UPDATE users SET preview_user = '' WHERE preview_user = ?1 COLLATE NOCASE`, [u.email]),
    c.db.st('DELETE FROM users WHERE id = ?1', [u.id])
  ]);
  const n = (i) => ((res[i] && res[i].meta && res[i].meta.changes) || 0);
  if (n(0)) removed['teaching grid squares'] = n(0);
  if (n(1)) removed['personal settings'] = n(1);
  if (n(2)) removed['sign-in'] = n(2);
  await audit(c, 'person.delete', 'users', String(u.id), { email: u.email, username: u.username, name: u.name, roles: u.roles, campus: u.campus, program: u.program, grade: u.grade, notes: u.notes }, null, Object.keys(removed).map((k) => removed[k] + ' ' + k).join(', '));
  await authLog(c, u.username, 'PERSON REMOVED', 'by ' + c.user.username);
  await bumpRoles(c);
  return { removed: removed, alerts: 0 };
}

/* ------------------------------------------------------------------ what does someone see? (nothing is saved, nothing reloads) */
function peekOut(p, rd) {
  const labels = {}; FEATURES.forEach((f) => { labels[f.key] = { tab: f.tab, label: f.label }; });
  return { name: p.name, email: p.email === 'role@preview' ? '' : p.email, roles: p.roles, level: p.level, campuses: p.campuses, programs: p.programs, grade: p.grade || '',
    rowScope: p.rowScope, readOnly: p.readOnly, tabs: p.tabs, tabOrder: TABS, features: p.features, featureLabels: labels, reach: reachOf(p, rd).map((r) => r.role), known: p.known };
}
async function peekUser(c, email) {
  const who = lower(email), me = await whoIs(c), rd = await roleData(c), users = await allUsers(c);
  if (!mayPeek(me, who, rd, users)) fail('You can only look at people in the roles you oversee.', 403);
  const u = users.filter((x) => x.email === who)[0]; if (!u) fail('That person is not on the people list.');
  return peekOut(profile({ user: Object.assign({}, u, { previewUser: '', previewRole: '', activeRole: '' }), rd: rd }), rd);
}
async function peekRole(c, role) {
  const me = await whoIs(c), rd = await roleData(c), hit = rd.byName[lower(role)];
  if (can(me, 'Roles & Users') === 'none') fail('You do not have access to Roles & Users.', 403);
  if (!hit) fail('That role is not in the list of roles.');
  if (!mayPreviewRole(me, hit, rd)) fail('You can only look at the roles you oversee.', 403);
  const ghost = { id: 0, email: 'role@preview', username: '', name: hit.role, roles: [hit.role], active: true, isOwner: false, tabs: [], notes: '', campus: '', program: '', grade: '', theme: '' };
  return peekOut(profile({ user: ghost, rd: rd }), rd);
}

/* ------------------------------------------------------------------ first passwords for a whole campus of students */
/** The students who would be given a password: active, in a Student role, of one campus or all; without one yet, unless all.
 *  The page makes the passwords (they never travel as typed) and sends back what to keep with setStudentPasswords. */
async function getStudentsForPasswords(c, campus, all) {
  const rd = await roleData(c), ids = rd.roles.filter(isStudentRole).map((r) => r.id); if (!ids.length) return { rows: [], note: 'There is no Student role yet.' };
  const rows = await c.db.all(`SELECT DISTINCT u.email, u.username, u.name, u.campus, u.grade, (cr.user_id IS NOT NULL) AS has FROM users u JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN creds cr ON cr.user_id = u.id WHERE u.active = 1 AND ur.role_id IN (SELECT value FROM json_each(?1)) AND (?2 = '' OR u.campus = ?2 COLLATE NOCASE) ORDER BY u.campus, u.grade, u.name COLLATE NOCASE`,
    JSON.stringify(ids), clean(campus, 60));
  const list = rows.filter((r) => all === true || !r.has).map((r) => ({ email: r.email, username: r.username, name: r.name, campus: r.campus, grade: r.grade }));
  return { rows: list, note: list.length ? '' : 'Every student' + (campus ? ' at ' + clean(campus, 60) : '') + ' already has a password.' };
}
/** list: [{ email, clientSalt, clientHash }], at most 25 a call. Each is a temporary password: it must be changed at the first sign-in. */
async function setStudentPasswords(c, list) {
  if (!Array.isArray(list) || !list.length) fail('There is nobody to set a password for.');
  if (list.length > 25) fail('At most 25 at a time.');
  const rd = await roleData(c), stuIds = rd.roles.filter(isStudentRole).map((r) => r.id);
  const ok = await c.db.all(`SELECT DISTINCT u.id, u.email, u.username FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN json_each(?1) j ON u.email = j.value->>'email'
    WHERE ur.role_id IN (SELECT value FROM json_each(?2)) AND u.active = 1`, JSON.stringify(list.map((x) => ({ email: lower(x.email) }))), JSON.stringify(stuIds));
  const byMail = {}; ok.forEach((u) => { byMail[u.email.toLowerCase()] = u; });
  const rows = list.map((x) => ({ u: byMail[lower(x.email)], salt: x.clientSalt, hash: x.clientHash })).filter((x) => x.u);
  if (rows.length !== list.length) fail('Some of those accounts are not active students any more. Close this window and start again.');
  await putPasswords(c, rows.map((x) => ({ userId: x.u.id, clientSalt: x.salt, clientHash: x.hash })), true);
  await authLog(c, c.user.username, 'RESET', rows.length + ' student password(s) set');
  return { done: rows.length };
}

register({
  getRolesPage: { rule: ['Roles & Users', 'view'], run: getRolesPage },
  defaultAccessFor: { rule: ['Roles & Users', 'view'], run: (c, level) => defaultAccess(clampLevel(level)) },
  defaultFeaturesFor: { rule: ['Roles & Users', 'view'], run: (c, level, readOnly) => defaultFeatures(clampLevel(level), !!readOnly) },
  saveRole: { rule: ['Roles & Users', 'edit'], run: saveRole },
  deleteRole: { rule: ['Roles & Users', 'edit'], run: deleteRole },
  reorderRoles: { rule: ['Roles & Users', 'edit'], run: reorderRoles },
  saveAccess: { rule: ['Roles & Users', 'edit'], run: saveAccess },
  saveFeatures: { rule: ['Roles & Users', 'edit'], run: saveFeatures },
  resetRoleToDefault: { rule: ['Roles & Users', 'edit'], run: resetRoleToDefault },
  seedRoles: { rule: ['Roles & Users', 'edit'], run: seedRolesCall },
  saveUser: { rule: ['Roles & Users', 'edit'], run: saveUser },
  deleteUser: { rule: ['Roles & Users', 'edit'], run: deleteUser },
  peekUser: { rule: 'session', run: peekUser },
  peekRole: { rule: 'session', run: peekRole },
  getStudentsForPasswords: { rule: ['Roles & Users', 'edit'], run: getStudentsForPasswords },
  setStudentPasswords: { rule: ['Roles & Users', 'edit'], run: setStudentPasswords }
});
export { numOrd };
