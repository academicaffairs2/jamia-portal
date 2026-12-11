// Roles & Users, the teaching grid and the classes. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, sealed, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
let d = await dev.call('getRolesPage');
ok('the page has the 22 roles, their grids and the lists it needs', d.roles.length === 22 && d.roles[0].role === 'Developer' && d.roles[0].access['Roles & Users'] === 'edit' && d.tabsList.length === 19 && d.scopes.join() === 'all,campus,own' &&
  d.campuses.join() === 'Houston,Baltimore,Sacramento,Chicago' && d.featureList.length === 21 && d.grades.length === 6 && d.canHierarchy === true && d.studentRoles.length === 3 && d.alumniRoles.length === 3, [d.roles.length, d.campuses]);
ok('the first person is listed as the owner', d.users.length === 1 && d.users[0].isOwner === true && d.owner === 'dev@example.test' && d.rosterPrograms.Houston.join() === 'Jamia,Hifz');

// ---------- the hierarchy
await dev.call('saveRole', { role: 'Librarian (Jamia tul Madinah Houston)', level: 6, campus: 'Houston', scope: 'campus', programs: ['Jamia', 'Nonsense'], readOnly: true, active: true, notes: 'new' });
d = await dev.call('getRolesPage'); let lib = d.roles.filter((r) => /Librarian/.test(r.role))[0];
ok('a role is added at the end, with the standard grid for its level', lib && lib.level === 6 && lib.campus === 'Houston' && lib.programs.join() === 'Jamia' && lib.readOnly === true && lib.notes === 'new' && d.roles[d.roles.length - 1].role === lib.role && lib.access['Planner'] !== undefined, lib);
ok('a second role of the same name is refused', /already exists/.test(await dev.why('saveRole', { role: 'librarian (jamia tul madinah houston)', level: 6 })));
ok('a campus that is not on the list is refused', /not on the list of campuses/.test(await dev.why('saveRole', { role: 'X', level: 6, campus: 'Mars' })));
const lu = await person(dev, 'Lib One', 'lib', lib.role, { campus: 'Houston' });
await dev.call('saveRole', { oldRole: lib.role, role: 'Library Keeper (Jamia tul Madinah Houston)', level: 6, campus: 'Houston', scope: 'campus', programs: ['Jamia'], readOnly: true, active: true });
ok('a renamed role keeps its people', (await lu.call('boot')).me.roles.join() === 'Library Keeper (Jamia tul Madinah Houston)');
await dev.call('saveAccess', 'Library Keeper (Jamia tul Madinah Houston)', { 'Resource Center': 'edit', 'Rosters': 'none', 'Nonsense': 'edit' });
let lb = await lu.call('boot');
ok('the grid decides what a role may open; a read-only role never edits', lb.me.tabs['Resource Center'] === 'view' && lb.me.tabs['Rosters'] === 'none' && lb.me.readOnly === true, lb.me.tabs);
ok('a page taken away is refused by the server at once', /do not have access to Rosters/.test(await lu.why('getRosters')));
await dev.call('saveFeatures', 'Library Keeper (Jamia tul Madinah Houston)', { 'periods.allAssigned': true, 'nonsense': true });
ok('a switch inside a page is saved', (await lu.call('boot')).me.features['periods.allAssigned'] === true);
await dev.call('resetRoleToDefault', 'Library Keeper (Jamia tul Madinah Houston)');
lb = await lu.call('boot'); ok('Reset puts a role back to the standard for its rank', lb.me.tabs['Rosters'] !== 'none' && lb.me.features['periods.allAssigned'] === false, lb.me.tabs);
ok('the standard for a level can be asked for', (await dev.call('defaultAccessFor', 5))['Islamic Studies'] === 'edit' && (await dev.call('defaultFeaturesFor', 8, false))['programs.tools'] === false);
const names = (await dev.call('getRolesPage')).roles.map((r) => r.role);
await dev.call('reorderRoles', [names[names.length - 1]].concat(names.slice(0, -1)));
ok('the order of the roles can be changed', (await dev.call('getRolesPage')).roles[0].role === 'Library Keeper (Jamia tul Madinah Houston)');
await dev.call('reorderRoles', names);
ok('the Developer role cannot be deleted, renamed or switched off', /cannot be deleted/.test(await dev.why('deleteRole', 'Developer')) && /keeps its name/.test(await dev.why('saveRole', { oldRole: 'Developer', role: 'Boss', level: 1 })) && /keeps its name/.test(await dev.why('saveRole', { oldRole: 'Developer', role: 'Developer', level: 1, active: false })));
ok('nor lose Roles & Users', /always keeps Roles & Users/.test(await dev.why('saveAccess', 'Developer', { 'Roles & Users': 'view' })));
await dev.call('deleteRole', 'Library Keeper (Jamia tul Madinah Houston)');
ok('a deleted role is taken off the people who held it', (await lu.call('boot')).me.roles.length === 0 && (await dev.call('getRolesPage')).roles.length === 22);
await dev.call('deleteRole', ROLE.TU('Sacramento'));
let s = await dev.call('seedRoles', false); ok('Add The Standard Roles puts back what is missing', s.rolesAdded === 1 && (await dev.call('getRolesPage')).roles.length === 22, s);
s = await dev.call('seedRoles', true); ok('Add Test People makes one per rank and campus', s.testUsers === 17, s);
ok('and adds nobody the second time', (await dev.call('seedRoles', true)).testUsers === 0);

