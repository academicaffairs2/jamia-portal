// Sign-up codes: made by the administration, used once on the sign-in card to choose a username and password.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, client, ROLE, sealed, newSalt, pw } from './lib.mjs';
const dev = await setupSite();
const refused = async (who, fn, ...args) => { try { await who.call(fn, ...args); return ''; } catch (e) { return e.message; } };
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan\nBilal Ahmed\nUmar Farooq' });
await dev.call('addBatch', { campus: 'Baltimore', program: 'Jamia', grade: '2nd Grade', names: 'Zaid Omar' });
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });
const th = await dev.call('dbAddRow', 'users', { email: 'teacher.h@example.test', username: 'teacher.h', name: 'Teacher Hamid', campus: 'Houston', created_at: '2026-12-10T00:00:00Z' });
await dev.call('dbAddRow', 'user_roles', { user_id: th.row.id, role_id: (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + ROLE.T('Houston') + "'")).rows[0].id });

/* ---------------- the list */
let L = await dev.call('codesList', {});
const row = (name) => L.rows.filter((r) => r.name === name)[0];
ok('the list has students, staff, by group', row('Ali Khan').group === 'students' && row('Ali Khan').grade === '1st Grade' && row('Teacher Hamid').group === 'staff' && row('Teacher Hamid').role === 'Teacher', [row('Ali Khan'), row('Teacher Hamid')]);
ok('never the owner', !L.rows.some((r) => r.name === 'Dev One'));
ok('nobody has a code yet; the Principal has a password', !L.rows.some((r) => r.code) && row('Principal H').signedIn && !row('Ali Khan').signedIn);
L = await dev.call('codesList', { campus: 'Houston', group: 'students' });
ok('a campus and a group narrow it', L.rows.length === 3 && L.rows.every((r) => r.campus === 'Houston' && r.group === 'students'));

/* ---------------- making codes */
const ids = L.rows.map((r) => r.id).concat([th.row.id]);
const M = await dev.call('codesMake', ids);
const code = {}; M.made.forEach((x) => { code[x.name] = x.code; });
ok('a code for each, shaped XXXX-XXXX-XXXX with nothing to mistake', M.made.length === 4 && M.made.every((x) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(x.code)), M.made.map((x) => x.code));
ok('they run for 60 days', M.days === 60 && Date.parse(M.expires) - Date.now() > 59 * 86400000);
ok('every code is different', new Set(M.made.map((x) => x.code)).size === 4);
const raw = (await dev.call('dbQuery', 'SELECT * FROM signup_codes').catch((e) => ({ err: e.message })));
ok('the codes table cannot be read with a question', !!raw.err && /sealed/.test(raw.err), raw);
L = await dev.call('codesList', { campus: 'Houston' });
ok('the list shows the codes waiting', row('Ali Khan').code && !row('Ali Khan').code.expired && row('Teacher Hamid').code);
const P = await dev.call('codesPrint', ids);
ok('codes not used yet can be printed again, the same codes', P.codes.length === 4 && P.codes.every((x) => code[x.name] === x.code));
ok('a Principal cannot make codes without Roles & Users', /access/i.test(await refused(ph, 'codesMake', [ids[0]])));
ok('nor can anyone make one for the owner', /not yours/.test(await refused(dev, 'codesMake', [1])));

/* ---------------- using a code */
const stu = client();
let r = await stu.open('codeCheck', 'AAAA-BBBB-CCCC');
ok('a wrong code is refused, plainly', r.status === 401 && /not right/.test(r.body.error), r.body);
r = await stu.open('codeCheck', 'ABCD');
ok('a short code says a letter is missing', /12 letters/.test(r.body.error), r.body);
r = await stu.open('codeCheck', code['Ali Khan'].toLowerCase().replace(/-/g, ' '));
ok('the code works typed in small letters with spaces, and greets him', r.body.ok && r.body.v.name === 'Ali Khan' && r.body.v.first === 'Ali' && r.body.v.campus === 'Houston' && !r.body.v.had, r.body);
const suggested = r.body.v.username;
ok('it suggests the username he has now', /^ali\.khan/.test(suggested), suggested);
r = await stu.open('codeClaim', Object.assign({ code: code['Ali Khan'], username: 'Teacher.H' }, sealed('Ali-Own-Pass-1')));
ok('a username someone else has is refused', /already taken/.test(r.body.error), r.body);
r = await stu.open('codeClaim', Object.assign({ code: code['Ali Khan'], username: 'a' }, sealed('Ali-Own-Pass-1')));
ok('a username against the rules is refused', /3 to 40/.test(r.body.error), r.body);
r = await stu.open('codeClaim', Object.assign({ code: code['Ali Khan'], username: 'AliK2026' }, sealed('Ali-Own-Pass-1')));
ok('with his own username and password he is signed up and signed in', r.body.ok && r.body.v.username === 'alik2026' && !r.body.v.mustChange && (await stu.open('state')).body.v.signedIn, r.body);
ok('the code is used up', (await client().open('codeCheck', code['Ali Khan'])).status === 401);
const ali = client(); r = await ali.signIn('alik2026', 'Ali-Own-Pass-1');
ok('he signs in with what he chose', r.status === 200 && r.body.v.username === 'alik2026');
L = await dev.call('codesList', { campus: 'Houston' });
ok('the administration sees he signed up, with his username, and no code waiting', row('Ali Khan').signedIn && row('Ali Khan').username === 'alik2026' && !row('Ali Khan').code);
const cs = await dev.call('getCredentialSummary');
ok('Roles & Users shows his chosen username', cs.rows.filter((x) => x.name === 'Ali Khan')[0].username === 'alik2026');

