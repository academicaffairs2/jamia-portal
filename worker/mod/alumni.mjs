/* ALUMNI: graduates of the Jamia, as people of the portal in their own right.
 *
 * THE LIST OF RECORD is the students table: a graduate keeps the line he had as a student (and his Student ID), with status
 * 'alumni', the year he graduated and the day he moved on. Nothing has to be kept in step, because there is only one list.
 *   - a graduate who had a student account keeps it - same address, username and password - and changes role, Student to Alumni;
 *   - someone added by hand gets a line, a Student ID and an account (name@campus.alumni) that cannot sign in until a password is set;
 *   - ONE PERSON, ONE ACCOUNT: someone on staff who is also a graduate keeps the account he has and gains the Alumni role beside
 *     his own. His line points at that account, so a different spelling of his name on the two never makes a second account.
 *     An unused account that had been made for his line is removed, not left switched off.
 * A graduate is not a student: no year, no student pages. What he keeps up to date here (how to reach him, what he is doing now,
 * the certifications and degrees he has completed) is in alumni_details, by his line.
 */
import { fail, clean, lower, nowIso } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, can, myCampuses, roleData, userBy, allUsers, bumpRoles, isStudentRole, isAlumniRole, isDev, levelOf } from '../core/roles.mjs';
import { today, nm } from '../core/school.mjs';
import { rosterList, issueIds, makeAccounts, STU_NOTE } from './students.mjs';
import { saveHooks, removeAccount } from './rolesadmin.mjs';

export const AL_NOTE = 'Alumni';
const QUAL_KINDS = ['Degree', 'Certification', 'Ijazah', 'Other'], QUAL_MAX = 15;
export const DOING = ['Teaching', 'Imamat', 'Further Islamic Study', 'University Or College', 'Working', 'Service In Dawat-e-Islami', 'Other'];
const yearOf = (v) => { const m = /^(19[5-9]\d|20\d\d)$/.exec(String(v == null ? '' : v).trim()); return m ? m[1] : ''; };
const classOf = (g) => (g ? 'Class of ' + g : '');
const parse = (v) => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
export async function jamiaCampuses(c) { return (await rosterList(c)).filter((r) => r.program === 'Jamia').map((r) => r.campus); }

