// The old portal's history: Academic Coursework and Personal Development attendance grids, the conduct log, evaluation scores.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, BASE } from './lib.mjs';
const dev = await setupSite();
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
const H = { campus: 'Houston' };
await dev.call('importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['1st Grade', 'Ali Khan', 'TRUE'], ['2nd Grade', 'Bilal Ahmed', 'TRUE'], ['3rd Grade', 'Umar Farooq', 'TRUE'], ['4th Grade', 'Left Early', 'FALSE']], { campus: 'Houston', program: 'Jamia' });
await dev.call('importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['Hifz', 'Bilal Ahmed', 'TRUE']], { campus: 'Houston', program: 'Hifz' });
const id = {}; (await q1("SELECT id, name, program FROM students WHERE campus = 'Houston'")).forEach((s) => { id[s.name + (s.program === 'Hifz' ? ' H' : '')] = s.id; });

// ---- Academic Coursework: a month's grid
const ac = [['Student Name', 'Grade', 'Mon, Nov 2, 2026\nSubmitted 11/2/26 2:52 PM', 'Tue, Nov 3, 2026\nSubmitted 11/3/26 9:05 AM', 'Notes'],
  ['Ali Khan', 'Grade 1', 'Present', 'Absent', 'x'], ['Bilal Ahmed', 'Grade 2', 'Tardy', 'Excused', ''], ['Bilal Ahmed', 'Hifz', 'Present', '', ''], ['Ghost Student', 'Grade 1', 'Present', 'Present', ''],
  ['Umar Farooq', 'Grade 3', 'Here', 'Present', ''], ['Left Early', 'Grade 4', 'Absent', '', '']];
ok('a campus is asked for', /Choose the campus/.test(await dev.why('importOld', 'ac_month', ac, {})));
let r = await dev.call('importOld', 'ac_month', ac, { campus: 'Houston', check: true });
ok('a check counts the sittings and marks and changes nothing', r.check && r.sittings === 2 && r.marks === 7 && r.add === 2 && (await q1('SELECT COUNT(*) AS n FROM pg_days'))[0].n === 0, r);
ok('a name that is not on the roster and a word that is not a mark are left out with the reason', r.skipped.length === 2 && /Ghost Student: not on the Houston roster/.test(r.skipped[0].why) && r.skipped[0].line === 5 && /"Here" is not Present/.test(r.skipped[1].why), r.skipped);
ok('a column that is not a day is said once', r.notes.length === 1 && /"Notes" is not a day/.test(r.notes[0].why), r.notes);
r = await dev.call('importOld', 'ac_month', ac, H);
let days = await q1("SELECT day, kind, session, taken_at, taken_by, present, tardy, absent, excused, total FROM pg_days WHERE prog = 'ac' AND campus = 'Houston' ORDER BY day");
ok('each day becomes a sitting with its counts', days.length === 2 && days[0].day === '2026-11-02' && days[0].present === 2 && days[0].tardy === 1 && days[0].absent === 1 && days[0].total === 4 && days[1].present === 1 && days[1].absent === 1 && days[1].excused === 1 && days[1].total === 3, days);
ok('with the time the sheet says it was handed in', days[0].taken_at === '2026-11-02T14:52:00Z' && days[1].taken_at === '2026-11-03T09:05:00Z' && /old sheets/.test(days[0].taken_by), days);
let marks = await q1("SELECT d.day, m.student_id, m.status FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.prog = 'ac' ORDER BY d.day, m.student_id");
const at = (day, who) => (marks.filter((m) => m.day === day && m.student_id === id[who])[0] || {}).status;
ok('every mark is under the right student, two with one name told apart by the year, a student who left included', marks.length === 7 && at('2026-11-02', 'Ali Khan') === 'P' && at('2026-11-03', 'Ali Khan') === 'A' && at('2026-11-02', 'Bilal Ahmed') === 'T' && at('2026-11-03', 'Bilal Ahmed') === 'E' && at('2026-11-02', 'Bilal Ahmed H') === 'P' && at('2026-11-03', 'Umar Farooq') === 'P' && at('2026-11-02', 'Left Early') === 'A', marks);
let roll = await q1("SELECT student_id, month, p, t, a, e FROM att_roll WHERE kind = 'ac' AND campus = 'Houston' ORDER BY student_id");
ok('the monthly totals follow', roll.length === 5 && roll.filter((x) => x.student_id === id['Ali Khan'])[0].p === 1 && roll.filter((x) => x.student_id === id['Ali Khan'])[0].a === 1 && roll[0].month === '2026-11', roll);
r = await dev.call('importOld', 'ac_month', ac, H);
ok('the same tab a second time adds nothing', r.add === 0 && r.update === 2 && (await q1("SELECT COUNT(*) AS n FROM pg_marks"))[0].n === 7 && (await q1("SELECT COUNT(*) AS n FROM pg_days"))[0].n === 2, r);
const fix = ac.map((x) => x.slice()); fix[1][2] = 'Excused';
await dev.call('importOld', 'ac_month', fix, H);
ok('and a corrected tab puts the sitting right', (await q1("SELECT present, excused, total FROM pg_days WHERE prog = 'ac' AND day = '2026-11-02'"))[0].excused === 1 && (await q1("SELECT e, p FROM att_roll WHERE kind = 'ac' AND student_id = " + id['Ali Khan']))[0].e === 1);
const sac = [['Student Name', 'Grade', '11/9/2026', '2026-11-10'], ['Ali Khan', 'Grade 1', 'P', 'a']];
r = await dev.call('importOld', 'ac_month', sac, H);
ok('days written as 11/9/2026 or 2026-11-10 and marks as single letters are read too', r.sittings === 2 && (await q1("SELECT GROUP_CONCAT(day) AS d FROM pg_days WHERE prog = 'ac' AND day > '2026-11-05' ORDER BY day"))[0].d === '2026-11-09,2026-11-10', r);

const mon = await dev.call('prgMonth', 'ac', 'Houston', '', '2026-11');
ok('the Academic Coursework page shows the month like any month taken here', JSON.stringify(mon).indexOf('2026-11-02') > -1 && JSON.stringify(mon).indexOf('Ali Khan') > -1 && JSON.stringify(mon).indexOf('Ghost') < 0, Object.keys(mon));
// ---- Personal Development
const pd = [['Grade', 'Student Name', '2026-11-03 Zuhr | 15:07:48', '2026-11-03 Maghrib | 07:54:56', '2026-11-04 | 10:00:00'], ['1st Grade', 'Ali Khan', 'Absent', 'Excused', 'Present'], ['3rd Grade', 'Umar Farooq', 'Present', 'Present', ''], ['1st Grade', 'Nobody Here', 'Present', 'Present', 'Present']];
ok('the kind of record is asked for', /Choose which Personal Development record/.test(await dev.why('importOld', 'pd_month', pd, H)));
r = await dev.call('importOld', 'pd_month', pd, { campus: 'Houston', kind: 'Dars-Tilawat Attendance' });
days = await q1("SELECT kind, session, day, taken_at, present, absent, excused, total FROM pg_days WHERE prog = 'pd' AND campus = 'Houston' ORDER BY day, session DESC");
ok('a grid of sittings is filed under its kind, each sitting of the day apart', r.record === 'Dars/Tilawat Attendance' && r.sittings === 2 && days.length === 2 && days[0].kind === 'dars_attendance' && days[0].session === 'Zuhr' && days[0].total === 2 && days[0].taken_at === '2026-11-03T15:07:48Z' && days[1].session === 'Maghrib' && days[1].excused === 1, { r: r, days: days });
ok('a column that does not say which sitting is left out and said, and a missing student is one line, not one for each sitting', r.notes.length === 1 && /which sitting \(Zuhr or Maghrib\)/.test(r.notes[0].why) && r.skipped.length === 1 && /Nobody Here/.test(r.skipped[0].why), r);
r = await dev.call('importOld', 'pd_month', [['Date/Time', 'Grade', 'Name', 'Attendance', 'Timestamp'], ['2026-11-02 Zuhr', '2nd Grade', 'Bilal Ahmed', 'Present', '2026-11-03 17:59:11'], ['2026-11-02 Maghrib', '1st Grade', 'Ali Khan', 'Present', '2026-11-03 18:00:15'], ['2026-11-02 Maghrib', '2nd Grade', 'Bilal Ahmed', 'Absent', '2026-11-03 18:00:15']], { campus: 'Houston', kind: 'Dars-Tilawat Schedule' });
days = await q1("SELECT session, taken_at, present, absent, total FROM pg_days WHERE prog = 'pd' AND kind = 'dars_schedule' ORDER BY session DESC");
ok('a duty list is read line by line into its sittings', r.sittings === 2 && r.marks === 3 && days[0].session === 'Zuhr' && days[0].total === 1 && days[1].session === 'Maghrib' && days[1].present === 1 && days[1].absent === 1 && days[1].taken_at === '2026-11-02T18:00:15Z', { r: r, days: days });
r = await dev.call('importOld', 'pd_month', [['Grade', 'Student Name', '2026-11-05 Weekly Risala | 06:32:19', '2026-11-30 Neik Amaal | 09:00:00'], ['1st Grade', 'Ali Khan', 'Present', 'Absent']], { campus: 'Houston', kind: 'Weekly Risala-Neik Amaal Nov 2026'.replace(/ \w{3} \d{4}$/, '') });
ok('the weekly risala and the neik amaal go to their own sittings', r.sittings === 2 && (await q1("SELECT GROUP_CONCAT(session, '|') AS s FROM (SELECT session FROM pg_days WHERE kind = 'risala' ORDER BY day)"))[0].s === 'Weekly Risala|Neik Amaal', r);
r = await dev.call('importOld', 'pd_month', [['Date/Time', 'Grade', 'Name', 'Attendance'], ['2026-11-28', '1st Grade', 'Ali Khan', 'Present']], { campus: 'Houston', kind: 'qafila' });
ok('a kind with one sitting a day needs no sitting name', r.sittings === 1 && (await q1("SELECT session, total FROM pg_days WHERE kind = 'qafila'"))[0].session === '');
roll = await q1("SELECT ref, p, a, e FROM att_roll WHERE kind = 'pd' AND student_id = " + id['Ali Khan'] + " ORDER BY ref");
ok('and the monthly totals follow for each kind', roll.map((x) => x.ref + ':' + x.p + x.a + x.e).join() === 'dars_attendance:011,dars_schedule:100,qafila:100,risala:110', roll);

// ---- Behavior & Conduct
const cats = ['Respect and Kindness toward Staff and Peers', 'Collaborative Leadership and Proactive Student Support', 'Punctuality & Preparedness', 'Cooperation in Communal Responsibility', 'Personal Hygiene, Appearance & Space Upkeep', 'Adherence to Institutional Rules & Boundaries'];
const log = [['Timestamp', 'Entry Date', 'Student Name', 'Grade'].concat(cats, ['Weekly Raw Total (/60)', 'Submitted By']),
  ['2026-11-06 04:57:50', '2026-11-05', 'Ali Khan', '1st Grade', '8', '5', '10', '8', '9', '9', '49', 'Wasi Haqani'], ['2026-11-07 04:57:50', '2026-11-06', 'Ali Khan', '1st Grade', '9', '9', '9', '9', '9', '9', '54', 'Wasi Haqani'],
  ['2026-11-20 05:00:00', '2026-11-19', 'Ali Khan', '1st Grade', '10', '10', '10', '10', '10', '10', '60', 'Wasi Haqani'], ['2026-11-06 04:57:50', '2026-11-05', 'Umar Farooq', '3rd Grade', '8', '5', '10', '8', '9', '9', '50', 'Wasi Haqani'],
  ['2026-11-06 04:57:50', '2026-11-05', 'Bilal Ahmed', '2nd Grade', '11', '5', '10', '8', '9', '9', '52', 'Wasi Haqani'], ['2026-11-06 04:57:50', 'soon', 'Bilal Ahmed', '2nd Grade', '1', '5', '10', '8', '9', '9', '42', 'Wasi Haqani']];
r = await dev.call('importOld', 'conduct_log', log, H);
let con = await q1("SELECT period, day, s1, s2, s6, total, by_name, at FROM conduct WHERE student_id = " + id['Ali Khan'] + " ORDER BY period");
ok('a student has one conduct line for each half of a month, the later one written kept', r.add === 2 && r.lines === 2 && con.length === 2 && con[0].period === '2026-11a' && con[0].day === '2026-11-06' && con[0].total === 54 && con[0].s1 === 9 && con[1].period === '2026-11b' && con[1].total === 60 && con[0].by_name === 'Wasi Haqani' && con[0].at === '2026-11-07T04:57:50Z', { r: r, con: con });
ok('scores that do not add up to the total beside them, scores out of range and a bad date are left out with the reason', r.skipped.length === 3 && /add up to 49 and the sheet says 50/.test(r.skipped[0].why) && /whole numbers from 0 to 10/.test(r.skipped[1].why) && /not a date/.test(r.skipped[2].why) && r.notes.length === 1 && /later line/.test(r.notes[0].why), r);
r = await dev.call('importOld', 'conduct_log', log, H);
ok('the log a second time adds nothing', r.add === 0 && r.update === 2 && (await q1('SELECT COUNT(*) AS n FROM conduct'))[0].n === 2, r);

// ---- Evaluations
const ev = [['Student Name', 'Grade', 'August', 'September', 'October', 'November', 'January'], ['Ali Khan', '1st Grade', '', '', '26', '33.6', '30'], ['Ghost Student', '1st Grade', '', '', '30', '', ''], ['Umar Farooq', '3rd Grade', '', '', 'n/a', '', '']];
r = await dev.call('importOld', 'eval_scores', ev, { campus: 'Houston', year: '2026-27' });
let evs = await q1("SELECT month, overall, ratings, expected FROM evaluations WHERE student_id = " + id['Ali Khan'] + " ORDER BY month");
ok('each month\'s score is filed under its month of the academic year', r.add === 3 && evs.map((e) => e.month + '=' + e.overall).join() === '2026-10=26,2026-11=33.6,2027-01=30' && evs[0].ratings === '[]' && evs[0].expected === 4, { r: r, evs: evs });
ok('a name not on the roster and a cell that is not a score are left out', r.skipped.length === 2 && /Ghost Student/.test(r.skipped[0].why + r.skipped[1].why) && /"n\/a" is not a score/.test(r.skipped[0].why + r.skipped[1].why), r.skipped);
await dev.call('dbExec', "UPDATE evaluations SET overall = 35, ratings = '[4,4,4]' WHERE month = '2026-10'", 'CHANGE');
r = await dev.call('importOld', 'eval_scores', ev, { campus: 'Houston', year: '2026-27' });
ok('an evaluation already here is never replaced by a bare score', r.add === 0 && r.notes.length === 3 && (await q1("SELECT overall FROM evaluations WHERE month = '2026-10'"))[0].overall === 35, r);

// ---- a student who has moved campus keeps the marks taken at the old one
await dev.call('importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['2nd Grade', 'Moved Boy', 'TRUE']], { campus: 'Baltimore', program: 'Jamia' });
const mb = (await q1("SELECT id FROM students WHERE name = 'Moved Boy'"))[0].id;
const mv = [['Grade', 'Student Name', '2026-11-03 Zuhr | 15:07:48', '2026-11-03 Maghrib | 07:54:56'], ['1st Grade', 'Ali Khan', 'Absent', 'Excused'], ['3rd Grade', 'Umar Farooq', 'Present', 'Present'], ['2nd Grade', 'Moved Boy', 'Present', 'Absent']];
r = await dev.call('importOld', 'pd_month', mv, { campus: 'Houston', kind: 'Dars-Tilawat Attendance' });
ok('someone on another campus\'s roster is left out unless he is named', r.skipped.length === 1 && /Moved Boy: not on the Houston roster/.test(r.skipped[0].why), r.skipped);
r = await dev.call('importOld', 'pd_month', mv, { campus: 'Houston', kind: 'Dars-Tilawat Attendance', elsewhere: 'moved boy, Nobody At All' });
ok('named, his marks at the old campus are filed under him', r.skipped.length === 0 && r.marks === 6 && (await q1("SELECT COUNT(*) AS n FROM pg_marks m JOIN pg_days d ON d.id = m.day_id WHERE d.campus = 'Houston' AND m.student_id = " + mb))[0].n === 2, r);
await dev.call('importOld', 'pd_month', [['Grade', 'Student Name', '2026-11-20 Zuhr | 15:00:00'], ['2nd Grade', 'Moved Boy', 'Present']], { campus: 'Baltimore', kind: 'Dars-Tilawat Attendance' });
roll = await q1("SELECT campus, p, a FROM att_roll WHERE kind = 'pd' AND ref = 'dars_attendance' AND month = '2026-11' AND student_id = " + mb + " ORDER BY campus");
ok('and the same kind in the same month at his new campus sits beside it', roll.map((x) => x.campus + ':' + x.p + x.a).join() === 'Baltimore:10,Houston:11', roll);
const mm = await dev.call('prgMonth', 'pd', 'Houston', 'dars_attendance', '2026-11');
ok('the old campus still shows his marks, apart from its own roster', mm.students.filter((x) => x.id === mb && x.left).length === 1);
const tiers = JSON.stringify(await dev.call('rpTiers', 'Baltimore'));
ok('his new campus counts all three sittings for him', tiers.indexOf('Moved Boy') > -1, tiers.slice(0, 300));
// ---- the queue takes them too
await dev.call('dbExec', "INSERT INTO import_queue (kind, opt, rows, queued_at) VALUES ('ac_month', '{\"campus\":\"Houston\"}', '" + JSON.stringify([['Student Name', 'Grade', 'Wed, Nov 11, 2026'], ['Ali Khan', 'Grade 1', 'Present']]) + "', '2026-12-01T00:00:00Z')", 'CHANGE');
{ const x = await fetch(BASE + '/cdn-cgi/handler/scheduled?cron=' + encodeURIComponent('*/5 * * * *')); await x.text(); await new Promise((res) => setTimeout(res, 500)); }
const q = (await q1("SELECT status, result FROM import_queue ORDER BY id DESC LIMIT 1"))[0];
ok('history left in the queue is brought in by the portal itself', q.status === 'done' && JSON.parse(q.result).sittings === 1 && (await q1("SELECT COUNT(*) AS n FROM pg_days WHERE prog = 'ac' AND day = '2026-11-11'"))[0].n === 1, q);
done('history');
