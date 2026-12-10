/* BRINGING THE OLD PORTAL IN. The Developer copies rows out of the old portal's sheets and pastes them here, one kind at a time.
 *
 * Each kind takes the rows exactly as the old sheet has them (the first row is the headings) and can be CHECKED first: a check
 * reads everything, says line by line what would be added, changed or left out and why, and changes nothing. Running the same
 * rows twice adds nothing twice: what is already here is left as it is, or brought into line.
 *
 * THE ORDER THAT WORKS: roles, role access, role features, then people, rosters, alumni, holidays, periods, and last the
 * gradebook classes. Passwords are never brought over: the old ones are sealed, so each person is given a new one here.
 * History (attendance, marks, evaluations, conduct, exam scores) is not part of this: it is loaded table by table when the
 * records are approved to move.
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
 */
import { fail, clean, lower, nowIso, isDay, truthy } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { roleData, bumpRoles, isStudentRole, isAlumniRole, TABS, FEATURE_KEYS, SCOPES, PROGRAMS } from '../core/roles.mjs';
import { today, yearNow, idParse, nm, slug, gradesOf, gradeLevel, JAMIA_GRADES } from '../core/school.mjs';
import { makeAccounts } from './students.mjs';
import { alumniAccounts } from './alumni.mjs';
import { daysOffChanged } from './settings.mjs';
import { stamp, gbCfg } from './gradebook.mjs';