/** The Alumni role of a campus. Made the first time it is needed (rank 9, the campus's own). */
export async function alumniRole(c, campus) {
  const rd = await roleData(c), hit = rd.roles.filter((r) => r.active && isAlumniRole(r) && r.campus.toLowerCase() === String(campus).toLowerCase())[0];
  if (hit) return hit;
  const name = 'Alumni (Jamia tul Madinah ' + campus + ')', old = await c.db.one('SELECT id FROM roles WHERE name = ?1', name);
  let id = old && old.id;
  if (id) await c.db.run(`UPDATE roles SET active = 1, level = 9, campus = ?2, scope = 'campus' WHERE id = ?1`, id, campus);
  else id = (await c.db.run(`INSERT INTO roles (name, level, campus, scope, programs, sort) VALUES (?1, 9, ?2, 'campus', 'Jamia', 900)`, name, campus)).id;
  await bumpRoles(c);
  return { id: id, role: name, campus: campus, level: 9 };
}
/** Student accounts that become alumni accounts: the Student role goes, the campus's Alumni role comes, the year is cleared. */
export async function toAlumniAccounts(c, campus, userIds) {
  if (!userIds.length) return 0;
  const role = await alumniRole(c, campus), js = JSON.stringify(userIds);
  await c.db.batch([
    c.db.st(`DELETE FROM user_roles WHERE user_id IN (SELECT value FROM json_each(?1)) AND role_id IN (SELECT id FROM roles WHERE scope = 'own' AND campus <> '')`, [js]),
    c.db.st('INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT value, ?2 FROM json_each(?1)', [js, role.id]),
    c.db.st(`UPDATE users SET grade = '', active_role = '', notes = CASE WHEN notes = ?2 OR notes = '' THEN ?3 ELSE notes END WHERE id IN (SELECT value FROM json_each(?1))`, [js, STU_NOTE, AL_NOTE])
  ]);
  await bumpRoles(c);
  return userIds.length;
}
/** Accounts for graduates of one campus who have none. rows: [{ id, name }]. They cannot sign in until a password is set. */
export async function alumniAccounts(c, campus, rows) {
  if (!rows.length) return 0;
  const role = await alumniRole(c, campus);
  return (await makeAccounts(c, campus, 'Jamia', rows.map((r) => ({ id: r.id, name: r.name, grade: '', active: 1 })), { role: role, domain: 'alumni', note: AL_NOTE })).added;
}
/** A new line for a graduate, with a Student ID. -> its id */
async function addLine(c, campus, name, graduated, userId) {
  const at = nowIso(c.now);
  const made = await c.db.run(`INSERT INTO students (name, campus, program, grade, active, status, user_id, graduated, moved_on, created_at) VALUES (?1, ?2, 'Jamia', '', 1, 'alumni', ?3, ?4, ?5, ?6)`, name, campus, userId || null, graduated || '', today(c), at);
  await issueIds(c, campus, [{ id: made.id, name: name, grade: 'Alumni' }]);
  return made.id;
}
const staffRole = (r) => !!r && !isStudentRole(r) && !isAlumniRole(r);
async function hasPassword(c, userId) { return !!(await c.db.one(`SELECT user_id FROM creds WHERE user_id = ?1 AND hash <> ''`, userId)); }
async function mayChange(c, u) {
  const me = await whoIs(c), rd = await roleData(c);
  if (!isDev(me) && !(me.level < levelOf(Object.assign({}, u, { active: true }), rd))) fail('You can only change people in the roles you oversee.', 403);
  return { me: me, rd: rd };
}
function campusMine(me, campus) { const mine = myCampuses(me); if (mine.length && mine.indexOf(campus) < 0) fail('Your role only covers ' + mine.join(', ') + '.', 403); }

/** FROM ROLES & USERS. q: { email, graduated, campus, listedAs }. A student's line becomes an alumni line and his account an alumni
 *  account. Anyone else (a teacher who is a graduate) gains the Alumni role beside the roles he has; q.campus says which campus he
 *  graduated from. q.listedAs names the line the alumni list already has for him when it is written differently from his account:
 *  the two are joined and no line is added. */
