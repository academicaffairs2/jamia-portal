// The alumni and the close of the academic year. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
await dev.call('dbAddRow', 'settings', { key: 'Academic Year', value: '2025-26', updated_at: 'x' });      // a year that is over, so the close is open today
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', starts: 'this', names: 'Ali Khan\nBilal Ahmed' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', starts: 'next', names: 'Umar Farooq' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: 'Dora Tul Hadith', starts: 'this', names: 'Hamza Qadri\nIdris Attari' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '5th Grade', starts: 'this', names: 'Early Bird' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '2nd Grade', starts: 'this', names: 'Zaid Malik' });
await dev.call('addBatch', { campus: 'Houston', program: 'Hifz', names: 'Hafiz One' });
// students who joined in earlier years: their IDs were issued then (students added today count as new for the next year)
await dev.call('dbExec', "UPDATE students SET id_year = 2025 WHERE name <> 'Umar Farooq'", 'CHANGE');
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const th = await person(dev, 'Ustaad Ahmed Madani', 'th', ROLE.T('Houston'), { campus: 'Houston' });
const sup = await person(dev, 'Supervisor', 'sup', ROLE.SUP, {});
await dev.call('setUserPassword', 'hamza.qadri@houston.student', sealed('Student-Pass-1'), '', false);
const hamza = client(); await hamza.signIn('hamza.qadri', 'Student-Pass-1');
ok('before the close Hamza is a student', (await hamza.call('boot')).me.rowScope === 'own' && !(await hamza.call('boot')).me.alumni);

/* ---------------- the alumni, by hand */
let r = await dev.call('alAddPerson', { name: 'Ahmed Khan', campus: 'Houston', graduated: '2019' });
ok('a graduate added by hand gets a line, a Student ID and an account that cannot sign in yet', r.already === false && r.staff === false && r.email === 'ahmed.khan@houston.alumni' &&
  (await q1("SELECT student_no, status, graduated FROM students WHERE name = 'Ahmed Khan'"))[0].status === 'alumni' && /^JTM-101-\d{4}-\d$/.test((await q1("SELECT student_no FROM students WHERE name = 'Ahmed Khan'"))[0].student_no) &&
  (await dev.call('getAlumni')).alumni.filter((x) => x.name === 'Ahmed Khan')[0].account === 'no password', r);
ok('adding him again changes nothing', (await dev.call('alAddPerson', { name: 'ahmed khan', campus: 'Houston', graduated: '2019' })).already === true && (await q1("SELECT COUNT(*) AS n FROM students WHERE name = 'Ahmed Khan'"))[0].n === 1 && (await q1("SELECT COUNT(*) AS n FROM users WHERE email LIKE 'ahmed.khan%'"))[0].n === 1);
ok('the form is checked', /four digits/.test(await dev.why('alAddPerson', { name: 'X Y', campus: 'Houston', graduated: '19' })) && /Choose the campus/.test(await dev.why('alAddPerson', { name: 'X Y', campus: 'Chicago' })) &&
  /Use Move To Alumni/.test(await dev.why('alAddPerson', { name: 'Ali Khan', campus: 'Houston' })) && /do not have access|only covers/.test(await ph.why('alAddPerson', { name: 'X Y', campus: 'Baltimore' })));
// someone on staff who is a graduate, listed under another name: joined to that line, and the unused account made for it goes
r = await dev.call('alMakeAlumni', { email: 'th@example.test', campus: 'Houston', listedAs: 'Ahmed Khan' });
ok('staff who are graduates are joined to their line: one account, the spare one removed', r.kind === 'staff' && r.listedAs === 'Ahmed Khan' && r.removed.join() === 'ahmed.khan@houston.alumni' && (await q1("SELECT COUNT(*) AS n FROM users WHERE email = 'ahmed.khan@houston.alumni'"))[0].n === 0 &&
  (await q1("SELECT u.email FROM students s JOIN users u ON u.id = s.user_id WHERE s.name = 'Ahmed Khan'"))[0].email === 'th@example.test', r);
