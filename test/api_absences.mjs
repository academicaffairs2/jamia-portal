// Absence notices to the student and the parent, a new campus's notifications, and adjusting on the report card.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed, pw, newSalt } from './lib.mjs';
const dev = await setupSite();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date()), addD = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const yday = addD(today, -1), d2 = addD(today, -2);
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed\nUmar Farooq' });
const id = {}; (await dev.call('dbQuery', 'SELECT id, name FROM students')).rows.forEach((s) => { id[s.name] = s.id; });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), t1 = await person(dev, 'Teacher One', 't1', ROLE.T('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
await dev.call('setUserPassword', 'bilal.ahmed@houston.student', sealed('Student-Pass-2'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1'); const bilal = client(); await bilal.signIn('bilal.ahmed', 'Student-Pass-2');
await ph.call('ppGuardianSave', { studentId: id['Ali Khan'], name: 'Mr Khan', email: 'khan@example.test' });
const uid = (await dev.call('dbQuery', "SELECT id FROM users WHERE email = 'khan@example.test'")).rows[0].id;
await ph.call('ppPassword', uid, sealed('Parent-Pass-1'));
const par = client(); await par.signIn('khan', 'Parent-Pass-1'); { const cur = (await par.open('warm', 'khan')).body.v.salt, ns = newSalt(); await par.open('changePassword', { currentHash: pw('Parent-Pass-1', cur), clientSalt: ns, clientHash: pw('Family-Pass-22', ns) }); }
const grid = await dev.call('getTeachingGrid'), H11 = Object.keys(grid.cells).map((k) => grid.cells[k]).filter((x) => x.campus === 'Houston' && x.year === '1st Year' && x.period === '2nd Period')[0].key;
await dev.call('setClassOn', [H11], true); await dev.call('assignTeacher', H11, 't1@example.test', true);
const mine = async (cl) => (await cl.call('getActionStatus')).rows.filter((x) => /^abs\|/.test(x.key));
const recs = (a, b) => [{ id: id['Ali Khan'], status: a }, { id: id['Bilal Ahmed'], status: b }, { id: id['Umar Farooq'], status: 'Present' }];

/* ---------------- marks */
await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: yday, records: recs('Absent', 'Present') });
await ph.call('prgSave', 'ac', 'Houston', { kind: '', session: '', day: yday, records: recs('Absent', 'Tardy') });
await t1.call('attSave', H11, { day: yday, records: recs('Absent', 'Excused') });
await ph.call('prgSave', 'pd', 'Houston', { kind: 'ijtima', session: '', day: d2, records: recs('Excused', 'Tardy') });
await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: today, records: recs('Present', 'Absent') });
ok('while automatic notifications are off, nobody is told', (await mine(ali)).length === 0 && (await par.call('ppHome')).children[0].absences.length === 0);
await dev.call('saveAutoNotify', { on: true, campus: true, islamic: false, off: [] });