async function alMakeAlumni(c, q) {
  q = q || {}; const u = await userBy(c, 'email', lower(q.email)); if (!u) fail('That person is not on the list.');
  const { me, rd } = await mayChange(c, u);
  if (!nm(u.name)) fail('Give this person a name first.');
  const rs = u.roles.map((n) => rd.byName[n.toLowerCase()]).filter(Boolean);
  if (rs.some(isAlumniRole)) fail(u.name + ' is already an alumnus.');
  const yr = yearOf(q.graduated); if (q.graduated && !yr) fail('Enter the year he graduated as four digits, for example 2027.');
  const camps = await jamiaCampuses(c), at = nowIso(c.now);
  const line = await c.db.one(`SELECT id, campus, program, student_no FROM students WHERE user_id = ?1 AND status = 'enrolled'`, u.id);
  let out;
  if (line || rs.some(isStudentRole)) {
    if (line && line.program !== 'Jamia') fail(u.name + ' is on the ' + line.program + ' roster. Only students of the Jamia graduate to the alumni.');
    const campus = (line && line.campus) || u.campus || (rs.filter((r) => r.campus)[0] || {}).campus || '';
    if (camps.indexOf(campus) < 0) fail('Choose the campus he graduated from.');
    campusMine(me, campus);
    let id = line && line.id;
    if (line) await c.db.run(`UPDATE students SET status = 'alumni', graduated = ?1, moved_on = ?2, updated_at = ?3 WHERE id = ?4`, yr, today(c), at, line.id);
    else id = await addLine(c, campus, nm(u.name), yr, u.id);
    await toAlumniAccounts(c, campus, [u.id]);
    await c.db.run('UPDATE users SET campus = ?1 WHERE id = ?2', campus, u.id);
    out = { kind: 'student', campus: campus, moved: !!line, id: line ? line.student_no : '' };
    await audit(c, 'alumni.move', 'students', String(id), null, { graduated: yr }, u.name);
  } else {
    const campus = String(q.campus || '').trim(); if (camps.indexOf(campus) < 0) fail('Choose the campus he graduated from.');
    campusMine(me, campus);
    const as = nm(q.listedAs); let joined = '', removed = [];
    const own = await c.db.one(`SELECT id FROM students WHERE user_id = ?1 AND status = 'alumni'`, u.id);
    if (as && !own) {
      const row = await c.db.one(`SELECT id, name, user_id FROM students WHERE status = 'alumni' AND campus = ?1 AND name = ?2 COLLATE NOCASE ORDER BY id LIMIT 1`, campus, as);
      if (!row) fail(as + ' is not on the ' + campus + ' alumni list.');
      if (row.user_id && row.user_id !== u.id) {
        const holder = await userBy(c, 'id', row.user_id);
        if (holder) {
          const onStaff = holder.roles.map((n) => rd.byName[n.toLowerCase()]).some(staffRole);
          if (holder.active && onStaff) fail(row.name + ' is already joined to another account (' + holder.email + ').');
          if (holder.active && await hasPassword(c, holder.id)) fail(row.name + ' already has an account that is in use (' + holder.email + '). If he is the same person, turn that account off first, then do this again.');
          await removeAccount(c, holder); removed.push(holder.email);          // the unused account that was made for that line goes
        }
      }
      await c.db.run('UPDATE students SET user_id = ?1, updated_at = ?2 WHERE id = ?3', u.id, at, row.id); joined = row.name;
    } else if (!own) {
      const free = await c.db.one(`SELECT id FROM students WHERE status = 'alumni' AND campus = ?1 AND name = ?2 COLLATE NOCASE AND user_id IS NULL ORDER BY id LIMIT 1`, campus, nm(u.name));
      if (free) await c.db.run('UPDATE students SET user_id = ?1, graduated = CASE WHEN graduated = \'\' THEN ?2 ELSE graduated END, updated_at = ?3 WHERE id = ?4', u.id, yr, at, free.id);
      else await addLine(c, campus, nm(u.name), yr, u.id);
    }
    const role = await alumniRole(c, campus);
    await c.db.run('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?1, ?2)', u.id, role.id); await bumpRoles(c);
    out = { kind: 'staff', campus: campus, role: role.role, listedAs: joined, removed: removed };
    await audit(c, 'alumni.role', 'users', String(u.id), null, { role: role.role, listedAs: joined }, u.name);
  }
  return out;
}
/** FROM ROLES & USERS. q: { name, campus, graduated }. Someone who was never on the portal: a line on the alumni list, and an account. */
async function alAddPerson(c, q) {
  q = q || {}; const me = await whoIs(c), name = nm(clean(q.name, 80)), campus = String(q.campus || '').trim(), yr = yearOf(q.graduated);
  if (!name) fail('Enter his name.');
  if ((await jamiaCampuses(c)).indexOf(campus) < 0) fail('Choose the campus he graduated from.');
  campusMine(me, campus);
  if (q.graduated && !yr) fail('Enter the year he graduated as four digits, for example 2019.');
  if (await c.db.one(`SELECT id FROM students WHERE campus = ?1 AND program = 'Jamia' AND status = 'enrolled' AND name = ?2 COLLATE NOCASE`, campus, name)) fail(name + ' is on the ' + campus + ' roster as a student. Use Move To Alumni on his row instead.');
  let row = await c.db.one(`SELECT id, user_id FROM students WHERE status = 'alumni' AND campus = ?1 AND name = ?2 COLLATE NOCASE ORDER BY id LIMIT 1`, campus, name);
  const already = !!row; if (!row) row = { id: await addLine(c, campus, name, yr, null), user_id: null };
  let staff = false, email = '';
  if (!row.user_id) {
    const rd = await roleData(c), same = (await allUsers(c)).filter((u) => u.active && nm(u.name).toLowerCase() === name.toLowerCase() && u.roles.map((n) => rd.byName[n.toLowerCase()]).some(staffRole));
    const free = [];
    for (const u of same) if (!(await c.db.one(`SELECT id FROM students WHERE user_id = ?1 AND status = 'alumni'`, u.id))) free.push(u);
    if (free.length === 1) {                                            // he is on staff already: the role goes onto the account he has
      const role = await alumniRole(c, campus);
      await c.db.batch([c.db.st('UPDATE students SET user_id = ?1 WHERE id = ?2', [free[0].id, row.id]), c.db.st('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?1, ?2)', [free[0].id, role.id])]);
      await bumpRoles(c); staff = true; email = free[0].email;
    } else {
      await alumniAccounts(c, campus, [{ id: row.id, name: name }]);
      const u = await c.db.one('SELECT u.email FROM students s JOIN users u ON u.id = s.user_id WHERE s.id = ?1', row.id); email = u ? u.email : '';
    }
  }
  await audit(c, 'alumni.add', 'students', String(row.id), null, { name: name, campus: campus, graduated: yr }, '');
  return { already: already, email: email, staff: staff };
}

