/* BRINGING THE OLD PORTAL IN. The Developer copies rows out of the old portal's sheets and pastes them here, one kind at a time.
 *
 * Each kind takes the rows exactly as the old sheet has them (the first row is the headings) and can be CHECKED first: a check
 * reads everything, says line by line what would be added, changed or left out and why, and changes nothing. Running the same
 * rows twice adds nothing twice: what is already here is left as it is, or brought into line.
 *
 * THE ORDER THAT WORKS: roles, role access, role features, then people, rosters, alumni, holidays, periods, and last the
 * gradebook classes. Passwords are never brought over: the old ones are sealed, so each person is given a new one here.
 * History (Academic Coursework and Personal Development attendance, conduct, evaluation scores) has its own kinds:
 * see history.mjs. They come after the rosters, since every mark is filed under a student who is already here.
 *
 *   kind       pasted from                         headings looked for
 *   roles      settings workbook, Roles            Order, Role, Level, Campus, Data Scope, Programs, Read Only, Active
 *   access     settings workbook, Role Access      Role, then one heading for each page (none / view / edit)
 *   features   settings workbook, Role Features    Role, then one heading for each switch (TRUE / FALSE)
 *   people     settings workbook, Users            Email, Name, Roles, Active, Tab Override, Notes, Campus (students are left out: they come from the rosters)
 *   roster     a campus roster sheet               Name, Grade, Active, Student ID          (opt.campus, opt.program)
 *   alumni     a roster's Alumni tab               Student ID, Name, Graduated, Campus
 *   holidays   settings workbook, Holidays         Date, Campus (or ALL), Note, End Date
 *   periods    settings workbook, Periods          Active, Campus, Year, Period, Teachers, Period Name
 *   classes    settings workbook, GB Classes       Campus, Year, Period, Term, Subject, Status
 *   categories settings workbook, Categories       Category, Color
 *   planner    settings workbook, Events           ID, Title, Category, Start, End, AllDay, RRULE, Exceptions, Notes, Owner, Audience, Created By   (opt.owner, opt.to, opt.settings)
 *   todos      settings workbook, Todos            ID, Text, Done, Order, Date, Category, Owner     (opt.owner, opt.to)
 *
 * PEOPLE WHO ARE TWO THINGS. A student who also tutors, and a graduate who is now on staff, each have ONE account.
 *   - people: a line that names a Student role is left for the roster to make; run People again after the rosters and it
 *     adds the staff roles to the account the roster made. Anyone already here only gains the staff roles he lacks.
 *   - alumni: an Account column (the person's sign-in email) joins the graduate's line to that account in place of making
 *     a second one. So does an account already standing at the address the line would be given.
 *
 * THE QUEUE. Rows can also be left in the import_queue table (kind, opt, rows as a JSON list of lists with the headings
 * first). The portal works through them itself every five minutes, oldest first, as the Developer, and writes what
 * happened beside each. That is how the old portal's records are brought in without anyone pasting anything.
 */
import { fail, clean, cleanText, lower, nowIso, isDay, truthy, UserError } from '../core/util.mjs';
import { register, audit, jobs } from '../core/api.mjs';
import { roleData, bumpRoles, isStudentRole, isAlumniRole, TABS, FEATURE_KEYS, SCOPES, PROGRAMS } from '../core/roles.mjs';
import { today, yearNow, idParse, nm, slug, gradesOf, gradeLevel, JAMIA_GRADES } from '../core/school.mjs';
import { makeAccounts } from './students.mjs';
import { alumniAccounts, alumniRole, cleanQuals, DOING } from './alumni.mjs';
import { daysOffChanged, PERSONAL_KEYS } from './settings.mjs';
import { stamp, gbCfg } from './gradebook.mjs';
import { HISTORY, HISTORY_KINDS } from './history.mjs';

const MAX = 400;
const KINDS = ['roles', 'access', 'features', 'people', 'roster', 'alumni', 'holidays', 'periods', 'classes', 'categories', 'planner', 'todos'].concat(HISTORY_KINDS);
/** A row's cell by any of the names the heading may have, whatever the capitals or spaces around it. */
function getter(row) { const m = {}; Object.keys(row || {}).forEach((k) => { m[String(k).trim().toLowerCase()] = row[k]; }); return (...names) => { for (const n of names) { const v = m[n.toLowerCase()]; if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim(); } return ''; }; }
const yes = (v) => truthy(v) || /^(y|x|active)$/i.test(String(v).trim());
const dayOf = (v) => { const s = String(v || '').trim(); let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2); m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : ''; };
function gradeOf(c, program, text) {
  const list = gradesOf(c, program); if (list.length === 1) return list[0];
  const t = String(text || '').trim(), hit = list.filter((g) => g.toLowerCase() === t.toLowerCase())[0]; if (hit) return hit;
  const lv = gradeLevel(t); return lv ? JAMIA_GRADES[lv - 1] : '';
}

