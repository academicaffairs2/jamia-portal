// Personal Development areas the Developer can change, and Campus Status following every kind of attendance.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed' });
const id = {}; (await dev.call('dbQuery', 'SELECT id, name FROM students')).rows.forEach((s) => { id[s.name] = s.id; });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });

/* ---------------- the standard */
let A = await dev.call('pdAreasGet');
ok('the standard is the six areas, 30 points each, 180 in all', A.total === 180 && A.areas.length === 6 && A.areas.every((a) => a.points === 30 && a.std && a.on));
ok('the Set Up tab is offered to the Developer on Personal Development, not to a Principal', (await dev.call('prgHome', 'pd')).canSetUp === true && (await ph.call('prgHome', 'pd')).canSetUp === false && /Developer|do not have access|only/.test(await refused(ph, 'pdAreasSave', A.areas)));

/* ---------------- checks on saving */
const list = () => A.areas.map((a) => Object.assign({}, a));
let L = list(); L[0].points = 40;
ok('the areas that count must add up to 180', /add up to 190/.test(await refused(dev, 'pdAreasSave', L)));
L = list(); L.splice(2, 1);
ok('a standard area cannot be deleted, only switched off', /cannot be deleted/.test(await refused(dev, 'pdAreasSave', L)));
L = list(); L.push({ label: 'Community Service', points: 0, days: 'Mon to Thu' });
ok('a new area\'s days must be readable', /not a way to write its days/.test(await refused(dev, 'pdAreasSave', L)));
L = list(); L[0].points = -5; L[1].points = 65;
ok('points cannot be below 0', /from 0 to 180/.test(await refused(dev, 'pdAreasSave', L)));

/* ---------------- a new area, new points */
L = list(); L.find((a) => a.key === 'qafila').on = false;          // Qafila switched off
L.find((a) => a.key === 'muzakara').points = 40; L.find((a) => a.key === 'ijtima').points = 50;   // 40 + 30 + 30 + 50 + 30 = 180 with qafila off
L.push({ label: 'Community Service', points: 0, days: 'Sat', duty: false });
ok('the Developer saves: Qafila off, new points, a new area of 0 points', (await dev.call('pdAreasSave', L)).ok);
A = await dev.call('pdAreasGet'); const cs = A.areas.filter((a) => a.label === 'Community Service')[0];
ok('the new area keeps its own key and days', cs && /^pd_community_service/.test(cs.key) && cs.days === 'Sat' && cs.points === 0 && !cs.std);
let h = await dev.call('prgHome', 'pd');
ok('the attendance form follows: Community Service is there, Qafila is not', h.types.some((t) => t.label === 'Community Service') && !h.types.some((t) => t.key === 'qafila'));
const sat = (() => { let d = today; while (new Date(d + 'T12:00:00Z').getUTCDay() !== 6) d = addD(d, -1); return d; })();
let r = await ph.call('prgSave', 'pd', 'Houston', { kind: cs.key, session: '', day: sat, records: [{ id: id['Ali Khan'], status: 'Absent' }, { id: id['Bilal Ahmed'], status: 'Present' }] });
ok('attendance is taken under the new area', r.total === 2);
await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: addD(sat, -2), records: [{ id: id['Ali Khan'], status: 'Absent' }, { id: id['Bilal Ahmed'], status: 'Present' }] });

/* ---------------- reports follow */
const ov = await dev.call('rpOptions'); const sid = ov.campuses[0].students.filter((s) => s.name === 'Ali Khan')[0].id;
const doc = await ph.call('rpReport', 'student', { id: sid }), pdt = doc.blocks.filter((b) => b.t === 'table' && b.title === 'Personal Development')[0];
ok('the full report lists the areas that count, with Community Service and without Qafila', pdt && pdt.rows.some((x) => x[0] === 'Community Service') && !pdt.rows.some((x) => /Qafila/.test(x[0])) && pdt.rows.length === 6, pdt && pdt.rows.map((x) => x[0]));
ok('and says how the points are shared', /40 \+ 30 \+ 30 \+ 50 \+ 30 \+ 0 points|40 \+ 30 \+ 30 \+ 30 \+ 50 \+ 0 points|areas, .*points/.test(pdt.note), pdt.note);
const ali = Object.fromEntries(pdt.rows.map((x) => [x[0], x[4]]));
ok('Ali\'s Madani Muzakara is 0 of its 40, Community Service 0 of its 0, the rest in full', ali['Madani Muzakara'] === 0 && ali['Community Service'] === 0 && ali['Weekly Ijtima'] === 50, ali);
const card = (await ph.call('rpReport', 'card', { id: sid })).blocks[0];
ok('the report card\'s Personal Development points follow: 140 of 180', card.programs.filter((p) => p.name === 'Personal Development')[0].pts === 140, card.programs);
/* ---------------- Campus Status follows */
let items = (await dev.call('getDashboard')).items;
ok('Campus Status watches the new area and no longer Qafila', items.some((x) => x.monitor === 'Community Service' && x.campus === 'Houston') && !items.some((x) => /Qafila/.test(x.monitor)), items.map((x) => x.monitor));
const sch = await dev.call('getSchedule');
ok('and it has a due time of its own in Days & Deadlines', sch.dueCols.some((x) => x.key === 'pd:' + cs.key));

/* ---------------- Other Attendance in Campus Status */
await dev.call('xaKindsSave', [{ label: 'Morning Attendance', days: 'Mon-Fri', sessions: [], who: 'all', duty: false, on: true, campuses: ['Houston'] }, { label: 'Hifz Revision', days: 'Mon-Fri', sessions: [], who: 'hifz', on: true, campuses: [] }]);
items = (await dev.call('getDashboard')).items;
const mo = items.filter((x) => x.monitor === 'Morning Attendance');
ok('a kind added in Other Attendance shows in Campus Status, at the campuses it is for', mo.length === 1 && mo[0].campus === 'Houston' && mo[0].prog === 'xa', mo);
ok('a kind for Hifz students shows only where there is a Hifz roster', items.filter((x) => x.monitor === 'Hifz Revision').every((x) => ['Houston', 'Baltimore', 'Sacramento', 'Chicago'].indexOf(x.campus) > -1));
await dev.call('xaKindsSave', [{ key: (await dev.call('xaKinds')).kinds[0].key, label: 'Morning Attendance', days: 'Mon-Fri', sessions: [], who: 'all', on: false, campuses: ['Houston'] }]);
ok('switched off, it leaves Campus Status', !(await dev.call('getDashboard')).items.some((x) => x.monitor === 'Morning Attendance'));
done('pd areas');
