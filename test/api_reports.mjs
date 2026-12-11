// Reports and tiers. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed\nUmar Farooq' });
await dev.call('addStudent', { campus: 'Houston', program: 'Hifz', name: 'Hafiz One' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' }), tu = await person(dev, 'Tutor H', 'tu', ROLE.TU('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');
const grid = await dev.call('getTeachingGrid'), cellOf = (y, p) => Object.keys(grid.cells).map((k) => grid.cells[k]).filter((x) => x.campus === 'Houston' && x.year === y && x.period === p)[0].key;
const H11 = cellOf('1st Year', '1st Period'), H12 = cellOf('1st Year', '2nd Period');
await dev.call('setClassOn', [H11, H12], true); await dev.call('assignTeacher', H11, 'th@example.test', true);
const N1 = (await dev.call('gbAddLine', H11, 'Semester 1', 'Nahw')).id, S1 = (await dev.call('gbAddLine', H12, 'Semester 1', 'Sarf')).id;

let o = await ph.call('rpOptions');
ok('a principal may generate for his campus: its years, students and classes', o.campuses.length === 1 && o.campuses[0].campus === 'Houston' && o.campuses[0].students.length === 3 && o.campuses[0].years.map((y) => y.label + ':' + y.n).join() === '1st Year:3' && o.hifzOk === false && (await dev.call('rpOptions')).campuses.filter((k) => k.campus === 'Houston')[0].students.length === 4 && o.campuses[0].classes.length === 2 && o.campuses[0].classes[0].subject === 'Nahw' &&
  o.presets.length === 4 && o.canAdjust && o.canExam && o.source === 'Final examinations' && o.live === true, o.campuses[0]);
ok('the semester in progress is one of the choices, by its name, and scores that semester alone', o.presets[2].label === 'Semester 1' && o.presets[2].sem === 'Semester 1' && o.presets[3].k === 'year' && o.canSource === false && (await dev.call('rpOptions')).canSource === true);
ok('only the Supervisor and above choose between the examinations and the Gradebook', /Only the Supervisor and above/.test(await ph.why('rpSourceSave', 'Gradebook')) && (await dev.call('rpSourceSave', 'Gradebook')).source === 'Gradebook' && (await dev.call('rpOptions')).source === 'Gradebook' && (await dev.call('rpSourceSave', 'Final examinations')).source === 'Final examinations' && (await dev.call('rpOptions')).source === 'Final examinations');
await dev.call('dbExec', "DELETE FROM settings WHERE key = 'Tier Islamic Source'", 'CHANGE');
const id = {}; o.campuses[0].students.forEach((s) => { id[s.name] = s.id; });
o = await th.call('rpOptions');
ok('a teacher gets his own classes and their students, no Hifz', o.teacher === true && o.campuses[0].classes.length === 1 && o.campuses[0].students.length === 3 && !o.canAdjust);
ok('reports are for Teachers and above', /do not have access to Progress Reports/.test(await tu.why('rpOptions')) && /do not have access to Progress Reports/.test(await ali.why('rpOptions')));

// attendance for a week, with one student absent twice
const today = (await ph.call('prgHome', 'ac')).today.Houston, wd = new Date(today + 'T12:00:00Z').getUTCDay(), mon = addD(today, -((wd + 6) % 7) - 7);
const sid = (n) => Number(id[n]);
for (let i = 0; i < 5; i++) {
  const day = addD(mon, i);
  await ph.call('attSave', H11, { day: day, records: [{ id: sid('Ali Khan'), status: 'Present' }, { id: sid('Bilal Ahmed'), status: i < 2 ? 'Absent' : 'Present' }, { id: sid('Umar Farooq'), status: i === 0 ? 'Tardy' : 'Present', time: '8:10' }] });
  if (i < 4) await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: day, records: [{ id: sid('Ali Khan'), status: 'Present' }, { id: sid('Bilal Ahmed'), status: 'Present' }, { id: sid('Umar Farooq'), status: i === 0 ? 'Absent' : 'Present' }] });
}
let roll = (await dev.call('dbQuery', "SELECT kind, ref, student_id, month, p, t, a, e FROM att_roll ORDER BY kind, student_id")).rows;
const rl = (kind, n) => roll.filter((r) => r.kind === kind && r.student_id === sid(n));
ok('attendance is counted per student per month as it is saved', rl('isl', 'Bilal Ahmed').reduce((a, r) => a + r.a, 0) === 2 && rl('isl', 'Bilal Ahmed').reduce((a, r) => a + r.p, 0) === 3 && rl('isl', 'Umar Farooq').reduce((a, r) => a + r.t, 0) === 1 && rl('pd', 'Umar Farooq').reduce((a, r) => a + r.a, 0) === 1 && rl('pd', 'Umar Farooq')[0].ref === 'muzakara', roll);
// saving a day again does not count it twice
await ph.call('attSave', H11, { day: mon, records: [{ id: sid('Ali Khan'), status: 'Present' }, { id: sid('Bilal Ahmed'), status: 'Absent' }, { id: sid('Umar Farooq'), status: 'Present' }] });
roll = (await dev.call('dbQuery', "SELECT kind, ref, student_id, month, p, t, a, e FROM att_roll")).rows;
ok('saving a day again replaces its count', rl('isl', 'Umar Farooq').reduce((a, r) => a + r.t, 0) === 0 && rl('isl', 'Umar Farooq').reduce((a, r) => a + r.p, 0) === 5);

