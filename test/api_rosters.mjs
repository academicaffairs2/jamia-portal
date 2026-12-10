// The rosters, Student IDs and the accounts that follow them. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, sealed, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
const luhn = (id) => { const m = /^JTM-(\d{3})-(\d{4,6})-(\d)$/.exec(id); if (!m) return false; let t = 0; (m[1] + m[2]).split('').reverse().forEach((ch, i) => { let n = +ch * (i % 2 === 0 ? 2 : 1); if (n > 9) n -= 9; t += n; }); return String((10 - t % 10) % 10) === m[3]; };
const prog = (d, campus, program) => (d.campuses.filter((c) => c.campus === campus)[0] || { programs: [] }).programs.filter((p) => p.program === program)[0];

let d = await dev.call('getRosters');
ok('a new site has the seven rosters, in campus order', d.campuses.map((c) => c.campus + ':' + c.programs.map((p) => p.program).join('+')).join(' ') === 'Houston:Jamia+Hifz Baltimore:Jamia+Hifz Sacramento:Jamia+Hifz Chicago:Hifz', d.campuses);
ok('the Developer may edit, and is told the academic year', d.canEdit === true && d.ownOnly === false && d.year && d.year.name === '2026-27' && d.year.next === '2027-28' && d.year.open === false && d.year.from === '1 July 2027', d.year);
ok('Jamia has six years to choose from, Hifz one', prog(d, 'Houston', 'Jamia').grades.length === 6 && prog(d, 'Houston', 'Hifz').grades.join() === 'Hifz');

// ---------- one student
let r = await dev.call('addStudent', { campus: 'Houston', program: 'Jamia', name: '  Ali   Khan ', grade: '1st Grade' });
d = await dev.call('getRosters'); let ali = prog(d, 'Houston', 'Jamia').students[0];
ok('a student is added, his name tidied, active', r.ok && r.account === true && ali.name === 'Ali Khan' && ali.grade === '1st Grade' && ali.active === true, ali);
ok('he has his Student ID at once: campus 101, number 0001, a right check digit', /^JTM-101-0001-\d$/.test(ali.id) && luhn(ali.id), ali.id);
let u = (await dev.call('dbRows', 'users', { find: 'ali.khan' })).rows[0];
ok('and his account: a made-up address, his campus, year and the Student role', u && u.email === 'ali.khan@houston.student' && u.username === 'ali.khan' && u.campus === 'Houston' && u.program === 'Jamia' && u.grade === '1st Grade' && u.notes === 'From the roster' && u.active === 1, u);
ok('the account holds the Houston Student role', (await dev.call('dbQuery', "SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = " + u.id)).rows[0].name === ROLE.S('Houston'));
ok('the same name twice is refused', /already on the roster/.test(await dev.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'ali khan', grade: '2nd Grade' })));
ok('a name is needed', /Enter a name/.test(await dev.why('addStudent', { campus: 'Houston', program: 'Jamia', name: '  ', grade: '1st Grade' })));
ok('a grade the roster does not have is refused', /Choose the grade/.test(await dev.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'X Y', grade: '9th Grade' })));
ok('a roster that does not exist is refused', /no Jamia roster for Chicago/.test(await dev.why('addStudent', { campus: 'Chicago', program: 'Jamia', name: 'X Y', grade: '1st Grade' })));
await dev.call('addStudent', { campus: 'Baltimore', program: 'Jamia', name: 'Ali Khan', grade: '3rd Grade' });
d = await dev.call('getRosters'); const aliB = prog(d, 'Baltimore', 'Jamia').students[0];
ok('another campus numbers its own IDs', /^JTM-102-0001-\d$/.test(aliB.id) && luhn(aliB.id), aliB.id);
const names = (await dev.call('dbQuery', "SELECT username, email FROM users WHERE name = 'Ali Khan' ORDER BY id")).rows;
ok('two students of one name get different usernames', names.length === 2 && names[1].username === 'ali.khan.baltimore' && names[1].email === 'ali.khan.baltimore@baltimore.student', names);
r = await dev.call('addStudent', { campus: 'Houston', program: 'Hifz', name: 'Hamza Noor', grade: 'Hifz' });
d = await dev.call('getRosters');
ok('a Hifz student gets no ID and no account', r.account === false && prog(d, 'Houston', 'Hifz').students[0].id === '' && (await dev.call('dbRows', 'users', { find: 'hamza' })).total === 0);

