// Campus Status, the automatic notices and the Action Center. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '1st Grade', names: 'Balti One' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' }), tu = await person(dev, 'Tutor H', 'tu', ROLE.TU('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');

// ---------- Campus Status
let d = await dev.call('getDashboard');
const it = (dd, campus, mon) => dd.items.filter((x) => x.campus === campus && x.monitor === mon)[0];
ok('every campus with a roster is watched, each kind a monitor', d.items.filter((x) => x.campus === 'Houston').length === 8 && d.items.filter((x) => x.campus === 'Chicago').length === 1 && !!it(d, 'Houston', 'Academic Coursework Attendance') && !!it(d, 'Houston', 'Madani Muzakara') && !!it(d, 'Houston', 'Behavior & Conduct') && !it(d, 'Houston', 'Class Period Attendance'), d.items.map((x) => x.campus + ':' + x.monitor));
ok('a principal sees his campus alone', (await ph.call('getDashboard')).items.every((x) => x.campus === 'Houston') && /do not have access/.test(await ali.why('getDashboard')));
const today = it(d, 'Houston', 'Academic Coursework Attendance').day, wd = new Date(today + 'T12:00:00Z').getUTCDay(), monThu = wd >= 1 && wd <= 4;
const ac = it(d, 'Houston', 'Academic Coursework Attendance');
ok('what is due today is pending or missing, what is not is off', monThu ? (ac.status === 'PENDING' || ac.status === 'MISSING') && ac.deadline === '10:00 PM' : ac.status === 'OFF', ac);
const f = await ph.call('prgOpen', 'ac', 'Houston', '', '', today);
await ph.call('prgSave', 'ac', 'Houston', { day: today, records: f.students.map((s) => ({ id: s.id, status: 'Present' })) });
d = await ph.call('getDashboard');
ok('once it is taken the monitor is OK', it(d, 'Houston', 'Academic Coursework Attendance').status === 'OK' && /2 of 2 here|not expected/.test(it(d, 'Houston', 'Academic Coursework Attendance').detail), it(d, 'Houston', 'Academic Coursework Attendance'));
// a class period that is switched on becomes a monitor
const grid = await dev.call('getTeachingGrid'), H11 = Object.keys(grid.cells).map((k) => grid.cells[k]).filter((x) => x.campus === 'Houston' && x.year === '1st Year' && x.period === '1st Period')[0].key;
await dev.call('setClassOn', [H11], true); await dev.call('assignTeacher', H11, 'th@example.test', true);
d = await ph.call('getDashboard'); const isl = it(d, 'Houston', 'Class Period Attendance');
ok('class periods that are switched on are watched too', !!isl && (wd >= 1 && wd <= 5 ? /0 of 1 periods taken/.test(isl.detail) : isl.status === 'OFF'), isl);
await ph.call('saveOrder', ['Houston']); ok('the order of the campus cards is each person\'s own', (await ph.call('getDashboard')).order.join() === 'Houston' && (await dev.call('getDashboard')).order.length === 0);
// the deadline: push it to the start of the day and everything due is missing
await dev.call('dbAddRow', 'settings', { key: 'Status Deadline', value: '00:00', updated_at: 'x' }); await dev.call('dbAddRow', 'settings', { key: 'Period Alert Time', value: '00:00', updated_at: 'x' });
d = await ph.call('getDashboard');
const muz = it(d, 'Houston', 'Madani Muzakara');
ok('past the deadline, what is not in is missing', monThu ? muz.status === 'MISSING' && /Past the deadline/.test(muz.detail) : muz.status === 'OFF', muz);
ok('a kind with two parts says how many are in', !monThu || /0 of 2 taken/.test(it(d, 'Houston', 'Dars/Tilawat Attendance').detail), it(d, 'Houston', 'Dars/Tilawat Attendance'));

