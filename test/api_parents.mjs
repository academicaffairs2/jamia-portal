// Parent accounts and released report cards. Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, client, sealed, pw, newSalt, ROLE } from './lib.mjs';
const dev = await setupSite();
const q1 = async (sql) => (await dev.call('dbQuery', sql)).rows;
await dev.call('importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['1st Grade', 'Ali Khan', 'TRUE'], ['1st Grade', 'Bilal Khan', 'TRUE'], ['2nd Grade', 'Umar Farooq', 'TRUE']], { campus: 'Houston', program: 'Jamia' });
await dev.call('importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['1st Grade', 'Zaid Omar', 'TRUE']], { campus: 'Baltimore', program: 'Jamia' });
const id = {}; (await q1('SELECT id, name FROM students')).forEach((s) => { id[s.name] = s.id; });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), pb = await person(dev, 'Principal B', 'pb', ROLE.P('Baltimore'), { campus: 'Baltimore' });
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' });
const signIn = async (username, password) => { const cl = client(); const r = await cl.signIn(username, password); return { cl: cl, r: r }; };
const choose = async (cl, username, old, next) => { const cur = (await cl.open('warm', username)).body.v.salt, ns = newSalt(); return cl.open('changePassword', { currentHash: pw(old, cur), clientSalt: ns, clientHash: pw(next, ns) }); };
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };

/* ---------------- the page and the role */
let b = await dev.call('boot');
ok('Parent Portal is a page, and Parent is a role of its own', b.tabs.indexOf('Parent Portal') > -1 && (await q1("SELECT level, scope, campus, read_only FROM roles WHERE name = 'Parent'"))[0].level === 10);
ok('the Principal has it in full, a teacher does not have it', (await ph.call('boot')).me.tabs['Parent Portal'] === 'edit' && (await th.call('boot')).me.tabs['Parent Portal'] === 'none' && /do not have access/.test(await refused(th, 'ppHome')));
let h = await ph.call('ppHome');
ok('the Principal sees his own campus, every student, nobody with an account yet', h.parent === false && h.canEdit === true && h.campuses.length === 1 && h.campuses[0].campus === 'Houston' && h.campuses[0].students.length === 3 && h.campuses[0].students.every((s) => !s.guardians.length), h.campuses);