/* ------------------------------------------------------------------ the Alumni page */
export function cleanQuals(list) {
  const txt = (x, n) => clean(x, n), out = [];
  (Array.isArray(list) ? list : []).forEach((q) => {
    if (!q || out.length >= QUAL_MAX) return; const title = txt(q.title, 120); if (!title) return;
    out.push({ kind: QUAL_KINDS.indexOf(String(q.kind)) > -1 ? String(q.kind) : 'Other', title: title, from: txt(q.from, 120), year: yearOf(q.year) });
  });
  return out;
}
const detailsOf = (d) => ({ phone: (d && d.phone) || '', contact: (d && d.contact) || '', city: (d && d.city) || '', country: (d && d.country) || '', doing: parse(d && d.doing).filter((x) => DOING.indexOf(x) > -1), where: (d && d.place) || '',
  confirmed: (d && d.confirmed) || '', quals: cleanQuals(parse(d && d.quals)) });
async function myLine(c, me) {
  return c.db.one(`SELECT s.id, s.student_no, s.name, s.campus, s.graduated FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'alumni' ORDER BY s.id LIMIT 1`, me.email);
}
/** What the page shows. A graduate gets his own record and what he has told us; Principals and above get the directory of their
 *  campuses and the counts. */
async function getAlumni(c) {
  const me = await whoIs(c), t = today(c);
  if (me.alumni) {
    const a = await myLine(c, me), d = a ? await c.db.one('SELECT * FROM alumni_details WHERE student_id = ?1', a.id) : null, campus = (a && a.campus) || (me.campuses || [])[0] || '';
    return { mode: 'self', doingList: DOING, qualKinds: QUAL_KINDS, qualMax: QUAL_MAX, today: t,
      me: Object.assign({ name: me.name, campus: campus, found: !!a, id: a ? a.student_no : '', graduated: a ? a.graduated : '', classOf: classOf(a && a.graduated),
        note: a ? '' : 'Your name, ' + (me.name || 'as it is on your account') + ', is not on the alumni list of the ' + (campus || 'campus') + ' campus. Ask your Principal. They will escalate it and get it taken care of.' }, detailsOf(d)) };
  }
  const mine = myCampuses(me), camps = (await jamiaCampuses(c)).filter((k) => !mine.length || mine.indexOf(k) > -1), rd = await roleData(c);
  const rows = await c.db.all(`SELECT s.id, s.student_no, s.name, s.campus, s.graduated, s.user_id, u.email, u.name AS uname, u.active AS uactive, (SELECT 1 FROM creds cr WHERE cr.user_id = u.id AND cr.hash <> '') AS ready,
      (SELECT group_concat(r.name, '|') FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles, d.phone, d.contact, d.city, d.country, d.doing, d.place, d.quals, d.confirmed
    FROM students s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN alumni_details d ON d.student_id = s.id
    WHERE s.status = 'alumni' AND s.campus IN (SELECT value FROM json_each(?1)) ORDER BY s.graduated DESC, s.campus, s.name COLLATE NOCASE LIMIT 5000`, JSON.stringify(camps));
  const yearAgo = (Number(t.slice(0, 4)) - 1) + t.slice(4);
  return { mode: 'staff', canEdit: can(me, 'Alumni') === 'edit', doingList: DOING, today: t, errors: [], campuses: camps,
    alumni: rows.map((r) => { const d = detailsOf(r), staff = String(r.roles || '').split('|').map((n) => rd.byName[n.toLowerCase()]).some(staffRole);
      return Object.assign({ line: r.id, campus: r.campus, id: r.student_no, name: r.name, graduated: r.graduated, account: !r.user_id ? 'none' : !r.uactive ? 'off' : r.ready ? 'ready' : 'no password',
        fresh: !!(d.confirmed && d.confirmed >= yearAgo), staff: staff, acctName: r.uname && nm(r.uname).toLowerCase() !== r.name.toLowerCase() ? r.uname : '' }, d); }) };
}
/** A graduate saves how to reach him and what he is doing now. Saving also confirms it as of today. */
async function alSaveDetails(c, q) {
  const me = await whoIs(c); q = q || {};
  if (!me.alumni || !me.email) fail('Only a graduate can change his own details.');
  const a = await myLine(c, me); if (!a) fail('Your name is not on the alumni list yet. Ask your Principal. They will escalate it and get it taken care of.');
  const contact = clean(q.contact, 120); if (contact && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) fail('That email address does not look right.');
  const doing = (Array.isArray(q.doing) ? q.doing : []).map(String).filter((x) => DOING.indexOf(x) > -1);
  if (Array.isArray(q.quals) && q.quals.length > QUAL_MAX) fail('At most ' + QUAL_MAX + ' certifications and degrees can be listed.');
  const quals = cleanQuals(q.quals), t = today(c);
  await c.db.run(`INSERT INTO alumni_details (student_id, phone, contact, city, country, doing, place, quals, confirmed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ON CONFLICT(student_id) DO UPDATE SET phone = excluded.phone, contact = excluded.contact, city = excluded.city, country = excluded.country, doing = excluded.doing, place = excluded.place, quals = excluded.quals,
      confirmed = excluded.confirmed, updated_at = excluded.updated_at`, a.id, clean(q.phone, 40), contact, clean(q.city, 80), clean(q.country, 80), JSON.stringify(doing), clean(q.where, 200), JSON.stringify(quals), t, nowIso(c.now));
  return { ok: true, confirmed: t, quals: quals };
}
/** Principals and above correct a graduate's name or class year. q: { line, name, graduated } */
async function alSaveLine(c, q) {
  const me = await whoIs(c); q = q || {};
  const row = await c.db.one(`SELECT id, name, campus, graduated, user_id FROM students WHERE id = ?1 AND status = 'alumni'`, Number(q.line) || 0); if (!row) fail('That graduate is no longer on the alumni list.');
  campusMine(me, row.campus);
  const name = nm(clean(q.name, 80)), yr = yearOf(q.graduated); if (!name) fail('Enter his name.');
  if (String(q.graduated || '').trim() && !yr) fail('Enter the year he graduated as four digits, for example 2027.');
  await c.db.run('UPDATE students SET name = ?1, graduated = ?2, updated_at = ?3 WHERE id = ?4', name, yr, nowIso(c.now), row.id);
  /* An account that is only an alumni account carries the same name. Someone on staff keeps the name his account has. */
  if (row.user_id) await c.db.run(`UPDATE users SET name = ?1 WHERE id = ?2 AND notes = ?3 AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = users.id AND r.level < 9)`, name, row.user_id, AL_NOTE);
  await audit(c, 'alumni.edit', 'students', String(row.id), { name: row.name, graduated: row.graduated }, { name: name, graduated: yr }, '');
  return { ok: true, name: name, graduated: yr };
}
/** Takes someone off the alumni list who was put there by mistake. His line is kept (so his Student ID is never used again) and
 *  marked as left; the Alumni role comes off his account, and an account with no other role is switched off, never deleted. */