// tiers before any exam score
let tl = await ph.call('rpTiers', 'Houston');
const tr = (n) => tl.rows.filter((r) => r.name === n)[0];
ok('with no exam scores the tier is pending, and Personal Development starts from full points', tl.rows.length === 3 && tr('Ali Khan').kind === 'pending' && tr('Ali Khan').pd === 180 && tr('Umar Farooq').pd === 172.5 && tr('Ali Khan').ic === null && tl.live === true, tl.rows.map((r) => [r.name, r.pd, r.kind]));
// exam scores
let ex = await ph.call('rpExamGet', 'Houston', '1st Grade', '1');
ok('the exam sheet has a column for each class of the year this semester', ex.cols.map((x) => x.name).join() === 'Nahw,Sarf' && ex.students.length === 3 && ex.cols[0].outOf === 100 && ex.canEdit);
ok('a score must fit its column', /between 0 and 50/.test(await ph.why('rpExamSave', { campus: 'Houston', grade: '1st Grade', sem: '1', cols: [{ id: N1, outOf: 50 }, { id: S1, outOf: 100 }], scores: { [id['Ali Khan']]: { [N1]: 60 } } })) &&
  /more than 0/.test(await ph.why('rpExamSave', { campus: 'Houston', grade: '1st Grade', sem: '1', cols: [{ id: N1, outOf: 0 }], scores: {} })));
