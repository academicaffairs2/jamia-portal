// Bringing the old portal in: roles, the role grid, people, rosters with their Student IDs, alumni, holidays, periods, gradebook classes.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
const sup = await person(dev, 'Sup One', 'sup', ROLE.SUP);
ok('only the Developer brings things in', /Only the Developer/.test(await sup.why('importOld', 'roles', [{ Role: 'X', Level: 3 }], {})));
ok('it asks for a kind and for rows', /Choose what is being brought in/.test(await dev.why('importOld', 'everything', [{}], {})) && /Paste the rows first/.test(await dev.why('importOld', 'roles', [], {})) && /At most 400/.test(await dev.why('importOld', 'roles', new Array(401).fill({ Role: 'x', Level: 5 }), {})));
// roles
const roles = [{ Order: 5, Role: 'Librarian (Jamia tul Madinah Houston)', Level: 6, Campus: 'Houston', 'Data Scope': 'campus', Programs: 'Jamia', 'Read Only': 'FALSE', Active: 'TRUE' }, { Order: 6, Role: ROLE.T('Houston'), Level: 5, Campus: 'Houston', 'Data Scope': 'campus', Programs: 'Jamia', Active: 'TRUE' }, { Role: 'Broken', Level: 'high' }];
let r = await dev.call('importOld', 'roles', roles, { check: true });
ok('a check says what would happen and changes nothing', r.check === true && r.add === 1 && r.update === 1 && r.skipped.length === 1 && r.skipped[0].line === 4 && /level/.test(r.skipped[0].why) && (await q1("SELECT COUNT(*) AS n FROM roles WHERE name LIKE 'Librarian%'"))[0].n === 0, r);
r = await dev.call('importOld', 'roles', roles, {});
ok('roles are added, and those already here are brought into line', r.add === 1 && (await q1("SELECT level, campus, sort FROM roles WHERE name LIKE 'Librarian%'"))[0].level === 6 && (await dev.call('importOld', 'roles', roles, {})).add === 0);
// the role grid
r = await dev.call('importOld', 'access', [{ Role: 'Librarian (Jamia tul Madinah Houston)', 'Resource Center': 'edit', Planner: 'view', Rosters: 'none', Unknown: 'edit' }, { Role: 'Nobody', Planner: 'edit' }], {});
ok('the saved role grid is set page by page', r.add === 1 && r.skipped.length === 1 && (await q1("SELECT tab, access FROM role_access a JOIN roles r ON r.id = a.role_id WHERE r.name LIKE 'Librarian%' ORDER BY tab")).map((x) => x.tab + ':' + x.access).join() === 'Planner:view,Resource Center:edit,Rosters:none');
r = await dev.call('importOld', 'features', [{ Role: 'Librarian (Jamia tul Madinah Houston)', 'planner.shared': 'TRUE', 'settings.sheetlink': 'TRUE', 'announce.push': 'FALSE' }], {});
ok('and the switches the portal still has', r.add === 1 && (await q1("SELECT feature, allowed FROM role_features f JOIN roles r ON r.id = f.role_id WHERE r.name LIKE 'Librarian%' ORDER BY feature")).map((x) => x.feature + ':' + x.allowed).join() === 'announce.push:0,planner.shared:1');
// people
const people = [{ Email: 'Amina@Example.test', Name: 'Amina  Shah', Roles: ROLE.T('Houston') + '|' + 'Librarian (Jamia tul Madinah Houston)', Active: 'TRUE', Campus: 'Houston', Notes: 'Arabic' }, { Email: 'ali.khan@houston.student', Name: 'Ali Khan', Roles: ROLE.S('Houston'), Active: 'TRUE' },
  { Email: 'old@example.test', Name: 'Old Role', Roles: 'Gone Role', Active: 'TRUE' }, { Email: 'not-an-address', Name: 'X', Roles: ROLE.T('Houston') }, { Email: 'sup@example.test', Name: 'Sup One', Roles: ROLE.SUP }];
