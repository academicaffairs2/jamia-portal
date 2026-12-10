// The Planner and Announcements. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '2nd Grade', names: 'Umar Farooq' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' });
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false); await dev.call('setUserPassword', 'umar.farooq@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1'); const umar = client(); await umar.signIn('umar.farooq', 'Student-Pass-1');
const ids = (p) => p.events.map((e) => e.ID).sort().join();

// ---------- the planner
let p = await dev.call('getPlanner');
ok('the planner starts empty, with the six categories and the settings the page reads', p.events.length === 0 && Object.keys(p.cats).length === 6 && p.cats.Urgent === '#dc3545' && p.cfg.view === 'Month' && p.cfg.weekStart === 'Sunday' && p.me.canEdit && p.me.canShare && p.todos.length === 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.today), p.cfg);
await dev.call('saveEvent', { ID: 'e_dev_own1', Title: 'Dev private', Category: 'Admin', Start: '2026-12-11', End: '', AllDay: true, RRULE: '', Notes: 'mine' });
await ph.call('saveEvent', { ID: 'e_ph_own1', Title: 'PH private', Category: 'Meeting', Start: '2026-12-11T10:00', End: '2026-12-11T11:00', AllDay: false, RRULE: 'FREQ=WEEKLY;BYDAY=FR' });
ok('an entry needs a title, a start and a sound repeat rule', /Give the entry a title/.test(await dev.why('saveEvent', { ID: 'e_x1234', Title: ' ', Start: '2026-12-11' })) && /when it starts/.test(await dev.why('saveEvent', { ID: 'e_x1234', Title: 'X', Start: 'soon' })) &&
  /repeat rule/.test(await dev.why('saveEvent', { ID: 'e_x1234', Title: 'X', Start: '2026-12-11', RRULE: 'DROP TABLE' })) && /no usable id/.test(await dev.why('saveEvent', { ID: 'an_n1_1', Title: 'X', Start: '2026-12-11' })));
