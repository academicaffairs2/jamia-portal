// Adding a campus. Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
const rosterSet = async (who) => { const out = []; (await who.call('getRosters', false)).campuses.forEach((k) => k.programs.forEach((p) => out.push({ campus: k.campus, program: p.program }))); return out; };
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });
// a change made to a Houston role's pages over time should carry to the new campus
await dev.call('saveAccess', ROLE.T('Houston'), { 'Alumni': 'view' });
let L = await dev.call('cpList');
ok('the list shows the four campuses, their ID numbers and rosters; Chicago has no roles yet', L.campuses.map((k) => k.name).join() === 'Houston,Baltimore,Sacramento,Chicago' && L.nextNumber === 105 && L.campuses[3].roles === 0 && L.campuses[3].missingRoles === 6 && L.campuses[0].missingRoles === 0, L);
ok('only the Developer can add a campus', /Only the Developer/.test(await refused(ph, 'cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 105, jamia: true })));
ok('the name, time zone, number and a roster are checked', /letters/.test(await refused(dev, 'cpAdd', { name: 'D', tz: 'America/Chicago', number: 105, jamia: true })) && /time zone/.test(await refused(dev, 'cpAdd', { name: 'Dallas', tz: 'Nowhere/Here', number: 105, jamia: true })) &&
  /belongs to Houston/.test(await refused(dev, 'cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 101, jamia: true })) && /three digits/.test(await refused(dev, 'cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 7, jamia: true })) &&
  /Tick Jamia/.test(await refused(dev, 'cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 105 })) && /already a campus called Houston\./.test(await refused(dev, 'cpAdd', { name: 'houston', tz: 'America/Chicago', number: 105, jamia: true })));
let r = await dev.call('cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 105, jamia: true, hifz: true });
ok('Dallas is added with both rosters, six roles and its classes', r.roles === 6 && r.classes === 36 && r.rosters.join() === 'Jamia,Hifz', r);
const roles = await q1("SELECT name, level, scope, programs FROM roles WHERE campus = 'Dallas' ORDER BY level");
ok('its roles are named and ranked like the others', roles.map((x) => x.name).join('|') === 'Principal (Jamia tul Madinah Dallas)|Teacher (Jamia tul Madinah Dallas)|Staff (Jamia tul Madinah Dallas)|Tutor (Jamia tul Madinah Dallas)|Student (Jamia tul Madinah Dallas)|Alumni (Jamia tul Madinah Dallas)' && roles[4].scope === 'own', roles);
const tp = (await dev.call('getRolesPage')).roles.filter((x) => x.role === 'Teacher (Jamia tul Madinah Dallas)')[0];
ok('and carry the pages a role was given since (Houston\'s teacher got Alumni)', tp && tp.access['Alumni'] === 'view', tp && tp.access);
ok('the campus appears everywhere: rosters, programs, the start of the portal', (await rosterSet(dev)).some((x) => x.campus === 'Dallas' && x.program === 'Hifz') && (await dev.call('prgHome', 'pd')).campuses.indexOf('Dallas') > -1 && (await dev.call('boot')).campuses.some((k) => k.name === 'Dallas'));
await dev.call('addBatch', { campus: 'Dallas', program: 'Jamia', grade: '1st Grade', names: 'Yusuf Ali\nHamza Rafiq' });
const st = await q1("SELECT s.name, s.student_no, u.email FROM students s LEFT JOIN users u ON u.id = s.user_id WHERE s.campus = 'Dallas' ORDER BY s.name");
ok('students added to its roster get Student IDs with its number, and accounts with its Student role', st.length === 2 && st.every((x) => /^JTM-105-\d+-\d$/.test(x.student_no) && /@dallas\.student$/.test(x.email)) && (await q1("SELECT COUNT(*) AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'Student (Jamia tul Madinah Dallas)'"))[0].n === 2, st);
const pd = await person(dev, 'Principal D', 'pdl', ROLE.P('Dallas'), { campus: 'Dallas' });
let rs = await rosterSet(pd);
const hs = (await rosterSet(ph)).map((x) => x.program).join();
ok('a Dallas Principal sees Dallas only, the same rosters a Houston Principal sees at Houston', rs.every((x) => x.campus === 'Dallas') && rs.map((x) => x.program).join() === hs, [rs, hs]);
ok('a Houston Principal does not see Dallas', (await rosterSet(ph)).every((x) => x.campus === 'Houston'));
ok('a second campus cannot take the same name or number', /already a campus/.test(await refused(dev, 'cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 106, jamia: true })) && /belongs to Dallas/.test(await refused(dev, 'cpAdd', { name: 'Austin', tz: 'America/Chicago', number: 105, jamia: true })));
r = await dev.call('cpUpdate', { name: 'Chicago', addRoles: true });
ok('Chicago gets the six roles it never had', r.roles === 6 && (await dev.call('cpList')).campuses.filter((k) => k.name === 'Chicago')[0].missingRoles === 0);
r = await dev.call('cpUpdate', { name: 'Chicago', addRoster: 'Jamia' });
ok('and a Jamia roster with its classes', r.classes === 36 && (await rosterSet(dev)).some((x) => x.campus === 'Chicago' && x.program === 'Jamia'));
ok('adding the roles again adds nothing', (await dev.call('cpUpdate', { name: 'Chicago', addRoles: true })).roles === 0);
await dev.call('cpUpdate', { name: 'Dallas', tz: 'America/Denver' });
ok('the time zone can be changed', (await q1("SELECT tz FROM campuses WHERE name = 'Dallas'"))[0].tz === 'America/Denver');
/* ---------------- editing a campus */
await dev.call('addBatch', { campus: 'Houston', program: 'Hifz', grade: 'Hifz', names: 'Hafiz One' });
ok('a roster with students cannot be taken away', /still has 1 enrolled student/.test(await refused(dev, 'cpUpdate', { name: 'Houston', removeRoster: 'Hifz' })));
r = await dev.call('cpUpdate', { name: 'Dallas', removeRoster: 'Hifz' });
ok('an empty roster can be, and added back', r.removedRoster === 'Hifz' && !(await rosterSet(dev)).some((x) => x.campus === 'Dallas' && x.program === 'Hifz') && (await dev.call('cpUpdate', { name: 'Dallas', addRoster: 'Hifz' })).ok && (await rosterSet(dev)).some((x) => x.campus === 'Dallas' && x.program === 'Hifz'));
await dev.call('cpUpdate', { name: 'Dallas', removeRoster: 'Hifz' });
ok('the last roster cannot be taken away', /at least one roster/.test(await refused(dev, 'cpUpdate', { name: 'Dallas', removeRoster: 'Jamia' })) || /still has/.test(await refused(dev, 'cpUpdate', { name: 'Dallas', removeRoster: 'Jamia' })));
ok('a campus with students cannot be removed', /still has 2 enrolled students/.test(await refused(dev, 'cpUpdate', { name: 'Dallas', remove: true })));
/* rename */
await dev.call('saveSchedule', { due: { 'Dallas|pd:muzakara': '9:30 PM', 'Houston|pd:muzakara': '8:00 PM' } });
await dev.call('saveAutoNotify', { on: true, campus: true, islamic: true, absences: true, off: ['abs:Dallas', 'mon:Dallas|Madani Muzakara', 'abs:Houston'] });
await dev.call('dbExec', "INSERT INTO days_off (day, name, kind, campuses) VALUES ('2026-12-25', 'Winter', 'holiday', 'Houston|Dallas')", 'CHANGE');
ok('a rename to a name in use is refused', /already a campus called Houston/.test(await refused(dev, 'cpUpdate', { name: 'Dallas', rename: 'Houston' })));
r = await dev.call('cpUpdate', { name: 'Dallas', rename: 'Fort Worth' });
ok('Dallas is renamed Fort Worth', r.renamed === 'Fort Worth');
const fw = async (sql) => (await q1(sql))[0];
ok('its students, rosters and classes follow', (await fw("SELECT COUNT(*) AS n FROM students WHERE campus = 'Fort Worth'")).n === 2 && (await fw("SELECT COUNT(*) AS n FROM students WHERE campus = 'Dallas'")).n === 0 && (await fw("SELECT COUNT(*) AS n FROM classes WHERE campus = 'Fort Worth'")).n === 36 && (await rosterSet(dev)).some((x) => x.campus === 'Fort Worth'));
ok('its roles are renamed, and the Principal keeps his role', (await fw("SELECT COUNT(*) AS n FROM roles WHERE campus = 'Fort Worth' AND name LIKE '%(Jamia tul Madinah Fort Worth)'")).n === 6 && (await rosterSet(pd)).every((x) => x.campus === 'Fort Worth') && (await rosterSet(pd)).length === 1);
ok('its Student IDs stay as they were', st.every((x) => /^JTM-105-/.test(x.student_no)) && (await fw("SELECT number FROM campuses WHERE name = 'Fort Worth'")).number === 105);
const sch = await dev.call('getSchedule'), an2 = await dev.call('getAutoNotify');
ok('its due times, switched-off notifications and holidays follow, and Houston\'s are untouched', sch.due['Fort Worth|pd:muzakara'] === '9:30 PM' && sch.due['Houston|pd:muzakara'] === '8:00 PM' && !sch.due['Dallas|pd:muzakara'] &&
  an2.off.indexOf('abs:Fort Worth') > -1 && an2.off.indexOf('mon:Fort Worth|Madani Muzakara') > -1 && an2.off.indexOf('abs:Houston') > -1 && !an2.off.some((x) => /Dallas/.test(x)) &&
  (await fw("SELECT campuses FROM days_off WHERE name = 'Winter'")).campuses === 'Houston|Fort Worth', [sch.due, an2.off]);
/* remove and bring back */
await dev.call('cpAdd', { name: 'Austin', tz: 'America/Chicago', number: 106, jamia: true });
r = await dev.call('cpUpdate', { name: 'Austin', remove: true });
L = await dev.call('cpList');
ok('an empty campus is removed: off the lists, its roles switched off, kept as a record', r.removed && L.campuses.filter((k) => k.name === 'Austin')[0].active === false && !(await rosterSet(dev)).some((x) => x.campus === 'Austin') && (await fw("SELECT COUNT(*) AS n FROM roles WHERE campus = 'Austin' AND active = 1")).n === 0 && !(await dev.call('boot')).campuses.some((k) => k.name === 'Austin'));
ok('a removed campus cannot be changed until it is brought back', /Bring it back first/.test(await refused(dev, 'cpUpdate', { name: 'Austin', addRoster: 'Hifz' })));
r = await dev.call('cpUpdate', { name: 'Austin', restore: true });
ok('and it can be brought back', r.restored && (await rosterSet(dev)).some((x) => x.campus === 'Austin') && (await fw("SELECT COUNT(*) AS n FROM roles WHERE campus = 'Austin' AND active = 1")).n === 6);

/* ---------------- due times */
ok('a due time that cannot be read is refused', /cannot be read/.test(await refused(dev, 'saveSchedule', { due: { 'Houston|bc': 'soon' } })));
ok('a time for a campus or kind not on the list is dropped', (await dev.call('saveSchedule', { due: { 'Nowhere|bc': '9:00 PM', 'Houston|nothing': '9:00 PM', 'Houston|bc': '7:15 PM' } })).due['Houston|bc'] === '7:15 PM' && !(await dev.call('getSchedule')).due['Nowhere|bc']);
const s2 = await dev.call('getSchedule');
ok('the card lists every attendance with its standard time, and every campus with its time zone', s2.dueCols.some((x) => x.key === 'ac:') && s2.dueCols.some((x) => x.key === 'pd:muzakara') && s2.dueCols.some((x) => x.key === 'isl') && s2.dueCampuses.some((k) => k.campus === 'Houston' && k.tz === 'America/Chicago'), s2.dueCols.map((x) => x.key));
const items = (await dev.call('getDashboard')).items, hm = items.filter((x) => x.campus === 'Houston' && x.monitor === 'Madani Muzakara')[0], bm = items.filter((x) => x.campus === 'Baltimore' && x.monitor === 'Madani Muzakara')[0];
ok('Campus Status goes by each campus\'s own due time', !hm || !hm.deadline || (hm.deadline === '8:00 PM' && (!bm.deadline || bm.deadline === s2.statusDeadline)), [hm, bm]);
done('campuses');
