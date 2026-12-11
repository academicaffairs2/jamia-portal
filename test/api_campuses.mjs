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
done('campuses');
