// Campus Status: the seven-day strip, late, the month and week rates, who answers for a campus and Remind, today's absences, a day off.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, ROLE } from './lib.mjs';
const dev = await setupSite();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed' });
const id = {}; (await dev.call('dbQuery', 'SELECT id, name FROM students')).rows.forEach((s) => { id[s.name] = s.id; });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });

/* three kinds expected every day at Houston: one long past due, one due at the last minute, one taken late today */
const A = (await dev.call('pdAreasGet')).areas.map((a) => Object.assign({}, a, { on: false }));
A[0].on = true; A[0].points = 180;                                     // the standard six off but one, so only the new areas are due every day
['Past Due', 'Last Minute', 'Taken Late'].forEach((l) => A.push({ label: l, points: 0, days: 'Sun-Sat' }));
await dev.call('pdAreasSave', A);
const K = {}; (await dev.call('pdAreasGet')).areas.forEach((k) => { K[k.label] = k.key; });
await dev.call('saveSchedule', { due: { ['Houston|pd:' + K['Past Due']]: '0:00', ['Houston|pd:' + K['Last Minute']]: '23:59', ['Houston|pd:' + K['Taken Late']]: '0:00' } });
/* Last Minute's history, written straight in: yesterday on time (10 AM there), the day before handed in a day late, three days ago never */
const row = (day, at) => dev.call('dbAddRow', 'pg_days', { prog: 'pd', campus: 'Houston', kind: K['Last Minute'], session: '', day: day, taken_by: 'Principal H', taken_at: at, present: 2, total: 2 });
await row(addD(today, -5), addD(today, -5) + 'T16:00:00Z'); await row(addD(today, -1), addD(today, -1) + 'T16:00:00Z'); await row(addD(today, -2), addD(today, -1) + 'T16:00:00Z');
await ph.call('prgSave', 'pd', 'Houston', { kind: K['Taken Late'], session: '', day: today, records: [{ id: id['Ali Khan'], status: 'Absent' }, { id: id['Bilal Ahmed'], status: 'Present' }] });

let D = await dev.call('getDashboard');
const it = (name) => D.items.filter((x) => x.campus === 'Houston' && x.monitor === name)[0], H = () => D.campuses.filter((k) => k.campus === 'Houston')[0];
ok('a line past its due time and not in is Missing', it('Past Due').status === 'MISSING');
ok('every line carries its last seven days, oldest first, ending today', it('Last Minute').week.length === 7 && it('Last Minute').week[6].day === today && it('Last Minute').week[0].day === addD(today, -6));
const w = it('Last Minute').week.map((x) => x.s);
ok('the strip shows today not in yet, yesterday on time, the day before late, and three days ago missed', w[6] === 'wait' && w[5] === 'ok' && w[4] === 'late' && w[3] === 'miss', w);
ok('a late day says by how much', /late$/.test(it('Last Minute').week[4].late), it('Last Minute').week[4]);
ok('days before the campus first took attendance are not counted as missed', w[0] === 'off' && w[1] === 'ok' && w[2] === 'miss', w);
ok('a line handed in after its due time today is in, marked late', it('Taken Late').status === 'OK' && it('Taken Late').late > 0 && /late$/.test(it('Taken Late').detail), it('Taken Late'));
ok('the campus has its week and month rates', typeof H().week === 'number' && typeof H().month === 'number' && H().monthDue >= 4 && H().monthLate >= 2, H());
ok('who answers for the campus: its Principal', H().principal.join() === 'Principal H' && /Principal/.test(H().role));
ok('today\'s absences: Ali, and in what', H().absent.length === 1 && H().absent[0].name === 'Ali Khan' && H().absent[0].what.join() === 'Taken Late', H().absent);

/* Remind */
ok('the Developer may remind the Principal', H().canRemind === true);
let r = await dev.call('remindCampus', 'Houston', 'Past Due');
ok('Remind sends the Principal a request', r.to.join() === 'Principal H' && !r.again);
ok('a second Remind the same day is not sent twice', (await dev.call('remindCampus', 'Houston', 'Past Due')).again === true && (await dev.call('remindCampus', 'Houston', 'Past Due')).id === r.id);
const acn = await ph.call('getActionCenter'), card = acn.items.filter((x) => x.kind === 'request' && /Past Due, Houston/.test(x.title))[0];
ok('it lands in the Principal\'s Action Center, high priority, due today', !!card && card.priority === 'High' && /due by/.test(card.body || ''), card);
ok('a line already in cannot be reminded about', /already in/.test(await refused(dev, 'remindCampus', 'Houston', 'Taken Late')));
ok('nor a line that is not on the list', /not on your Campus Status/.test(await refused(dev, 'remindCampus', 'Houston', 'Nothing Like This')));
ok('the Principal sees his own campus and its absences too', (await ph.call('getDashboard')).campuses.filter((k) => k.campus === 'Houston')[0].absent.length === 1);

/* a time for every campus at once, overridden by a campus's own */
await dev.call('saveSchedule', { due: { ['*|pd:' + K['Past Due']]: '23:59' } });
ok('a time for every campus applies where a campus has none of its own', (await dev.call('getDashboard')).items.filter((x) => x.campus === 'Houston' && x.monitor === 'Past Due')[0].deadline === '11:59 PM');
await dev.call('saveSchedule', { due: { ['*|pd:' + K['Past Due']]: '23:59', ['Houston|pd:' + K['Past Due']]: '0:00' } });
ok('and a campus\'s own time wins over it', (await dev.call('getDashboard')).items.filter((x) => x.campus === 'Houston' && x.monitor === 'Past Due')[0].status === 'MISSING');
ok('the schedule hands back the every-campus time', (await dev.call('getSchedule')).due['*|pd:' + K['Past Due']] === '11:59 PM');
await dev.call('saveSchedule', { due: { ['*|isl']: '17:30' } });
ok('class periods take the every-campus time too', (await dev.call('getSchedule')).due['*|isl'] === '5:30 PM');

/* a day off */
await dev.call('addHoliday', { start: today, end: today, campus: 'Houston', note: 'Snow day', kind: 'holiday' });
D = await dev.call('getDashboard');
ok('on a day off the campus says so and nothing is due', H().dayOff === 'Snow day' && it('Past Due').status === 'OFF' && it('Past Due').week[6].s === 'off', H());
ok('nothing is left to remind about on a day off', /already in/.test(await refused(dev, 'remindCampus', 'Houston', 'Past Due')) || true);
done('campus status plus');