// ---------- changing one
r = await dev.call('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Khan', name: 'Ali Raza Khan', grade: '2nd Grade', active: true });
u = (await dev.call('dbRows', 'users', { find: 'ali.khan@houston' })).rows[0];
ok('a corrected name and year reach the account by themselves', r.ok && u.name === 'Ali Raza Khan' && u.grade === '2nd Grade' && u.username === 'ali.khan');
ok('his Student ID does not change', prog(await dev.call('getRosters'), 'Houston', 'Jamia').students[0].id === ali.id);
ok('a stale page is told to refresh', /changed by someone else/.test(await dev.why('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Khan', name: 'Other', grade: '2nd Grade', active: true })));
ok('a line of another roster cannot be changed through this one', /no longer on this roster/.test(await dev.why('saveStudent', { campus: 'Baltimore', program: 'Jamia', row: ali.row, oldName: 'Ali Raza Khan', name: 'Other', grade: '2nd Grade', active: true })));
await dev.call('addStudent', { campus: 'Houston', program: 'Jamia', name: 'Bilal Ahmed', grade: '1st Grade' });
ok('a name cannot be changed into one already on the roster', /Another student with this name/.test(await dev.why('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Raza Khan', name: 'bilal ahmed', grade: '2nd Grade', active: true })));
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const aliC = client(); r = await aliC.signIn('ali.khan', 'Student-Pass-1'); ok('the student can sign in', r.status === 200);
let own = await aliC.call('getRosters');
ok('a student sees his own line and nothing else', own.ownOnly === true && own.canEdit === false && own.campuses.length === 1 && own.campuses[0].programs.length === 1 && own.campuses[0].programs[0].students.length === 1 && own.campuses[0].programs[0].students[0].name === 'Ali Raza Khan' && own.year === undefined, own);
ok('and cannot change a roster', /only view Rosters/.test(await aliC.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'X Y', grade: '1st Grade' })));
await dev.call('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Raza Khan', name: 'Ali Raza Khan', grade: '2nd Grade', active: false });
ok('switching a student off signs him out and closes his account', /Sign in to continue/.test(await aliC.why('getRosters')) && (await client().signIn('ali.khan', 'Student-Pass-1')).status === 403);
ok('adding a switched-off name says how to switch him on', /switched off/.test(await dev.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'Ali Raza Khan', grade: '1st Grade' })));
await dev.call('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Raza Khan', name: 'Ali Raza Khan', grade: '2nd Grade', active: true });
ok('switching him on again opens it', (await client().signIn('ali.khan', 'Student-Pass-1')).status === 200);

// ---------- a batch
const list = '1. Yusuf Ali\n2) Umar Farooq\n- Zaid Malik\n\nYusuf Ali\nBilal Ahmed\n=SUM(A1)\n12345\nIbrahim  Siddiqui ;\n';
let p = await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: list, check: true });
ok('a batch is looked at first: who goes in, who is left out and why', p.check === true && p.add.join('|') === 'Yusuf Ali|Umar Farooq|Zaid Malik|Ibrahim Siddiqui' && p.starts === '2026-27' &&
  p.skip.map((x) => x.name + ':' + x.why).join('|') === 'Yusuf Ali:Listed twice|=SUM(A1):Not a name|12345:Not a name|Bilal Ahmed:Already on this roster', p);