// ---------- people
let r = await dev.call('saveUser', { email: 'Amina@Example.test', name: 'Amina  Shah', roles: [ROLE.T('Houston')], active: true, tabs: [], notes: 'n' });
ok('a person is added: the address in small letters, a username from it', r.ok && r.email === 'amina@example.test' && r.username === 'amina', r);
ok('an address already on the list is refused', /already on the list/.test(await dev.why('saveUser', { email: 'amina@example.test', name: 'Other', roles: [] })));
ok('an address is needed', /valid email/.test(await dev.why('saveUser', { email: 'nope', name: 'Other', roles: [] })));
ok('a role that does not exist is refused', /Not a role/.test(await dev.why('saveUser', { email: 'x@example.test', name: 'X', roles: ['Captain'] })));
await dev.call('setUserPassword', 'amina@example.test', sealed('Teacher-Pass-1'), '', false);
const am = client(); await am.signIn('amina', 'Teacher-Pass-1');
r = await dev.call('saveUser', { oldEmail: 'amina@example.test', email: 'amina.shah@example.test', name: 'Amina Shah', roles: [ROLE.T('Houston'), ROLE.P('Houston')], active: true, tabs: ['Planner', 'Rosters'], notes: '' });
let ab = await am.call('boot');
ok('a changed address keeps the person signed in, with her username and password', r.email === 'amina.shah@example.test' && ab.me.email === 'amina.shah@example.test' && ab.me.username === 'amina' && (await client().signIn('amina', 'Teacher-Pass-1')).status === 200);
ok('two roles: she works in the higher and may choose', ab.me.roleChoices.length === 2 && ab.me.level === 4);
ok('a person limited to certain pages has only those', ab.me.tabs['Planner'] !== 'none' && ab.me.tabs['Rosters'] !== 'none' && ab.me.tabs['Islamic Studies'] === 'none', ab.me.tabs);
await dev.call('saveUser', { oldEmail: 'amina.shah@example.test', email: 'amina.shah@example.test', name: 'Amina Shah', roles: [ROLE.T('Houston')], active: false, tabs: [] });
ok('switching a person off signs her out at once', /Sign in to continue/.test(await am.why('boot')) && (await client().signIn('amina', 'Teacher-Pass-1')).status === 403);
await dev.call('saveUser', { oldEmail: 'amina.shah@example.test', email: 'amina.shah@example.test', name: 'Amina Shah', roles: [ROLE.T('Houston')], active: true, tabs: [] });
ok('the owner stays a Developer whatever roles are ticked', (await dev.call('saveUser', { oldEmail: 'dev@example.test', email: 'dev@example.test', name: 'Dev One', roles: [ROLE.T('Houston')], active: true })).ok && (await dev.call('boot')).me.dev === true);
ok('nobody switches their own account off', /your own account off/.test(await dev.why('saveUser', { oldEmail: 'dev@example.test', email: 'dev@example.test', name: 'Dev One', roles: ['Developer'], active: false })));