let r = await ph.call('rpExamSave', { campus: 'Houston', grade: '1st Grade', sem: '1', cols: [{ id: N1, outOf: 100 }, { id: S1, outOf: 50 }], scores: { [id['Ali Khan']]: { [N1]: 95, [S1]: 48 }, [id['Bilal Ahmed']]: { [N1]: 90, [S1]: 45 }, [id['Umar Farooq']]: { [N1]: 35, [S1]: 40 } } });
ok('exam scores are saved', r.saved === 6 && r.locked === 0 && (await ph.call('rpExamGet', 'Houston', '1st Grade', '1')).students.filter((s) => s.name === 'Ali Khan')[0].scores[S1] === 48 && (await ph.call('rpExamGet', 'Houston', '1st Grade', '1')).cols[1].outOf === 50);
tl = await ph.call('rpTiers', 'Houston');
// Ali: ic = (95+48)/150*600 = 572; ac none; pd 180; bc none -> 752 -> Silver
ok('points follow the exam scores: Islamic is the share of all marks, scaled to 600', Math.round(tr('Ali Khan').ic) === 572 && Math.round(tr('Ali Khan').tcs) === 752 && tr('Ali Khan').tier === 2 && tr('Ali Khan').kind === 'score', tr('Ali Khan'));
ok('attendance below 90% in a class holds a student at Bronze', tr('Bilal Ahmed').tier === 1 && tr('Bilal Ahmed').kind === 'rule' && /Attendance in .*1st Period.* is 60%/.test(tr('Bilal Ahmed').why) && tr('Bilal Ahmed').need === true, tr('Bilal Ahmed'));
ok('a subject below 40% means no tier, and the subject is named', tr('Umar Farooq').tier === 0 && tr('Umar Farooq').kind === 'none' && /Nahw final examination is 35%/.test(tr('Umar Farooq').why), tr('Umar Farooq'));
// evaluations and conduct add their points
await tu.call('evSave', { student: sid('Ali Khan'), month: today.slice(0, 7), form: 'standard', ratings: [5, 5, 5, 5, 5, 5], checkpoints: 6, tutor: 'Tutor H' });
await ph.call('cdSave', 'Houston', { day: today, scores: [{ id: sid('Ali Khan'), values: [10, 10, 10, 10, 10, 10] }, { id: sid('Bilal Ahmed'), values: [8, 8, 8, 8, 8, 8] }, { id: sid('Umar Farooq'), values: [5, 5, 5, 5, 5, 5] }] });
tl = await ph.call('rpTiers', 'Houston');
ok('evaluations and conduct add their points: a full house is Diamond', tr('Ali Khan').ac === 360 && tr('Ali Khan').bc === 60 && Math.round(tr('Ali Khan').tcs) === 1172 && tr('Ali Khan').tier === 4 && tr('Bilal Ahmed').bc === 48);
// adjustments
ok('an adjustment needs a note, a sound tier and figures in range', /short note/.test(await ph.why('rpAdjustSave', { id: id['Bilal Ahmed'], tier: 3 })) && /tier from the list/.test(await ph.why('rpAdjustSave', { id: id['Bilal Ahmed'], tier: 7, note: 'x' })) && /between 0 and 60/.test(await ph.why('rpAdjustSave', { id: id['Bilal Ahmed'], bc: 99, note: 'x' })) &&
  /Principals and above/.test(await th.why('rpAdjustSave', { id: id['Bilal Ahmed'], tier: 3, note: 'x' })) && /only covers Baltimore/.test(await pb.why('rpAdjustSave', { id: id['Bilal Ahmed'], tier: 3, note: 'x' })));
r = await ph.call('rpAdjustSave', { id: id['Bilal Ahmed'], tier: 3, note: 'Absences were a hospital stay.' });
ok('a Principal may set a tier, and the line shows both what stands and what was worked out', r.row.tier === 3 && r.row.kind === 'adjusted' && r.row.calc.tier === 1 && r.row.adj.note === 'Absences were a hospital stay.' && r.row.adj.by === 'Principal H' && r.row.need === false);
ex = await ph.call('rpExamGet', 'Houston', '1st Grade', '1');
ok('while an adjustment stands that student\'s exam scores are locked', ex.students.filter((s) => s.name === 'Bilal Ahmed')[0].locked === true && (await ph.call('rpExamSave', { campus: 'Houston', grade: '1st Grade', sem: '1', cols: [{ id: N1, outOf: 100 }, { id: S1, outOf: 50 }], scores: { [id['Bilal Ahmed']]: { [N1]: 1 }, [id['Ali Khan']]: { [N1]: 95, [S1]: 48 }, [id['Umar Farooq']]: { [N1]: 35, [S1]: 40 } } })).locked === 1 &&
  (await ph.call('rpExamGet', 'Houston', '1st Grade', '1')).students.filter((s) => s.name === 'Bilal Ahmed')[0].scores[N1] === 90);
