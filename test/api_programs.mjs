// Academic Coursework and Personal Development attendance, Behavior & Conduct, evaluations. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '2nd Grade', names: 'Umar Farooq' });
await dev.call('addStudent', { campus: 'Houston', program: 'Hifz', name: 'Hafiz One' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'Balti One' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const tu = await person(dev, 'Tutor H', 'tu', ROLE.TU('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');

// ---------- Academic Coursework attendance
let h = await ph.call('prgHome', 'ac');
ok('a principal gets his campus, one kind, and may take attendance', h.campuses.join() === 'Houston' && h.types.length === 1 && h.canEdit === true && h.ownOnly === false && !!h.today.Houston, h);
ok('the Developer gets every campus that has a roster', (await dev.call('prgHome', 'ac')).campuses.join() === 'Houston,Baltimore,Sacramento,Chicago' && (await dev.call('prgHome', 'pd')).campuses.join() === 'Houston,Baltimore,Sacramento');
ok('an unknown programme is refused', /not known/.test(await ph.why('prgHome', 'xx')));
const today = h.today.Houston, wd = new Date(today + 'T12:00:00Z').getUTCDay();
// a Monday on or before today, to stand on a day when everything Monday-to-Thursday is expected
const mon = addD(today, -((wd + 6) % 7)), sun = addD(mon, -1), fri = addD(mon, -3), thu = addD(mon, -4);
let f = await ph.call('prgOpen', 'ac', 'Houston', '', '', mon);
ok('the form lists Jamia by year and then Hifz', f.students.map((s) => s.name + ':' + s.group).join('|') === 'Ali Khan:1st Grade|Bilal Ahmed:1st Grade|Umar Farooq:2nd Grade|Hafiz One:Hifz' && f.canEdit && f.due === true && f.taken === null, f.students);
const id = {}; f.students.forEach((s) => { id[s.name] = s.id; });
const recs = [{ id: id['Ali Khan'], status: 'Present' }, { id: id['Bilal Ahmed'], status: 'Tardy', time: '9:05' }, { id: id['Umar Farooq'], status: 'Absent', reason: 'Sick' }, { id: id['Hafiz One'], status: 'Excused', reason: 'Trip' }];
ok('every active student needs a mark', /Choose a mark for Hafiz One/.test(await ph.why('prgSave', 'ac', 'Houston', { day: mon, records: recs.slice(0, 3) })));
let r = await ph.call('prgSave', 'ac', 'Houston', { day: mon, records: recs });
ok('a day is saved with its counts', r.overwrite === false && r.total === 4 && r.counts.Present === 1 && r.counts.Tardy === 1 && r.counts.Absent === 1 && r.counts.Excused === 1 && r.changes.length === 0, r);
recs[2] = { id: id['Umar Farooq'], status: 'Present' };
r = await ph.call('prgSave', 'ac', 'Houston', { day: mon, records: recs });
ok('saving it again replaces it and records the change', r.overwrite === true && r.changes.length === 1 && r.changes[0].from === 'Absent (Sick)' && r.changes[0].to === 'Present');
f = await ph.call('prgOpen', 'ac', 'Houston', '', '', mon);
ok('the form opens with what was saved', f.taken.by === 'Principal H' && f.taken.updatedBy === 'Principal H' && f.students[1].status === 'Tardy' && f.students[1].time === '9:05' && f.students[3].reason === 'Trip');
let d = await ph.call('prgDay', 'ac', 'Houston', mon);
ok('the day shows the sitting as done', d.slots.length === 1 && d.slots[0].state === 'done' && d.slots[0].taken.present === 2 && d.slots[0].taken.total === 4);
d = await ph.call('prgDay', 'ac', 'Houston', sun);
ok('a Sunday expects nothing', d.slots[0].state === 'off' && d.slots[0].due === false);
ok('a day that has not come is refused', /has not come yet/.test(await ph.why('prgSave', 'ac', 'Houston', { day: addD(today, 2), records: recs })));
ok('another campus is refused', /only covers Houston/.test(await ph.why('prgOpen', 'ac', 'Baltimore', '', '', mon)) && /only covers Baltimore/.test(await pb.why('prgSave', 'ac', 'Houston', { day: mon, records: recs })));
ok('a student of another campus is refused', /no longer on the roster/.test(await ph.why('prgSave', 'ac', 'Houston', { day: mon, records: recs.concat([{ id: 99999, status: 'Present' }]) })));
let lg = await ph.call('prgLog', 'ac', 'Houston');
ok('the change is listed', lg.length === 1 && lg[0].student === 'Umar Farooq' && lg[0].by === 'Principal H' && lg[0].day === mon);
let mo = await ph.call('prgMonth', 'ac', 'Houston', '', mon.slice(0, 7));
ok('the month shows students down and days across', mo.cols.length === 1 && mo.cols[0].day === mon && mo.students.length === 4 && mo.marks[id['Bilal Ahmed']][mo.cols[0].id][0] === 'T' && mo.marks[id['Bilal Ahmed']][mo.cols[0].id][1] === '9:05');
let su = await ph.call('prgSummary', 'ac', 'Houston', mon.slice(0, 7));
ok('the month\'s figures count what was expected and taken', su.kinds.length === 1 && su.filled === 1 && su.expected >= 1 && su.presentPct === 100 && su.perfect.length === 4 && su.students === undefined, su);
// a student
h = await ali.call('prgHome', 'ac'); ok('a student gets no form and no campus list', h.ownOnly === true && h.canEdit === false && h.campuses.length === 0);
ok('a student cannot open the form or the month', /for staff/.test(await ali.why('prgOpen', 'ac', 'Houston', '', '', mon)) && /for staff/.test(await ali.why('prgMonth', 'ac', 'Houston', '', '')) && /only view|for staff/.test(await ali.why('prgSave', 'ac', 'Houston', { day: mon, records: recs })));
let mine = await ali.call('prgMine', 'ac', mon.slice(0, 7));
ok('a student sees his own marks', mine.name === 'Ali Khan' && mine.tally.Present === 1 && mine.kinds.length === 1 && mine.kinds[0].days[0].day === mon && mine.kinds[0].days[0].status === 'Present');

// ---------- Personal Development
h = await ph.call('prgHome', 'pd');
ok('Personal Development has its six kinds', h.types.length === 6 && h.types[0].duty === true && h.types[0].sessions.join() === 'Zuhr,Maghrib' && h.types[2].sessions === null);
d = await ph.call('prgDay', 'pd', 'Houston', mon);
const st = (k, s) => d.slots.filter((x) => x.kind === k && x.session === (s || ''))[0];
ok('a Monday expects the Dars sittings and the Muzakara, not the Ijtima', d.slots.length === 9 && st('dars_schedule', 'Zuhr').due && st('dars_attendance', 'Maghrib').due && st('muzakara').due && !st('ijtima').due && !st('risala', 'Weekly Risala').due, d.slots.map((x) => x.label + ':' + x.due));
ok('a Friday expects the Ijtima alone', (await ph.call('prgDay', 'pd', 'Houston', fri)).slots.filter((x) => x.due).map((x) => x.kind).join() === 'ijtima');
ok('a Thursday expects the Weekly Risala too', (await ph.call('prgDay', 'pd', 'Houston', thu)).slots.filter((x) => x.due).map((x) => x.label).indexOf('Weekly Risala/Neik Amaal, Weekly Risala') > -1);
f = await ph.call('prgOpen', 'pd', 'Houston', 'muzakara', '', mon);
ok('the Personal Development roster is Jamia only', f.students.map((s) => s.name).join('|') === 'Ali Khan|Bilal Ahmed|Umar Farooq' && f.duty === false);
ok('a kind with parts needs the part named', /Choose which one: Zuhr or Maghrib/.test(await ph.why('prgOpen', 'pd', 'Houston', 'dars_attendance', '', mon)));
const pid = {}; f.students.forEach((s) => { pid[s.name] = s.id; });
const all3 = (a, b, c2) => [{ id: pid['Ali Khan'], status: a }, { id: pid['Bilal Ahmed'], status: b }, { id: pid['Umar Farooq'], status: c2 }];
await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: mon, records: all3('Present', 'Present', 'Absent') });
await ph.call('prgSave', 'pd', 'Houston', { kind: 'dars_attendance', session: 'Zuhr', day: mon, records: all3('Present', 'Tardy', 'Present') });
r = await ph.call('prgSave', 'pd', 'Houston', { kind: 'dars_schedule', session: 'Maghrib', day: mon, records: [{ id: pid['Ali Khan'], status: 'Present' }] });
ok('a duty takes only those picked', r.total === 1 && r.label === 'Dars/Tilawat Schedule, Maghrib');
ok('a duty needs someone picked', /Choose who was on it/.test(await ph.why('prgSave', 'pd', 'Houston', { kind: 'dars_schedule', session: 'Zuhr', day: mon, records: [] })));
r = await ph.call('prgSave', 'pd', 'Houston', { kind: 'dars_schedule', session: 'Maghrib', day: mon, records: [{ id: pid['Bilal Ahmed'], status: 'Present' }] });
ok('changing who was on a duty is recorded', r.overwrite === true && r.changes.length === 1 && r.changes[0].name === 'Ali Khan' && r.changes[0].to === 'Taken off');
d = await ph.call('prgDay', 'pd', 'Houston', mon);
ok('the day shows which sittings are in', st('muzakara').state === 'done' && st('dars_attendance', 'Zuhr').state === 'done' && st('dars_attendance', 'Maghrib').state !== 'done' && st('dars_schedule', 'Maghrib').taken.total === 1);
mo = await ph.call('prgMonth', 'pd', 'Houston', 'dars_schedule', mon.slice(0, 7));
ok('a duty\'s month lists only who served', mo.duty === true && mo.students.length === 1 && mo.students[0].name === 'Bilal Ahmed' && mo.cols[0].session === 'Maghrib');
su = await ph.call('prgSummary', 'pd', 'Houston', mon.slice(0, 7));
const kd = (k) => su.kinds.filter((x) => x.key === k)[0];
ok('the figures weigh a Maghrib duty double and count present, tardy and excused as there', kd('dars_schedule').filled === 2 && kd('muzakara').filled === 1 && kd('muzakara').pct === 67 && kd('dars_attendance').pct === 100 && kd('dars_attendance').filled === 1, su.kinds);
ok('who was always there comes from the whole-roster kinds', su.perfect.join() === 'Ali Khan,Bilal Ahmed' && su.top.length === 0, su);
await dev.call('addHoliday', { start: mon, end: mon, campus: 'Houston', note: 'Eid', kind: 'holiday' });
d = await ph.call('prgDay', 'pd', 'Houston', mon);
ok('a holiday expects nothing, and what was taken still shows', d.off.note === 'Eid' && st('muzakara').state === 'done' && st('dars_attendance', 'Maghrib').state === 'off');
su = await ph.call('prgSummary', 'pd', 'Houston', mon.slice(0, 7));
ok('and the day is left out of the figures', su.kinds.filter((x) => x.key === 'muzakara')[0].filled === 0 && su.perfect.length === 0 && su.daysOff >= 1);
await dev.call('dbAddRow', 'settings', { key: 'Attendance Days', value: '{"muzakara":"Mon-Wed","risala|Weekly Risala":"Wed","ac":"Mon, Wed"}', updated_at: '2026-12-10T00:00:00Z' });
await new Promise((r) => setTimeout(r, 50));
const d2 = async (p, day) => (await ph.call('prgDay', p, 'Houston', day)).slots.filter((x) => x.due).map((x) => x.label);
ok('the Developer can change which days a kind is expected on, in Settings', (await d2('pd', thu)).indexOf('Madani Muzakara') < 0 && (await d2('pd', thu)).indexOf('Weekly Risala/Neik Amaal, Weekly Risala') < 0 && (await d2('pd', addD(thu, -1))).indexOf('Weekly Risala/Neik Amaal, Weekly Risala') > -1 &&
  (await d2('ac', addD(mon, -6))).length === 0 && (await d2('ac', addD(mon, -5))).length === 1, [await d2('pd', thu), await d2('ac', addD(mon, -6))]);
await dev.call('dbDeleteRow', 'settings', (await dev.call('dbQuery', "SELECT rowid AS r FROM settings WHERE key = 'Attendance Days'")).rows[0].r);
mine = await ali.call('prgMine', 'pd', mon.slice(0, 7));
ok('a student sees his own Personal Development marks, kind by kind', mine.kinds.map((k) => k.key).join() === 'dars_attendance,muzakara' && mine.tally.Present === 2, mine.kinds);

// ---------- Behavior & Conduct
h = await ph.call('cdHome');
ok('conduct has its six categories, a default of 8, and 10 points each', h.categories.length === 6 && h.defaultScore === 8 && h.weights.join() === '10,10,10,10,10,10' && h.campuses.join() === 'Houston' && h.canSetWeights === false);
const day1 = today.slice(0, 8) + '01', prevEnd = addD(day1, -1), prev15 = prevEnd.slice(0, 8) + '15', prev01 = prevEnd.slice(0, 8) + '01';
f = await ph.call('cdOpen', 'Houston', prev01);
ok('the form is for the half-month the date falls in', f.period === prev01.slice(0, 7) + 'a' && f.half === 1 && f.students.length === 3 && f.students.every((s) => s.values === null) && f.taken === null && f.canEdit);
const sc = (a, b, c2) => [{ id: pid['Ali Khan'], values: a }, { id: pid['Bilal Ahmed'], values: b }, { id: pid['Umar Farooq'], values: c2 }];
ok('every score is needed', /Missing a score for Bilal Ahmed/.test(await ph.why('cdSave', 'Houston', { day: prev01, scores: sc([10, 10, 10, 10, 10, 10], [8, 8, 8, 8, 8], [8, 8, 8, 8, 8, 8]) })) &&
  /Missing a score for Ali Khan/.test(await ph.why('cdSave', 'Houston', { day: prev01, scores: sc([10, 10, 10, 10, 10, 11], [8, 8, 8, 8, 8, 8], [8, 8, 8, 8, 8, 8]) })) &&
  /Missing the scores for Umar Farooq/.test(await ph.why('cdSave', 'Houston', { day: prev01, scores: sc([10, 10, 10, 10, 10, 10], [8, 8, 8, 8, 8, 8], [8, 8, 8, 8, 8, 8]).slice(0, 2) })));
r = await ph.call('cdSave', 'Houston', { day: prev01, scores: sc([10, 10, 10, 10, 10, 10], [8, 8, 8, 8, 8, 8], [6, 6, 6, 6, 6, 6]) });
ok('a half is saved', r.added === 3 && r.replaced === 0 && r.changed === 0 && r.half === 1);
r = await ph.call('cdSave', 'Houston', { day: addD(prev01, 3), scores: sc([10, 10, 10, 10, 10, 10], [8, 8, 8, 8, 8, 9], [6, 6, 6, 6, 6, 6]) });
ok('scoring the same half again replaces it, whatever the date, and records what changed', r.added === 0 && r.replaced === 3 && r.changed === 1);
await ph.call('cdSave', 'Houston', { day: prev15, scores: sc([10, 10, 10, 10, 10, 10], [8, 8, 8, 8, 8, 7], [8, 8, 8, 8, 8, 8]) });
let cm = await ph.call('cdMonth', 'Houston', prev01.slice(0, 7));
const cs = (n) => cm.students.filter((s) => s.name === n)[0];
ok('the month has both halves filled and each student\'s points out of 60', cm.halves[0].status === 'Filled' && cm.halves[1].status === 'Filled' && cs('Ali Khan').points === 60 && cs('Bilal Ahmed').points === 48 && cs('Umar Farooq').points === 42 && cs('Bilal Ahmed').aTotal === 49 && cs('Bilal Ahmed').bTotal === 47, cm.students);
ok('with the campus average, each category\'s percentage, and who was perfect', cm.campusPoints === 50 && cm.categoryPct[0] === 83.3 && cm.perfect.join() === 'Ali Khan' && cm.places.length === 0 && cm.submissionsExpected === 2 && cm.submissionsFilled === 2 && cm.entriesExpected === 6 && cm.entriesFilled === 6, cm);
lg = await ph.call('cdLog', 'Houston'); ok('the changed score is listed with its category', lg.length === 1 && lg[0].student === 'Bilal Ahmed' && lg[0].from === '8' && lg[0].to === '9' && /Rules/.test(lg[0].category));
cm = await ph.call('cdMonth', 'Houston', today.slice(0, 7));
ok('this month\'s halves say Missing or Not due yet by the date', cm.halves[0].status === 'Missing' && cm.halves[1].status === (today.slice(8) >= '15' ? 'Missing' : 'Not due yet') && cm.students.length === 0 && cm.campusPoints === null);
ok('only the Developer sets the weights, and they must add up to 60', /Only the Developer/.test(await ph.why('cdSaveWeights', [10, 10, 10, 10, 10, 10])) && /add up to 55/.test(await dev.why('cdSaveWeights', [10, 10, 10, 10, 10, 5])) && (await dev.call('cdSaveWeights', [20, 8, 8, 8, 8, 8])).join() === '20,8,8,8,8,8');
cm = await ph.call('cdMonth', 'Houston', prev01.slice(0, 7));
ok('changed weights change the points', cm.weights[0] === 20 && cm.students.filter((s) => s.name === 'Bilal Ahmed')[0].points === 48 && cm.students.filter((s) => s.name === 'Ali Khan')[0].points === 60);
await dev.call('cdSaveWeights', [10, 10, 10, 10, 10, 10]);
let cmine = await ali.call('cdMine');
ok('a student sees his own scores and points', cmine.name === 'Ali Khan' && cmine.lines.length === 2 && cmine.lines[0].total === 60 && cmine.points === 60 && /for staff/.test(await ali.why('cdOpen', 'Houston', prev01)) && /for staff/.test(await ali.why('cdMonth', 'Houston', '')));
ok('another campus is refused', /not on your list/.test(await pb.why('cdOpen', 'Houston', prev01)));

// ---------- evaluations
let eh = await tu.call('evHome');
ok('a tutor gets the two forms and the year\'s months, August first', eh.canEdit === true && eh.campuses.join() === 'Houston' && eh.months.length === 12 && eh.months[0].slice(5) === '08' && eh.forms.standard.ratings.length === 6 && eh.forms.college.ratings.length === 3 && eh.max === 36);
const month = today.slice(0, 7);
let el = await tu.call('evList', 'Houston', month);
ok('the list has every active student, none done', el.students.length === 4 && el.students.every((s) => s.done === null) && el.students[3].program === 'Hifz');
const base = { student: id['Ali Khan'], month: month, form: 'standard', ratings: [5, 4, 5, 4, 5, 4], checkpoints: 6, school: 'Penn Foster', level: '10th', comments: 'Good month.', goals: 'Finish unit 4 by the 20th.', tutor: 'Tutor H' };
ok('every rating, the checkpoint score and the signature are needed', /rating for Effort/.test(await tu.why('evSave', Object.assign({}, base, { ratings: [5, 4, 5, 4, 5] }))) && /Checkpoint Completion/.test(await tu.why('evSave', Object.assign({}, base, { checkpoints: '' }))) &&
  /Sign with your name/.test(await tu.why('evSave', Object.assign({}, base, { tutor: ' ' }))) && /has not come yet/.test(await tu.why('evSave', Object.assign({}, base, { month: addD(today, 40).slice(0, 7) }))));
r = await tu.call('evSave', base);
ok('a standard evaluation is 30 plus the checkpoints, out of 36', r.overall === 33 && r.total === 27 && r.replaced === false);
r = await tu.call('evSave', Object.assign({}, base, { student: id['Hafiz One'], form: 'college', ratings: [9, 8, 8], checkpoints: 0 }));
ok('a college evaluation is weighted to the same 36', r.overall === 30 && r.total === 25);
r = await tu.call('evSave', Object.assign({}, base, { ratings: [5, 5, 5, 5, 5, 5] })); ok('saving again for the same month replaces it', r.replaced === true && r.overall === 36);
let eg = await tu.call('evGet', id['Ali Khan'], month);
ok('an evaluation opens as it was saved', eg.evaluation.overall === 36 && eg.evaluation.ratings.join() === '5,5,5,5,5,5' && eg.evaluation.goals === 'Finish unit 4 by the 20th.' && eg.evaluation.kind === 'Jamia tul Madinah' && eg.student.name === 'Ali Khan' && eg.before === null);
el = await tu.call('evList', 'Houston', month);
ok('the list shows who is done', el.students.filter((s) => s.done).length === 2 && el.students.filter((s) => s.name === 'Hafiz One')[0].done.form === 'college');
let ey = await ph.call('evYear', 'Houston');
const pm = ey.perMonth.filter((m) => m.month === month)[0];
ok('the year shows the month\'s count, average, lowest and highest with names, and who is missing', pm.submitted === 2 && pm.expected === 4 && pm.average === 33 && pm.lowest.score === 30 && pm.lowest.names.join() === 'Hafiz One' && pm.highest.names.join() === 'Ali Khan' && pm.missing.join() === 'Bilal Ahmed,Umar Farooq' && ey.yearly.pct === 50, pm);
ok('evaluations are for staff, and for one\'s own campus', /for staff/.test(await ali.why('evHome')) && /not on your list/.test(await pb.why('evGet', id['Ali Khan'], month)) && /not on your list/.test(await pb.why('evSave', base)));
// a preview cannot save
await dev.call('previewAs', ROLE.P('Houston'));
ok('nothing is saved through a preview', /preview/.test(await dev.why('prgSave', 'ac', 'Houston', { day: mon, records: recs })) && /preview/.test(await dev.why('cdSave', 'Houston', { day: prev01, scores: [] })) && /preview/.test(await dev.why('evSave', base)));
await dev.call('previewAs', '');
done('programs');