// a student made here, with and without a roster line
r = await dev.call('saveUser', { email: '', name: 'Hasan Raza', roles: [ROLE.S('Houston')], active: true, grade: '2nd Grade', student: { program: 'Jamia', roster: true } });
let ros = (await dev.call('getRosters')).campuses[0].programs[0].students;
ok('a student added here goes on the roster with an ID, and gets a made-up address', r.roster.added === true && r.email === 'hasan.raza@houston.student' && r.username === 'hasan.raza' && ros.length === 1 && ros[0].name === 'Hasan Raza' && ros[0].grade === '2nd Grade' && /^JTM-101-0001-\d$/.test(ros[0].id), [r, ros]);
ok('the page is told he is on a roster', (await dev.call('getRolesPage')).users.filter((u) => u.email === 'hasan.raza@houston.student')[0].onRoster === true);
r = await dev.call('saveUser', { oldEmail: 'hasan.raza@houston.student', email: 'hasan.raza@houston.student', name: 'Hasan Raza Qadri', roles: [ROLE.S('Houston')], active: true, grade: '3rd Grade', student: { program: 'Jamia', roster: false } });
ros = (await dev.call('getRosters')).campuses[0].programs[0].students;
ok('a new name or year for him here is changed on the roster too', r.roster.found === true && ros[0].name === 'Hasan Raza Qadri' && ros[0].grade === '3rd Grade');
await dev.call('addStudent', { campus: 'Houston', program: 'Jamia', name: 'Hasan Raza', grade: '1st Grade' });
r = await dev.call('saveUser', { email: '', name: 'Hasan Raza', roles: [ROLE.S('Houston')], active: true, grade: '1st Grade', student: { program: 'Jamia', roster: true } });
ok('a second account for a student who has one is not linked to his line', /already has another account/.test(r.roster.error) && r.email === 'hasan.raza.2@houston.student', r);
await dev.call('deleteUser', r.email);
r = await dev.call('saveUser', { email: 'guest', name: 'Guest Student', roles: [ROLE.S('Baltimore')], active: true, grade: '', student: { program: 'Jamia', roster: false } });
ok('a student kept off the roster still gets an account', r.roster === null && r.email === 'guest@baltimore.student' && (await dev.call('getRosters')).campuses[1].programs[0].students.length === 0, r);
ok('a roster student needs a year', /Choose their year/.test(await dev.why('saveUser', { email: '', name: 'No Year', roles: [ROLE.S('Houston')], active: true, grade: '', student: { program: 'Jamia', roster: true } })));

// ---------- removing a person
const tb = await person(dev, 'Teacher B', 'tb', ROLE.T('Baltimore'), { campus: 'Baltimore' });
const grid0 = await dev.call('getTeachingGrid'), kB = Object.keys(grid0.cells).filter((k) => grid0.cells[k].campus === 'Baltimore')[0];
await dev.call('assignTeacher', kB, 'tb@example.test', true);
r = await dev.call('deleteUser', 'tb@example.test');
ok('removing a person removes what was theirs', r.removed['teaching grid squares'] === 1 && r.removed['sign-in'] === 1 && /Sign in to continue/.test(await tb.why('boot')) && (await dev.call('getTeachingGrid')).cells[kB].teachers.length === 0, r);
ok('who they were is kept in the record', (await dev.call('dbQuery', "SELECT before FROM audit WHERE action = 'person.delete' ORDER BY id DESC LIMIT 1")).rows[0].before.indexOf('tb@example.test') > -1);
await dev.call('deleteUser', 'hasan.raza@houston.student');
ros = (await dev.call('getRosters')).campuses[0].programs[0].students;
ok('removing a student account leaves him on his roster', ros.filter((x) => x.name === 'Hasan Raza Qadri').length === 1);
ok('the owner cannot be removed, nor oneself', /owner of the portal cannot be removed/.test(await dev.why('deleteUser', 'dev@example.test')));