let me = (await th.call('boot')).me;
ok('he keeps his staff role and can also work as an alumnus', me.roleChoices.length === 2 && me.roleChoices.some((x) => /^Alumni/.test(x)) && !me.alumni, me.roleChoices);
ok('he cannot be made an alumnus twice', /already an alumnus/.test(await dev.why('alMakeAlumni', { email: 'th@example.test', campus: 'Houston' })));
// a new person on staff with the same name as a free line
await dev.call('alAddPerson', { name: 'Sohaib Khan', campus: 'Baltimore', graduated: '2020' });
ok('a line whose account is in use cannot be taken by someone else', (await dev.call('setUserPassword', 'sohaib.khan@baltimore.alumni', sealed('Alumni-Pass-1'), '', false), /already has an account that is in use/.test(await dev.why('alMakeAlumni', { email: 'pb@example.test', campus: 'Baltimore', listedAs: 'Sohaib Khan' }))));
const sohaib = client(); await sohaib.signIn('sohaib.khan', 'Alumni-Pass-1'); me = (await sohaib.call('boot')).me;
ok('an alumnus signs in as an alumnus, with the alumni pages only', me.alumni === true && me.tabs.Alumni !== 'none' && me.tabs['Islamic Studies'] === 'none' && me.tabs.Rosters === 'none' && me.tabs.Planner !== 'none', me.tabs);
// the Alumni page
let a = await sohaib.call('getAlumni');
ok('a graduate sees his own record', a.mode === 'self' && a.me.found && a.me.classOf === 'Class of 2020' && /^JTM-102-/.test(a.me.id) && a.me.campus === 'Baltimore' && a.doingList.length === 7 && a.qualKinds.length === 4, a.me);
ok('his details are checked', /does not look right/.test(await sohaib.why('alSaveDetails', { contact: 'nope' })) && /At most 15/.test(await sohaib.why('alSaveDetails', { quals: new Array(16).fill({ kind: 'Degree', title: 'x' }) })));
r = await sohaib.call('alSaveDetails', { phone: '555-0100', contact: 's@example.test', city: 'Baltimore', country: 'USA', where: 'Faizan-e-Madinah', doing: ['Teaching', 'Imamat', 'Not A Choice'], quals: [{ kind: 'Degree', title: 'BA Education', from: 'WGU', year: '2024' }, { kind: 'Odd', title: 'Ijazah in Hadith', year: '20' }, { title: '' }] });
a = await sohaib.call('getAlumni');
ok('saving keeps what he typed, cleaned, and confirms it as of today', r.confirmed === a.today && a.me.phone === '555-0100' && a.me.doing.join() === 'Teaching,Imamat' && a.me.quals.length === 2 && a.me.quals[1].kind === 'Other' && a.me.quals[1].year === '' && a.me.where === 'Faizan-e-Madinah');
ok('only a graduate changes his own details', /Only a graduate/.test(await pb.why('alSaveDetails', { phone: '1' })));
a = await pb.call('getAlumni');
ok('a Principal sees the graduates of his campus with what they told us', a.mode === 'staff' && a.alumni.length === 1 && a.alumni[0].name === 'Sohaib Khan' && a.alumni[0].account === 'ready' && a.alumni[0].fresh === true && a.alumni[0].quals.length === 2 && a.campuses.join() === 'Baltimore' && a.canEdit === true, a.alumni);
a = await dev.call('getAlumni');
ok('the Developer sees every campus, staff marked, and the account name when it differs', a.alumni.length === 2 && a.alumni.filter((x) => x.name === 'Ahmed Khan')[0].staff === true && a.alumni.filter((x) => x.name === 'Ahmed Khan')[0].acctName === 'Ustaad Ahmed Madani');
const sLine = a.alumni.filter((x) => x.name === 'Sohaib Khan')[0].line;
ok('a Principal corrects a name or class year on his own campus only', (await pb.call('alSaveLine', { line: sLine, name: 'Sohaib Ahmad Khan', graduated: '2021' })).graduated === '2021' && (await q1("SELECT name FROM users WHERE email = 'sohaib.khan@baltimore.alumni'"))[0].name === 'Sohaib Ahmad Khan' &&
  /only covers Houston/.test(await ph.why('alSaveLine', { line: sLine, name: 'X', graduated: '' })) && /four digits/.test(await pb.why('alSaveLine', { line: sLine, name: 'X', graduated: '21' })));
// the Alumni role given by hand in Roles & Users puts the person on the list
r = await dev.call('saveUser', { oldEmail: 'pb@example.test', email: 'pb@example.test', name: 'Principal B', roles: [ROLE.P('Baltimore'), ROLE.A('Baltimore')], campus: 'Baltimore', active: true });
ok('the Alumni role given by hand adds the person to the alumni list', r.alumni && r.alumni.added === true && (await q1("SELECT COUNT(*) AS n FROM students WHERE status = 'alumni' AND name = 'Principal B' AND student_no <> ''"))[0].n === 1, r.alumni);
// one student moved outside the close
r = await dev.call('alMakeAlumni', { email: 'idris.attari@houston.student', graduated: '2026' });
ok('one student can be moved to the alumni outside the close: same line, same ID, same account', r.kind === 'student' && r.moved === true && /^JTM-101-/.test(r.id) && (await q1("SELECT status, graduated FROM students WHERE name = 'Idris Attari'"))[0].status === 'alumni' &&
  (await q1("SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = 'idris.attari@houston.student'")).map((x) => x.name).join() === ROLE.A('Houston'), r);
