// Students who take attendance (student helpers). Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '2nd Grade', names: 'Umar Farooq' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'Balti One' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const st = await person(dev, 'Staff H', 'sth', ROLE.ST('Houston'), { campus: 'Houston' }), th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
await dev.call('setUserPassword', 'bilal.ahmed@houston.student', sealed('Student-Pass-2'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');
const bilal = client(); await bilal.signIn('bilal.ahmed', 'Student-Pass-2');
const id = {}; (await dev.call('dbQuery', 'SELECT id, name FROM students')).rows.forEach((s) => { id[s.name] = s.id; });

/* ---------------- before */
let h = await ali.call('prgHome', 'pd');
ok('a student sees only his own records at first', h.ownOnly === true && h.helper === false && h.campuses.length === 0);
ok('and cannot open or save a form', /for staff/.test(await refused(ali, 'prgOpen', 'pd', 'Houston', 'muzakara', '', '')) && /for staff/.test(await refused(ali, 'prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: h.today.Houston || '2026-12-10', records: [{ id: id['Ali Khan'], status: 'Present' }] })));

/* ---------------- choosing helpers */
h = await ph.call('prgHome', 'pd');
ok('the Principal has a Student Helpers tab; staff and teachers do not', h.canHelpers === true && (await st.call('prgHome', 'pd')).canHelpers === false && (await th.call('prgHome', 'ac')).canHelpers === false);
ok('staff cannot choose helpers', /Principal and above/.test(await refused(st, 'atHelperSave', 'pd', 'Houston', id['Ali Khan'], true, [])));
let L = await ph.call('atHelpers', 'pd', 'Houston');
ok('the list shows every student of the campus and the kinds that can be given', L.students.length === 3 && L.kinds.length === 6 && L.students.every((s) => !s.on), L.kinds.map((k) => k.key));
ok('a Principal cannot choose a student of another campus', /not on the Houston roster|only covers|not on your list/.test(await refused(ph, 'atHelperSave', 'pd', 'Houston', id['Balti One'], true, [])) && /not on your list|only covers/.test(await refused(ph, 'atHelpers', 'pd', 'Baltimore')));
ok('a student with no password yet can be chosen, and the Principal is told', (await ph.call('atHelperSave', 'pd', 'Houston', id['Umar Farooq'], true, [])).noPassword === true && (await ph.call('atHelperSave', 'pd', 'Houston', id['Umar Farooq'], false)).on === false);
await ph.call('atHelperSave', 'pd', 'Houston', id['Ali Khan'], true, ['muzakara', 'ijtima']);
await ph.call('atHelperSave', 'ac', 'Houston', id['Bilal Ahmed'], true, []);
L = await ph.call('atHelpers', 'pd', 'Houston'); let a = L.students.filter((s) => s.name === 'Ali Khan')[0];
ok('Ali is given two kinds of Personal Development, Bilal all of Academic Coursework', a.on && a.kinds.join() === 'muzakara,ijtima' && a.by === 'Principal H' && (await ph.call('atHelpers', 'ac', 'Houston')).students.filter((s) => s.name === 'Bilal Ahmed')[0].on, a);

/* ---------------- the helper */
h = await ali.call('prgHome', 'pd'); const today = h.today.Houston;
ok('Ali now has his campus, the take tab and only his two kinds', h.helper === true && h.canEdit === true && h.ownOnly === false && h.campuses.join() === 'Houston' && h.types.map((t) => t.key).join() === 'muzakara,ijtima' && h.canHelpers === false, h);
ok('but nothing of Academic Coursework, which he was not given', (await ali.call('prgHome', 'ac')).ownOnly === true);
let d = await ali.call('prgDay', 'pd', 'Houston', addD(today, -3));
ok('his day view is always today, with only his kinds', d.day === today && d.helper && d.slots.every((x) => x.kind === 'muzakara' || x.kind === 'ijtima'), d.slots.map((x) => x.kind));
let f = await ali.call('prgOpen', 'pd', 'Houston', 'muzakara', '', today);
ok('he opens the form for today with the whole roster', f.canEdit === true && f.students.length === 3 && f.day === today);
ok('not a kind he was not given', /not been given that attendance/.test(await refused(ali, 'prgOpen', 'pd', 'Houston', 'risala', 'Weekly Risala', today)));
ok('not another campus', /at Houston only/.test(await refused(ali, 'prgOpen', 'pd', 'Baltimore', 'muzakara', '', today)));
const recs = (st0) => [{ id: id['Ali Khan'], status: 'Present' }, { id: id['Bilal Ahmed'], status: st0 }, { id: id['Umar Farooq'], status: 'Present' }];
let r = await ali.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Absent') });
ok('he saves today\'s attendance, signed with his name as a student', r.total === 3 && (await ph.call('prgOpen', 'pd', 'Houston', 'muzakara', '', today)).taken.by === 'Ali Khan (student)', r);
r = await ali.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Tardy') });
ok('he can correct his own sitting today, and the change is kept', r.overwrite === true && r.changes.length === 1 && (await ph.call('prgLog', 'pd', 'Houston')).some((x) => /Ali Khan \(student\)/.test(x.by)), r.changes);
ok('he cannot take an earlier day', /only be taken for today/.test(await refused(ali, 'prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: addD(today, -1), records: recs('Present') })));
ok('nor a kind he was not given', /not been given/.test(await refused(ali, 'prgSave', 'pd', 'Houston', { kind: 'dars_attendance', session: 'Zuhr', day: today, records: recs('Present') })));
await ph.call('prgSave', 'pd', 'Houston', { kind: 'ijtima', session: '', day: today, records: recs('Present') });
f = await ali.call('prgOpen', 'pd', 'Houston', 'ijtima', '', today);
ok('a sitting staff took is shown to him locked', f.canEdit === false && f.locked === true);
ok('and he cannot overwrite it', /already taken by Principal H/.test(await refused(ali, 'prgSave', 'pd', 'Houston', { kind: 'ijtima', session: '', day: today, records: recs('Absent') })));
r = await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Present') });
ok('staff can still change what a student took, and after that it is staff\'s', r.overwrite === true && /already taken by/.test(await refused(ali, 'prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Absent') })));
ok('a helper gets no month, summary or list of changes', /for staff/.test(await refused(ali, 'prgMonth', 'pd', 'Houston', 'muzakara', today.slice(0, 7))) && /for staff/.test(await refused(ali, 'prgLog', 'pd', 'Houston')) && /for staff|is for staff/.test(await refused(ali, 'prgSummary', 'pd', 'Houston', today.slice(0, 7))));
ok('nor the helper list', /do not have access|only view|Principal and above/.test(await refused(ali, 'atHelpers', 'pd', 'Houston')));
ok('his own records still work', (await ali.call('prgMine', 'pd', today.slice(0, 7))).name === 'Ali Khan');
r = await bilal.call('prgSave', 'ac', 'Houston', { kind: '', session: '', day: today, records: recs('Present') });
ok('Bilal takes Academic Coursework, every kind of it', r.total === 3 && (await bilal.call('prgHome', 'ac')).helper === true);
ok('Bilal cannot take Personal Development', /for staff/.test(await refused(bilal, 'prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Present') })));
ok('the Behavior & Conduct scores stay with staff', /only view|for staff|do not have access/.test(await refused(bilal, 'cdSave', 'Houston', {})));

/* ---------------- taking it away */
await ph.call('atHelperSave', 'pd', 'Houston', id['Ali Khan'], false);
ok('when the Principal unticks him, Ali is back to his own records', (await ali.call('prgHome', 'pd')).ownOnly === true && /for staff/.test(await refused(ali, 'prgOpen', 'pd', 'Houston', 'muzakara', '', today)));
ok('staff still cannot save where they may only look', /only view/.test(await refused(th, 'prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Present') })));
await dev.call('dbExec', "UPDATE students SET status = 'alumni' WHERE id = " + id['Bilal Ahmed'], 'CHANGE');
ok('a helper who leaves the roster loses it with his student account', /for staff|That page|not/.test(await refused(bilal, 'prgSave', 'ac', 'Houston', { kind: '', session: '', day: today, records: [{ id: id['Ali Khan'], status: 'Present' }] })));
done('helpers');