const MAX = 400;
const KINDS = ['roles', 'access', 'features', 'people', 'roster', 'alumni', 'holidays', 'periods', 'classes'];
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
    const rd = await roleData(c), have = {}, names = {}, add = [];
    (await c.db.all('SELECT email, username FROM users')).forEach((u) => { have[String(u.email).toLowerCase()] = 1; names[String(u.username).toLowerCase()] = 1; });
    rows.forEach((row, i) => {
      const g = getter(row), email = lower(g('Email')), name = nm(clean(g('Name'), 80)); if (!email) return;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return out.skip(i, email + ': not an email address');
      const roles = g('Roles').split('|').map((r) => r.trim()).filter(Boolean), objs = roles.map((r) => rd.byName[r.toLowerCase()]), unknown = roles.filter((r, k) => !objs[k]);
      if (unknown.length) return out.skip(i, email + ': not a role here: ' + unknown.join(', '));
      const staff = objs.filter((r) => !isStudentRole(r) && !isAlumniRole(r));
      if (!staff.length) return out.skip(i, email + ': a student or an alumnus. Students come in with the rosters and alumni with the alumni list.');
      if (have[email]) return out.skip(i, email + ': already here');
      let user = slug(email.split('@')[0]) || slug(name) || 'user', n = 1; const base = user; while (names[user]) user = base + '.' + (++n);
      names[user] = 1; have[email] = 1;
      add.push({ email: email, username: user, name: name || email, active: g('Active') === '' ? 1 : (yes(g('Active')) ? 1 : 0), campus: clean(g('Campus'), 60) || (staff.filter((r) => r.campus)[0] || {}).campus || '', notes: clean(g('Notes'), 200),
        tabs: g('Tab Override').split(/[,|]/).map((t) => t.trim()).filter((t) => TABS.indexOf(t) > -1).join(','), roles: staff.map((r) => r.id) });
    });
    out.add = add.length; if (out.check || !add.length) return;
    const js = JSON.stringify(add), links = []; add.forEach((p) => p.roles.forEach((r) => links.push([p.email, r])));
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
    const ids = {}, have = {}; (await c.db.all('SELECT student_no FROM student_ids')).forEach((s) => { ids[s.student_no] = 1; });
    (await c.db.all(`SELECT name, campus FROM students WHERE status = 'alumni'`)).forEach((s) => { have[s.campus.toLowerCase() + '|' + s.name.toLowerCase()] = 1; });
    const add = [];
    rows.forEach((row, i) => {
      const g = getter(row), name = nm(clean(g('Name'), 80)); if (!name) return;
      const k = camps[(g('Campus') || String(opt.campus || '')).toLowerCase()]; if (!k) return out.skip(i, name + ': the campus is not one with a Jamia roster');
      if (have[k.campus.toLowerCase() + '|' + name.toLowerCase()]) return out.skip(i, name + ': already on the alumni list');
      let no = ''; const idText = g('Student ID', 'ID');
      if (idText) { const p = idParse(idText); if (!p) return out.skip(i, name + ': the Student ID ' + idText + ' is not a real one'); if (ids[p.id]) return out.skip(i, name + ': the Student ID ' + p.id + ' already belongs to someone here'); ids[p.id] = 1; no = p.id; }
      const yr = (/^(19[5-9]\d|20\d\d)/.exec(g('Graduated')) || [''])[0];
      have[k.campus.toLowerCase() + '|' + name.toLowerCase()] = 1;
      add.push({ name: name, campus: k.campus, cno: no ? idParse(no).campus : k.number, no: no, n: no ? idParse(no).n : 0, grad: yr, moved: dayOf(g('Moved On')) });
    });
    out.add = add.length; if (out.check || !add.length) return;
    const at = nowIso(c.now), js = JSON.stringify(add), y = yearNow(c);
    await c.db.batch([
      c.db.st(`INSERT INTO students (name, campus, program, grade, active, status, student_no, graduated, moved_on, id_year, created_at) SELECT value->>'name', value->>'campus', 'Jamia', '', 1, 'alumni', value->>'no', value->>'grad', value->>'moved', ?2, ?3 FROM json_each(?1)`, [js, y.a, at]),
      c.db.st(`INSERT OR IGNORE INTO student_ids (student_no, campus_no, n, student_id, issued_to, issued_on, year, grade_at_issue, note)
        SELECT j.value->>'no', j.value->>'cno', j.value->>'n', s.id, j.value->>'name', ?2, ?3, 'Alumni', 'Brought in from the old alumni list' FROM json_each(?1) j JOIN students s ON s.student_no = j.value->>'no' WHERE j.value->>'no' <> ''`, [js, at, y.a]),
      c.db.st(`UPDATE campuses SET id_next = MAX(id_next, COALESCE((SELECT MAX(j.value->>'n') + 1 FROM json_each(?1) j WHERE j.value->>'cno' = campuses.number), 0)) WHERE number > 0`, [js])
    ]);
    out.accounts = 0;
    for (const k of Object.keys(camps)) { const list = await c.db.all(`SELECT id, name FROM students WHERE status = 'alumni' AND campus = ?1 AND user_id IS NULL AND created_at = ?2`, camps[k].campus, at); if (list.length) out.accounts += await alumniAccounts(c, camps[k].campus, list); }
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
  }
};

/** kind: one of KINDS. rows: the pasted lines as [{ heading: cell }]. opt: { campus, program, check }. check true changes nothing. */
async function importOld(c, kind, rows, opt) {
  if (KINDS.indexOf(kind) < 0) fail('Choose what is being brought in.'); opt = opt || {};
  if (!Array.isArray(rows) || !rows.length) fail('Paste the rows first, with their headings on the first line.');
  if (rows.length > MAX) fail('At most ' + MAX + ' rows at a time. Paste the rest in a second go: nothing is added twice.');
  const out = { kind: kind, check: opt.check === true, rows: rows.length, add: 0, update: 0, skipped: [], notes: [] };
  out.skip = (i, why) => { out.skipped.push({ line: i + 2, why: why }); }; out.note = (i, why) => { out.notes.push({ line: i + 2, why: why }); };
  await DO[kind](c, rows, opt, out);
  delete out.skip; delete out.note;
  if (!out.check) await audit(c, 'import.' + kind, '', '', null, { rows: out.rows, added: out.add, updated: out.update, skipped: out.skipped.length }, String(opt.campus || ''));
  return out;
}
register({ importOld: { rule: 'dev', write: true, run: importOld } });