/* ---------------- issuing accounts */
let r = await ph.call('ppGuardianSave', { studentId: id['Ali Khan'], name: 'Mr Khan', email: 'Khan.Family@example.test' });
ok('an account is made for a student\'s parent', r.made === true && r.username === 'khan.family' && r.password === false, r);
ok('a student has one account unless a second is asked for by name', /already has a parent account/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Ali Khan'], name: 'Mrs Khan', email: 'mrs.khan@example.test' })));
r = await ph.call('ppGuardianSave', { studentId: id['Ali Khan'], name: 'Mrs Khan', email: 'mrs.khan@example.test', second: true });
ok('a second account can be added', r.made === true && /two parent accounts/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Ali Khan'], name: 'Uncle', email: 'uncle@example.test', second: true })), r);
r = await ph.call('ppGuardianSave', { studentId: id['Bilal Khan'], email: 'khan.family@example.test' });
ok('a brother is added to the family\'s one account', r.made === false && r.username === 'khan.family' && (await q1("SELECT COUNT(*) AS n FROM users WHERE email = 'khan.family@example.test'"))[0].n === 1, r);
ok('the same account cannot be linked to the same student twice', /already linked/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Bilal Khan'], email: 'khan.family@example.test', second: true })));
ok('a student\'s own email cannot be a parent account', /belongs to a student/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Umar Farooq'], name: 'X', email: 'ali.khan@houston.student' })));
ok('an email must be an email, and a new account needs a name', /email address/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Umar Farooq'], name: 'X', email: 'nope' })) && /parent's name/.test(await refused(ph, 'ppGuardianSave', { studentId: id['Umar Farooq'], email: 'new.one@example.test' })));
ok('a Principal cannot issue an account at another campus', /only covers/.test(await refused(pb, 'ppGuardianSave', { studentId: id['Ali Khan'], name: 'X', email: 'x@example.test', second: true })));
await pb.call('ppGuardianSave', { studentId: id['Zaid Omar'], name: 'Mr Omar', email: 'omar@example.test' });
const uid = {}; (await q1("SELECT id, email FROM users WHERE email LIKE '%@example.test'")).forEach((u) => { uid[u.email] = u.id; });
ok('nor reach a family that is not at his campus', /not at one of your campuses/.test(await refused(pb, 'ppPassword', uid['khan.family@example.test'], sealed('Parent-Pass-1'))));
h = await ph.call('ppHome'); const ali = h.campuses[0].students.filter((s) => s.name === 'Ali Khan')[0];
ok('the list shows who has an account and that it has no password yet', ali.guardians.length === 2 && ali.guardians[0].name === 'Mr Khan' && ali.guardians[0].password === false && h.campuses[0].students.filter((s) => s.name === 'Umar Farooq')[0].guardians.length === 0, ali);
await ph.call('ppGuardianEdit', { userId: uid['mrs.khan@example.test'], name: 'Mrs Aisha Khan', email: 'aisha.khan@example.test' });
ok('a name or email is corrected', (await q1("SELECT name FROM users WHERE email = 'aisha.khan@example.test'"))[0].name === 'Mrs Aisha Khan' && /already uses that email/.test(await refused(ph, 'ppGuardianEdit', { userId: uid['mrs.khan@example.test'], name: 'X', email: 'khan.family@example.test' })));

/* ---------------- the parent signs in */
await ph.call('ppPassword', uid['khan.family@example.test'], sealed('Parent-Pass-1'));
let s = await signIn('khan.family', 'Parent-Pass-1');
ok('the Principal gives a password, and the parent must choose their own first', s.r.status === 200 && s.r.body.v.mustChange === true && /new password first/.test(await refused(s.cl, 'ppHome')), s.r.body);
ok('they choose it, and are in', (await choose(s.cl, 'khan.family', 'Parent-Pass-1', 'Family-Pass-22')).status === 200);
const khan = s.cl; b = await khan.call('boot');
const open = Object.keys(b.me.tabs).filter((t) => b.me.tabs[t] !== 'none').sort().join();
ok('a parent\'s account opens three pages and changes nothing', open === 'Help Center,Parent Portal,Settings' && b.me.level === 10 && b.me.tabs['Parent Portal'] === 'view' && b.me.readOnly === true, [open, b.me.level]);
h = await khan.call('ppHome');
ok('the parent sees both children and no report card yet', h.parent === true && h.children.map((k) => k.name).join() === 'Ali Khan,Bilal Khan' && h.children.every((k) => k.cards.length === 0) && h.children[0].campus === 'Houston' && h.children[0].year === '1st Year', h);
const shut = [['getRosters'], ['rpOptions'], ['rpReport', 'card', { id: id['Ali Khan'] }], ['rpTiers', 'Houston'], ['ppGuardianSave', { studentId: id['Umar Farooq'], name: 'X', email: 'x@example.test' }], ['ppPassword', uid['omar@example.test'], sealed('Parent-Pass-2')], ['prgHome', 'ac'], ['getPlanner'], ['dbTables']];
let leaks = []; for (const k of shut) { const why = await refused(khan, ...k); if (!why) leaks.push(k[0]); }
ok('everything else is closed to a parent: rosters, reports, tiers, programs, accounts', leaks.length === 0 && (await khan.call('rpMine')) === null && (await khan.call('rpReleased')).length === 0, leaks);
ok('a parent can still send a question to the Help Center', !!(await khan.call('sendHelpReport', { type: 'I cannot find how to do something', tab: 'Parent Portal', what: 'Where do I see the report card of my son?' })).id);

/* ---------------- releasing */
ok('a teacher cannot release cards', /Principal and above|do not have access|only view/.test(await refused(th, 'rpRelease', { campus: 'Houston', grade: '1st Grade' })));
let doc = await ph.call('rpReport', 'card', { campus: 'Houston', grade: '1st Grade' });
ok('the preview says nothing is released yet, and what a release would be called', doc.data.canRelease === true && doc.data.release === null && doc.data.label === 'Semester 1' && doc.blocks[0].detail === null, doc.data);
await ph.call('rpCommentSave', id['Ali Khan'], 'A good first semester.');
r = await ph.call('rpRelease', { campus: 'Houston', grade: '1st Grade' });
ok('the Principal releases a class', r.released === 2 && r.label === 'Semester 1' && r.by === 'Principal H' && r.pending === 2, r);
doc = await ph.call('rpReport', 'card', { campus: 'Houston', grade: '1st Grade' });
ok('and the preview now says so', doc.data.release && doc.data.release.n === 2 && doc.data.release.by === 'Principal H', doc.data.release);
h = await khan.call('ppHome'); let c0 = h.children[0].cards[0];
ok('the parent now sees a card for each child, with the points and the details behind them', h.children.every((k) => k.cards.length === 1) && c0.label === 'Semester 1' && c0.card.name === 'Ali Khan' && c0.card.comment === 'A good first semester.' &&
  c0.card.detail.areas.length === 6 && c0.card.detail.conduct.length === 6 && c0.card.detail.rules.length === 3 && Array.isArray(c0.card.detail.evals) && c0.card.programs.length === 3, c0);
ok('nothing on a released card can be changed, and the staff\'s list of gaps is not sent', c0.card.canComment === false && c0.card.canScore === false && c0.card.missing.length === 0);
await ph.call('rpCommentSave', id['Ali Khan'], 'Changed after the release.');
ok('a change made after the release is not seen until it is released again', (await khan.call('ppHome')).children[0].cards[0].card.comment === 'A good first semester.');
r = await ph.call('rpRelease', { id: id['Ali Khan'] });
h = await khan.call('ppHome');
ok('releasing again replaces the card of the same name, for that student alone', r.released === 1 && h.children[0].cards.length === 1 && h.children[0].cards[0].card.comment === 'Changed after the release.' && h.children[1].cards.length === 1, r);
await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
s = await signIn('ali.khan', 'Student-Pass-1'); const mine = await s.cl.call('rpReleased');
ok('the student sees his own released card, and only his own', s.r.status === 200 && mine.length === 1 && mine[0].card.name === 'Ali Khan' && /do not have access/.test(await refused(s.cl, 'ppHome')), mine.map((x) => x.card.name));
await pb.call('ppPassword', uid['omar@example.test'], sealed('Parent-Pass-3'));
const omar = (await signIn('omar', 'Parent-Pass-3')).cl; await choose(omar, 'omar', 'Parent-Pass-3', 'Omar-Pass-333'); h = await omar.call('ppHome');
ok('another family sees only its own child, and nothing that was not released', h.children.length === 1 && h.children[0].name === 'Zaid Omar' && h.children[0].cards.length === 0 && JSON.stringify(h).indexOf('Khan') < 0, h);
r = await ph.call('rpReleaseBack', { campus: 'Houston', grade: '1st Grade' });
ok('a release can be taken back', r.removed === 2 && (await khan.call('ppHome')).children.every((k) => k.cards.length === 0) && (await ph.call('rpReport', 'card', { campus: 'Houston', grade: '1st Grade' })).data.release === null, r);
await ph.call('rpRelease', { campus: 'Houston', grade: '1st Grade' });

/* ---------------- a member of staff who is also a parent */
r = await ph.call('ppGuardianSave', { studentId: id['Umar Farooq'], email: 'th@example.test' });
b = await th.call('boot');
ok('a teacher who is a parent keeps one account and gains the Parent role', r.made === false && b.me.roleChoices.indexOf('Parent') > -1 && b.me.level === 5, b.me.roleChoices);
ok('his password stays with Roles & Users', /also has a staff account/.test(await refused(ph, 'ppPassword', uid['th@example.test'], sealed('Parent-Pass-4'))));

/* ---------------- a parent's look at the child */
let live = await khan.call('ppChild', id['Ali Khan']);
ok('a parent sees the child\'s progress in every program as it stands now', live && live.name === 'Ali Khan' && live.gauges.map((g) => g.name).join() === 'Islamic Curriculum,Academic Coursework,Personal Development,Behavior & Conduct' && !!live.tier, live);
let rep = await khan.call('ppChildReport', id['Ali Khan'], 3);
ok('and the child\'s full report, for the year or a shorter stretch', rep && /Ali Khan, Full Year/.test(rep.title) && rep.blocks.length > 3 && /Ali Khan, This Month/.test((await khan.call('ppChildReport', id['Ali Khan'], 0)).title), rep && rep.title);
ok('but never a child who is not linked to the account', /not linked to your account/.test(await refused(khan, 'ppChild', id['Umar Farooq'])) && /not linked to your account/.test(await refused(khan, 'ppChildReport', id['Zaid Omar'], 3)));
ok('and staff cannot use the parent\'s view', /parent's own account/.test(await refused(ph, 'ppChild', id['Ali Khan'])));

/* ---------------- requests and messages */
r = await khan.call('ppRequestSend', { studentId: id['Bilal Khan'], title: 'Pick-up on Friday', body: 'May I collect Bilal early on Friday for a family wedding?' });
ok('a parent sends a request, and it goes to the Principal of that child\'s campus', r.to === ROLE.P('Houston'), r);
let ac = await ph.call('getActionCenter', {});
let got = ac.items.filter((x) => x.kind === 'request' && /Pick-up on Friday/.test(x.title))[0];
ok('it arrives in the Principal\'s Action Center, saying whose parent it is', !!got && /Parent of Bilal Khan/.test(got.title) && /Mr Khan, parent of Bilal Khan \(1st Year, Houston\)/.test(got.body), got);
ok('the other campus\'s Principal does not get it', !(await pb.call('getActionCenter', {})).items.some((x) => /Pick-up/.test(x.title)));
ok('a parent cannot write about a child who is not theirs', /not linked/.test(await refused(khan, 'ppRequestSend', { studentId: id['Zaid Omar'], title: 'x', body: 'y' })));
let pr = await khan.call('ppRequests');
ok('the parent sees it waiting', pr.length === 1 && pr[0].mine && pr[0].open && !pr[0].fresh, pr);
await ph.call('updateRequest', got.id, 'Done', 'Yes, please sign him out at the office.');
pr = await khan.call('ppRequests'); b = await khan.call('getNavBadges');
ok('the Principal answers in his Action Center, and the parent sees the answer, marked new', pr[0].status === 'Done' && pr[0].response === 'Yes, please sign him out at the office.' && pr[0].answeredBy === 'Principal H' && pr[0].fresh === true && b['Parent Portal'] === 1, [pr[0], b]);
await khan.call('ppSeen');
ok('once seen, the circle clears', !(await khan.call('getNavBadges'))['Parent Portal'] && (await khan.call('ppRequests'))[0].fresh === false);
r = await khan.call('ppRequestSend', { studentId: id['Ali Khan'], title: 'Another', body: 'A second question.' });
await khan.call('ppRequestCancel', r.id);
ok('a parent can take back a request not yet answered, but not one that was', (await khan.call('ppRequests')).filter((x) => x.id === r.id)[0].status === 'Cancelled' && /already been answered/.test(await refused(khan, 'ppRequestCancel', got.id)));
for (let i = 0; i < 5; i++) await khan.call('ppRequestSend', { studentId: id['Ali Khan'], title: 'Q' + i, body: 'Question ' + i });
ok('no more than five requests wait at once', /5 requests waiting/.test(await refused(khan, 'ppRequestSend', { studentId: id['Ali Khan'], title: 'Q6', body: 'Six' })));
r = await ph.call('ppMessage', { userId: uid['khan.family@example.test'], studentId: id['Ali Khan'], title: 'Parent meeting', body: 'Can you come in on Sunday at 11?' });
pr = await khan.call('ppRequests'); let msg = pr.filter((x) => x.id === r.id)[0];
ok('the Principal writes to a parent, and the parent sees it waiting for an answer', !!msg && !msg.mine && msg.open && msg.from === 'Principal H' && /About Ali Khan: Parent meeting/.test(msg.title) && (await khan.call('getNavBadges'))['Parent Portal'] === 1, msg);
ok('only to a parent of that child, at his own campus', /not linked/.test(await refused(ph, 'ppMessage', { userId: uid['khan.family@example.test'], studentId: id['Umar Farooq'], title: 'x', body: 'y' })) && /not at one of your campuses|only covers/.test(await refused(pb, 'ppMessage', { userId: uid['khan.family@example.test'], studentId: id['Ali Khan'], title: 'x', body: 'y' })));
await khan.call('ppRequestAnswer', r.id, 'Yes, I will be there.');
let sent = (await ph.call('getActionCenter', {})).sent.filter((x) => x.id === r.id)[0];
ok('the parent answers, and the answer reaches the Principal under Sent', !!sent && sent.status === 'Done' && sent.response === 'Yes, I will be there.', sent);

/* ---------------- announcements for parents */
let nw = await ph.call('ppNews');
ok('the Principal can post for his campus only, for every year or some', nw.parent === false && nw.canEdit === true && nw.campuses.join() === 'Houston' && nw.grades.indexOf('Hifz') > -1 && nw.items.length === 0, nw);
ok('a Principal cannot post for every campus or another campus', /only covers/.test(await refused(ph, 'ppNewsSave', { campus: 'ALL', title: 'x', body: 'y' })) && /only covers/.test(await refused(ph, 'ppNewsSave', { campus: 'Baltimore', title: 'x', body: 'y' })));
ok('a teacher cannot post at all', /do not have access/.test(await refused(th, 'ppNewsSave', { campus: 'Houston', title: 'x', body: 'y' })) || /Principal and above/.test(await refused(th, 'ppNewsSave', { campus: 'Houston', title: 'x', body: 'y' })));
const n1 = await ph.call('ppNewsSave', { campus: 'Houston', title: 'Winter break', body: 'The campus closes from 22 December.' });
const n2 = await ph.call('ppNewsSave', { campus: 'Houston', grades: ['2nd Grade'], title: 'Second year trip', body: 'A trip for the 2nd year.' });
const n3 = await dev.call('ppNewsSave', { campus: 'ALL', title: 'From the head office', body: 'A word to every family.' });
const n4 = await ph.call('ppNewsSave', { campus: 'Houston', title: 'Old news', body: 'Over already.', until: '2020-01-01' });
const n5 = await pb.call('ppNewsSave', { campus: 'Baltimore', title: 'Baltimore only', body: 'Only for Baltimore.' });
nw = await khan.call('ppNews');
ok('a parent sees what reaches their children: their campus, their years, every campus, and nothing ended', nw.parent === true && nw.items.map((x) => x.title).sort().join() === 'From the head office,Winter break' && nw.items.every((x) => x.fresh), nw.items.map((x) => x.title));
ok('the menu circle counts the new ones', (await khan.call('getNavBadges'))['Parent Portal'] === 2);
await khan.call('ppNewsSeen');
ok('once seen they are no longer new', (await khan.call('ppNews')).items.every((x) => !x.fresh) && !(await khan.call('getNavBadges'))['Parent Portal']);
await ph.call('ppNewsSave', { id: n1.id, campus: 'Houston', title: 'Winter break (dates changed)', body: 'The campus closes from 23 December.' });
nw = await khan.call('ppNews');
ok('a changed announcement is new again', nw.items.filter((x) => x.id === n1.id)[0].fresh === true && nw.items.filter((x) => x.id === n1.id)[0].title === 'Winter break (dates changed)');
ok('the other Baltimore family sees only Baltimore\'s and every campus\'s', (await omar.call('ppNews')).items.map((x) => x.title).sort().join() === 'Baltimore only,From the head office');
nw = await ph.call('ppNews');
ok('the Principal sees his campus\'s and what every campus was sent (to read only), the ended one marked', nw.items.length === 4 && nw.items.filter((x) => x.id === n3.id)[0].locked === true && /not for your campus/.test(await refused(ph, 'ppNewsDelete', n3.id)) && nw.items.filter((x) => x.id === n4.id)[0].ended === true && !nw.items.some((x) => x.id === n5.id), nw.items.map((x) => x.title));
ok('he cannot change or remove another campus\'s', /not for your campus/.test(await refused(ph, 'ppNewsDelete', n5.id)) && /not for your campus/.test(await refused(ph, 'ppNewsSave', { id: n5.id, campus: 'Houston', title: 'x', body: 'y' })));
await ph.call('ppNewsDelete', n2.id);
ok('he removes his own', !(await ph.call('ppNews')).items.some((x) => x.id === n2.id));
ok('parents cannot post', /only view|do not have access|Principal and above/.test(await refused(khan, 'ppNewsSave', { campus: 'Houston', title: 'x', body: 'y' })));
ok('a parent account still changes nothing else', /only view|do not have access/.test(await refused(khan, 'saveAnnouncement', { title: 'x', message: 'y', campuses: ['ALL'], grades: ['ALL'] })));

/* ---------------- closing */
ok('while a child is on the roster the account stays open', (await dev.call('ppCloseNow')).closed === 0);
await dev.call('dbExec', "UPDATE students SET status = 'alumni' WHERE id = " + id['Ali Khan'], 'CHANGE');
ok('one child becoming an alumnus closes the account that had only him, and leaves the family account open with the other child', (await dev.call('ppCloseNow')).closed === 1 && (await q1("SELECT active FROM users WHERE email = 'aisha.khan@example.test'"))[0].active === 0 && (await khan.call('ppHome')).children.map((k) => k.name).join() === 'Bilal Khan');
await dev.call('dbExec', "UPDATE students SET status = 'alumni' WHERE id IN (" + id['Bilal Khan'] + ', ' + id['Umar Farooq'] + ')', 'CHANGE');
r = await dev.call('ppCloseNow');
ok('when every child is an alumnus the account is closed', r.closed === 1 && (await q1("SELECT active FROM users WHERE email = 'khan.family@example.test'"))[0].active === 0 && /Sign in to continue|signed out/.test(await refused(khan, 'ppHome')), r);
s = await signIn('khan.family', 'Family-Pass-22');
ok('it can no longer sign in, and its line and links are kept as a record', s.r.status === 403 && /switched off/.test(s.r.body.error) && (await q1('SELECT COUNT(*) AS n FROM guardians WHERE user_id = ' + uid['khan.family@example.test']))[0].n === 2, s.r.body);
b = await th.call('boot');
ok('the teacher keeps his staff account and only loses the Parent role', b.me.level === 5 && b.me.roleChoices.indexOf('Parent') < 0 && (await q1("SELECT active FROM users WHERE email = 'th@example.test'"))[0].active === 1, b.me.roleChoices);
ok('the other family is untouched', (await omar.call('ppHome')).children.length === 1);
h = await ph.call('ppHome'); ok('the Principal is told how many closed accounts are kept', h.closed === 2 && h.campuses.length === 0, [h.closed, h.campuses.length]);
r = await pb.call('ppGuardianRemove', { studentId: id['Zaid Omar'], userId: uid['omar@example.test'] });
ok('removing the last student from an account closes it at once', r.closed === true && /Sign in to continue|signed out/.test(await refused(omar, 'ppHome')), r);
r = await pb.call('ppGuardianSave', { studentId: id['Zaid Omar'], email: 'omar@example.test' });
ok('linking a student again opens the account again, with the password it had', r.made === false && r.password === true && (await signIn('omar', 'Omar-Pass-333')).r.status === 200, r);
done('parents');