async function alRemoveLine(c, lineId) {
  const me = await whoIs(c), row = await c.db.one(`SELECT id, name, campus, user_id FROM students WHERE id = ?1 AND status = 'alumni'`, Number(lineId) || 0); if (!row) fail('That graduate is no longer on the alumni list.');
  campusMine(me, row.campus);
  await c.db.run(`UPDATE students SET status = 'left', active = 0, user_id = NULL, updated_at = ?1 WHERE id = ?2`, nowIso(c.now), row.id);
  let account = '';
  if (row.user_id) {
    await c.db.run(`DELETE FROM user_roles WHERE user_id = ?1 AND role_id IN (SELECT id FROM roles WHERE level >= 9 AND name LIKE 'Alumni%')`, row.user_id);
    const left = await c.db.one('SELECT COUNT(*) AS n FROM user_roles WHERE user_id = ?1', row.user_id);
    if (!left.n) { await c.db.batch([c.db.st('UPDATE users SET active = 0 WHERE id = ?1 AND is_owner = 0', [row.user_id]), c.db.st('DELETE FROM sessions WHERE user_id = ?1', [row.user_id])]); account = 'off'; } else account = 'kept';
    await bumpRoles(c);
  }
  await audit(c, 'alumni.remove', 'students', String(row.id), { name: row.name, campus: row.campus }, null, '');
  return { removed: true, account: account };
}