// ---------- automatic notices
ok('notices are off until the Developer turns them on', (await ph.call('getActionStatus')).rows.length === 0);
let an = await dev.call('getAutoNotify');
ok('the Developer\'s card lists every monitor and campus', an.on === false && an.monitors.length === 25 && an.periodCampuses.length === 3 && /Only the Developer/.test(await ph.why('getAutoNotify')), [an.monitors.length, an.periodCampuses.length]);
an = await dev.call('saveAutoNotify', { on: true, campus: true, islamic: true, off: ['mon:Houston|Weekly Ijtima', 'junk'] });
ok('the switches are saved', an.on === true && an.off.join() === 'mon:Houston|Weekly Ijtima');
let st = await ph.call('getActionStatus');
const missingNow = (await ph.call('getDashboard')).items.filter((x) => x.status === 'MISSING' && x.prog !== 'isl' && x.monitor !== 'Weekly Ijtima').length;
ok('the principal gets one notice for each monitor that is missing', st.rows.filter((x) => x.source === 'Campus Status').length >= missingNow && st.rows.every((x) => x.campus === 'Houston') && (!monThu || st.rows.some((x) => /Madani Muzakara missing, Houston/.test(x.title))), st.rows.map((x) => x.title));
ok('and one for each class period not taken', wd >= 1 && wd <= 5 ? st.rows.filter((x) => x.source === 'Islamic Studies').length === 1 && /1st Year 1st Period attendance missing, Houston/.test(st.rows.filter((x) => x.source === 'Islamic Studies')[0].title) : true);
const tst = await th.call('getActionStatus');
ok('a teacher gets the periods he teaches and nothing from Campus Status', tst.rows.every((x) => x.source === 'Islamic Studies') && (wd >= 1 && wd <= 5 ? tst.rows.length === 1 : true) && (await pb.call('getActionStatus')).rows.every((x) => x.campus === 'Baltimore') && (await tu.call('getActionStatus')).rows.length === 0);
if (st.rows.length) {
  const k = st.rows[0].key; await ph.call('markNotice', k, true);
  ok('a dismissed notice stays away, and can be brought back', !(await ph.call('getActionStatus')).rows.some((x) => x.key === k) && (await ph.call('markNotice', k, false)) === true && (await ph.call('getActionStatus')).rows.some((x) => x.key === k));
} else ok('a dismissed notice stays away, and can be brought back', true);
// missed days: students were added today, so nothing before today is owed; move the first student back and the days appear
await dev.call('dbExec', "UPDATE students SET created_at = '" + addD(today, -12) + "T00:00:00Z'", 'CHANGE EVERY LINE');
st = await ph.call('getActionStatus');
const acN = st.rows.filter((x) => /^Academic Coursework Attendance missing/.test(x.title))[0];
ok('days missed in the last month stay on one notice per monitor, naming the days', !!acN && /Not entered for \d+ days|Missed on/.test(acN.body) && acN.days >= 5, acN);
const first = acN.key;
await dev.call('addHoliday', { start: addD(today, -12), end: addD(today, -1), campus: 'Houston', note: 'Winter break', kind: 'holiday' });
st = await ph.call('getActionStatus');
ok('a holiday takes its days off the notice', !st.rows.some((x) => x.key === first && /Not entered/.test(x.body)), st.rows.map((x) => x.title + ' :: ' + x.body));
let nb = await ph.call('getNavBadges');
ok('the menu circles count what needs the person now', (nb['Action Center'] || 0) >= st.rows.length && (monThu ? nb['Campus Status'] > 0 : true), nb);

// ---------- requests
let acn = await tu.call('getActionCenter');
ok('a tutor may write to the ranks above him at his campus, and to the students below', acn.people.some((p) => p.name === 'Principal H' && p.rel === 'above') && acn.people.some((p) => p.name === 'Ali Khan' && p.rel === 'below') && !acn.people.some((p) => p.name === 'Principal B') && acn.counts.inbox === 0, acn.people.map((p) => p.name + ':' + p.rel));
ok('a request needs a title and one receiver', /Give the request a title/.test(await tu.why('sendRequest', { title: '', to: 'ph@example.test' })) && /Choose who/.test(await tu.why('sendRequest', { title: 'X' })) && /not both/.test(await tu.why('sendRequest', { title: 'X', to: 'ph@example.test', toRole: ROLE.P('Houston') })) &&
  /cannot send a request to that person/.test(await tu.why('sendRequest', { title: 'X', to: 'pb@example.test' })) && /due date/.test(await tu.why('sendRequest', { title: 'X', to: 'ph@example.test', due: '2026-99-99' })));