ok('each person sees only their own entries', ids(await dev.call('getPlanner')) === 'e_dev_own1' && ids(await ph.call('getPlanner')) === 'e_ph_own1' && (await th.call('getPlanner')).events.length === 0);
ok('nobody changes or removes an entry that is someone else\'s', /belongs to someone else/.test(await ph.why('saveEvent', { ID: 'e_dev_own1', Title: 'Hacked', Start: '2026-12-11' })) && /belongs to someone else/.test(await dev.why('deleteEvent', 'e_ph_own1')));
await ph.call('addException', 'e_ph_own1', '2026-12-18T10:00');
ok('one day is taken out of a repeating entry', (await ph.call('getPlanner')).events[0].Exceptions === '2026-12-18T10:00' && (await ph.call('getPlanner')).events[0].AllDay === false);
// shared entries
await dev.call('saveEvent', { ID: 'e_dev_sh1', Title: 'For principals', Category: 'Meeting', Start: '2026-12-12', AllDay: true, Shared: true, Audience: 'role:' + ROLE.P('Houston') });
p = await ph.call('getPlanner');
const sh = p.events.filter((e) => e.ID === 'e_dev_sh1')[0];
ok('a shared entry reaches the roles it names, says who shared it, and is locked for them', !!sh && sh.From === 'Dev One' && sh.Lock === true && sh.Owner === 'ALL' && ids(await pb.call('getPlanner')) === '' && ids(await th.call('getPlanner')) === '');
ok('only its maker or a higher role changes a shared entry', /shared by Dev One/.test(await ph.why('saveEvent', { ID: 'e_dev_sh1', Title: 'Mine now', Start: '2026-12-12', Shared: true })) && /shared by Dev One/.test(await ph.why('deleteEvent', 'e_dev_sh1')));
await ph.call('saveEvent', { ID: 'e_ph_sh1', Title: 'Houston staff', Category: 'Meeting', Start: '2026-12-13', AllDay: true, Shared: true, Audience: 'role:' + ROLE.T('Houston') + ',' + ROLE.P('Baltimore') + ',Developer' });
ok('a shared entry only reaches roles within its maker\'s reach', (await ph.call('getPlanner')).events.filter((e) => e.ID === 'e_ph_sh1')[0].Audience === 'role:' + ROLE.T('Houston') && ids(await th.call('getPlanner')) === 'e_ph_sh1' && ids(await pb.call('getPlanner')) === '');
ok('with no roles named it goes to everyone within reach, never to everyone', /None of the chosen roles/.test(await ph.why('saveEvent', { ID: 'e_ph_sh2', Title: 'X', Start: '2026-12-13', Shared: true, Audience: 'role:Developer' })));
ok('a higher role may change what a lower one shared', (await dev.call('saveEvent', { ID: 'e_ph_sh1', Title: 'Houston staff (moved)', Category: 'Meeting', Start: '2026-12-14', AllDay: true, Shared: true, Audience: 'role:' + ROLE.T('Houston') })) === null && (await th.call('getPlanner')).events[0].Title === 'Houston staff (moved)');
ok('a teacher cannot share', /does not allow adding shared/.test(await th.why('saveEvent', { ID: 'e_th_sh1', Title: 'X', Start: '2026-12-13', Shared: true })));
// to-dos
await ph.call('saveTodos', [{ ID: 't1', Text: 'Call parents', Done: false, Date: '2026-12-11', Category: 'Admin' }, { ID: 't2', Text: 'Order books', Done: true, Date: '', Category: '' }, { ID: 't3', Text: '   ' }]);
p = await ph.call('getPlanner');
ok('a person\'s to-do list is saved in order, and is theirs alone', p.todos.length === 2 && p.todos[0].Text === 'Call parents' && p.todos[1].Done === true && (await dev.call('getPlanner')).todos.length === 0);
await ph.call('archiveTodos', [{ Text: 'Order books', Date: '2026-12-10' }]); await ph.call('saveTodos', [{ ID: 't1', Text: 'Call parents', Done: false, Date: '2026-12-11', Category: 'Admin' }]);
ok('cleared to-dos are kept in their own list', (await ph.call('getPlanner')).todos.length === 1 && (await dev.call('dbQuery', 'SELECT text FROM todo_archive')).rows[0].text === 'Order books');
// categories
await ph.call('saveCategories', [{ name: 'Urgent', color: '#000000' }, { name: 'Meeting', color: '#0d6efd' }, { name: 'My Own', color: '#123456' }]);
p = await ph.call('getPlanner');
ok('a person recolours the shared categories and adds their own, for themselves', p.cats.Urgent === '#000000' && p.cats['My Own'] === '#123456' && Object.keys(p.cats).length === 7 && (await dev.call('getPlanner')).cats.Urgent === '#dc3545');
await dev.call('saveCategories', [{ name: 'Critical', color: '#dc3545', old: 'Urgent' }, { name: 'Meeting', color: '#0d6efd' }, { name: 'Admin', color: '#6c757d' }, { name: 'Deadline', color: '#fd7e14' }]);
await dev.call('saveEvent', { ID: 'e_dev_own2', Title: 'Catted', Category: 'Meeting', Start: '2026-12-11', AllDay: true });
await dev.call('saveCategories', [{ name: 'Critical', color: '#dc3545' }, { name: 'Gathering', color: '#0d6efd', old: 'Meeting' }, { name: 'Admin', color: '#6c757d' }, { name: 'Deadline', color: '#fd7e14' }]);
p = await dev.call('getPlanner');
ok('the Developer changes the shared list, and a renamed category follows on the entries', Object.keys(p.cats).join() === 'Critical,Gathering,Admin,Deadline' && p.events.filter((e) => e.ID === 'e_dev_own2')[0].Category === 'Gathering');
ok('a category list is checked', /colour for every/.test(await dev.why('saveCategories', [{ name: 'X', color: 'red' }])) && /twice/.test(await dev.why('saveCategories', [{ name: 'X', color: '#111111' }, { name: 'x', color: '#222222' }])));
ok('the settings page gets the categories too', Object.keys((await dev.call('getSettings')).sharedCats).length === 4 && (await ph.call('getSettings')).cats['My Own'] === '#123456');

// ---------- announcements
let an = await dev.call('getAnnouncements');
ok('the announcements list starts empty with the campuses, the years and Alumni', an.items.length === 0 && an.campuses.length === 4 && an.grades.length === 7 && an.grades[6] === 'Alumni' && an.people.some((x) => x.name === 'Principal H') && !an.people.some((x) => x.name === 'Ali Khan'));
ok('an announcement needs a title, a message, a campus and a grade', /Give the announcement a title/.test(await dev.why('saveAnnouncement', { title: '', message: 'x', campuses: ['ALL'], grades: ['ALL'] })) && /Write the announcement/.test(await dev.why('saveAnnouncement', { title: 'T', message: '', campuses: ['ALL'], grades: ['ALL'] })) &&
  /at least one campus/.test(await dev.why('saveAnnouncement', { title: 'T', message: 'm', campuses: [], grades: ['ALL'] })) && /at least one grade/.test(await dev.why('saveAnnouncement', { title: 'T', message: 'm', campuses: ['ALL'], grades: [] })) && /not a valid date/.test(await dev.why('saveAnnouncement', { title: 'T', message: 'm', campuses: ['ALL'], grades: ['ALL'], deadline: '2026-13-40' })));