const iLine = (await q1("SELECT id FROM students WHERE name = 'Idris Attari'"))[0].id;
r = await dev.call('alRemoveLine', iLine);
ok('someone put on the list by mistake is taken off: the line is kept, the account switched off', r.removed && r.account === 'off' && (await q1("SELECT status FROM students WHERE id = " + iLine))[0].status === 'left' && (await q1("SELECT active FROM users WHERE email = 'idris.attari@houston.student'"))[0].active === 0);

/* ---------------- the checklist */
const pick = (st, campus) => st.campuses.filter((k) => k.campus === campus)[0], who = (k, name) => k.students.filter((s) => s.name === name)[0];
let st = await dev.call('yeStatus', null);
ok('the checklist names the year being closed and the one being opened', st.year === '2025-26' && st.next === '2026-27' && st.into === 2026 && st.open === true && st.mayClose === true && st.held === true && st.campuses.map((k) => k.campus).join() === 'Houston,Baltimore,Sacramento', [st.year, st.next, st.open, st.campuses.map((k) => k.campus)]);
let H = pick(st, 'Houston');
ok('it says what will happen to each student', who(H, 'Ali Khan').act === 'up' && who(H, 'Ali Khan').to === '2nd Grade' && who(H, 'Hamza Qadri').act === 'alumni' && who(H, 'Umar Farooq').act === 'fresh' && who(H, 'Early Bird').to === 'Dora Tul Hadith' &&
  H.n.up === 3 && H.n.alumni === 1 && H.n.fresh === 1 && !H.students.some((s) => s.name === 'Hafiz One') && !H.students.some((s) => s.name === 'Idris Attari'), H.n);
await dev.call('saveStudent', { campus: 'Houston', program: 'Jamia', row: (await q1("SELECT id FROM students WHERE name = 'Bilal Ahmed'"))[0].id, oldName: 'Bilal Ahmed', name: 'Bilal Ahmed', grade: '1st Grade', active: false });
const early = who(H, 'Early Bird').key, hold = who(H, 'Hamza Qadri').key;
st = await dev.call('yeStatus', { hold: [hold], early: [early] }); H = pick(st, 'Houston');
ok('the graduating list can hold a final-year student back and add an early graduate; a leaver stays where he is', who(H, 'Hamza Qadri').act === 'stay' && who(H, 'Early Bird').act === 'alumni' && who(H, 'Bilal Ahmed').act === 'inactive' && H.n.stay === 1 && H.n.inactive === 1);
ok('a Principal may read the checklist only if his role opens Roles & Users', /do not have access/.test(await ph.why('yeStatus', null)) && (await sup.call('yeStatus', null)).year === '2025-26');
ok('nothing was changed by reading it', (await q1("SELECT COUNT(*) AS n FROM year_close"))[0].n === 0 && (await q1("SELECT grade FROM students WHERE name = 'Ali Khan'"))[0].grade === '1st Grade');

/* ---------------- the close */
const Q = { next: '2026-27', picks: { hold: [], early: [early] } };
ok('the year being opened has to be typed', /Type 2026-27 to confirm/.test(await dev.why('yeStep', 'backup', '', { next: '2026' })) && /not part of the close/.test(await dev.why('yeStep', 'everything', '', Q)));
ok('steps cannot be taken out of order', /records have to be saved before/.test(await dev.why('yeStep', 'roster', 'Houston', Q)) && /have not been moved yet/.test(await dev.why('yeStep', 'switch', '', Q)) && /has not been changed yet/.test(await dev.why('yeStep', 'accounts', '', Q)));
r = await dev.call('yeStep', 'backup', '', Q);
ok('first the rosters as they stand are kept', /kept: 6 students/.test(r.text) && (await q1("SELECT COUNT(*) AS n FROM year_roster_before WHERE into_year = 2026"))[0].n === 6 && (await dev.call('yeStep', 'backup', '', Q)).skipped === true, r.text);
for (const k of ['Houston', 'Baltimore', 'Sacramento']) r = await dev.call('yeStep', 'records', k, Q);
let rec = await q1("SELECT campus, name, grade, pd, tier_name, outcome FROM year_records WHERE year = '2025-26' ORDER BY campus, name");
ok('then each student\'s final figures are kept, with what became of him', rec.length === 5 && rec.filter((x) => x.name === 'Ali Khan')[0].outcome === 'Moved up to 2nd Year' && rec.filter((x) => x.name === 'Hamza Qadri')[0].outcome === 'Graduated' && rec.filter((x) => x.name === 'Early Bird')[0].outcome === 'Graduated' &&
  rec.filter((x) => x.name === 'Umar Farooq')[0].outcome === 'New for the next year' && rec.filter((x) => x.name === 'Ali Khan')[0].pd === 180 && !rec.some((x) => x.name === 'Bilal Ahmed'), rec);