const DO = {
  async roles(c, rows, opt, out) {
    const rd = await roleData(c), add = [], upd = [];
    rows.forEach((row, i) => {
      const g = getter(row), name = clean(g('Role'), 120), level = Number(g('Level')); if (!name) return out.skip(i, 'no role name');
      if (!(level >= 1 && level <= 99)) return out.skip(i, name + ': the level is not a number from 1 to 99');
      const scope = SCOPES.indexOf(g('Data Scope').toLowerCase()) > -1 ? g('Data Scope').toLowerCase() : 'campus';
      const o = { name: name, level: Math.round(level), campus: clean(g('Campus'), 60), scope: scope, programs: g('Programs').split(/[,|]/).map((p) => p.trim()).filter((p) => PROGRAMS.indexOf(p) > -1).join(','), ro: yes(g('Read Only')) ? 1 : 0,
        active: g('Active') === '' ? 1 : (yes(g('Active')) ? 1 : 0), sort: Number(g('Order')) || (i + 1) * 10 };
      (rd.byName[name.toLowerCase()] ? upd : add).push(o);
    });
    out.add = add.length; out.update = upd.length; if (out.check) return;
    const js = JSON.stringify(add.concat(upd));
    await c.db.run(`INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort) SELECT value->>'name', value->>'level', value->>'campus', value->>'scope', value->>'programs', value->>'ro', value->>'active', value->>'sort' FROM json_each(?1) WHERE true
      ON CONFLICT(name) DO UPDATE SET level = excluded.level, campus = excluded.campus, scope = excluded.scope, programs = excluded.programs, read_only = excluded.read_only, active = excluded.active, sort = excluded.sort`, js);
    await bumpRoles(c);
  },
  async access(c, rows, opt, out) {
    const rd = await roleData(c), set = [];
    rows.forEach((row, i) => {
      const g = getter(row), r = rd.byName[g('Role').toLowerCase()]; if (!r) return out.skip(i, (g('Role') || 'A line with no role') + ': not a role here. Bring the roles in first.');
      let n = 0; TABS.forEach((t) => { const v = g(t).toLowerCase(); if (['none', 'view', 'edit'].indexOf(v) > -1) { set.push([r.id, t, v]); n++; } });
      if (n) out.add++; else out.skip(i, r.role + ': no page on this line says none, view or edit');
    });
    if (out.check || !set.length) return;
    await c.db.run(`INSERT INTO role_access (role_id, tab, access) SELECT value->>0, value->>1, value->>2 FROM json_each(?1) WHERE true ON CONFLICT(role_id, tab) DO UPDATE SET access = excluded.access`, JSON.stringify(set));
    await bumpRoles(c);
  },
  async features(c, rows, opt, out) {
    const rd = await roleData(c), set = [];
    rows.forEach((row, i) => {
      const g = getter(row), r = rd.byName[g('Role').toLowerCase()]; if (!r) return out.skip(i, (g('Role') || 'A line with no role') + ': not a role here. Bring the roles in first.');
      let n = 0; FEATURE_KEYS.forEach((k) => { const v = g(k); if (v !== '') { set.push([r.id, k, yes(v) ? 1 : 0]); n++; } });
      if (n) out.add++; else out.skip(i, r.role + ': no switch on this line that the portal still has');
    });
    if (out.check || !set.length) return;
    await c.db.run(`INSERT INTO role_features (role_id, feature, allowed) SELECT value->>0, value->>1, value->>2 FROM json_each(?1) WHERE true ON CONFLICT(role_id, feature) DO UPDATE SET allowed = excluded.allowed`, JSON.stringify(set));
    await bumpRoles(c);
  },
  /* Staff only. A student's account is made from his roster line, an alumnus's from the alumni list, so those lines are left out here. */
  async people(c, rows, opt, out) {
    const rd = await roleData(c), have = {}, names = {}, add = [], held = {}, more = [];
    const got = await c.db.batch([c.db.st('SELECT email, username FROM users'), c.db.st('SELECT u.email, ur.role_id FROM user_roles ur JOIN users u ON u.id = ur.user_id')]);
    (got[0].results || []).forEach((u) => { have[String(u.email).toLowerCase()] = 1; names[String(u.username).toLowerCase()] = 1; });
    (got[1].results || []).forEach((x) => { const e = String(x.email).toLowerCase(); (held[e] = held[e] || {})[x.role_id] = 1; });
    rows.forEach((row, i) => {
      const g = getter(row), email = lower(g('Email')), name = nm(clean(g('Name'), 80)); if (!email) return;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return out.skip(i, email + ': not an email address');
      const roles = g('Roles').split('|').map((r) => r.trim()).filter(Boolean), objs = roles.map((r) => rd.byName[r.toLowerCase()]), unknown = roles.filter((r, k) => !objs[k]);
      if (unknown.length) return out.skip(i, email + ': not a role here: ' + unknown.join(', '));
      const staff = objs.filter((r) => !isStudentRole(r) && !isAlumniRole(r));
      if (!staff.length) return out.skip(i, email + ': a student or an alumnus. Students come in with the rosters and alumni with the alumni list.');
      if (have[email]) {                                                  // already here: he only gains the staff roles he does not hold yet
        const lacks = staff.filter((r) => !(held[email] || {})[r.id]);
        if (!lacks.length) return out.skip(i, email + ': already here');
        lacks.forEach((r) => more.push([email, r.id])); out.update++; return;
      }
      if (objs.some((r) => isStudentRole(r))) return out.skip(i, email + ': also a student, so his account comes with the roster. Bring People in again after the rosters to add his other roles.');
      let user = slug(email.split('@')[0]) || slug(name) || 'user', n = 1; const base = user; while (names[user]) user = base + '.' + (++n);
      names[user] = 1; have[email] = 1;
      add.push({ email: email, username: user, name: name || email, active: g('Active') === '' ? 1 : (yes(g('Active')) ? 1 : 0), campus: clean(g('Campus'), 60) || (staff.filter((r) => r.campus)[0] || {}).campus || '', notes: clean(g('Notes'), 200),
        tabs: g('Tab Override').split(/[,|]/).map((t) => t.trim()).filter((t) => TABS.indexOf(t) > -1).join(','), roles: staff.map((r) => r.id) });
    });
    out.add = add.length; if (out.check || !(add.length + more.length)) return;
    const js = JSON.stringify(add), links = more.slice(); add.forEach((p) => p.roles.forEach((r) => links.push([p.email, r])));
    await c.db.batch([
      c.db.st(`INSERT INTO users (email, username, name, active, campus, notes, tab_override, created_at) SELECT value->>'email', value->>'username', value->>'name', value->>'active', value->>'campus', value->>'notes', value->>'tabs', ?2 FROM json_each(?1)`, [js, nowIso(c.now)]),
      c.db.st('INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT u.id, j.value->>1 FROM json_each(?1) j JOIN users u ON u.email = j.value->>0', [JSON.stringify(links)])
    ]);
    await bumpRoles(c);
  },
  /* A roster, with the Student IDs the students already carry. An ID is taken exactly as it is; the campus's counter moves past the highest. */
  async roster(c, rows, opt, out) {
    const campus = String(opt.campus || ''), program = String(opt.program || 'Jamia');
    const r = await c.db.one('SELECT r.campus, r.program, k.number FROM rosters r JOIN campuses k ON k.name = r.campus WHERE r.campus = ?1 AND r.program = ?2 AND r.active = 1', campus, program); if (!r) fail('Choose the campus and the programme of this roster.');
    const have = {}, ids = {}; (await c.db.all(`SELECT name FROM students WHERE campus = ?1 AND program = ?2 AND status = 'enrolled'`, r.campus, r.program)).forEach((s) => { have[s.name.toLowerCase()] = 1; });
    (await c.db.all('SELECT student_no FROM student_ids')).forEach((s) => { ids[s.student_no] = 1; });
    const add = [], y = yearNow(c);
    rows.forEach((row, i) => {
      const g = getter(row), name = nm(clean(g('Name', 'Student', 'Student Name'), 80)); if (!name) return;
      if (have[name.toLowerCase()]) return out.skip(i, name + ': already on this roster');
      const grade = gradeOf(c, r.program, g('Grade', 'Year')); if (!grade) return out.skip(i, name + ': the year "' + g('Grade', 'Year') + '" is not one the portal has');
      let no = ''; const idText = g('Student ID', 'ID');
      if (r.program === 'Jamia' && idText) {
        const p = idParse(idText); if (!p) return out.skip(i, name + ': the Student ID ' + idText + ' is not a real one (its check digit is wrong)');
        if (p.campus !== r.number) return out.skip(i, name + ': the Student ID ' + p.id + ' was issued by another campus');
        if (ids[p.id]) return out.skip(i, name + ': the Student ID ' + p.id + ' already belongs to someone here');
        ids[p.id] = 1; no = p.id;
      }
      have[name.toLowerCase()] = 1;
      add.push({ name: name, grade: grade, active: g('Active') === '' ? 1 : (yes(g('Active')) ? 1 : 0), no: no, n: no ? idParse(no).n : 0 });
    });
    out.add = add.length; out.noId = add.filter((s) => !s.no && r.program === 'Jamia').length; if (out.check || !add.length) return;
    const at = nowIso(c.now), js = JSON.stringify(add), top = add.reduce((m, s) => Math.max(m, s.n), 0);
    /* id_year is the year the portal is in, so the close of the year moves these students up with everyone else. */
    await c.db.batch([
      c.db.st(`INSERT INTO students (name, campus, program, grade, active, student_no, id_year, created_at) SELECT value->>'name', ?2, ?3, value->>'grade', value->>'active', value->>'no', ?4, ?5 FROM json_each(?1)`, [js, r.campus, r.program, y.a, at]),
      c.db.st(`INSERT OR IGNORE INTO student_ids (student_no, campus_no, n, student_id, issued_to, issued_on, year, grade_at_issue, note)
        SELECT j.value->>'no', ?2, j.value->>'n', s.id, j.value->>'name', ?3, ?4, j.value->>'grade', 'Brought in from the old roster' FROM json_each(?1) j JOIN students s ON s.student_no = j.value->>'no' WHERE j.value->>'no' <> ''`, [js, r.number, at, y.a]),
      c.db.st('UPDATE campuses SET id_next = MAX(id_next, ?1) WHERE name = ?2', [top + 1, r.campus])
    ]);
    const fresh = await c.db.all(`SELECT id, name, grade, active FROM students WHERE campus = ?1 AND program = ?2 AND status = 'enrolled' AND user_id IS NULL AND created_at = ?3`, r.campus, r.program, at);
    out.accounts = (await makeAccounts(c, r.campus, r.program, fresh)).added;
  },
  async alumni(c, rows, opt, out) {
    const camps = {}; (await c.db.all(`SELECT r.campus, k.number FROM rosters r JOIN campuses k ON k.name = r.campus WHERE r.program = 'Jamia' AND r.active = 1`)).forEach((r) => { camps[r.campus.toLowerCase()] = r; });
    const ids = {}, have = {}, users = {}; (await c.db.all('SELECT student_no FROM student_ids')).forEach((s) => { ids[s.student_no] = 1; });
    (await c.db.all(`SELECT id, name, campus FROM students WHERE status = 'alumni'`)).forEach((s) => { have[s.campus.toLowerCase() + '|' + s.name.toLowerCase()] = s.id; });
    (await c.db.all('SELECT id, email FROM users')).forEach((u) => { users[String(u.email).toLowerCase()] = u.id; });
    const add = [], details = [];
    /* what a graduate has told the portal about himself, where the old list holds it */
    const detailOf = (g) => {
      let quals = []; try { quals = cleanQuals(JSON.parse(g('Qualifications') || '[]')); } catch (e) {}
      const d = { phone: clean(g('Phone'), 40), contact: lower(g('Contact Email', 'Contact')), city: clean(g('City'), 80), country: clean(g('Country'), 80),
        doing: g('Doing').split(/[|,;]/).map((x) => x.trim()).filter((x) => DOING.indexOf(x) > -1), place: clean(g('Where'), 200), quals: quals, confirmed: dayOf(g('Confirmed On', 'Confirmed')) };
      return d.phone || d.contact || d.city || d.country || d.doing.length || d.place || d.quals.length ? d : null;
    };
    rows.forEach((row, i) => {
      const g = getter(row), name = nm(clean(g('Name'), 80)); if (!name) return;
      const k = camps[(g('Campus') || String(opt.campus || '')).toLowerCase()]; if (!k) return out.skip(i, name + ': the campus is not one with a Jamia roster');
      const acct = lower(g('Account', 'Account Email', 'Email')), det = detailOf(g), old = have[k.campus.toLowerCase() + '|' + name.toLowerCase()];
      if (acct && !users[acct]) return out.skip(i, name + ': ' + acct + ' is not an account here. Bring People in first.');
      if (old) { if (det && old !== true) { details.push(Object.assign({ id: old }, det)); out.update++; return; } return out.skip(i, name + ': already on the alumni list'); }
      let no = ''; const idText = g('Student ID', 'ID');
      if (idText) { const p = idParse(idText); if (!p) return out.skip(i, name + ': the Student ID ' + idText + ' is not a real one'); if (ids[p.id]) return out.skip(i, name + ': the Student ID ' + p.id + ' already belongs to someone here'); ids[p.id] = 1; no = p.id; }
      const yr = (/^(19[5-9]\d|20\d\d)/.exec(g('Graduated')) || [''])[0];
      have[k.campus.toLowerCase() + '|' + name.toLowerCase()] = true;
      /* one account for one person: the account named beside him, or one already standing at the address he would be given */
      const uid = users[acct] || users[slug(name) + '@' + slug(k.campus) + '.alumni'] || 0;
      add.push({ name: name, campus: k.campus, cno: no ? idParse(no).campus : k.number, no: no, n: no ? idParse(no).n : 0, grad: yr, moved: dayOf(g('Moved On')), uid: uid, det: det });
    });
    out.add = add.length; out.joined = add.filter((a) => a.uid).length;
    const saveDetails = async (list) => {
      if (!list.length) return;
      await c.db.run(`INSERT INTO alumni_details (student_id, phone, contact, city, country, doing, place, quals, confirmed, updated_at)
        SELECT value->>'id', value->>'phone', value->>'contact', value->>'city', value->>'country', value->>'doing', value->>'place', value->>'quals', value->>'confirmed', ?2 FROM json_each(?1) WHERE true
        ON CONFLICT(student_id) DO UPDATE SET phone = excluded.phone, contact = excluded.contact, city = excluded.city, country = excluded.country, doing = excluded.doing, place = excluded.place, quals = excluded.quals,
          confirmed = excluded.confirmed, updated_at = excluded.updated_at`, JSON.stringify(list.map((d) => Object.assign({}, d, { doing: JSON.stringify(d.doing), quals: JSON.stringify(d.quals) }))), nowIso(c.now));
    };
    if (out.check) return;
    if (!add.length) { await saveDetails(details); return; }
    const at = nowIso(c.now), js = JSON.stringify(add), y = yearNow(c);
    await c.db.batch([
      c.db.st(`INSERT INTO students (name, campus, program, grade, active, status, student_no, graduated, moved_on, id_year, created_at) SELECT value->>'name', value->>'campus', 'Jamia', '', 1, 'alumni', value->>'no', value->>'grad', value->>'moved', ?2, ?3 FROM json_each(?1)`, [js, y.a, at]),
      c.db.st(`INSERT OR IGNORE INTO student_ids (student_no, campus_no, n, student_id, issued_to, issued_on, year, grade_at_issue, note)
        SELECT j.value->>'no', j.value->>'cno', j.value->>'n', s.id, j.value->>'name', ?2, ?3, 'Alumni', 'Brought in from the old alumni list' FROM json_each(?1) j JOIN students s ON s.student_no = j.value->>'no' WHERE j.value->>'no' <> ''`, [js, at, y.a]),
      c.db.st(`UPDATE campuses SET id_next = MAX(id_next, COALESCE((SELECT MAX(j.value->>'n') + 1 FROM json_each(?1) j WHERE j.value->>'cno' = campuses.number), 0)) WHERE number > 0`, [js])
    ]);
    /* the graduates who already have an account are joined to it and given the Alumni role of their campus; the rest get an account */
    const joined = add.filter((a) => a.uid);
    if (joined.length) {
      const roleOf = {}; for (const a of joined) if (!roleOf[a.campus]) roleOf[a.campus] = (await alumniRole(c, a.campus)).id;
      await c.db.batch([
        c.db.st(`UPDATE students SET user_id = j.value->>'uid' FROM json_each(?1) AS j WHERE students.status = 'alumni' AND students.user_id IS NULL AND students.created_at = ?2 AND students.name = j.value->>'name' AND students.campus = j.value->>'campus'`, [JSON.stringify(joined), at]),
        c.db.st(`INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT value->>0, value->>1 FROM json_each(?1)`, [JSON.stringify(joined.map((a) => [a.uid, roleOf[a.campus]]))])
      ]);
      await bumpRoles(c);
    }
    out.accounts = 0;
    for (const k of Object.keys(camps)) { const list = await c.db.all(`SELECT id, name FROM students WHERE status = 'alumni' AND campus = ?1 AND user_id IS NULL AND created_at = ?2`, camps[k].campus, at); if (list.length) out.accounts += await alumniAccounts(c, camps[k].campus, list); }
    const withDet = add.filter((a) => a.det);
    if (withDet.length) {
      const idOf = {}; (await c.db.all(`SELECT id, name, campus FROM students WHERE status = 'alumni' AND created_at = ?1`, at)).forEach((x) => { idOf[x.campus.toLowerCase() + '|' + x.name.toLowerCase()] = x.id; });
      withDet.forEach((a) => { const id = idOf[a.campus.toLowerCase() + '|' + a.name.toLowerCase()]; if (id) details.push(Object.assign({ id: id }, a.det)); });
    }
    await saveDetails(details);
  },
  async holidays(c, rows, opt, out) {
    const camps = {}; (await c.db.all('SELECT name FROM campuses WHERE active = 1')).forEach((k) => { camps[k.name.toLowerCase()] = k.name; });
    const have = {}; (await c.db.all(`SELECT day, last_day, campuses FROM days_off WHERE kind = 'holiday'`)).forEach((h) => { have[h.day + '|' + h.last_day + '|' + String(h.campuses).toLowerCase()] = 1; });
    const add = [];
    rows.forEach((row, i) => {
      const g = getter(row), a = dayOf(g('Date', 'Start')), b = dayOf(g('End Date', 'End')); if (!g('Date', 'Start')) return;
      if (!isDay(a)) return out.skip(i, g('Date', 'Start') + ': not a date');
      const ct = g('Campus (or ALL)', 'Campus'), campus = !ct || /^all$/i.test(ct) ? '' : camps[ct.toLowerCase()]; if (campus === undefined) return out.skip(i, a + ': ' + ct + ' is not a campus here');
      const end = b && isDay(b) && b > a ? b : '', k = a + '|' + end + '|' + campus.toLowerCase(); if (have[k]) return out.skip(i, a + ': already on the list');
      have[k] = 1; add.push([a, end, clean(g('Note', 'Name'), 120) || 'Holiday', campus]);
    });
    out.add = add.length; if (out.check || !add.length) return;
    await c.db.run(`INSERT INTO days_off (day, last_day, name, kind, campuses, programs, created_by, created_at) SELECT value->>0, value->>1, value->>2, 'holiday', value->>3, '', 'import', ?2 FROM json_each(?1)`, JSON.stringify(add), nowIso(c.now));
    c.daysOff = null; for (const f of daysOffChanged) await f(c, false);
  },
  /* The teaching grid: which periods run, who teaches them, and each period's name. A period the portal does not have is added. */
  async periods(c, rows, opt, out) {
    const cls = {}; (await c.db.all('SELECT id, campus, year, period FROM classes')).forEach((k) => { cls[[k.campus, k.year, k.period].join('|').toLowerCase()] = k; });
    const users = {}; (await c.db.all('SELECT id, email FROM users')).forEach((u) => { users[String(u.email).toLowerCase()] = u.id; });
    const jam = {}; (await c.db.all(`SELECT campus FROM rosters WHERE program = 'Jamia' AND active = 1`)).forEach((r) => { jam[r.campus.toLowerCase()] = r.campus; });
    const set = [], make = [], teach = [];
    rows.forEach((row, i) => {
      const g = getter(row), campus = jam[g('Campus').toLowerCase()], lv = gradeLevel(g('Year')), period = clean(g('Period'), 40); if (!g('Campus') && !period) return;
      if (!campus) return out.skip(i, (g('Campus') || 'No campus') + ': not a campus with a Jamia roster');
      if (!lv || !period) return out.skip(i, campus + ': the year or the period is missing or not recognised');
      const year = lv === 6 ? 'Dora Tul Hadith' : lv + (lv === 1 ? 'st' : lv === 2 ? 'nd' : lv === 3 ? 'rd' : 'th') + ' Year', key = [campus, year, period].join('|').toLowerCase();
      const who = g('Teachers').split(/[,;|\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean), unknown = who.filter((e) => !users[e]);
      if (unknown.length) out.note(i, campus + ' ' + year + ' ' + period + ': not on the people list, so left off the square: ' + unknown.join(', '));
      const o = { campus: campus, year: year, period: period, grade: JAMIA_GRADES[lv - 1], active: yes(g('Active')) ? 1 : 0, name: clean(g('Period Name'), 80) };
      (cls[key] ? set : make).push(o); who.filter((e) => users[e]).forEach((e) => teach.push([campus, year, period, users[e]]));
      out.add++;
    });
    if (out.check || !(set.length + make.length)) return;
    const keys = make.map((o) => Object.assign({ key: Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('') }, o));
    await c.db.batch([
      c.db.st(`INSERT OR IGNORE INTO classes (key, campus, year, period, grade, name, active) SELECT value->>'key', value->>'campus', value->>'year', value->>'period', value->>'grade', value->>'name', value->>'active' FROM json_each(?1)`, [JSON.stringify(keys)]),
      c.db.st(`UPDATE classes SET active = j.value->>'active', name = CASE WHEN j.value->>'name' <> '' THEN j.value->>'name' ELSE classes.name END FROM json_each(?1) AS j WHERE classes.campus = j.value->>'campus' AND classes.year = j.value->>'year' AND classes.period = j.value->>'period'`, [JSON.stringify(set)]),
      c.db.st(`INSERT OR IGNORE INTO class_teachers (class_id, user_id) SELECT k.id, j.value->>3 FROM json_each(?1) j JOIN classes k ON k.campus = j.value->>0 AND k.year = j.value->>1 AND k.period = j.value->>2`, [JSON.stringify(teach)])
    ]);
    await bumpRoles(c);
  },
  /* The subject in each square, semester by semester. Each becomes a gradebook class. */
  async classes(c, rows, opt, out) {
    const cls = {}; (await c.db.all('SELECT key, campus, year, period FROM classes')).forEach((k) => { cls[[k.campus, k.year, k.period].join('|').toLowerCase()] = k.key; });
    const terms = {}; ((await gbCfg(c)).terms || []).forEach((t) => { terms[t.name.toLowerCase()] = t.name; });   // asking for the set-up makes the two semesters on a brand-new portal
    const have = {}; (await c.db.all('SELECT class_key, term, subject FROM gb_classes')).forEach((x) => { have[[x.class_key, x.term, x.subject].join('|').toLowerCase()] = 1; });
    const add = [], subs = {};
    rows.forEach((row, i) => {
      const g = getter(row), lv = gradeLevel(g('Year')), sub = clean(g('Subject'), 120); if (!sub && !g('Campus')) return;
      const year = lv === 6 ? 'Dora Tul Hadith' : lv ? lv + (lv === 1 ? 'st' : lv === 2 ? 'nd' : lv === 3 ? 'rd' : 'th') + ' Year' : '', key = cls[[g('Campus'), year, g('Period')].join('|').toLowerCase()];
      if (!key) return out.skip(i, [g('Campus'), g('Year'), g('Period')].join(' ') + ': no such period here. Bring the periods in first.');
      const term = terms[g('Term').toLowerCase()]; if (!term) return out.skip(i, sub + ': "' + g('Term') + '" is not a semester here');
      if (!sub) return out.skip(i, 'a line with no subject');
      const k = [key, term, sub].join('|').toLowerCase(); if (have[k]) return out.skip(i, sub + ', ' + [g('Campus'), year, g('Period'), term].join(' ') + ': already here');
      have[k] = 1; subs[sub.toLowerCase()] = sub; add.push(['c' + Math.random().toString(36).slice(2, 10) + i, key, term, sub, /closed/i.test(g('Status')) ? 'closed' : 'open']);
    });
    out.add = add.length; if (out.check || !add.length) return;
    await c.db.batch([
      c.db.st('INSERT OR IGNORE INTO subjects (name, sort) SELECT value, 900 + key FROM json_each(?1)', [JSON.stringify(Object.keys(subs).map((k) => subs[k]))]),
      c.db.st(`INSERT INTO gb_classes (id, class_key, term, subject, status, created) SELECT value->>0, value->>1, value->>2, value->>3, value->>4, ?2 FROM json_each(?1)`, [JSON.stringify(add), stamp(c)])
    ]);
  },
  /* The Planner's shared categories and their colours. One already here keeps its colour. */
  async categories(c, rows, opt, out) {
    const have = {}; (await c.db.all('SELECT name FROM categories')).forEach((k) => { have[k.name.toLowerCase()] = 1; });
    const add = [];
    rows.forEach((row, i) => {
      const g = getter(row), name = clean(g('Category', 'Name'), 60), color = g('Color', 'Colour'); if (!name) return;
      if (have[name.toLowerCase()]) return out.skip(i, name + ': already a category');
      if (!/^#[0-9a-f]{6}$/i.test(color)) return out.skip(i, name + ': "' + color + '" is not a colour like #1a7f5a');
      have[name.toLowerCase()] = 1; add.push([name, color.toLowerCase(), 100 + i]);
    });
    out.add = add.length; if (out.check || !add.length) return;
    await c.db.run('INSERT OR IGNORE INTO categories (name, color, sort) SELECT value->>0, value->>1, value->>2 FROM json_each(?1)', JSON.stringify(add));
  },
  /* One person's Planner entries. opt.owner: the email the entries are under in the old portal. opt.to: the email of the
     account here that takes them (left out: whoever is running the import). Entries an announcement made are left out:
     they come back when the announcement is posted here. An entry already here (the same ID) is left as it is. */
  async planner(c, rows, opt, out) {
    const who = await target(c, opt), owner = lower(opt.owner) || who.email;
    const have = {}; (await c.db.all('SELECT id FROM events')).forEach((e) => { have[e.id] = 1; });
    const add = [], at = nowIso(c.now);
    rows.forEach((row, i) => {
      const g = getter(row), id = clean(g('ID'), 60), title = clean(g('Title'), 200); if (!id && !title) return;
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return out.skip(i, (title || 'An entry') + ': it has no usable ID');
      if (/^an_/.test(id)) return out.skip(i, title + ': made by an announcement, so it comes back when the announcement is posted here');
      const own = lower(g('Owner')), by = lower(g('Created By')), shared = /^all$/i.test(g('Owner'));
      if (shared ? by !== owner : own !== owner) return out.skip(i, title + ': belongs to ' + (shared ? by || 'someone else' : own || 'nobody'));
      if (have[id]) return out.skip(i, title + ': already here');
      const start = dayTime(g('Start')); if (!start) return out.skip(i, title + ': the start "' + g('Start') + '" is not a date');
      have[id] = 1;
      add.push({ id: id, title: title, cat: clean(g('Category'), 60), start: start, end: dayTime(g('End')), all: g('AllDay', 'All Day') === '' ? 1 : (yes(g('AllDay', 'All Day')) ? 1 : 0), rrule: clean(g('RRULE'), 300), ex: clean(g('Exceptions'), 2000),
        notes: cleanText(row[Object.keys(row).filter((k) => k.trim().toLowerCase() === 'notes')[0]], 4000), owner: shared ? 0 : who.id, aud: shared ? clean(g('Audience'), 400) : '', by: who.id });
    });
    const set = {}; Object.keys(opt.settings || {}).forEach((k) => { if (PERSONAL_KEYS.indexOf(k) > -1 && String(opt.settings[k] || '') !== '') set[k] = String(opt.settings[k]).slice(0, 4000); });
    out.add = add.length; out.settings = Object.keys(set).length; out.to = who.email; if (out.check || !(add.length + out.settings)) return;
    const st = [];
    if (add.length) st.push(c.db.st(`INSERT OR IGNORE INTO events (id, title, category, start, end, all_day, rrule, exceptions, notes, owner_id, audience, by_id, created_at, updated_at)
      SELECT value->>'id', value->>'title', value->>'cat', value->>'start', value->>'end', value->>'all', value->>'rrule', value->>'ex', value->>'notes', value->>'owner', value->>'aud', value->>'by', ?2, ?2 FROM json_each(?1)`, [JSON.stringify(add), at]));
    if (out.settings) st.push(c.db.st(`INSERT INTO user_settings (user_id, key, value) SELECT ?2, j.key, j.value FROM json_each(?1) j WHERE true ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, [JSON.stringify(set), who.id]));
    await c.db.batch(st);
  },
  /* One person's to-do list, the same way. */
  async todos(c, rows, opt, out) {
    const who = await target(c, opt), owner = lower(opt.owner) || who.email;
    const have = {}; (await c.db.all('SELECT id FROM todos WHERE user_id = ?1', who.id)).forEach((t) => { have[t.id] = 1; });
    const add = [];
    rows.forEach((row, i) => {
      const g = getter(row), id = clean(g('ID'), 60), text = clean(g('Text'), 500); if (!id && !text) return;
      if (lower(g('Owner')) !== owner) return out.skip(i, (text || 'A to-do') + ': belongs to ' + (lower(g('Owner')) || 'nobody'));
      if (!id || !text) return out.skip(i, 'a line with no ID or no words');
      if (have[id]) return out.skip(i, text + ': already here');
      have[id] = 1; add.push([id, text, yes(g('Done')) ? 1 : 0, Number(g('Order')) || i, dayOf(g('Date')), clean(g('Category'), 60)]);
    });
    out.add = add.length; out.to = who.email; if (out.check || !add.length) return;
    await c.db.run('INSERT OR IGNORE INTO todos (user_id, id, text, done, sort, date, category) SELECT ?2, value->>0, value->>1, value->>2, value->>3, value->>4, value->>5 FROM json_each(?1)', JSON.stringify(add), who.id);
  }
};
/** A day, or a day and a time, as the Planner keeps them: 2026-11-05 or 2026-11-05T14:30. '' if it is neither. */
function dayTime(v) { const s = String(v || '').trim(), m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(s); return m ? m[1] + (m[2] ? 'T' + m[2] : '') : dayOf(s); }
/** Whose Planner the lines go to: the account named in opt.to, or whoever is running the import. */
async function target(c, opt) {
  const to = lower(opt.to);
  const u = to ? await c.db.one('SELECT id, email FROM users WHERE email = ?1', to) : (c.user ? { id: c.user.id, email: c.user.email } : null);
  if (!u) fail(to ? to + ' is not an account here.' : 'Say whose Planner these go to.');
  return u;
}

/** kind: one of KINDS. rows: the pasted lines as [{ heading: cell }]. opt: { campus, program, check }. check true changes nothing. */
async function importOld(c, kind, rows, opt) {
  if (KINDS.indexOf(kind) < 0) fail('Choose what is being brought in.'); opt = opt || {};
  rows = asObjects(rows);
  if (!Array.isArray(rows) || !rows.length) fail('Paste the rows first, with their headings on the first line.');
  /* A tab of history is taken whole: its sittings are put back as the tab has them, so half a tab would drop the other half's marks. */
  if (HISTORY[kind] ? rows.length > 3000 : rows.length > MAX) fail(HISTORY[kind] ? 'That is more than 3,000 rows: bring it in one month at a time.' : 'At most ' + MAX + ' rows at a time. Paste the rest in a second go: nothing is added twice.');
  const out = { kind: kind, check: opt.check === true, rows: rows.length, add: 0, update: 0, skipped: [], notes: [] };
  out.skip = (i, why) => { out.skipped.push({ line: i + 2, why: why }); }; out.note = (i, why) => { out.notes.push({ line: i + 2, why: why }); };
  await (DO[kind] || HISTORY[kind])(c, rows, opt, out);
  delete out.skip; delete out.note;
  if (!out.check) await audit(c, 'import.' + kind, '', '', null, { rows: out.rows, added: out.add, updated: out.update, skipped: out.skipped.length }, String(opt.campus || ''));
  return out;
}
/** Rows may come as a list of lists, the headings first (how a sheet is read), or already as [{ heading: cell }]. */
function asObjects(rows) {
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(rows[0])) return rows;
  const head = rows[0].map((h) => String(h === null || h === undefined ? '' : h).trim());
  return rows.slice(1).filter((r) => Array.isArray(r) && r.some((v) => v !== '' && v !== null && v !== undefined)).map((r) => { const o = {}; head.forEach((h, i) => { if (h && r[i] !== undefined && r[i] !== null) o[h] = r[i]; }); return o; });
}
register({ importOld: { rule: 'dev', write: true, run: importOld } });

/* THE QUEUE: every five minutes the portal brings in what is waiting, oldest first, as the Developer. One lot that fails
   is marked and never stops the ones behind it. It stops for this run once it has used a fair share of the statements a
   request may make, and carries on at the next. */
jobs.five.push(async (c) => {
  const first = await c.db.all(`SELECT id, kind, opt, rows FROM import_queue WHERE status = 'waiting' ORDER BY id LIMIT 4`); if (!first.length) return;
  const owner = await c.db.one('SELECT id, email, username, name, campus FROM users WHERE is_owner = 1 AND active = 1 ORDER BY id LIMIT 1'); if (!owner) return;
  const roles = (await c.db.all('SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?1 ORDER BY r.sort, r.id', owner.id)).map((r) => r.name);
  c.user = { id: owner.id, email: lower(owner.email), username: owner.username, name: owner.name || '', active: true, isOwner: true, campus: owner.campus || '', program: '', grade: '', tabs: [], notes: '', theme: '', activeRole: '', previewRole: '', previewUser: '', roles: roles, mustChange: false };
  c.me = null;
  for (const q of first) {
    if (c.db.n > 24) break;
    let res, status = 'done';
    try { res = await importOld(c, q.kind, JSON.parse(q.rows), JSON.parse(q.opt || '{}')); }
    catch (e) { status = 'failed'; res = { error: e instanceof UserError ? e.message : 'The portal hit a problem: ' + String((e && e.message) || e).slice(0, 300) }; }
    await c.db.run('UPDATE import_queue SET status = ?2, result = ?3, done_at = ?4 WHERE id = ?1', q.id, status, JSON.stringify(res).slice(0, 20000), nowIso(c.now));
  }
});