let r = await dev.call('saveAnnouncement', { title: 'Exam week', message: 'Exams start Monday.', campuses: ['ALL'], grades: ['ALL'], deadline: '', dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'] });
const A1 = r.id;
ok('an announcement is posted and comes back in the list', /^n\d+/.test(A1) && r.all.items.length === 1 && r.all.items[0].ranges.length === 2 && r.all.items[0].postedBy === 'Dev One' && r.all.items[0].locked === false);
p = await ph.call('getPlanner'); const ae = p.events.filter((e) => e.ID.indexOf('an_' + A1) === 0).sort((a, b) => (a.ID < b.ID ? -1 : 1));
ok('it lands on the planners of the ranks below, one entry for each stretch of days', ae.length === 2 && ae[0].Start === '2026-12-14' && ae[0].End === '2026-12-17' && ae[1].Start === '2026-12-18' && ae[0].Title === 'Announcement: Exam week' && ae[0].Category === 'Announcements' && ae[0].Lock === true && /For: All campuses \| All grades/.test(ae[0].Notes) && !/Managed in/.test(ae[0].Notes));
ok('its maker sees the note that it is managed on the Announcements page', /Managed in the Announcements tab/.test((await dev.call('getPlanner')).events.filter((e) => e.ID === 'an_' + A1 + '_1')[0].Notes) && (await ali.call('getPlanner')).events.length === 2);
ok('an announcement\'s planner entries cannot be changed on the planner', /belongs to an announcement/.test(await dev.why('deleteEvent', 'an_' + A1 + '_1')));
ok('posting the same announcement again adds nothing', (await dev.call('saveAnnouncement', { title: 'Exam week', message: 'Exams start Monday.', campuses: ['ALL'], grades: ['ALL'], deadline: '', dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18'] })).id === A1 && (await dev.call('getAnnouncements')).items.length === 1);
r = await ph.call('saveAnnouncement', { title: '1st Year trip', message: 'Bring a coat.', campuses: ['ALL'], grades: ['1st Grade'], deadline: '2026-12-20T17:00', dates: [], also: ['th@example.test'] });
const A2 = r.id;
ok('a campus role\'s "all campuses" means its own campus', r.all.items.filter((x) => x.id === A2)[0].campuses.join() === 'Houston');
ok('an announcement for one year reaches that year\'s students and the staff named, not the rest', /do not have access/.test(await ali.why('getAnnouncements')) &&
  (await th.call('getAnnouncements')).items.some((x) => x.id === A2) && !(await pb.call('getAnnouncements')).items.some((x) => x.id === A2) && (await ali.call('getPlanner')).events.some((e) => e.ID === 'an_' + A2 + '_1') && !(await umar.call('getPlanner')).events.some((e) => e.ID === 'an_' + A2 + '_1') &&
  (await th.call('getPlanner')).events.some((e) => e.ID === 'an_' + A2 + '_1'));
ok('a campus role cannot post to another campus, or add a stranger by name', /only covers Houston/.test(await ph.why('saveAnnouncement', { title: 'T', message: 'm', campuses: ['Baltimore'], grades: ['ALL'] })) && /Only staff you can see/.test(await ph.why('saveAnnouncement', { title: 'T', message: 'm', campuses: ['Houston'], grades: ['ALL'], also: ['pb@example.test'] })));
ok('only the poster or a higher role changes an announcement', /posted by Dev One/.test(await ph.why('saveAnnouncement', { id: A1, title: 'Exam week!', message: 'x', campuses: ['ALL'], grades: ['ALL'] })) && /posted by Dev One/.test(await ph.why('deleteAnnouncement', A1)) && (await ph.call('getAnnouncements')).items.filter((x) => x.id === A1)[0].locked === true);
await dev.call('saveAnnouncement', { id: A2, title: '1st Year trip (moved)', message: 'Bring a coat.', campuses: ['Houston'], grades: ['1st Grade'], deadline: '2026-12-22', dates: ['2026-12-21'] });
p = await ali.call('getPlanner');
ok('changing an announcement rebuilds its planner entries, with one on the deadline', p.events.filter((e) => e.ID.indexOf('an_' + A2) === 0).map((e) => e.Title).sort().join('|') === 'Announcement: 1st Year trip (moved)|Due: 1st Year trip (moved)' && (await dev.call('getAnnouncements')).items.filter((x) => x.id === A2)[0].postedBy === 'Principal H');
await dev.call('deleteAnnouncement', A2);
ok('removing an announcement removes its planner entries', !(await ali.call('getPlanner')).events.some((e) => e.ID.indexOf('an_' + A2) === 0) && (await dev.call('getAnnouncements')).items.length === 1);
ok('a student cannot post', /only view|do not have access/.test(await ali.why('saveAnnouncement', { title: 'T', message: 'm', campuses: ['ALL'], grades: ['ALL'] })));
// removing a person takes their own entries along
await dev.call('deleteUser', 'ph@example.test');
ok('a removed person\'s own entries and to-dos go with them', (await dev.call('dbQuery', "SELECT COUNT(*) AS n FROM events WHERE id = 'e_ph_own1'")).rows[0].n === 0 && (await dev.call('dbQuery', 'SELECT COUNT(*) AS n FROM todos')).rows[0].n === 0);
done('planner');