r = await dev.call('importOld', 'people', people, {});
ok('staff come in with their roles; students, unknown roles, bad addresses and people already here are left out with the reason', r.add === 1 && r.skipped.length === 4 && /come in with the rosters/.test(r.skipped[0].why) && /not a role here: Gone Role/.test(r.skipped[1].why) && /not an email/.test(r.skipped[2].why) && /already here/.test(r.skipped[3].why), r.skipped);
const amina = (await q1("SELECT u.username, u.name, u.campus, u.notes, (SELECT COUNT(*) FROM user_roles ur WHERE ur.user_id = u.id) AS n FROM users u WHERE u.email = 'amina@example.test'"))[0];
ok('each gets a username and nobody a password', amina.username === 'amina' && amina.name === 'Amina Shah' && amina.n === 2 && amina.campus === 'Houston' && (await client().signIn('amina', 'anything')).body.ok === false, amina);
// a roster with its Student IDs
const roster = [{ Name: 'Ali Khan', Grade: '1st Grade', Active: 'TRUE', 'Student ID': 'JTM-101-0042-8' }, { Name: 'Bilal Ahmed', Grade: '2nd Year', Active: 'FALSE', 'Student ID': 'JTM-101-0007-0' }, { Name: 'Bad Digit', Grade: '1st Grade', Active: 'TRUE', 'Student ID': 'JTM-101-0043-0' },
  { Name: 'Other Campus', Grade: '1st Grade', Active: 'TRUE', 'Student ID': 'JTM-102-0001-0' }, { Name: 'No Id Yet', Grade: 'Dora Tul Hadith', Active: 'TRUE', 'Student ID': '' }, { Name: 'Odd Year', Grade: 'Grade 9', Active: 'TRUE' }, { Name: '' }];