// ---------- who may change whom
const sup = await person(dev, 'Sup One', 'sup', ROLE.SUP), rep = await person(dev, 'Rep One', 'rep', ROLE.REP), ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });
ok('the Supervisor can look at Roles & Users but not change it', (await sup.call('getRolesPage')).canHierarchy === false && /only view Roles & Users/.test(await sup.why('saveUser', { email: 'z@example.test', name: 'Z', roles: [] })));
const supId = (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + ROLE.SUP + "'")).rows[0].id;
await dev.call('saveAccess', ROLE.SUP, { 'Roles & Users': 'edit' });
ok('given edit, the Supervisor adds a person below', (await sup.call('saveUser', { email: 'new.teacher@example.test', name: 'New Teacher', roles: [ROLE.T('Houston')], active: true })).ok);
ok('but cannot give a role at or above his own', /stand below your own/.test(await sup.why('saveUser', { email: 'riser@example.test', name: 'Riser', roles: [ROLE.SUP] })) && /stand below your own/.test(await sup.why('saveUser', { email: 'riser@example.test', name: 'Riser', roles: ['Developer'] })));
ok('nor change someone at or above his rank', /roles you oversee/.test(await sup.why('saveUser', { oldEmail: 'dev@example.test', email: 'dev@example.test', name: 'Hacked', roles: ['Developer'] })) && /roles you oversee/.test(await sup.why('saveUser', { oldEmail: 'sup@example.test', email: 'sup@example.test', name: 'Me', roles: [ROLE.SUP] })));
ok('nor remove one, nor set his password', /cannot be removed/.test(await sup.why('deleteUser', 'dev@example.test')) && /roles you oversee/.test(await sup.why('setUserPassword', 'dev@example.test', sealed('Hacked-Pass-1'), '', false)));
ok('nor touch the hierarchy', /Only the Developer/.test(await sup.why('saveRole', { role: 'Z', level: 1 })) && /Only the Developer/.test(await sup.why('saveAccess', ROLE.SUP, { 'Settings': 'edit' })) && /Only the Developer/.test(await sup.why('deleteRole', ROLE.REP)) &&
  /Only the Developer/.test(await sup.why('saveFeatures', ROLE.SUP, { 'planner.tools': true })) && /Only the Developer/.test(await sup.why('seedRoles', true)) && /Only the Developer/.test(await sup.why('reorderRoles', [])) && /Only the Developer/.test(await sup.why('resetRoleToDefault', ROLE.SUP)));
ok('he removes someone below him', (await sup.call('deleteUser', 'new.teacher@example.test')).removed !== undefined);

// ---------- looking without opening
let pk = await dev.call('peekUser', 'ph@example.test');
ok('what a person can see: their menu, limits, switches and reach', pk.name === 'Principal H' && pk.level === 4 && pk.campuses.join() === 'Houston' && pk.tabs['Roles & Users'] === 'none' && pk.tabOrder.length === 19 && pk.featureLabels['planner.tools'].tab === 'Planner' && pk.reach.indexOf(ROLE.T('Houston')) > -1 && pk.reach.indexOf(ROLE.T('Baltimore')) < 0 && pk.reach.indexOf(ROLE.SUP) < 0, pk.reach);
pk = await dev.call('peekRole', ROLE.S('Houston')); ok('and a role in general', pk.email === '' && pk.rowScope === 'own' && pk.level === 8 && pk.tabs['Announcements'] === 'none');
ok('a person may only be looked at from above', /roles you oversee/.test(await ph.why('peekUser', 'sup@example.test')) && (await ph.call('peekUser', 'amina.shah@example.test')).name === 'Amina Shah' && /roles you oversee/.test(await sup.why('peekRole', 'Developer')));
ok('a role, only with Roles & Users', /do not have access/.test(await ph.why('peekRole', ROLE.T('Houston'))));

// ---------- first passwords for a campus of students
await dev.call('addBatch', { campus: 'Sacramento', program: 'Jamia', grade: '1st Grade', names: 'One Alpha\nTwo Beta\nThree Gamma' });
let need = await dev.call('getStudentsForPasswords', 'Sacramento', false);
ok('the students of a campus with no password yet are listed', need.rows.length === 4 && need.rows.some((x) => x.username === 'one.alpha') && need.rows.every((x) => x.campus === 'Sacramento'), need.rows.map((x) => x.username));
r = await dev.call('setStudentPasswords', need.rows.slice(0, 3).map((x) => Object.assign({ email: x.email }, sealed('Noor-1234'))));
ok('their passwords are set together', r.done === 3);
const one = client(); r = await one.signIn('one.alpha', 'Noor-1234');
ok('each signs in with it and must choose his own', r.status === 200 && r.body.v.mustChange === true && /Choose a new password first/.test(await one.why('boot')));
ok('those who have one are left out next time', (await dev.call('getStudentsForPasswords', 'Sacramento', false)).rows.length === 1 && (await dev.call('getStudentsForPasswords', 'Sacramento', true)).rows.length === 4);
ok('a list with someone who is not a student is refused whole', /not active students/.test(await dev.why('setStudentPasswords', [Object.assign({ email: 'ph@example.test' }, sealed('Noor-1234'))])) && (await client().signIn('ph', 'Test-Pass-1')).status === 200);
ok('more than 25 at once is refused', /At most 25/.test(await dev.why('setStudentPasswords', Array.from({ length: 26 }, () => Object.assign({ email: 'x@y.z' }, sealed('Noor-1234'))))));