r = await ph.call('rpAdjustSave', { id: id['Bilal Ahmed'] }); ok('clearing every box removes the adjustment', r.removed === true && r.row.tier === 1 && r.row.adj === null);

// the documents
let doc = await ph.call('rpReport', 'student', { id: id['Ali Khan'], preset: 'year' });
const kinds = (d) => d.blocks.map((b) => b.t).join();
ok('a student report has the hero with the tier, the scale, the four programs, the rules and the detail', doc.blocks[0].t === 'hero' && doc.blocks[0].tier.n === 4 && /scale,gauges,rules,kpis,cols,break,title,table/.test(kinds(doc)) && doc.data.tier.label === 'Tier 4, Diamond' && doc.title === 'Ali Khan, Full Year', kinds(doc));
const tbl = (d, title) => d.blocks.filter((b) => b.t === 'table' && b.title === title)[0];
ok('with his classes, his attendance in the dates and his subjects', tbl(doc, 'Islamic Studies, class by class').rows.length === 2 && tbl(doc, 'Islamic Studies, class by class').rows[0][3] === 5 && tbl(doc, 'Islamic Studies, class by class').rows[0][2] === 'Teacher H' && tbl(doc, 'Islamic subjects').rows.map((x) => x[0]).join() === 'Nahw,Sarf' &&
  tbl(doc, 'Personal Development').rows.length === 6 && tbl(doc, 'Behavior & Conduct').rows[0][1] === 10, tbl(doc, 'Islamic Studies, class by class').rows);