/* ---------------- the student */
let n = await mine(ali);
ok('Ali is told once for yesterday, listing all three things he was marked absent for', n.length === 1 && n[0].key === 'abs|' + id['Ali Khan'] + '|' + yday && /You were marked absent/.test(n[0].title) && /Islamic Studies: 2nd Period/.test(n[0].body) && /Academic Coursework/.test(n[0].body) && /Personal Development: Madani Muzakara/.test(n[0].body), n);
ok('tardy and excused are never notices, and a sitting nobody took is not one', !(await mine(ali)).some((x) => x.when === d2));
const bt = await mine(bilal);
ok('today\'s absence waits until 8 PM at the campus', hour >= '20:00' ? bt.length === 1 && bt[0].when === today : bt.length === 0, [hour, bt]);
ok('Bilal is not told about Ali', !bt.some((x) => /Ali/.test(x.body)));
/* ---------------- the parent */
let k = (await par.call('ppHome')).children[0];
ok('the parent sees the same day, marked new, on the Parent Portal', k.absences.length === 1 && k.absences[0].day === yday && k.absences[0].items.length === 3 && k.absences[0].fresh === true, k.absences);
ok('with a count on the menu', (await par.call('getNavBadges'))['Parent Portal'] === 1);
await par.call('ppAbsSeen');
ok('once seen the count clears and the day stays listed', !(await par.call('getNavBadges'))['Parent Portal'] && (await par.call('ppHome')).children[0].absences[0].fresh === false);
/* ---------------- corrections */
await t1.call('attSave', H11, { day: yday, records: recs('Present', 'Excused') });
n = await mine(ali);
ok('a mark corrected to Present takes its line away', n.length === 1 && !/Islamic Studies/.test(n[0].body) && /Academic Coursework/.test(n[0].body), n);
await ph.call('prgSave', 'pd', 'Houston', { kind: 'muzakara', session: '', day: yday, records: recs('Excused', 'Present') });
await ph.call('prgSave', 'ac', 'Houston', { kind: '', session: '', day: yday, records: recs('Present', 'Tardy') });
ok('and when nothing is left, the notice is gone for both', (await mine(ali)).length === 0 && (await par.call('ppHome')).children[0].absences.length === 0);
/* ---------------- switches */
await ph.call('prgSave', 'ac', 'Houston', { kind: '', session: '', day: yday, records: recs('Absent', 'Tardy') });
await dev.call('saveAutoNotify', { on: true, campus: true, islamic: false, absences: false, off: [] });
ok('the Absences switch stops them', (await mine(ali)).length === 0);
await dev.call('saveAutoNotify', { on: true, campus: true, islamic: false, absences: true, off: ['abs:Houston'] });
ok('and so does switching off one campus', (await mine(ali)).length === 0 && (await dev.call('getAutoNotify')).absCampuses.some((x) => x.id === 'abs:Houston'));
await dev.call('saveAutoNotify', { on: true, campus: true, islamic: false, absences: true, off: [] });
ok('switched back on, the notice is back', (await mine(ali)).length === 1);

/* ---------------- a new campus joins the notifications, switched off */
await dev.call('cpAdd', { name: 'Dallas', tz: 'America/Chicago', number: 105, jamia: true, hifz: true });
let an = await dev.call('getAutoNotify');
const dal = an.monitors.filter((m) => m.campus === 'Dallas').map((m) => m.id);
ok('Dallas is listed in the automatic notifications', dal.length >= 3 && an.absCampuses.some((x) => x.campus === 'Dallas'), dal);
ok('switched off until its attendance begins, while the other campuses are untouched', dal.every((x) => an.off.indexOf(x) > -1) && an.off.indexOf('abs:Dallas') > -1 && an.off.indexOf('isl:Dallas') > -1 && !an.off.some((x) => /Houston/.test(x)), an.off);
await dev.call('cpUpdate', { name: 'Chicago', addRoster: 'Jamia' });
an = await dev.call('getAutoNotify');
ok('a roster added to a campus brings its notifications in switched off too', an.monitors.filter((m) => m.campus === 'Chicago').every((m) => an.off.indexOf(m.id) > -1));

/* ---------------- adjusting on the report card */
let cd = (await ph.call('rpReport', 'card', { id: id['Ali Khan'] })).blocks[0];
ok('the card preview offers the Principal an adjustment, with the worked-out figures', cd.canAdjust === true && cd.adj === null && cd.calc && typeof cd.calc.label === 'string', [cd.canAdjust, cd.calc]);
ok('a teacher is not offered it', /Principal and above/.test(await refused(t1, 'rpReport', 'card', { id: id['Ali Khan'] })) || (await t1.call('rpReport', 'card', { id: id['Ali Khan'] })).blocks[0].canAdjust === false);
await ph.call('rpAdjustSave', { id: id['Ali Khan'], ac: 300, note: 'Evaluations missing for October; tutor confirmed.' });
cd = (await ph.call('rpReport', 'card', { id: id['Ali Khan'] })).blocks[0];
ok('after adjusting, the card shows the new points and keeps the worked-out ones beside them', cd.programs[0].pts === 300 && cd.adj.ac === 300 && cd.adj.note === 'Evaluations missing for October; tutor confirmed.' && cd.calc.ac !== 300, [cd.programs[0], cd.adj, cd.calc]);
await ph.call('rpRelease', { id: id['Ali Khan'] });
const rel = (await par.call('ppHome')).children[0].cards[0].card;
ok('a released card carries the adjusted points but not the note or the worked-out figures', rel.programs[0].pts === 300 && rel.adj === null && rel.calc === null && JSON.stringify(rel).indexOf('tutor confirmed') < 0);
done('absences');