// ---------- the classes and the teaching grid
let cl = await dev.call('getClasses');
ok('a new site has 108 classes, all switched off', cl.rows.length === 108 && cl.rows.every((x) => !x.on) && cl.rows[0].campus === 'Houston' && cl.rows[0].year === '1st Year' && cl.rows[0].period === '1st Period' && cl.years.join('|') === '1st Year|2nd Year|3rd Year|4th Year|5th Year|Dora Tul Hadith', cl.rows[0]);
ok('a new class may take a period in use or the next two', cl.have.length === 6 && cl.periods.join('|') === '1st Period|2nd Period|3rd Period|4th Period|5th Period|6th Period|7th Period|8th Period' && cl.campuses.filter((x) => x.name === 'Chicago')[0].roster === false);
const yr1 = cl.rows.filter((x) => x.campus === 'Houston' && x.year === '1st Year').map((x) => x.key);
r = await dev.call('setClassOn', yr1, true); ok('the classes of one year are switched on together', r.on === true && r.changed === 6 && r.list.rows.filter((x) => x.on).length === 6);
ok('switching on what is on changes nothing', (await dev.call('setClassOn', yr1.slice(0, 2), true)).changed === 0);
ok('more than a year at a time is refused, and a class that is gone', /one year at a time/.test(await dev.why('setClassOn', cl.rows.slice(0, 13).map((x) => x.key), true)) && /no longer in the list/.test(await dev.why('setClassOn', ['nope'], true)));
r = await dev.call('addClass', { campus: 'houston', year: '1st year', period: '7th  Period' });
ok('a class is added, switched on', r.ok && r.name === 'Houston 1st Year 7th Period' && r.list.rows.length === 109 && r.list.rows.filter((x) => x.key === r.key)[0].on === true, r.name);
ok('the same class twice is refused', /already in the list/.test(await dev.why('addClass', { campus: 'Houston', year: '1st Year', period: '7th Period' })) && /switched off/.test(await dev.why('addClass', { campus: 'Houston', year: '2nd Year', period: '1st Period' })));
ok('a campus with no Jamia roster cannot have a class', /no Jamia roster/.test(await dev.why('addClass', { campus: 'Chicago', year: '1st Year', period: '1st Period' })));
ok('a year or period that is not offered is refused', /Choose the year/.test(await dev.why('addClass', { campus: 'Houston', year: '9th Year', period: '1st Period' })) && /Choose the period/.test(await dev.why('addClass', { campus: 'Houston', year: '1st Year', period: '12th Period' })));
ok('the Classes card is the Developer\'s alone', /Only the Developer/.test(await sup.why('getClasses')) && /Only the Developer/.test(await sup.why('setClassOn', yr1, false)) && /Only the Developer/.test(await sup.why('addClass', { campus: 'Houston', year: '1st Year', period: '8th Period' })));
let g = await dev.call('getTeachingGrid');
ok('the teaching grid: campuses, years, periods, a square for each class, and the staff who can teach', g.campuses.join() === 'Houston,Baltimore,Sacramento' && g.years.length === 6 && g.periods.length === 7 && Object.keys(g.cells).length === 109 && g.canEdit === true &&
  g.teachers.some((t) => t.email === 'amina.shah@example.test') && !g.teachers.some((t) => /student/.test(t.email)) && !g.teachers.some((t) => t.email === 'dev@example.test'), g.teachers.length);
r = await dev.call('assignTeacher', yr1[0], 'amina.shah@example.test', true); await dev.call('assignTeacher', yr1[0], 'amina.shah@example.test', true);
ok('a teacher is put in a square, once', r.teachers.join() === 'amina.shah@example.test' && (await dev.call('getTeachingGrid')).cells[yr1[0]].teachers.length === 1 && (await dev.call('getTeachingGrid')).teachers.filter((t) => t.email === 'amina.shah@example.test')[0].slots === 1);
ok('and taken out', (await dev.call('assignTeacher', yr1[0], 'amina.shah@example.test', false)).teachers.length === 0);
ok('a square or person that does not exist is refused', /not in the list of classes/.test(await dev.why('assignTeacher', 'nope', 'amina.shah@example.test', true)) && /not on the people list/.test(await dev.why('assignTeacher', yr1[0], 'nobody@example.test', true)));
ok('the Supervisor (given edit above) may fill the grid; a Principal cannot open it', (await sup.call('assignTeacher', yr1[1], 'amina.shah@example.test', true)).teachers.length === 1 && /do not have access/.test(await ph.why('getTeachingGrid')));
done('roles');