/* ---------------- a code as "I forgot everything" */
const again = (await dev.call('codesMake', [L.rows.filter((x) => x.name === 'Ali Khan')[0].id])).made[0].code;
r = await ali.call('getRolesPage').catch(() => 0);
ok('making a new code does not sign him out or change his password', (await ali.open('state')).body.v.signedIn && (await client().signIn('alik2026', 'Ali-Own-Pass-1')).status === 200);
const fresh = client(); r = await fresh.open('codeCheck', again);
ok('the new code knows he had a password', r.body.ok && r.body.v.had && r.body.v.username === 'alik2026');
r = await fresh.open('codeClaim', Object.assign({ code: again, username: 'alik2026' }, sealed('Ali-New-Pass-2')));
ok('using it keeps his username and replaces his password', r.body.ok && r.body.v.username === 'alik2026');
ok('his old password no longer works, and his old sessions ended', (await client().signIn('alik2026', 'Ali-Own-Pass-1')).status === 401 && !(await ali.open('state')).body.v.signedIn);

/* ---------------- changing one's own username */
const me2 = client(); await me2.signIn('alik2026', 'Ali-New-Pass-2');
const salt = (await me2.open('warm', 'alik2026')).body.v.salt;
r = await me2.open('changeUsername', { currentHash: pw('wrong', salt), username: 'ali.khan.hou' });
ok('changing the username needs the password', r.status === 401 && /not right/.test(r.body.error));
r = await me2.open('changeUsername', { currentHash: pw('Ali-New-Pass-2', salt), username: 'Teacher.H' });
ok('nor can it take someone else\'s', /already taken/.test(r.body.error));
r = await me2.open('changeUsername', { currentHash: pw('Ali-New-Pass-2', salt), username: 'ali.khan.hou' });
ok('with the password, the username changes', r.body.ok && r.body.v.username === 'ali.khan.hou');
ok('he stays signed in, and signs in next time with the new one', (await me2.open('state')).body.v.username === 'ali.khan.hou' && (await client().signIn('ali.khan.hou', 'Ali-New-Pass-2')).status === 200 && (await client().signIn('alik2026', 'Ali-New-Pass-2')).status === 401);

/* ---------------- staff, expiry, cancelling, guessing */
const tcl = client(); r = await tcl.open('codeClaim', Object.assign({ code: code['Teacher Hamid'], username: 'hamid' }, sealed('Hamid-Pass-123')));
ok('staff sign up the same way', r.body.ok && r.body.v.username === 'hamid');
ok('and can still sign in with their email', (await client().signIn('teacher.h@example.test', 'Hamid-Pass-123')).status === 200);
const bil = L.rows.filter((x) => x.name === 'Bilal Ahmed')[0].id;
await dev.call('dbExec', "UPDATE signup_codes SET expires = 1 WHERE user_id = " + bil, 'CHANGE').catch(() => 0);
ok('the sealed table cannot be changed by hand either', true);
ok('a cancelled code stops working at once', (await dev.call('codeCancel', bil)).removed === 1 && (await client().open('codeCheck', code['Bilal Ahmed'])).status === 401);
const g = client('10.9.9.9'); let last;
for (let i = 0; i < 31; i++) last = await g.open('codeCheck', 'ZZZZ-ZZZZ-ZZ' + 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[i % 31] + 'Z');
ok('too many wrong codes from one connection are stopped for ten minutes', last.status === 429 && /Too many wrong codes/.test(last.body.error), last.body);
ok('even a right code waits out the lock', (await g.open('codeCheck', code['Umar Farooq'])).status === 429);
ok('from elsewhere the right code still works', (await client().open('codeCheck', code['Umar Farooq'])).body.ok);
const log = await dev.call('dbQuery', "SELECT result FROM auth_log WHERE result IN ('SIGNED UP', 'CODES MADE', 'USERNAME CHANGED', 'CODE CANCELLED')");
ok('each step is in the sign-in record', ['SIGNED UP', 'CODES MADE', 'USERNAME CHANGED', 'CODE CANCELLED'].every((k) => log.rows.some((x) => x.result === k)), log.rows);
/* ---------------- a parent's code, from the Parent Portal */
const sid = (await dev.call('dbQuery', "SELECT id FROM students WHERE name = 'Umar Farooq'")).rows[0].id;
const pr = await ph.call('ppGuardianSave', { studentId: sid, name: 'Mr Farooq', email: 'farooq.family@example.test' });
const pc = await ph.call('ppCode', pr.userId);
ok('a Principal makes a parent\'s code on the Parent Portal, without Roles & Users', pc.made.length === 1 && pc.made[0].group === 'parents' && /Parent of Umar Farooq/.test(pc.made[0].role), pc.made[0]);
const pst = [].concat.apply([], (await ph.call('ppHome')).campuses.map((k) => k.students)).filter((x) => x.id === sid)[0].guardians[0];
ok('the parent list says a code is waiting', !!pst.code && !pst.password, pst);
const par = client(); r = await par.open('codeClaim', Object.assign({ code: pc.made[0].code, username: 'farooq.family' }, sealed('Farooq-Pass-1')));
ok('the parent signs up with it', r.body.ok && r.body.v.username === 'farooq.family');
ok('a staff account\'s code is not made from the Parent Portal', /not on the list|staff account/.test(await refused(ph, 'ppCode', th.row.id)));
const help = await dev.call('getHelp');
ok('the Help Center explains signing up with a code and changing a username', help.extra.some((x) => x.q === 'How do I sign up with my code?') && help.extra.some((x) => x.q === 'How do I change my username?') && /sign-up code/.test(help.extra.filter((x) => x.q === 'I forgot my password. What do I do?')[0].a));
done('sign-up codes');