/* Roles & Users: the Alumni role given or taken by hand on the person's own line there keeps the alumni list in step. */
saveHooks.push(async (c, after, before, roleObjs) => {
  if (!after) return null;
  const now = (roleObjs || []).filter(isAlumniRole)[0] || null, rd = await roleData(c), had = !!before && before.roles.map((n) => rd.byName[n.toLowerCase()]).some(isAlumniRole);
  const own = await c.db.one(`SELECT id FROM students WHERE user_id = ?1 AND status = 'alumni'`, after.id);
  if (now && !own && now.campus && nm(after.name)) {
    const free = await c.db.one(`SELECT id FROM students WHERE status = 'alumni' AND campus = ?1 AND name = ?2 COLLATE NOCASE AND user_id IS NULL ORDER BY id LIMIT 1`, now.campus, nm(after.name));
    if (free) { await c.db.run('UPDATE students SET user_id = ?1 WHERE id = ?2', after.id, free.id); return { alumni: { added: false, already: true, joined: true } }; }
    if ((await jamiaCampuses(c)).indexOf(now.campus) < 0) return null;
    await addLine(c, now.campus, nm(after.name), '', after.id); return { alumni: { added: true } };
  }
  if (!now && had && own) { await c.db.run('UPDATE students SET user_id = NULL WHERE id = ?1', own.id); return { alumni: { unlinked: true } }; }
  return null;
});

register({
  getAlumni: { rule: ['Alumni', 'view'], run: getAlumni },
  alSaveDetails: { rule: ['Alumni', 'view'], write: true, run: alSaveDetails },
  alSaveLine: { rule: ['Alumni', 'edit'], run: alSaveLine },
  alRemoveLine: { rule: ['Alumni', 'edit'], run: alRemoveLine },
  alMakeAlumni: { rule: ['Roles & Users', 'edit'], run: alMakeAlumni },
  alAddPerson: { rule: ['Roles & Users', 'edit'], run: alAddPerson }
});