doc = await th.call('rpReport', 'student', { id: id['Ali Khan'], preset: 'year' });
ok('a teacher\'s student report is Islamic Studies only, and only his own period', !doc.blocks[0].tier && !/gauges|scale/.test(kinds(doc)) && tbl(doc, 'Islamic Studies, class by class').rows.length === 1 && doc.data.tier === null && !tbl(doc, 'Personal Development'));
ok('a teacher cannot open a campus report or a class that is not his', /Principals and above/.test(await th.why('rpReport', 'campus', { campus: 'Houston' })) && /not one of yours/.test(await th.why('rpReport', 'class', { key: H12 })) && /only covers Baltimore/.test(await pb.why('rpReport', 'student', { id: id['Ali Khan'] })));
doc = await ph.call('rpReport', 'class', { key: H11, preset: 'year' });
ok('a class report has the attendance marks and every student', doc.blocks[0].kind === 'Class Report' && /Nahw, 1st Year/.test(doc.blocks[0].title) && tbl(doc, 'Every student in this class').rows.length === 3 && doc.blocks.filter((b) => b.t === 'split')[0].items.map((x) => x.n).join() === '13,0,2,0' && Math.round(doc.data.attendance * 100) === 87, doc.blocks.filter((b) => b.t === 'split')[0]);
doc = await dev.call('rpReport', 'campus', { campus: 'Houston', preset: 'year', hifz: true });
ok('a campus report has the tiers, each year, what was filled in and every student', doc.blocks[0].kind === 'Campus Report' && doc.blocks.filter((b) => b.t === 'split')[0].items.map((x) => x.n).join() === '1,0,0,1,1,0' && !!tbl(doc, 'Each year at a glance') && tbl(doc, 'What was filled in, by program').rows.length >= 2 && tbl(doc, '1st Year').rows.length === 3 && tbl(doc, 'Hifz').rows.length === 1 && doc.data.students === 4, doc.blocks.filter((b) => b.t === 'split')[0].items);
const filled = tbl(doc, 'What was filled in, by program').rows.filter((x) => /Class attendance/.test(x[1]))[0];
ok('what was not filled in counts class days after the first entry', filled[3] === 5 && filled[4] >= 5 && !!tbl(doc, 'By person') && tbl(doc, 'By person').rows.some((x) => x[0] === 'Teacher H'), filled);
doc = await ph.call('rpReport', 'year', { campus: 'Houston', grade: '1st Grade', from: addD(mon, 0), to: addD(mon, 1) });
ok('a year report for chosen dates counts only those days', doc.blocks[0].range === 'Custom Dates' && tbl(doc, '1st Year').rows.filter((x) => x[0] === 'Bilal Ahmed')[0][6].v === '0%' && tbl(doc, '1st Year').rows.filter((x) => x[0] === 'Ali Khan')[0][6] === '100%', tbl(doc, '1st Year').rows);
ok('dates the wrong way round are refused', /first date is after/.test(await ph.why('rpReport', 'campus', { campus: 'Houston', from: '2026-12-10', to: '2026-12-01' })));
// an excused day takes its marks out of every count
await dev.call('addHoliday', { start: mon, end: addD(mon, 1), campus: 'Houston', note: 'Hospital visit week', kind: 'excused', programs: ['isl'] });
tl = await ph.call('rpTiers', 'Houston');
ok('an excused day takes its marks out of the counts, for the programs it names', tr('Bilal Ahmed').kind !== 'rule' && tr('Bilal Ahmed').tier >= 2 && tr('Umar Farooq').pd === 172.5, tr('Bilal Ahmed'));
doc = await ph.call('rpReport', 'class', { key: H11, preset: 'year' });
ok('and the report says so', doc.blocks.some((b) => b.t === 'note' && /Excused days in these dates/.test(b.text)) && Math.round(doc.data.attendance * 100) === 100);
// the student's own overview
let me = await ali.call('rpMine');
ok('a student sees his own tier and four programs, worked out live', me.name === 'Ali Khan' && me.tier.n === 4 && me.gauges.length === 4 && me.gauges[0].pts > 570 && me.tcs === 1172 && me.rules.length === 3 && me.live === true, me);
await ph.call('rpAdjustSave', { id: id['Ali Khan'], pd: 170, note: 'A private note for the office.' });
let md = await ali.call('rpMineDoc');
ok('opened in full, his overview has what a Principal sees for him: classes, subjects and the four programs', md.title === 'My Overview' && md.blocks[0].kind === 'My Overview' && md.blocks.some((b) => b.t === 'table' && b.title === 'Islamic Studies, class by class') && md.blocks.some((b) => b.t === 'gauges') && md.data.tier.n === 4);
ok('it says a score was adjusted, but never shows the note written with it', /adjusted by the administration/.test(JSON.stringify(md)) && !/private note/.test(JSON.stringify(md)) && /private note/.test(JSON.stringify(await ph.call('rpReport', 'student', { id: id['Ali Khan'], preset: 'year' }))));
await ph.call('rpAdjustSave', { id: id['Ali Khan'] });
ok('staff get nothing from the student\'s overview', (await ph.call('rpMineDoc')) === null && (await ph.call('rpMine')) === null && (await dev.call('rpMine')) === null);
// the archive
r = await ph.call('rpArchiveSave', 'student', { id: id['Ali Khan'], preset: 'year' });
const A1 = r.id; await th.call('rpArchiveSave', 'student', { id: id['Ali Khan'], preset: 'month' }); await ph.call('rpArchiveSave', 'campus', { campus: 'Houston', preset: 'year' });
let al = await ph.call('rpArchiveList', {});
ok('a saved report is listed with who saved it, newest first', al.rows.length === 3 && al.rows[0].kind === 'campus' && al.rows[2].title === 'Ali Khan, Full Year' && al.rows[2].by === 'Principal H' && al.rows[1].islamic === true && al.rows[2].canDelete === true && al.canSave === true, al.rows);
ok('the list can be narrowed', (await ph.call('rpArchiveList', { kind: 'student' })).rows.length === 2 && (await ph.call('rpArchiveList', { search: 'full year' })).rows.length === 2 && (await ph.call('rpArchiveList', { search: 'nobody' })).rows.length === 0);
ok('a teacher sees only what he saved, and another campus sees none of it', (await th.call('rpArchiveList', {})).rows.length === 1 && (await pb.call('rpArchiveList', {})).rows.length === 0 && /saved by someone else/.test(await th.why('rpArchiveGet', A1)) && /only covers Baltimore/.test(await pb.why('rpArchiveGet', A1)) && /only covers Baltimore/.test(await pb.why('rpArchiveDelete', A1)));
await ph.call('rpAdjustSave', { id: id['Ali Khan'], tier: 1, note: 'Test of the archive.' });
doc = await ph.call('rpArchiveGet', A1);
ok('a saved report stays as it stood, whatever changes afterwards', doc.blocks[0].tier.n === 4 && doc.saved.by === 'Principal H' && (await ph.call('rpReport', 'student', { id: id['Ali Khan'], preset: 'year' })).blocks[0].tier.n === 1);
await ph.call('rpAdjustSave', { id: id['Ali Khan'] });
ok('a saved report can be removed', (await ph.call('rpArchiveDelete', A1)).removed === true && (await ph.call('rpArchiveList', {})).rows.length === 2 && /no longer in the archive/.test(await ph.why('rpArchiveGet', A1)));
// the Gradebook as the source
await dev.call('dbAddRow', 'settings', { key: 'Tier Islamic Source', value: 'Gradebook', updated_at: 'x' });
const gk = {}; (await th.call('gbOpenClass', N1)).students.forEach((x) => { gk[x.name] = x.email; });
await th.call('gbSaveMarks', N1, [{ item: 'new:Exams', email: gk['Ali Khan'], v: 5 }]);
const gm = (await th.call('gbOpenClass', N1)), gi = gm.items.filter((x) => !/^new:/.test(String(x.id)))[0];
tl = await ph.call('rpTiers', 'Houston');
ok('with the Gradebook as the source the Islamic points follow the Gradebook', (await ph.call('rpOptions')).source === 'Gradebook' && tr('Ali Khan').ic !== null && Math.round(tr('Ali Khan').ic) === Math.round(5 / gi.max * 600) && tr('Bilal Ahmed').ic === null, tr('Ali Khan'));
// ---- the report card
{
  const cardStu = (await dev.call('rpOptions')).campuses.filter((k) => k.campus === 'Houston')[0].students.filter((x) => x.name === 'Ali Khan')[0];
  const doc = await ph.call('rpReport', 'card', { id: cardStu.id }), cd = doc.blocks[0];
  ok('a Principal opens a report card: one sheet with the student, his subjects by semester, the programs and the tier', doc.blocks.length === 2 && cd.t === 'card' && cd.name === 'Ali Khan' && cd.sems.join() === 'Semester 1,Semester 2' && cd.subjects.length >= 1 && cd.programs.map((p) => p.max).join() === '360,60,180' && cd.legend.length === 4 && !/ttendance/.test(JSON.stringify(cd.programs)) && cd.canComment === true && /Progress Report Card/.test(doc.title), cd);
  const one = cd.subjects[0];
  ok('each subject carries its possible points and what was entered, and the totals follow', one.max[0] !== null && (cd.ic === null || cd.subjects.some((x) => x.got[0] !== null || x.got[1] !== null)) && cd.totals.max[0] >= one.max[0] && (cd.pct === null || Math.abs(cd.pct - Math.round(cd.ic / 600 * 10000) / 100) < 0.001), { one: one, totals: cd.totals, pct: cd.pct, ic: cd.ic });
  ok('the score and tier on it are the ones the tier list gives him', cd.score === null ? cd.tierKind === 'pending' : Math.abs(cd.score - Math.round(doc.data.tcs * 100) / 100) < 0.001, [cd.score, cd.tier, cd.tierKind]);
  ok('the Principal writes the comments, and they are on the card the next time', (await ph.call('rpCommentSave', cardStu.id, '  Works hard.\nNeeds to revise Sarf.  ')).text === 'Works hard.\nNeeds to revise Sarf.' && (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0].comment === 'Works hard.\nNeeds to revise Sarf.' && (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0].commentBy === 'Principal H');
  ok('an empty comment clears it', (await ph.call('rpCommentSave', cardStu.id, '')).text === '' && (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0].comment === '');
  ok('comments are kept to what fits the card', (await ph.call('rpCommentSave', cardStu.id, 'y'.repeat(500))).text.length === 280 && (await ph.call('rpCommentSave', cardStu.id, '')).text === '');
  const all = await ph.call('rpReport', 'card', { campus: 'Houston', grade: cardStu.grade || '1st Grade' });
  ok('a whole year comes as one card for each student', all.blocks.filter((b) => b.t === 'card').length === all.data.count && all.data.count >= 2 && /Progress Report Cards$/.test(all.title) && all.blocks.some((b) => b.name === 'Ali Khan'), [all.title, all.data]);
  let no = ''; try { await pb.call('rpReport', 'card', { campus: 'Houston', grade: '1st Grade' }); } catch (x) { no = x.message; } ok('a Principal cannot make another campus\'s cards', !!no, no);
  no = ''; try { await th.call('rpReport', 'card', { id: cardStu.id }); } catch (x) { no = x.message; } ok('a teacher cannot make a report card', /Principal and above/.test(no), no);
  ok('a year of cards can be saved to the archive too', !!(await ph.call('rpArchiveSave', 'card', { campus: 'Houston', grade: '1st Grade' })).id);
  {
    ok('while the scores come from the Gradebook they cannot be changed on the card', cd.canScore === false);
    await dev.call('rpSourceSave', 'Exams');
    const ex = (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0], row = ex.subjects.filter((x) => x.ids[0])[0], before = row.got[0];
    ok('with the examinations, the card says which scores can be changed on it', ex.canScore === true && !!row && ex.semKeys.join() === '1,2' && ex.source === 'Final examinations', [ex.canScore, ex.semKeys, ex.source]);
    await ph.call('rpExamOne', { id: cardStu.id, cls: row.ids[0], sem: '1', score: 77 });
    let now = (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0].subjects.filter((x) => x.name === row.name)[0];
    ok('one score is changed from the preview', now.got[0] === 77, now);
    no = ''; try { await ph.call('rpExamOne', { id: cardStu.id, cls: row.ids[0], sem: '1', score: 500 }); } catch (x) { no = x.message; } ok('a score past the possible points is refused', /between 0 and/.test(no), no);
    no = ''; try { await ph.call('rpExamOne', { id: cardStu.id, cls: 'no-such-class', sem: '1', score: 5 }); } catch (x) { no = x.message; } ok('so is a class that is not the year\'s', /not one of the year/.test(no), no);
    no = ''; try { await pb.call('rpExamOne', { id: cardStu.id, cls: row.ids[0], sem: '1', score: 5 }); } catch (x) { no = x.message; } ok('and another campus\'s Principal', !!no, no);
    await ph.call('rpExamOne', { id: cardStu.id, cls: row.ids[0], sem: '1', score: '' });
    now = (await ph.call('rpReport', 'card', { id: cardStu.id })).blocks[0].subjects.filter((x) => x.name === row.name)[0];
    ok('an empty score removes it', now.got[0] === null, now);
    if (before !== null) await ph.call('rpExamOne', { id: cardStu.id, cls: row.ids[0], sem: '1', score: before });
  }
  const kept = await ph.call('rpArchiveSave', 'card', { id: cardStu.id });
  ok('a report card can be saved to the archive like any report', !!kept && (await ph.call('rpArchiveList', {})).length !== 0, kept);
}
done('reports');