let r = await tu.call('sendRequest', { id: 'r1765000000001', title: 'Need a projector', body: 'For Thursday.', to: 'ph@example.test', due: addD(today, -1), priority: 'High' });
ok('a request is sent, and sending it twice adds nothing', r.id === 'r1765000000001' && (await tu.call('sendRequest', { id: 'r1765000000001', title: 'Need a projector', to: 'ph@example.test' })).id === r.id && (await dev.call('dbQuery', 'SELECT COUNT(*) AS n FROM requests')).rows[0].n === 1);
acn = await ph.call('getActionCenter'); const card = acn.items.filter((x) => x.kind === 'request')[0];
ok('it lands in the receiver\'s inbox, overdue and from the sender by name', !!card && card.title === 'Need a projector' && card.fromName === 'Tutor H' && card.overdue === true && card.can.join() === 'Acknowledged,Done,Declined' && (await tu.call('getActionCenter')).sent.length === 1 && (await tu.call('getActionCenter')).sent[0].toName === 'Principal H');
ok('the ranks above see it under Team; others do not', (await dev.call('getActionCenter')).team.some((x) => x.id === r.id) && !(await pb.call('getActionCenter')).team.some((x) => x.id === r.id) && !(await th.call('getActionCenter')).items.some((x) => x.id === r.id));
ok('only the receiver answers, only the sender cancels', /Only the person it was sent to/.test(await tu.why('updateRequest', r.id, 'Done')) && /Only the sender/.test(await ph.why('updateRequest', r.id, 'Cancelled')) && /Unknown status/.test(await ph.why('updateRequest', r.id, 'Maybe')));
await ph.call('updateRequest', r.id, 'Done', 'It is in room 2.');
acn = await ph.call('getActionCenter');
ok('an answered request moves to Done with the answer', !acn.items.some((x) => x.id === r.id) && acn.done[0].id === r.id && acn.done[0].response === 'It is in room 2.' && (await tu.call('getActionCenter')).sent[0].status === 'Done');
await ph.call('markNotice', 'req|' + r.id, true); ok('and can be cleared from one\'s own list', (await ph.call('getActionCenter')).done.length === 0);
r = await ph.call('sendRequest', { title: 'Submit lesson plans', toRole: ROLE.T('Houston') });
ok('a request to a whole role reaches everyone holding it', (await th.call('getActionCenter')).items.some((x) => x.id === r.id && x.toRole === ROLE.T('Houston')) && /cannot send a request to everyone/.test(await tu.why('sendRequest', { title: 'X', toRole: ROLE.S('Houston') })));
r = await ali.call('sendRequest', { title: 'Remember my book', to: 'ali.khan@houston.student' }); ok('a reminder to oneself is allowed', (await ali.call('getActionCenter')).items.some((x) => x.id === r.id));
// the planner feeds the reminders
await th.call('saveEvent', { ID: 'e_th_today', Title: 'Parents evening', Category: 'Deadline', Start: (await th.call('getPlanner')).today, AllDay: true });
await th.call('saveTodos', [{ ID: 't1', Text: 'Mark the tests', Done: false, Date: addD(today, -2), Category: '' }]);
acn = await th.call('getActionCenter');
ok('today\'s planner entries and open to-dos are reminders, built fresh', acn.items.some((x) => x.kind === 'event' && x.title === 'Parents evening' && x.priority === 'High') && acn.items.some((x) => x.kind === 'todo' && x.overdue === true));
await th.call('markNotice', 'todo|t1', true); ok('a reminder can be dismissed', !(await th.call('getActionCenter')).items.some((x) => x.kind === 'todo'));
// the quick look
let pk = await ph.call('peekWork', 'th@example.test');
ok('a principal can take a quick look at a teacher\'s week and inbox', pk.name === 'Teacher H' && pk.planner.days.length === 7 && pk.planner.days[0].items.some((x) => x.title === 'Parents evening') && pk.action.items.some((x) => x.title === 'Submit lesson plans') && pk.action.counts.inbox >= 2, pk.action);
ok('but not at someone he does not oversee', /only look at people in the roles you oversee/.test(await ph.why('peekWork', 'pb@example.test')) && /only look at people/.test(await th.why('peekWork', 'ph@example.test')));
pk = await dev.call('peekWork', 'role:' + ROLE.T('Houston'));
ok('a role can be looked at in general', pk.role === ROLE.T('Houston') && pk.action.items.some((x) => x.title === 'Submit lesson plans') && pk.planner.days.length === 7);
ok('after a look the answer is the looker\'s own again', (await ph.call('getActionCenter')).me.name === 'Principal H');
done('action');