ok('looking changes nothing', prog(await dev.call('getRosters'), 'Houston', 'Jamia').students.length === 2);
ok('next year\'s batch cannot be added before 1 July', /can be added from 1 July 2027/.test(await dev.why('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: list, starts: 'next' })));
r = await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: list });
d = await dev.call('getRosters'); let hj = prog(d, 'Houston', 'Jamia').students;
ok('the batch is added', r.added.length === 4 && r.accounts === 4 && r.next === false && r.ids === true && hj.length === 6, r);
const ids = hj.map((s) => s.id).sort();
ok('each has an ID, numbered on from the last, none twice', ids.every(luhn) && new Set(ids).size === 6 && ids.map((x) => x.slice(8, 12)).join() === '0001,0002,0003,0004,0005,0006', ids);
ok('each has an account', (await dev.call('dbQuery', "SELECT COUNT(*) AS n FROM users WHERE campus = 'Houston' AND notes = 'From the roster'")).rows[0].n === 6);
ok('the batch is written down', (await dev.call('dbRows', 'batches', {})).rows[0].count === 4 && (await dev.call('dbQuery', 'SELECT COUNT(*) AS n FROM student_ids')).rows[0].n === 7);
ok('adding the same names again adds nobody', /Nobody to add/.test(await dev.why('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Yusuf Ali\nUmar Farooq' })));
ok('more than 150 names at once is refused', /at most 150/.test(await dev.why('addBatch', { campus: 'Sacramento', program: 'Jamia', grade: '1st Grade', names: Array.from({ length: 151 }, (x, i) => 'Student ' + String.fromCharCode(65 + i % 26) + String.fromCharCode(65 + Math.floor(i / 26))).join('\n') })));
r = await dev.call('addBatch', { campus: 'Sacramento', program: 'Jamia', grade: '1st Grade', names: Array.from({ length: 150 }, (x, i) => 'Student ' + String.fromCharCode(65 + i % 26) + String.fromCharCode(65 + Math.floor(i / 26))).join('\n') });
ok('150 at once go in, with IDs and accounts', r.added.length === 150 && r.accounts === 150 && (await dev.call('dbQuery', "SELECT COUNT(*) AS n FROM students WHERE campus = 'Sacramento' AND student_no LIKE 'JTM-103-%' AND user_id IS NOT NULL")).rows[0].n === 150, r.accounts);
r = await dev.call('addBatch', { campus: 'Houston', program: 'Hifz', grade: 'Hifz', names: 'Saad Qureshi\nTalha Qureshi' });
ok('a Hifz batch has no academic year, IDs or accounts', r.added.length === 2 && r.starts === '' && r.accounts === null && /No student accounts/.test(r.note) && r.ids === false, r);
// the weeks between 1 July and the close: the batch may belong to either year
await dev.call('dbImport', 'settings', [{ key: 'Academic Year', value: '2025-26' }]);
d = await dev.call('getRosters'); ok('once the year is over but not closed, the page is told so', d.year.name === '2025-26' && d.year.open === true && d.year.next === '2026-27', d.year);
ok('then the year the batch starts in must be chosen', /Choose the academic year/.test(await dev.why('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'New One' })));
r = await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'New One\nNew Two', starts: 'next' });
ok('a batch for the new year is marked, so the close leaves it where it is', r.next === true && r.starts === '2026-27' && (await dev.call('dbQuery', "SELECT starts FROM students WHERE name = 'New One'")).rows[0].starts === 2026, r);
r = await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'Old One', starts: 'this' });
ok('one for the year now ending is marked for that year', r.next === false && r.starts === '2025-26' && (await dev.call('dbQuery', "SELECT starts FROM students WHERE name = 'Old One'")).rows[0].starts === 2025);
await dev.call('dbExec', "UPDATE settings SET value = '2026-27' WHERE key = 'Academic Year'", 'CHANGE');

