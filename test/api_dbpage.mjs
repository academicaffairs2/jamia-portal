// The Database page, organized: areas and plain names, names beside numbers, fixed lists, and the counts that follow a mark
// changed directly. Then the importer's later kinds, and the queue the portal works through by itself.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, ROLE, BASE } from './lib.mjs';
const dev = await setupSite();
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
const back = (n) => { const x = new Date(today + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
let day = back(1); while ([5, 6, 0].indexOf(new Date(day + 'T12:00:00Z').getUTCDay()) > -1) day = back((new Date(today + 'T12:00:00Z') - new Date(day + 'T12:00:00Z')) / 864e5 + 1);   // the last Monday to Thursday before today

await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed\nUmar Farooq' });
await person(dev, 'Teacher One', 't1', ROLE.T('Houston'), { campus: 'Houston' });
const grid = await dev.call('getTeachingGrid'), H11 = Object.values(grid.cells).filter((c) => c.campus === 'Houston' && c.year === '1st Year' && c.period === '1st Period')[0].key;
await dev.call('setClassOn', [H11], true); await dev.call('assignTeacher', H11, 't1@example.test', true);
const ids = {}; (await q1("SELECT id, name FROM students")).forEach((s) => { ids[s.name] = s.id; });
const recs = ['Ali Khan', 'Bilal Ahmed', 'Umar Farooq'].map((n) => ({ id: ids[n], status: 'Present' }));
await dev.call('attSave', H11, { day: day, records: recs });
await dev.call('prgSave', 'ac', 'Houston', { kind: '', session: '', day: day, records: recs });

// ---- organized
const T = await dev.call('dbTables'), tOf = (n) => T.tables.filter((t) => t.name === n)[0];
ok('every table sits in an area under a plain name', T.areas[0] === 'People' && T.tables.every((t) => t.area && t.title && T.areas.indexOf(t.area) > -1) && tOf('att_marks').area === 'Class Attendance' && tOf('att_marks').title === 'Marks' && tOf('pg_marks').area === 'Programs', T.tables.filter((t) => !t.area || !t.title).map((t) => t.name));
ok('the areas come in order, the tables people change first', T.tables[0].name === 'users' && T.tables.map((t) => t.area).filter((a, i, l) => i === 0 || l[i - 1] !== a).join() === T.areas.filter((a) => T.tables.some((t) => t.area === a)).join());
const colOf = (t, c) => tOf(t).cols.filter((x) => x.name === c)[0];
ok('a column that points at a student, a person or a class period says so', colOf('att_marks', 'student_id').link === 'student' && colOf('att_marks', 'class_id').link === 'period' && colOf('user_roles', 'role_id').link === 'role' && colOf('events', 'owner_id').link === 'user' && colOf('pg_marks', 'day_id').link === 'sitting' && !colOf('creds', 'user_id').link);
ok('a cell with a fixed list carries the list', colOf('att_marks', 'status').choices.map((x) => x[0]).join('') === 'PTAE' && colOf('students', 'status').choices.length === 3 && !colOf('students', 'name').choices);
let R = await dev.call('dbRows', 'att_marks', {});
ok('numbers come with the names they stand for', R.rows.length === 3 && /Ali Khan \(Houston, 1st Grade\)/.test(R.labels.student_id[ids['Ali Khan']]) && /Houston, 1st Year, 1st Period/.test(Object.values(R.labels.class_id)[0]) && R.area === 'Class Attendance' && R.title === 'Marks', R.labels);
R = await dev.call('dbRows', 'att_marks', { find: 'bilal' });
ok('a search by a student\'s name finds his lines', R.rows.length === 1 && R.rows[0].student_id === ids['Bilal Ahmed'], R.rows);
R = await dev.call('dbRows', 'pg_marks', { find: 'umar' }); ok('in every table that points at students', R.rows.length === 1 && /Academic Coursework/.test(Object.values(R.labels.day_id)[0]), R);
R = await dev.call('dbRows', 'user_roles', { find: 'Teacher One' }); ok('and by a person\'s name', R.rows.length === 1 && Object.values(R.labels.role_id)[0] === ROLE.T('Houston'), R);
R = await dev.call('dbRows', 'att_marks', { col: 'student_id', is: String(ids['Umar Farooq']) }); ok('one student\'s lines alone', R.rows.length === 1 && R.total === 1);

// ---- a mark changed directly leaves the counts right
const bil = (await dev.call('dbRows', 'att_marks', { find: 'bilal' })).rows[0];
ok('a mark must be one of the four', /must be one of: P \(Present\), T \(Tardy\), A \(Absent\), E \(Excused\)/.test(await dev.why('dbSaveRow', 'att_marks', bil._id, { status: 'present' })));
const dayRow = async () => (await q1("SELECT present, tardy, absent, excused, total FROM att_days"))[0], roll = async (kind, sid) => (await q1("SELECT p, t, a, e FROM att_roll WHERE kind = '" + kind + "' AND student_id = " + sid))[0];
let ch = await dev.call('dbSaveRow', 'att_marks', bil._id, { status: 'A' }), dr = await dayRow(), ro = await roll('isl', ids['Bilal Ahmed']);
ok('changing a mark counts the day again', dr.present === 2 && dr.absent === 1 && dr.total === 3, dr);
ok('and the month the reports read', ro.p === 0 && ro.a === 1, ro);
await dev.call('dbUndo', ch.undo); dr = await dayRow(); ro = await roll('isl', ids['Bilal Ahmed']);
ok('undoing it puts both back', dr.present === 3 && dr.absent === 0 && ro.p === 1 && ro.a === 0, [dr, ro]);
const pm = (await dev.call('dbRows', 'pg_marks', { find: 'umar' })).rows[0];
await dev.call('dbSaveRow', 'pg_marks', pm._id, { status: 'T' });
const pd = (await q1('SELECT present, tardy, total FROM pg_days'))[0]; ro = await roll('ac', ids['Umar Farooq']);
ok('the same for a programme\'s attendance', pd.present === 2 && pd.tardy === 1 && pd.total === 3 && ro.t === 1 && ro.p === 0, [pd, ro]);
const ad = (await dev.call('dbRows', 'att_days', {})).rows[0];
ok('a day is not removed while its marks are there', /still has 3 marks under it/.test(await dev.why('dbDeleteRow', 'att_days', ad._id)));
await dev.call('dbExec', "UPDATE att_marks SET status = 'E' WHERE student_id = " + ids['Ali Khan'], 'CHANGE'); dr = await dayRow(); ro = await roll('isl', ids['Ali Khan']);
ok('a change made in SQL is counted again too', dr.excused === 1 && dr.present === 2 && ro.e === 1 && ro.p === 0, [dr, ro]);
ok('the monthly count itself is the portal\'s to keep', /can only be read/.test(await dev.why('dbSaveRow', 'att_roll', 1, { p: 9 })) && tOf('att_roll').guard === 'system');
const st = (await dev.call('dbRows', 'students', { find: 'Ali Khan' })).rows[0];
ok('a student\'s status takes one of its three words', /must be one of/.test(await dev.why('dbSaveRow', 'students', st._id, { status: 'graduated' })) && (await dev.call('dbSaveRow', 'students', st._id, { status: 'enrolled' })).ok);

// ---- people who are two things, and the later kinds
const head = ['Email', 'Name', 'Roles', 'Active', 'Tab Override', 'Notes', 'Campus'];
let r = await dev.call('importOld', 'people', [head, ['bilal.ahmed@houston.student', 'Bilal Ahmed', ROLE.TU('Houston') + '|' + ROLE.S('Houston'), 'TRUE', '', 'From the roster', 'Houston'],
  ['staff.one@example.test', 'Ustaad Staff One', ROLE.T('Baltimore') + '|' + ROLE.A('Houston'), 'TRUE'], ['t1@example.test', 'Teacher One', ROLE.T('Houston') + '|' + ROLE.ST('Houston'), 'TRUE'], ['new.tutor@houston.student', 'New Tutor', ROLE.TU('Houston') + '|' + ROLE.S('Houston'), 'TRUE']], {});
ok('rows may come as a sheet does, headings first', r.rows === 4, r);
ok('a student who tutors gains the role on the account his roster made', r.update === 2 && (await q1("SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = 'bilal.ahmed@houston.student' ORDER BY r.name")).map((x) => x.name).join('|') === ROLE.S('Houston') + '|' + ROLE.TU('Houston'), r);
ok('someone already here only gains what he lacks', (await q1("SELECT COUNT(*) AS n FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE u.email = 't1@example.test'"))[0].n === 2 && (await q1("SELECT COUNT(*) AS n FROM users WHERE email = 't1@example.test'"))[0].n === 1);
ok('a student with no account yet is left for his roster', r.add === 1 && r.skipped.length === 1 && /comes with the roster/.test(r.skipped[0].why) && (await q1("SELECT COUNT(*) AS n FROM users WHERE email = 'new.tutor@houston.student'"))[0].n === 0, r.skipped);
const users0 = (await q1('SELECT COUNT(*) AS n FROM users'))[0].n;
r = await dev.call('importOld', 'alumni', [['Student ID', 'Name', 'Graduated', 'Campus', 'Moved On', 'Account', 'Phone', 'City', 'Doing', 'Where', 'Qualifications'],
  ['', 'Staff Khan', '2025', 'Houston', '2026-12-01', 'staff.one@example.test', '555 0100', 'Baltimore', 'Teaching', 'Jamia', '[{"kind":"Degree","title":"BA","from":"WGU","year":"2024"}]'], ['', 'Plain Graduate', '2024', 'Houston', '', '', '', '', '', '', ''], ['', 'Ghost', '2024', 'Houston', '', 'nobody@example.test']], {});
const sk = (await q1("SELECT s.id, s.user_id, u.email FROM students s LEFT JOIN users u ON u.id = s.user_id WHERE s.name = 'Staff Khan'"))[0];
ok('a graduate on staff is joined to the account he has', r.add === 2 && r.joined === 1 && r.accounts === 1 && sk.email === 'staff.one@example.test' && (await q1('SELECT COUNT(*) AS n FROM users'))[0].n === users0 + 1, [r, sk]);
ok('and holds the Alumni role beside his own', (await q1("SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = " + sk.user_id + " ORDER BY r.name")).map((x) => x.name).join('|') === ROLE.A('Houston') + '|' + ROLE.T('Baltimore'));
ok('an account that is not here stops that line', r.skipped.length === 1 && /not an account here/.test(r.skipped[0].why));
const det = (await q1('SELECT phone, city, doing, place, quals FROM alumni_details WHERE student_id = ' + sk.id))[0];
ok('what he told the old portal about himself comes too', det && det.phone === '555 0100' && det.city === 'Baltimore' && det.doing === '["Teaching"]' && det.place === 'Jamia' && JSON.parse(det.quals)[0].title === 'BA', det);
r = await dev.call('importOld', 'alumni', [['Student ID', 'Name', 'Graduated', 'Campus', 'Phone'], ['', 'Plain Graduate', '2024', 'Houston', '555 0199']], {});
ok('details for a graduate already listed bring his line up to date', r.add === 0 && r.update === 1 && (await q1("SELECT d.phone FROM alumni_details d JOIN students s ON s.id = d.student_id WHERE s.name = 'Plain Graduate'"))[0].phone === '555 0199', r);
r = await dev.call('importOld', 'categories', [['Category', 'Color'], ['Deadlines ', '#DC3545'], ['Bad', 'red'], ['Deadlines', '#000000']], {});
ok('planner categories come with their colours', r.add === 1 && r.skipped.length === 2 && (await q1("SELECT color FROM categories WHERE name = 'Deadlines'"))[0].color === '#dc3545', r);
const ev = [['ID', 'Title', 'Category', 'Start', 'End', 'AllDay', 'RRULE', 'Exceptions', 'Notes', 'Owner', 'Audience', 'Created By'],
  ['e1', 'Submit Evaluations', 'Deadlines', '2026-11-30', '', 'TRUE', 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1', '', 'Line one\n\nLine two', 'old@example.test'], ['e2', 'Meeting', 'Meeting', '2026-11-12 14:30', '2026-11-12 15:00', 'FALSE', '', '', '', 'old@example.test'],
  ['e3', 'Someone else', 'Meeting', '2026-11-12', '', 'TRUE', '', '', '', 'other@example.test'], ['an_1_1', 'Announcement: x', 'Announcements', '2026-11-26', '', 'TRUE', '', '', '', 'ALL', 'fromlevel:2', 'old@example.test'],
  ['e4', 'For everyone', 'Reminders', '2026-12-01', '', 'TRUE', '', '', '', 'ALL', 'campus:Houston', 'old@example.test'], ['e5', 'No date', 'Reminders', 'soon', '', 'TRUE', '', '', '', 'old@example.test']];
r = await dev.call('importOld', 'planner', ev, { owner: 'old@example.test', check: true });
ok('a check of a planner changes nothing', r.add === 3 && r.to === 'dev@example.test' && (await q1('SELECT COUNT(*) AS n FROM events'))[0].n === 0, r);
r = await dev.call('importOld', 'planner', ev, { owner: 'old@example.test', settings: { 'Event Style': 'Compact', 'Not A Setting': 'x' } });
const evs = await q1('SELECT id, title, start, end, all_day, rrule, notes, owner_id, audience, by_id FROM events ORDER BY id'), me = (await q1("SELECT id FROM users WHERE email = 'dev@example.test'"))[0].id;
ok('one person\'s planner entries come across as they were', r.add === 3 && evs.length === 3 && evs[0].rrule === 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1' && evs[0].notes === 'Line one\n\nLine two' && evs[0].owner_id === me && evs[1].start === '2026-11-12T14:30' && evs[1].end === '2026-11-12T15:00' && evs[1].all_day === 0, evs);
ok('one he shared stays shared', evs[2].owner_id === 0 && evs[2].by_id === me && evs[2].audience === 'campus:Houston');
ok('other people\'s, an announcement\'s and a dateless one are left out, each with the reason', r.skipped.length === 3 && /belongs to other@example.test/.test(r.skipped[0].why) && /announcement/.test(r.skipped[1].why) && /not a date/.test(r.skipped[2].why), r.skipped);
ok('his planner settings come with them, and nothing else', r.settings === 1 && (await q1('SELECT key, value FROM user_settings WHERE user_id = ' + me)).map((x) => x.key + '=' + x.value).join() === 'Event Style=Compact');
ok('the planner shows them', (await dev.call('getPlanner')).events.filter((e) => e.Title === 'Submit Evaluations' && e.RRULE).length === 1 && (await dev.call('importOld', 'planner', ev, { owner: 'old@example.test' })).add === 0);
r = await dev.call('importOld', 'todos', [['ID', 'Text', 'Done', 'Order', 'Date', 'Category', 'Owner'], ['t1', 'Call the printer', 'FALSE', '1', '2026-12-12', 'Reminders', 'old@example.test'], ['t2', 'Not mine', 'FALSE', '2', '', '', 'x@example.test']], { owner: 'old@example.test' });
ok('and his to-dos', r.add === 1 && r.skipped.length === 1 && (await dev.call('getPlanner')).todos.filter((t) => t.Text === 'Call the printer' && t.Date === '2026-12-12').length === 1, r);

// ---- the queue the portal works through by itself
const tick = async () => { const x = await fetch(BASE + '/cdn-cgi/handler/scheduled?cron=' + encodeURIComponent('*/5 * * * *')); await x.text(); await new Promise((res) => setTimeout(res, 400)); };
await dev.call('dbAddRow', 'import_queue', { kind: 'holidays', rows: JSON.stringify([['Date', 'Campus (or ALL)', 'Note', 'End Date'], ['2026-12-25', '', '', '2027-01-03'], ['2027-01-05'], ['not a day']]), queued_at: '2026-12-11T00:00:00Z' });
await dev.call('dbAddRow', 'import_queue', { kind: 'roster', opt: '{"campus":"Nowhere","program":"Jamia"}', rows: JSON.stringify([['Grade', 'Student Name', 'Active'], ['1st Grade', 'X Y', 'TRUE']]), queued_at: '2026-12-11T00:00:01Z' });
await dev.call('dbAddRow', 'import_queue', { kind: 'roster', opt: '{"campus":"Chicago","program":"Hifz"}', rows: JSON.stringify([['Grade', 'Student Name', 'Active'], ['Hifz', 'Hassnain', 'TRUE'], ['Hifz', 'Uwais', 'TRUE'], ['', '', 'FALSE']]), queued_at: '2026-12-11T00:00:02Z' });
ok('rows left waiting are not touched until the portal\'s own turn', (await q1("SELECT COUNT(*) AS n FROM import_queue WHERE status = 'waiting'"))[0].n === 3 && (await q1('SELECT COUNT(*) AS n FROM days_off'))[0].n === 0);
await tick();
const qd = await q1('SELECT id, status, result, done_at FROM import_queue ORDER BY id'), res = qd.map((x) => { try { return JSON.parse(x.result); } catch (e) { return {}; } });
ok('the portal brings a waiting lot in by itself', qd[0].status === 'done' && res[0].add === 2 && res[0].skipped.length === 1 && (await q1('SELECT COUNT(*) AS n FROM days_off'))[0].n === 2 && !!qd[0].done_at, qd[0]);
ok('a lot that cannot go in is marked, with the reason, and does not stop the next', qd[1].status === 'failed' && /Choose the campus/.test(res[1].error) && qd[2].status === 'done' && res[2].add === 2 && (await q1("SELECT COUNT(*) AS n FROM students WHERE campus = 'Chicago'"))[0].n === 2, qd.slice(1));
ok('it is recorded as the Developer\'s doing', (await q1("SELECT user_email, action FROM audit WHERE action = 'import.holidays'"))[0].user_email === 'dev@example.test');
await tick(); ok('nothing is brought in twice', (await q1('SELECT COUNT(*) AS n FROM days_off'))[0].n === 2 && (await q1("SELECT COUNT(*) AS n FROM import_queue WHERE status = 'waiting'"))[0].n === 0);
done('database page');