const good = (n) => { let t = 0; String(n).split('').reverse().forEach((ch, i) => { let d = parseInt(ch, 10) * (i % 2 === 0 ? 2 : 1); if (d > 9) d -= 9; t += d; }); return (10 - t % 10) % 10; };
roster[0]['Student ID'] = 'JTM-101-0042-' + good('1010042'); roster[1]['Student ID'] = 'JTM-101-0007-' + good('1010007'); roster[2]['Student ID'] = 'JTM-101-0043-' + ((good('1010043') + 1) % 10); roster[3]['Student ID'] = 'JTM-102-0001-' + good('1020001');
ok('a roster needs its campus', /Choose the campus/.test(await dev.why('importOld', 'roster', roster, {})));
r = await dev.call('importOld', 'roster', roster, { campus: 'Houston', program: 'Jamia', check: true });
ok('the check names each line that cannot come in', r.add === 3 && r.noId === 1 && r.skipped.length === 3 && /check digit/.test(r.skipped[0].why) && /another campus/.test(r.skipped[1].why) && /not one the portal has/.test(r.skipped[2].why) && (await q1('SELECT COUNT(*) AS n FROM students'))[0].n === 0, r.skipped);
r = await dev.call('importOld', 'roster', roster, { campus: 'Houston', program: 'Jamia' });
const st = await q1('SELECT name, grade, active, student_no, id_year FROM students ORDER BY name');
ok('students keep the Student IDs they had, in the right year, active or not', r.add === 3 && r.accounts === 3 && st.map((s) => s.name + ':' + s.grade + ':' + s.active).join() === 'Ali Khan:1st Grade:1,Bilal Ahmed:2nd Grade:0,No Id Yet:Dora Tul Hadith:1' && st[0].student_no === roster[0]['Student ID'] && st[2].student_no === '', st);
await dev.call('addStudent', { campus: 'Houston', program: 'Jamia', name: 'New After Import', grade: '1st Grade' });
ok('the next new student gets the number after the highest one brought in, so no ID is used twice', /^JTM-101-0043-/.test((await q1("SELECT student_no FROM students WHERE name = 'New After Import'"))[0].student_no) && (await q1('SELECT COUNT(*) AS n FROM student_ids'))[0].n === 3);
ok('bringing the same roster in again adds nobody', (await dev.call('importOld', 'roster', roster, { campus: 'Houston', program: 'Jamia' })).add === 0);
const yearA = Number((await dev.call('getRosters')).year.name.slice(0, 4));
ok('students brought in are not treated as new for next year', st.every((s) => s.id_year === yearA), [yearA, st.map((s) => s.id_year)]);
// alumni
r = await dev.call('importOld', 'alumni', [{ 'Student ID': 'JTM-101-0003-' + good('1010003'), Name: 'Sohaib Khan', Graduated: '2021', Campus: 'Houston', 'Moved On': '2021-07-04' }, { 'Student ID': roster[0]['Student ID'], Name: 'Clash Id', Graduated: 2020, Campus: 'Houston' }, { Name: 'No Campus', Campus: 'Chicago' }], {});
ok('alumni come in with their ID, class year and an account that cannot sign in yet', r.add === 1 && r.accounts === 1 && r.skipped.length === 2 && (await dev.call('getAlumni')).alumni[0].graduated === '2021' && (await dev.call('getAlumni')).alumni[0].account === 'no password' && (await q1("SELECT email FROM users WHERE email LIKE '%.alumni'"))[0].email === 'sohaib.khan@houston.alumni', r);
// holidays
r = await dev.call('importOld', 'holidays', [{ Date: '2026-12-25', 'Campus (or ALL)': 'ALL', Note: 'Winter Break', 'End Date': '2027-01-02' }, { Date: '3/20/2027', 'Campus (or ALL)': 'Houston', Note: 'Eid al-Fitr' }, { Date: 'soon', Note: 'x' }, { Date: '2027-02-01', 'Campus (or ALL)': 'Mars', Note: 'x' }], {});
ok('holidays come in for all campuses or one, in either way of writing a date', r.add === 2 && r.skipped.length === 2 && (await q1("SELECT day, last_day, campuses, name FROM days_off ORDER BY day")).map((h) => [h.day, h.last_day, h.campuses, h.name].join('|')).join(';') === '2026-12-25|2027-01-02||Winter Break;2027-03-20||Houston|Eid al-Fitr' && (await dev.call('importOld', 'holidays', [{ Date: '2026-12-25', 'Campus (or ALL)': 'ALL', Note: 'Winter Break', 'End Date': '2027-01-02' }], {})).add === 0, r);
// periods and gradebook classes
r = await dev.call('importOld', 'periods', [{ Active: 'TRUE', Campus: 'Houston', Year: '1st Year', Period: '1st Period', Teachers: 'amina@example.test, ghost@example.test', 'Period Name': 'Nahw Meer' }, { Active: 'FALSE', Campus: 'Houston', Year: '2nd Year', Period: '7th Period', Teachers: '' }, { Active: 'TRUE', Campus: 'Chicago', Year: '1st Year', Period: '1st Period' }], {});
const cls = await q1("SELECT k.year, k.period, k.active, k.name, (SELECT COUNT(*) FROM class_teachers t WHERE t.class_id = k.id) AS t FROM classes k WHERE k.campus = 'Houston' AND ((k.year = '1st Year' AND k.period = '1st Period') OR k.period = '7th Period')");
ok('periods are switched on, named and given their teachers; a period the portal lacks is added; an unknown teacher is pointed out', r.add === 2 && r.skipped.length === 1 && r.notes.length === 1 && /ghost@example.test/.test(r.notes[0].why) && cls.length === 2 && cls.filter((k) => k.period === '1st Period')[0].active === 1 && cls.filter((k) => k.period === '1st Period')[0].name === 'Nahw Meer' && cls.filter((k) => k.period === '1st Period')[0].t === 1 && cls.filter((k) => k.period === '7th Period')[0].active === 0, cls);
r = await dev.call('importOld', 'classes', [{ Campus: 'Houston', Year: '1st Year', Period: '1st Period', Term: 'Semester 1', Subject: 'Nahw', Status: 'open' }, { Campus: 'Houston', Year: '1st Year', Period: '1st Period', Term: 'Semester 2', Subject: 'A Brand New Subject', Status: 'open' }, { Campus: 'Houston', Year: '1st Year', Period: '9th Period', Term: 'Semester 1', Subject: 'Sarf' }, { Campus: 'Houston', Year: '1st Year', Period: '1st Period', Term: 'Summer', Subject: 'Sarf' }], {});
ok('each subject becomes a gradebook class on its period, and a subject the list lacks is added to it', r.add === 2 && r.skipped.length === 2 && /no such period/.test(r.skipped[0].why) && /not a semester/.test(r.skipped[1].why) && (await q1("SELECT COUNT(*) AS n FROM gb_classes"))[0].n === 2 && (await q1("SELECT COUNT(*) AS n FROM subjects WHERE name = 'A Brand New Subject'"))[0].n === 1, r);
await dev.call('setUserPassword', 'amina@example.test', sealed('Teacher-Pass-1'), '', false);
const am = client(); await am.signIn('amina', 'Teacher-Pass-1');
const mine = await am.call('getPeriods').catch((e) => ({ err: e.message }));
ok('a teacher brought in, once given a password, finds her period and its students', !mine.err && JSON.stringify(mine).indexOf('Nahw Meer') > -1, JSON.stringify(mine).slice(0, 300));
ok('every import is in the record', (await q1("SELECT COUNT(*) AS n FROM audit WHERE action LIKE 'import.%'"))[0].n >= 9);
done('import');