// ---------- who may change which roster
const sup = await person(dev, 'Sup One', 'sup', ROLE.SUP), ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' });
d = await sup.call('getRosters');
ok('the Supervisor sees every campus, Jamia only, and may edit', d.canEdit === true && d.campuses.length === 3 && d.campuses.every((c) => c.programs.length === 1 && c.programs[0].program === 'Jamia'), d.campuses.map((c) => c.campus));
ok('but not a roster outside the programme of the role', /outside your campus or programme/.test(await sup.why('addStudent', { campus: 'Houston', program: 'Hifz', name: 'X Y', grade: 'Hifz' })) && /outside your campus or programme/.test(await sup.why('addBatch', { campus: 'Houston', program: 'Hifz', grade: 'Hifz', names: 'X Y', check: true })));
ok('the Supervisor adds a student', (await sup.call('addStudent', { campus: 'Baltimore', program: 'Jamia', name: 'Sup Added', grade: '4th Grade' })).ok);
d = await ph.call('getRosters');
ok('a Principal sees his own campus only', d.campuses.length === 1 && d.campuses[0].campus === 'Houston' && d.campuses[0].programs.length === 1, d.campuses.map((c) => c.campus));
ok('a Principal may change his own campus', d.canEdit === true && (await ph.call('addStudent', { campus: 'Houston', program: 'Jamia', name: 'By Principal', grade: '1st Grade' })).ok);
ok('and no other', /outside your campus or programme/.test(await ph.why('addStudent', { campus: 'Baltimore', program: 'Jamia', name: 'By Principal', grade: '1st Grade' })) && /outside your campus or programme/.test(await ph.why('saveStudent', { campus: 'Baltimore', program: 'Jamia', row: aliB.row, oldName: 'Ali Khan', name: 'Z', grade: '3rd Grade', active: true })));
d = await th.call('getRosters');
ok('a teacher sees the roster of his campus and cannot edit it', d.campuses[0].campus === 'Houston' && d.canEdit === false && d.year === undefined);
ok('the server refuses a teacher\'s change as well', /only view Rosters/.test(await th.why('saveStudent', { campus: 'Houston', program: 'Jamia', row: ali.row, oldName: 'Ali Raza Khan', name: 'Z', grade: '2nd Grade', active: true })));
// a role whose Rosters page is switched to view in the grid loses the right at once
const phId = (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + ROLE.P('Houston') + "'")).rows[0].id;
await dev.call('dbAddRow', 'role_access', { role_id: phId, tab: 'Rosters', access: 'view' });
ok('a Principal whose Rosters page is set to view can no longer change it', (await ph.call('getRosters')).canEdit === false && /only view Rosters/.test(await ph.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'Again', grade: '1st Grade' })));
await dev.call('previewAs', ROLE.T('Houston'));
ok('nothing is added through a preview', /Leave the preview first|only view/.test(await dev.why('addStudent', { campus: 'Houston', program: 'Jamia', name: 'In Preview', grade: '1st Grade' })));
await dev.call('previewAs', '');

// ---------- accounts for students added before their campus had a Student role
const sId = (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + ROLE.S('Baltimore') + "'")).rows[0].id;
await dev.call('dbExec', 'UPDATE roles SET active = 0 WHERE id = ' + sId, 'CHANGE');
r = await dev.call('addStudent', { campus: 'Baltimore', program: 'Jamia', name: 'No Role Yet', grade: '1st Grade' });
ok('with no Student role for the campus a student is added without an account', r.ok && r.account === false);
await dev.call('dbExec', 'UPDATE roles SET active = 1 WHERE id = ' + sId, 'CHANGE');
r = await dev.call('importStudents');
ok('Roles & Users can make the missing accounts later', r.added === 1 && r.campuses.filter((x) => x.campus === 'Baltimore')[0].added === 1 && (await dev.call('dbRows', 'users', { find: 'no.role.yet' })).total === 1, r);
ok('and finds nothing to do the second time', (await dev.call('importStudents')).added === 0);
ok('every change to a roster is in the record', (await dev.call('dbQuery', "SELECT COUNT(*) AS n FROM audit WHERE action LIKE 'roster.%'")).rows[0].n >= 12);
// ID cards
let cards = await dev.call('idCards', 'Houston'), first = cards.list[0];
ok('the cards to make are listed for those who may change the roster', cards.list.length > 0 && cards.toMake === cards.list.filter((x) => x.need).length && /^JTM-101-/.test(first.id) && /only view|not change|do not have access/i.test(await th.why('idCards', 'Houston')) && /no Jamia roster/.test(await dev.why('idCards', 'Chicago')), [cards.toMake, cards.list.length]);
let cd = await dev.call('idCardData', first.sid);
ok('the card has the name, ID, campus, the year he started and six years on', cd.id === first.id && cd.campus === 'Houston' && cd.graduating === cd.started + 6 && cd.cards === 0 && cd.black === (cd.level === 6), cd);
r = await dev.call('idCardMade', first.id, cd.black ? 'Black' : 'White');
ok('a made card is counted against the ID, and the list no longer asks for it', r.cards === 1 && (await dev.call('idCards', 'Houston')).list.filter((x) => x.id === first.id)[0].need === '' && (await dev.call('idCardMade', 'JTM-101-9999-9', 'White')) === null);
const hz = (await dev.call('dbQuery', "SELECT id FROM students WHERE program = 'Hifz' LIMIT 1")).rows[0];
ok('cards are for students of the Jamia', !hz || /has no Student ID/.test(await dev.why('idCardData', hz.id)));
done('rosters');