r = await dev.call('yeStep', 'roster', 'Houston', Q);
ok('then the roster moves: up a year, graduates to the alumni, the rest stay', /1 moved up, 2 graduated, 1 new for the year, 1 inactive/.test(r.text) && (await q1("SELECT grade FROM students WHERE name = 'Ali Khan'"))[0].grade === '2nd Grade' &&
  (await q1("SELECT status, graduated, moved_on FROM students WHERE name = 'Hamza Qadri'"))[0].graduated === '2026' && (await q1("SELECT status FROM students WHERE name = 'Early Bird'"))[0].status === 'alumni' &&
  (await q1("SELECT grade FROM students WHERE name = 'Umar Farooq'"))[0].grade === '1st Grade' && (await q1("SELECT grade FROM students WHERE name = 'Bilal Ahmed'"))[0].grade === '1st Grade' && (await q1("SELECT grade FROM students WHERE name = 'Hafiz One'"))[0].grade !== '2nd Grade', r.text);
ok('pressing a finished step again does nothing twice', (await dev.call('yeStep', 'roster', 'Houston', Q)).skipped === true && (await q1("SELECT grade FROM students WHERE name = 'Ali Khan'"))[0].grade === '2nd Grade' && (await dev.call('yeStep', 'records', 'Houston', Q)).skipped === true);
ok('the year does not turn while a roster is still to move', /have not been moved yet: Baltimore, Sacramento/.test(await dev.why('yeStep', 'switch', '', Q)));
await dev.call('yeStep', 'roster', 'Baltimore', Q); await dev.call('yeStep', 'roster', 'Sacramento', Q);
st = await dev.call('yeStatus', null); ok('a moved roster says so on the checklist', pick(st, 'Houston').moved === true && pick(st, 'Baltimore').moved === true);
r = await dev.call('yeStep', 'switch', '', Q);
ok('then the portal turns to the new year', /now in 2026-27/.test(r.text) && (await q1("SELECT value FROM settings WHERE key = 'Academic Year'"))[0].value === '2026-27' && (await dev.call('getRosters')).year.name === '2026-27');
ok('after the year has turned only the accounts are left, whatever is typed', (await dev.call('yeStep', 'roster', 'Houston', {})).skipped === true && /accounts of these campuses are not set up yet/.test(await dev.why('yeStep', 'accounts', '', {})));
r = await dev.call('yeStep', 'accounts', 'Houston', {});
ok('graduates keep their sign-in and become alumni', /2 graduates keep their sign-in as alumni/.test(r.text) && (await q1("SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = 'hamza.qadri@houston.student'")).map((x) => x.name).join() === ROLE.A('Houston'), r.text);
await dev.call('yeStep', 'accounts', 'Baltimore', {}); await dev.call('yeStep', 'accounts', 'Sacramento', {});
r = await dev.call('yeStep', 'accounts', '', {});
ok('and student accounts follow the rosters', /Student accounts: \d+ updated/.test(r.text) && (await q1("SELECT grade FROM users WHERE email = 'ali.khan@houston.student'"))[0].grade === '2nd Grade' && (await q1("SELECT finished FROM year_close WHERE into_year = 2026"))[0].finished !== '');
me = (await hamza.call('boot')).me;
ok('Hamza, signed in all along, is now an alumnus with the same account', me.alumni === true && (await hamza.call('getAlumni')).me.classOf === 'Class of 2026' && /^JTM-101-/.test((await hamza.call('getAlumni')).me.id));
st = await dev.call('yeStatus', null);
ok('the next close is for the new year and is not open yet', st.year === '2026-27' && st.next === '2027-28' && st.open === false && /can be closed from 1 July 2027/.test(await dev.why('yeStep', 'backup', '', { next: '2027-28' })));
r = await dev.call('yeRecords', {});
ok('the final figures of the closed year can be read back', r.year === '2025-26' && r.rows.length === 5 && r.years[0].n === 5 && (await dev.call('yeRecords', { campus: 'Baltimore' })).rows.length === 1);
ok('the records of past years are for Principals and above, each for his own campuses', (await pb.call('yeRecords', {})).rows.map((x) => x.name).join() === 'Zaid Malik' && /Principals and above/.test(await th.why('yeRecords', {})));
ok('tiers start again in the new year', (await dev.call('rpTiers', 'Houston')).year === '2026-27' && (await dev.call('rpTiers', 'Houston')).rows.map((x) => x.name).sort().join() === 'Ali Khan,Umar Farooq');
done('year end');
