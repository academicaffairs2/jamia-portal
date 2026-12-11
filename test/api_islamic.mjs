// Islamic Studies: subjects and books, class attendance, assignments and the gradebook. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
// today as the Houston campus counts it: in the evening there the date in UTC is already tomorrow, which the portal rightly refuses
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
// a campus with a year of students, two teachers, a principal, a student who can sign in
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed\nUmar Farooq\nZaid Malik' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '2nd Grade', names: 'Older One\nOlder Two' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'Balti One' });
const t1 = await person(dev, 'Teacher One', 't1', ROLE.T('Houston'), { campus: 'Houston' }), t2 = await person(dev, 'Teacher Two', 't2', ROLE.T('Houston'), { campus: 'Houston' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const { sealed } = await import('./lib.mjs');
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');
const grid = await dev.call('getTeachingGrid'), cell = (campus, year, period) => Object.keys(grid.cells).map((k) => grid.cells[k]).filter((x) => x.campus === campus && x.year === year && x.period === period)[0].key;
const H11 = cell('Houston', '1st Year', '1st Period'), H12 = cell('Houston', '1st Year', '2nd Period'), H21 = cell('Houston', '2nd Year', '1st Period'), B11 = cell('Baltimore', '1st Year', '1st Period');
await dev.call('setClassOn', [H11, H12], true); await dev.call('setClassOn', [H21], true); await dev.call('setClassOn', [B11], true);
await dev.call('assignTeacher', H11, 't1@example.test', true); await dev.call('assignTeacher', H12, 't2@example.test', true);

// ---------- subjects and books
let isl = await dev.call('getIslamic');
ok('the page starts with the 21 subjects, four campuses, six years', isl.subjects.length === 21 && isl.subjects[0] === 'Tajweed' && isl.campuses.length === 4 && isl.grades.length === 6 && isl.canEdit && isl.canPost && isl.teacher === false && isl.gbTypes.length === 5, [isl.subjects.length, isl.campuses]);
await dev.call('saveCurriculum', 'Houston', '1st Grade', [{ name: 'Nahw', books: [{ name: 'Nahw Mir', link: 'https://example.test/nahw.pdf' }, { name: 'Hidayat un Nahw', link: '' }] }, { name: 'Sarf', books: [] }, { name: 'nahw', books: [] }]);
isl = await dev.call('getIslamic');
ok('subjects and their books are saved for a campus and year, a repeat left out', isl.curriculum.length === 3 && isl.curriculum[0].book === 'Nahw Mir' && isl.curriculum[2].subject === 'Sarf', isl.curriculum);
ok('a book link must be a web address', /must start with http/.test(await dev.why('saveCurriculum', 'Houston', '1st Grade', [{ name: 'Nahw', books: [{ name: 'X', link: 'javascript:alert(1)' }] }])));
let r = await dev.call('copyCurriculum', 'Houston', 'Baltimore'); ok('one campus\'s subjects are carried to another', r.subjects === 2 && r.years === 1 && (await dev.call('getIslamic')).curriculum.filter((x) => x.campus === 'Baltimore').length === 3);
ok('copying again adds nothing', (await dev.call('copyCurriculum', 'Houston', 'Baltimore')).subjects === 0);
ok('a subject is added to the list and taken off it', (await dev.call('addSubject', 'Logic II')).indexOf('Logic II') > -1 && (await dev.call('deleteSubject', 'Logic II')).indexOf('Logic II') < 0);
ok('a principal changes only his own campus', /only covers Houston/.test(await ph.why('saveCurriculum', 'Baltimore', '1st Grade', [])) && (await ph.call('saveCurriculum', 'Houston', '2nd Grade', [{ name: 'Fiqh', books: [] }])) === null);
isl = await ali.call('getIslamic'); ok('a student sees his own campus and year, and cannot edit', isl.campuses.join() === 'Houston' && isl.grades.join() === '1st Grade' && isl.canEdit === false && isl.curriculum.length === 3 && isl.curriculum.every((x) => x.grade === '1st Grade'));
await dev.call('saveHiddenCampuses', ['Chicago']); ok('which campuses a person hides is their own', (await dev.call('getIslamic')).hidden.join() === 'Chicago' && (await ph.call('getIslamic')).hidden.length === 0);

// ---------- class attendance
let pr = await t1.call('getPeriods', today);
ok('a teacher sees only the periods he is on', pr.assignedOnly === true && pr.rows.length === 1 && pr.rows[0].key === H11 && pr.rows[0].state !== 'done' && pr.canEdit === true, pr.rows.map((x) => x.period));
pr = await ph.call('getPeriods', today); ok('a principal sees every period of his campus', pr.assignedOnly === false && pr.rows.length === 36 && pr.rows.filter((x) => x.active).length === 3 && pr.rows.filter((x) => x.state === 'inactive').length === 33);
let f = await t1.call('attOpen', H11, today);
ok('the form lists the active students of that year', f.students.map((s) => s.name).join('|') === 'Ali Khan|Bilal Ahmed|Umar Farooq|Zaid Malik' && f.canEdit === true && f.taken === null && f.students.every((s) => s.status === ''), f.students);
const ids = {}; f.students.forEach((s) => { ids[s.name] = s.id; });
ok('every student needs a mark', /Choose a mark for Zaid Malik/.test(await t1.why('attSave', H11, { day: today, records: [{ id: ids['Ali Khan'], status: 'Present' }, { id: ids['Bilal Ahmed'], status: 'Present' }, { id: ids['Umar Farooq'], status: 'Present' }] })));
ok('a mark must be one of the four', /Choose a mark for Ali Khan/.test(await t1.why('attSave', H11, { day: today, records: [{ id: ids['Ali Khan'], status: 'Maybe' }] })));
const recs = [{ id: ids['Ali Khan'], status: 'Present' }, { id: ids['Bilal Ahmed'], status: 'Tardy', time: '8:12 AM' }, { id: ids['Umar Farooq'], status: 'Absent', reason: 'Sick' }, { id: ids['Zaid Malik'], status: 'Excused', reason: 'Family' }];
r = await t1.call('attSave', H11, { day: today, records: recs });
ok('a day is saved with its counts and who needs noting', r.overwrite === false && r.total === 4 && r.counts.Present === 1 && r.counts.Tardy === 1 && r.counts.Absent === 1 && r.counts.Excused === 1 && r.flagged.length === 3 && r.flagged[0].detail === 'arrived 8:12 AM' && r.changes.length === 0, r);
pr = await ph.call('getPeriods', today); const row = pr.rows.filter((x) => x.key === H11)[0];
ok('the grid shows it as done, with who took it', row.state === 'done' && row.log.by === 'Teacher One' && row.log.present === 1 && row.log.total === 4);
recs[2] = { id: ids['Umar Farooq'], status: 'Present' };
r = await t1.call('attSave', H11, { day: today, records: recs });
ok('saving the day again replaces it and records what changed', r.overwrite === true && r.changes.length === 1 && r.changes[0].name === 'Umar Farooq' && r.changes[0].from === 'Absent (Sick)' && r.changes[0].to === 'Present');
let lg = await t1.call('attLog', H11); ok('the change is in the class\'s log', lg.length === 1 && lg[0].student === 'Umar Farooq' && lg[0].by === 'Teacher One');
f = await t1.call('attOpen', H11, today); ok('the form opens again with what was saved', f.taken.by === 'Teacher One' && f.students.filter((s) => s.name === 'Bilal Ahmed')[0].status === 'Tardy' && f.students.filter((s) => s.name === 'Bilal Ahmed')[0].time === '8:12 AM');
ok('a day that has not come cannot be taken', /has not come yet/.test(await t1.why('attSave', H11, { day: addD(today, 2), records: recs })));
ok('a teacher cannot take a period he is not on', /not on your list/.test(await t1.why('attSave', H12, { day: today, records: recs })) && /not on your list/.test(await t1.why('attOpen', H12, today)));
ok('a principal of another campus cannot reach it', /not on your list/.test(await pb.why('attOpen', H11, today)));
ok('a class that is switched off cannot be taken', /switched off/.test(await ph.why('attSave', cell('Houston', '3rd Year', '1st Period'), { day: today, records: recs })));
ok('a student of another class is refused', /no longer in this class/.test(await t1.why('attSave', H11, { day: today, records: recs.concat([{ id: 99999, status: 'Present' }]) })));
let mo = await t1.call('attMonth', H11, today.slice(0, 7));
ok('the month shows students down and the days taken across', mo.days.length === 1 && mo.students.length === 4 && mo.marks[ids['Bilal Ahmed']][today][0] === 'T' && mo.marks[ids['Bilal Ahmed']][today][1] === '8:12 AM' && mo.months[0] === today.slice(0, 7));
pr = await ali.call('getPeriods', today);
ok('a student sees the periods of his own year, and no form', pr.ownOnly === true && pr.rows.length === 6 && pr.rows.every((x) => x.year === '1st Year') && /for staff/.test(await ali.why('attOpen', H11, today)) && /only view/.test(await ali.why('attSave', H11, { day: today, records: recs })));
let mine = await ali.call('attMine', today.slice(0, 7));
ok('and his own marks, nobody else\'s', mine.name === 'Ali Khan' && mine.classes.length === 1 && mine.classes[0].days[0].status === 'Present' && mine.tally.Present === 1);
mo = await ali.call('attMonth', H11, today.slice(0, 7)); ok('a class month shows him only himself', mo.students.length === 1 && mo.students[0].name === 'Ali Khan' && Object.keys(mo.marks).length === 1 && mo.days[0].by === '');
await dev.call('addHoliday', { start: today, end: today, campus: 'Houston', note: 'Eid', kind: 'holiday' });
pr = await ph.call('getPeriods', today); ok('a holiday shows as a day off for periods not taken', pr.rows.filter((x) => x.key === H12)[0].state === 'off' && pr.rows.filter((x) => x.key === H12)[0].off === 'Eid' && pr.rows.filter((x) => x.key === H11)[0].state === 'done');
await dev.call('deleteHoliday', (await dev.call('getHolidayList')).rows[0].row, today);

// ---------- the gradebook: set-up and the teaching grid's subjects
let gb = await dev.call('getGradebook');
ok('the gradebook starts with two semesters and five grade types', gb.view === 'staff' && gb.terms.length === 2 && gb.term === 'Semester 1' && gb.types.length === 5 && gb.types[4].name === 'Exams' && gb.pass === 50 && gb.classes.length === 0 && gb.canSetup === true && gb.year === '2026-27');
let su = await dev.call('gbGetSetup'); su.terms[0].start = addD(today, -30); su.terms[0].end = addD(today, 60); su.terms[1].start = addD(today, 61); su.terms[1].end = addD(today, 150);
r = await dev.call('gbSaveSetup', { terms: su.terms, types: su.types, over: { Nahw: { Participation: 0, Homework: 20, Quizzes: 20, Projects: 10, Exams: 50 } }, pass: 60, missingZero: true, emptySpread: true, scale: 'Mumtaz=80; Jayyid=60' });
ok('the set-up is saved', r.pass === 60 && r.over.Nahw.Exams === 50 && r.terms[0].start === addD(today, -30) && r.scale === 'Mumtaz=80; Jayyid=60');
ok('percentages must add up to 100', /add up to 90/.test(await dev.why('gbSaveSetup', { terms: su.terms, types: su.types.map((t, i) => Object.assign({}, t, { weight: i ? t.weight : 0 })), pass: 60 })));
ok('a subject\'s own percentages too', /for Sarf add up to/.test(await dev.why('gbSaveSetup', { terms: su.terms, types: su.types, over: { Sarf: { Participation: 10, Homework: 20, Quizzes: 20, Projects: 10, Exams: 50 } }, pass: 60 })));
ok('the set-up is not a teacher\'s to change', /does not allow changing the gradebook set-up/.test(await t1.why('gbSaveSetup', { terms: su.terms, types: su.types, pass: 60 })) && /does not allow/.test(await t1.why('gbAddLine', H11, 'Semester 1', 'Nahw')));
let ln = await dev.call('gbAddLine', H11, 'Semester 1', 'Nahw'); const C1 = ln.id;
ok('a subject is placed in a square', ln.subject === 'Nahw' && ln.status === 'open' && /already in that square/.test(await dev.why('gbAddLine', H11, 'Semester 1', 'Nahw')) && /not on the subject list/.test(await dev.why('gbAddLine', H11, 'Semester 1', 'Alchemy')));
const C2 = (await dev.call('gbAddLine', H12, 'Semester 1', 'Sarf')).id, C3 = (await dev.call('gbAddLine', H21, 'Semester 1', 'Fiqh')).id;
let gg = await dev.call('gbGrid', 'Semester 1');
ok('the grid shows each square\'s subjects and what that year studies', gg.lines[H11][0].subject === 'Nahw' && gg.choices[H11].join() === 'Nahw,Sarf' && gg.all.length === 21 && gg.campuses.length === 3);
r = await dev.call('gbNamePeriod', H11, 'Nahw Mir'); ok('a period is given a name', r.name === 'Nahw Mir' && (await dev.call('gbGrid', 'Semester 1')).names[H11] === 'Nahw Mir' && /already called/.test(await dev.why('gbNamePeriod', H12, 'nahw mir')));
ok('the attendance grid uses the period name', (await ph.call('getPeriods', today)).rows.filter((x) => x.key === H11)[0].name === 'Nahw Mir' && (await ph.call('getPeriods', today)).rows.filter((x) => x.key === H12)[0].name === 'Sarf');
r = await dev.call('gbCopyTerm', 'Semester 1', 'Semester 2', ''); ok('one semester\'s subjects are carried to the next', r.copied === 3 && (await dev.call('gbCopyTerm', 'Semester 1', 'Semester 2', '')).copied === 0);
r = await dev.call('gbCopyCampus', 'Houston', 'Baltimore', 'Semester 1'); ok('one campus\'s subjects are carried to another, with the period name', r.copied === 3 && r.names === 1 && (await dev.call('gbGrid', 'Semester 1')).lines[B11][0].subject === 'Nahw');

// ---------- entering marks
gb = await t1.call('getGradebook');
ok('a teacher sees the classes on his squares', gb.classes.length === 2 && gb.classes.every((x) => x.key === H11) && gb.classes.filter((x) => x.id === C1)[0].canEdit === true && gb.classes[0].name === 'Nahw Mir' && gb.wide === false, gb.classes.map((x) => x.id));
let cl = await t1.call('gbOpenClass', C1);
ok('a class opens with its students, no columns yet, its own percentages and its attendance', cl.students.length === 4 && cl.items.length === 0 && cl.canEdit === true && cl.weights.Exams === 50 && cl.attendance && cl.attendance.pct === 75 && cl.cls.grade === '1st Grade', cl.attendance);
const K = {}; cl.students.forEach((s) => { K[s.name] = s.email; });
r = await t1.call('gbSaveMarks', C1, [{ item: 'new:Quizzes', email: K['Ali Khan'], v: 8 }, { item: 'new:Quizzes', email: K['Bilal Ahmed'], v: 'm' }, { item: 'new:Quizzes', email: K['Umar Farooq'], v: 'E', note: 'ill' }]);
const Q = r.made['new:Quizzes'];
ok('typing in a ready column makes it real, once', r.saved === 4 && !!Q && (await t1.call('gbSaveMarks', C1, [{ item: 'new:Quizzes', email: K['Zaid Malik'], v: 5 }])).made['new:Quizzes'] === Q);
cl = await t1.call('gbOpenClass', C1);
ok('the marks are there as typed', cl.items.length === 1 && cl.items[0].title === 'Quizzes' && cl.items[0].max === 10 && cl.marks[Q][K['Ali Khan']] === 8 && cl.marks[Q][K['Bilal Ahmed']] === 'M' && cl.notes[Q][K['Umar Farooq']] === 'ill');
ok('a mark above the maximum is refused, and nothing of that save is kept', /not a mark for Quizzes/.test(await t1.why('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 9 }, { item: Q, email: K['Zaid Malik'], v: 11 }])) && (await t1.call('gbOpenClass', C1)).marks[Q][K['Ali Khan']] === 8);
await t1.call('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 9 }, { item: Q, email: K['Zaid Malik'], v: '' }]);
cl = await t1.call('gbOpenClass', C1); lg = await t1.call('gbLog', C1);
ok('a changed mark is logged, a cleared one too; a first mark is not', cl.marks[Q][K['Ali Khan']] === 9 && cl.marks[Q][K['Zaid Malik']] === undefined && lg.length === 2 && lg.some((x) => x.student === 'Ali Khan' && x.old === '8' && x.now === '9') && lg.some((x) => x.student === 'Zaid Malik' && x.old === '5' && x.now === ''), lg);
r = await t1.call('gbSaveItem', C1, { title: 'Chapter Test', type: 'Exams', max: 50, date: today, published: false, repeat: 1 });
ok('columns are added, with weekly copies', r.made === 2 && (await t1.call('gbOpenClass', C1)).items.filter((i) => /^Chapter Test [12]$/.test(i.title)).length === 2);
const X = r.id;
await t1.call('gbSaveMarks', C1, [{ item: X, email: K['Ali Khan'], v: 40 }]);
ok('a maximum cannot drop below a mark already given', /above 30/.test(await t1.why('gbSaveItem', C1, { id: X, title: 'Chapter Test 1', type: 'Exams', max: 30, date: today, published: false })));
ok('a student of another year cannot be marked in this class', /not in this class/.test(await t1.why('gbSaveMarks', C1, [{ item: Q, email: 's' + (await dev.call('dbQuery', "SELECT id FROM students WHERE name = 'Older One'")).rows[0].id, v: 5 }])));
ok('the other teacher cannot enter marks here, nor open it', /not on your list/.test(await t2.why('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 1 }])) && /not on your list/.test(await t2.why('gbOpenClass', C1)));
ok('a principal looks but does not enter marks', (await ph.call('gbOpenClass', C1)).canEdit === false && /look at this class but not change/.test(await ph.why('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 1 }])));
r = await t1.call('gbCopyItems', C1, (await t1.call('getGradebook')).classes.filter((x) => x.term === 'Semester 2')[0].id);
ok('a class\'s columns (not its marks) are copied to another', r.made === 3);
let wk = await t1.call('gbWork'); ok('Marks To Enter lists every column with how many are marked', wk.rows.length === 6 && wk.rows.filter((x) => x.item === Q)[0].marked === 3 && wk.rows.filter((x) => x.item === Q)[0].total === 4 && wk.rows.filter((x) => x.item === Q)[0].canEdit === true, wk.rows.length);

// ---------- what the student sees
let pg = (await ali.call('getGradebook')).page;
ok('a student sees his subjects, published columns only', (await ali.call('getGradebook')).view === 'student' && pg.subjects.length === 2 && pg.subjects.filter((s) => s.subject === 'Nahw')[0].items.length === 1 && pg.subjects.filter((s) => s.subject === 'Nahw')[0].pct === 90 && pg.overall === 90 && pg.name === 'Ali Khan', pg.subjects.map((s) => [s.subject, s.pct, s.items.length]));
await t1.call('gbSaveItem', C1, { id: X, title: 'Chapter Test 1', type: 'Exams', max: 50, date: today, published: true });
pg = (await ali.call('getGradebook')).page; const nahw = pg.subjects.filter((s) => s.subject === 'Nahw')[0];
ok('a column shows the moment it is published, and the result follows the percentages', nahw.items.length === 2 && nahw.pct === Math.round((20 * 0.9 + 50 * 0.8) / 70 * 1000) / 10 && pg.trend.length === 1, [nahw.pct, pg.trend]);
ok('a student cannot open a class or anyone else\'s page', /not on your list/.test(await ali.why('gbOpenClass', C1)) && (await ali.call('gbStudentPage', K['Bilal Ahmed'])).name === 'Ali Khan' && /for staff/.test(await ali.why('gbCampus')));
pg = await t1.call('gbStudentPage', K['Bilal Ahmed']); ok('a teacher sees a student\'s subjects only where he teaches them', pg.partial === true && pg.subjects.length === 1 && pg.subjects[0].missing.length === 1);
pg = await ph.call('gbStudentPage', K['Bilal Ahmed']); ok('a principal sees the whole page', pg.subjects.length === 2 && !pg.partial);
ok('a teacher cannot open a student outside his classes', /not in one of your classes/.test(await t1.why('gbStudentPage', 's' + (await dev.call('dbQuery', "SELECT id FROM students WHERE name = 'Older One'")).rows[0].id)));
let cp = await ph.call('gbCampus'); const st = cp.rows.filter((x) => x.id === C1)[0].stat;
ok('the campus overview has each class\'s figures', cp.rows.length === 3 && st.students === 4 && st.withResult === 2 && st.items === 3 && st.published === 2 && st.below === 1, st);

// ---------- assignments are gradebook columns
isl = await t1.call('getIslamic');
ok('a teacher may post for his own classes only', isl.teacher === true && isl.canPost === true && isl.classes.length === 1 && isl.classes[0].key === H11 && isl.classes[0].subject === 'Nahw' && isl.classes[0].book === 'Nahw Mir', isl.classes);
r = await t1.call('saveAssignment', { title: 'Read Chapter 3', description: 'Pages 10 to 20', deadline: addD(today, 3) + 'T17:00', subject: 'Nahw', category: 'Homework', points: 20, periods: [H11] });
const A1 = r.id; ok('a graded assignment becomes a column in its class', r.gb.columns === 1 && r.gb.graded === true && (await t1.call('gbOpenClass', C1)).items.filter((i) => i.assignment === A1 && i.max === 20 && i.type === 'Homework' && i.published).length === 1, r);
ok('a teacher cannot post for a class that is not his', /classes you teach only/.test(await t1.why('saveAssignment', { title: 'X', deadline: today, subject: 'Sarf', periods: [H12] })) && /Choose the class/.test(await t1.why('saveAssignment', { title: 'X', deadline: today })));
ok('one class at a time', /one class/.test(await ph.why('saveAssignment', { title: 'X', deadline: today, periods: [H11, H12] })));
ok('the subject must be one the class teaches', /does not teach Fiqh/.test(await t1.why('saveAssignment', { title: 'X', deadline: today, subject: 'Fiqh', periods: [H11] })));
let as = await ali.call('getAssignments');
ok('the student sees the assignment, with his mark once there is one', as.length === 1 && as[0].title === 'Read Chapter 3' && as[0].gb === 'student' && as[0].mark === '' && as[0].place === 'Nahw Mir', as);
const AI = (await t1.call('gbOpenClass', C1)).items.filter((i) => i.assignment === A1)[0].id;
await t1.call('gbSaveMarks', C1, [{ item: AI, email: K['Ali Khan'], v: 18, note: 'Good' }]);
as = await ali.call('getAssignments'); ok('his mark and the comment show beside it', as[0].mark === 18 && as[0].of === 20 && as[0].markNote === 'Good');
ok('a teacher of another class does not see it; the principal does', (await t2.call('getAssignments')).length === 0 && (await ph.call('getAssignments')).length === 1 && (await pb.call('getAssignments')).length === 0);
r = await t1.call('saveAssignment', { id: A1, title: 'Read Chapter 3 and 4', description: '', deadline: addD(today, 4), subject: 'Nahw', category: 'Homework', points: 10, periods: [H11] });
let it = (await t1.call('gbOpenClass', C1)).items.filter((i) => i.assignment === A1)[0];
ok('an edited assignment carries its column along, never below a mark already given', it.title === 'Read Chapter 3 and 4' && it.max === 18 && it.date === addD(today, 4));
ok('its column cannot be removed on its own', /is an assignment/.test(await t1.why('gbDeleteItem', C1, it.id)));
ok('another teacher cannot change or delete it', /do not teach/.test(await t2.why('saveAssignment', { id: A1, title: 'Hacked', deadline: today, keep: true })) && /do not teach/.test(await t2.why('deleteAssignment', A1)));
r = await t1.call('deleteAssignment', A1);
ok('deleting the assignment removes its column and says how many marks went', r.columns === 1 && r.marks === 1 && (await t1.call('gbOpenClass', C1)).items.filter((i) => i.assignment === A1).length === 0 && (await t1.call('gbLog', C1)).some((x) => /deleted with its assignment/.test(x.note)));
r = await ph.call('saveAssignment', { title: 'Campus Notice', description: 'For everyone', deadline: addD(today, 1), campus: 'Houston', grade: '', subject: '' });
ok('a principal posts for his whole campus, ungraded', !!r.id && r.gb === null && (await ali.call('getAssignments')).length === 1 && /only covers Houston/.test(await ph.why('saveAssignment', { title: 'X', deadline: today, campus: 'Baltimore' })));
ok('a student cannot post', /only view Islamic Studies/.test(await ali.why('saveAssignment', { title: 'X', deadline: today })));

// ---------- closing, locking, removing
r = await dev.call('gbChangeLine', C2, 'rename', 'Balagah'); ok('a wrongly chosen subject is corrected from the list', r.subject === 'Balagah' && /not on the subject list/.test(await dev.why('gbChangeLine', C2, 'rename', 'Alchemy')));
ok('a class with columns cannot be removed, only closed', /Close it instead/.test(await dev.why('gbChangeLine', C1, 'remove')) && (await dev.call('gbChangeLine', C2, 'remove')).removed === true);
await dev.call('gbChangeLine', C1, 'close'); ok('a closed class keeps its marks and takes no more', /is closed/.test(await t1.why('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 1 }])) && (await t1.call('gbOpenClass', C1)).closed === true);
await dev.call('gbChangeLine', C1, 'reopen');
su = await dev.call('gbGetSetup'); su.terms[0].locked = true; await dev.call('gbSaveSetup', { terms: su.terms, types: su.types, over: su.over, pass: su.pass, scale: su.scale });
ok('a locked semester takes no more marks from a teacher', /is locked/.test(await t1.why('gbSaveMarks', C1, [{ item: Q, email: K['Ali Khan'], v: 1 }])) && (await t1.call('gbOpenClass', C1)).locked === true);
await t1.call('gbDeleteItem', C1, Q).catch(() => {});
su.terms[0].locked = false; await dev.call('gbSaveSetup', { terms: su.terms, types: su.types, over: su.over, pass: su.pass, scale: su.scale });
await t1.call('gbDeleteItem', C1, Q);
lg = await t1.call('gbLog', C1); ok('a removed column is logged with every mark that went with it', (await t1.call('gbOpenClass', C1)).items.every((i) => i.id !== Q) && lg.filter((x) => x.item === 'Quizzes' && /removed with the column/.test(x.note)).length === 3 && lg.some((x) => x.note === 'item deleted' && x.item === 'Quizzes'), lg.slice(0, 5));
done('islamic');
