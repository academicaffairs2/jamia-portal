// The server's rules, called directly against a clean local copy (start one with test/serve.sh).
import { BASE, SECRET, ok, done, client, sealed, pw, newSalt } from './lib.mjs';

const dev = client();
let r;

// ---------- before anyone exists
r = await dev.open('state'); ok('a new site asks to be set up', r.body.ok && r.body.v.setup === true && r.body.v.signedIn === false, r.body);
r = await fetch(BASE + '/api/open/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
ok('a request without the page\'s own header is refused', r.status === 403);
r = await fetch(BASE + '/api/open/state', { method: 'POST', headers: { 'content-type': 'application/json', 'x-jtm': '1', origin: 'https://evil.example' }, body: '{}' });
ok('a request from another site is refused', r.status === 403);
r = await fetch(BASE + '/api/open/state'); ok('only POST is answered', r.status === 404);
r = await dev.post('/api/open/nothing', {}); ok('an unknown open call is not found', r.status === 404);
r = await dev.post('/api/call', { fn: 'boot', args: [] }); ok('nothing can be called before setup', r.status === 401 && r.body.code === 'setup', r.body);
r = await fetch(BASE + '/api/call', { method: 'POST', headers: { 'content-type': 'application/json', 'x-jtm': '1' }, body: '{not json' }); ok('a body that cannot be read is refused politely', r.status === 400);

// ---------- setup
const first = sealed('Developer-Pass-1');
{ const x = client('10.9.9.1');
  for (let i = 0; i < 5; i++) r = await x.open('setup', Object.assign({ code: 'wrong', name: 'Dev One', username: 'dev' }, first));
  ok('a wrong secret phrase is refused', r.status === 403, r.body);
  r = await x.open('setup', Object.assign({ code: SECRET, name: 'Dev One', username: 'dev' }, first));
  ok('five wrong phrases shut that address out for a while, even with the right one', r.status === 429, r.body); }
r = await dev.open('setup', Object.assign({ code: SECRET, name: 'D', username: 'dev' }, first)); ok('a name is needed', r.status === 400 && /name/.test(r.body.error));
r = await dev.open('setup', Object.assign({ code: SECRET, name: 'Dev One', username: 'a b' }, first)); ok('a username has no spaces', r.status === 400 && /username/.test(r.body.error));
r = await dev.open('setup', { code: SECRET, name: 'Dev One', username: 'dev', clientSalt: 'zz', clientHash: 'plain password' }); ok('a password that was not hashed by the page is refused', r.status === 400);
r = await dev.open('setup', Object.assign({ code: SECRET, name: 'Dev One', username: 'Dev', email: 'DEV@example.test' }, first));
ok('the first account is made and signed in', r.status === 200 && r.body.v.ok && /^sid=[0-9a-f]{64}$/.test(dev.cookie) && /HttpOnly/.test(r.setCookie) && /SameSite=Lax/.test(r.setCookie), [r.body, r.setCookie]);
r = await client().open('setup', Object.assign({ code: SECRET, name: 'Dev Two', username: 'dev2' }, first)); ok('setup works only once', r.status === 409, r.body);
r = await dev.open('state'); ok('state: signed in', r.body.v.signedIn === true && r.body.v.name === 'Dev One' && r.body.v.username === 'dev' && r.body.v.mustChange === false, r.body);

// ---------- who am I
const b = await dev.call('boot');
ok('boot: the first account is the Developer', b.me.dev === true && b.me.level === 1 && b.me.isOwner === true && b.me.realOwner === true && b.me.roles.join() === 'Developer' && b.me.email === 'dev@example.test', b.me);
ok('boot: every page is open to the Developer', b.tabs.length === 19 && b.tabs.every((t) => b.me.tabs[t] === 'edit'));
ok('boot: every switch is on for the Developer', Object.keys(b.me.features).length === 21 && Object.values(b.me.features).every(Boolean));
ok('boot: the menu, the campuses with their time zones, the site', b.menu.length === 4 && b.menu[0].items[0] === 'Planner' && b.campuses.map((x) => x.name).join() === 'Houston,Baltimore,Sacramento,Chicago' && b.campuses[1].tz === 'America/New_York' && b.site.name === 'Jamia tul Madinah Portal', [b.menu, b.campuses]);
ok('a call that is not registered cannot be made', /does not know that request/.test(await dev.why('dropEverything')));
ok('nor can a built-in name be used as one', /does not know that request/.test(await dev.why('constructor')) && /does not know that request/.test(await dev.why('__proto__')));

// ---------- the database page: tables
const t = await dev.call('dbTables');
const names = t.tables.map((x) => x.name);
ok('the Database page lists every table with what it is for', ['audit', 'auth_log', 'campuses', 'creds', 'meta', 'role_access', 'role_features', 'roles', 'sessions', 'settings', 'throttle', 'user_roles', 'users'].every((n) => names.indexOf(n) > -1) && t.tables.every((x) => x.about), names);
ok('22 roles were seeded, in rank order', t.tables.find((x) => x.name === 'roles').rows === 22 && t.tables.find((x) => x.name === 'users').rows === 1, t.tables.find((x) => x.name === 'roles'));
ok('sealed tables show no secret columns', t.tables.find((x) => x.name === 'creds').cols.map((x) => x.name).join() === 'user_id,must_change,failed,locked_until,updated_at' && t.tables.find((x) => x.name === 'sessions').cols.every((x) => x.name !== 'id_hash'));
let rows = await dev.call('dbRows', 'roles', {});
ok('a table opens a page at a time', rows.rows.length === 22 && rows.total === 22 && rows.rows[0].name === 'Developer' && rows.rows[0]._id > 0 && rows.cols.some((x) => x.name === 'level'));
rows = await dev.call('dbRows', 'roles', { find: 'houston' }); ok('find looks in every column', rows.total === 6 && rows.rows.every((x) => /Houston/.test(x.name)), rows.total);
rows = await dev.call('dbRows', 'roles', { col: 'level', is: '4', sort: 'name', dir: 'desc' }); ok('one column can be narrowed to a value, and sorted', rows.total === 3 && rows.rows[0].name === 'Principal (Jamia tul Madinah Sacramento)', rows.rows.map((x) => x.name));
rows = await dev.call('dbRows', 'roles', { find: '100%_' }); ok('a find with % or _ in it is taken as text', rows.total === 0);
ok('a table that does not exist is refused', /no table called/.test(await dev.why('dbRows', 'nothing', {})) && /no table called/.test(await dev.why('dbRows', 'roles; DROP TABLE users', {})) && /no table called/.test(await dev.why('dbRows', 'sqlite_master', {})));
rows = await dev.call('dbRows', 'creds', {}); ok('creds: the line is there, the hash is not', rows.rows.length === 1 && !('hash' in rows.rows[0]) && !('salt' in rows.rows[0]) && !('client_salt' in rows.rows[0]) && rows.guard === 'secret', rows.rows[0]);
rows = await dev.call('dbRows', 'sessions', {}); ok('sessions: no session id is shown', rows.rows.length === 1 && !('id_hash' in rows.rows[0]));

// ---------- the database page: changing lines
const houston = (await dev.call('dbRows', 'campuses', { find: 'Houston' })).rows[0];
let ch = await dev.call('dbSaveRow', 'campuses', houston._id, { tz: 'America/Denver' });
ok('a cell is changed', ch.ok && ch.row.tz === 'America/Denver' && ch.undo > 0, ch);
ok('and the change shows at once in the portal', (await dev.call('boot')).campuses[0].tz === 'America/Denver');
let h = await dev.call('dbHistory', 1);
ok('it is recorded with before and after', h.rows[0].action === 'update' && h.rows[0].table === 'campuses' && h.rows[0].before.tz === 'America/Chicago' && h.rows[0].after.tz === 'America/Denver' && h.rows[0].canUndo === true && h.rows[0].by === 'Dev One', h.rows[0]);
await dev.call('dbUndo', ch.undo);
ok('undo puts it back', (await dev.call('dbRows', 'campuses', { find: 'Houston' })).rows[0].tz === 'America/Chicago' && /already been undone/.test(await dev.why('dbUndo', ch.undo)));
ok('a number column refuses text', /whole numbers/.test(await dev.why('dbSaveRow', 'campuses', houston._id, { sort: 'first' })));
ok('a column that must be filled refuses empty', /cannot be left empty/.test(await dev.why('dbSaveRow', 'campuses', houston._id, { sort: '' })));
ok('a column that does not exist is refused', /no column called/.test(await dev.why('dbSaveRow', 'campuses', houston._id, { 'tz = \'x\' --': 'y' })));
ok('a value that must be unique refuses a copy', /already used by another line/.test(await dev.why('dbSaveRow', 'campuses', houston._id, { name: 'Baltimore' })));
ok('a line that is gone is reported', /no longer there/.test(await dev.why('dbSaveRow', 'campuses', 99999, { tz: 'UTC' })));
let add = await dev.call('dbAddRow', 'campuses', { name: 'Dallas', tz: 'America/Chicago', sort: 50 });
ok('a line is added, defaults filled in', add.row.name === 'Dallas' && add.row.active === 1 && add.row.id > 0, add.row);
await dev.call('dbUndo', add.undo); ok('undoing an add removes it', (await dev.call('dbRows', 'campuses', { find: 'Dallas' })).total === 0);
add = await dev.call('dbAddRow', 'campuses', { name: 'Dallas', tz: 'America/Chicago', sort: 50 });
let del = await dev.call('dbDeleteRow', 'campuses', add.row._id);
ok('a line is removed', del.ok && (await dev.call('dbRows', 'campuses', { find: 'Dallas' })).total === 0);
await dev.call('dbUndo', del.undo);
const back = (await dev.call('dbRows', 'campuses', { find: 'Dallas' })).rows[0];
ok('undoing a removal puts the same line back', back && back._id === add.row._id && back.sort === 50 && back.tz === 'America/Chicago', back);
await dev.call('dbDeleteRow', 'campuses', back._id);
ok('logs and bookkeeping can only be read', /can only be read/.test(await dev.why('dbSaveRow', 'audit', 1, { note: 'x' })) && /can only be read/.test(await dev.why('dbDeleteRow', 'auth_log', 1)) && /can only be read/.test(await dev.why('dbAddRow', 'meta', { k: 'x', v: 'y' })) && /can only be read/.test(await dev.why('dbSaveRow', 'meta', 1, { v: '0' })));
ok('a sealed table cannot be added to or changed', /sealed/.test(await dev.why('dbAddRow', 'creds', { user_id: 5 })) && /sealed/.test(await dev.why('dbSaveRow', 'creds', 1, { must_change: 0 })) && /sealed/.test(await dev.why('dbImport', 'sessions', [{ user_id: 1 }])));

// ---------- the database page: questions and changes written as SQL
let q = await dev.call('dbQuery', 'SELECT level, COUNT(*) AS n FROM roles GROUP BY level ORDER BY level;');
ok('a question is answered', q.cols.join() === 'level,n' && q.rows.length === 10 && q.rows[3].n === 3 && q.more === false, q);
q = await dev.call('dbQuery', 'WITH x AS (SELECT name FROM campuses) SELECT * FROM x -- a note'); ok('WITH works, a note is ignored', q.rows.length === 4);
ok('a question may not change anything', /only read/.test(await dev.why('dbQuery', 'SELECT 1; DELETE FROM users')) || /One statement/.test(await dev.why('dbQuery', 'SELECT 1; DELETE FROM users')));
ok('nor hide a change inside itself', /starts with SELECT/.test(await dev.why('dbQuery', 'DELETE FROM users')) && /only read/.test(await dev.why('dbQuery', 'WITH x AS (SELECT 1) DELETE FROM users')) && /only read/.test(await dev.why('dbQuery', 'SELECT * FROM pragma_table_info(\'users\'); PRAGMA x')) === false);
ok('a question cannot reach the sealed tables', /sealed/.test(await dev.why('dbQuery', 'SELECT * FROM creds')) && /sealed/.test(await dev.why('dbQuery', 'SELECT u.name, (SELECT hash FROM CREDS WHERE user_id = u.id) FROM users u')) && /sealed/.test(await dev.why('dbQuery', 'SELECT * FROM "sessions"')));
ok('a mistake in a question is explained', /no table called "nowhere"/.test(await dev.why('dbQuery', 'SELECT * FROM nowhere')) && /not written correctly/.test(await dev.why('dbQuery', 'SELECT FROM WHERE')));
ok('a semicolon inside quotes is only text', (await dev.call('dbQuery', "SELECT 'a;b' AS x")).rows[0].x === 'a;b');
ok('a change needs the word CHANGE', /Type CHANGE to run it/.test(await dev.why('dbExec', "UPDATE campuses SET sort = 5 WHERE name = 'Chicago'", '')));
let ex = await dev.call('dbExec', "UPDATE campuses SET sort = 5 WHERE name = 'Chicago'", 'CHANGE');
ok('with it, the change runs and says how many lines', ex.changed === 1 && (await dev.call('boot')).campuses[0].name === 'Chicago');
ok('a change with no WHERE needs CHANGE EVERY LINE', /CHANGE EVERY LINE/.test(await dev.why('dbExec', 'UPDATE campuses SET active = 1', 'CHANGE')));
ex = await dev.call('dbExec', 'UPDATE campuses SET active = 1', 'CHANGE EVERY LINE'); ok('and runs with it', ex.changed === 4);
await dev.call('dbExec', "UPDATE campuses SET sort = 40 WHERE name = 'Chicago'", 'CHANGE');
ok('the shape of the tables is never changed from the page', /shape of the tables/.test(await dev.why('dbExec', 'DROP TABLE users', 'CHANGE')) && /shape of the tables/.test(await dev.why('dbExec', 'ALTER TABLE users ADD COLUMN x', 'CHANGE')) && /shape of the tables/.test(await dev.why('dbExec', 'INSERT INTO campuses (name) VALUES (\'x\'); DROP TABLE users', 'CHANGE')) === false);
ok('two statements in one are refused', /One statement/.test(await dev.why('dbExec', "INSERT INTO campuses (name) VALUES ('x'); DELETE FROM users", 'CHANGE')));
ok('a change may not touch the portal\'s own tables', /keeps for itself/.test(await dev.why('dbExec', 'DELETE FROM audit WHERE id > 0', 'CHANGE')) && /keeps for itself/.test(await dev.why('dbExec', "UPDATE creds SET hash = 'x' WHERE user_id = 1", 'CHANGE')) && /keeps for itself/.test(await dev.why('dbExec', 'DELETE FROM sessions WHERE user_id = 1', 'CHANGE')) && /keeps for itself/.test(await dev.why('dbExec', "UPDATE campuses SET name = (SELECT hash FROM creds) WHERE id = 1", 'CHANGE')));
h = await dev.call('dbHistory', 1); ok('a written change is recorded with its statement', h.rows.some((x) => x.action === 'sql' && /UPDATE campuses SET active = 1/.test(x.note) && x.canUndo === false));

// ---------- the database page: copies out, lines in
let exp = await dev.call('dbExport', 'campuses', 0);
ok('a table is copied out as CSV', exp.head === 'id,name,tz,sort,active,number,id_next' && exp.text.split('\n').length === 4 && /Houston,America\/Chicago/.test(exp.text) && exp.done === true, exp);
ok('a sealed table cannot be copied out', /sealed/.test(await dev.why('dbExport', 'creds', 0)));
await dev.call('dbSaveRow', 'campuses', houston._id, { name: '=HYPERLINK("x")' });
ok('a cell that would run as a formula in a spreadsheet is defused in the copy', /'=HYPERLINK/.test((await dev.call('dbExport', 'campuses', 0)).text));
await dev.call('dbSaveRow', 'campuses', houston._id, { name: 'Houston' });
let imp = await dev.call('dbImport', 'settings', [{ key: 'Session Hours', value: '6' }, { key: 'Idle Minutes', value: '60' }]);
ok('lines are put in', imp.added === 2 && (await dev.call('dbRows', 'settings', {})).total === 2);
ok('an import that would fail part-way adds nothing', /Nothing was added/.test(await dev.why('dbImport', 'settings', [{ key: 'New One', value: '1' }, { key: 'Session Hours', value: '9' }])) && (await dev.call('dbRows', 'settings', {})).total === 2);
ok('more than 200 lines at once is refused', /At most 200/.test(await dev.why('dbImport', 'settings', Array.from({ length: 201 }, (x, i) => ({ key: 'k' + i, value: '' })))));

// ---------- more people, made through the database page and given passwords
async function person(name, username, roleName, extra) {
  const u = await dev.call('dbAddRow', 'users', Object.assign({ email: username + '@example.test', username: username, name: name, created_at: '2026-12-10T00:00:00Z' }, extra || {}));
  for (const rn of [].concat(roleName)) {
    const role = (await dev.call('dbQuery', "SELECT id FROM roles WHERE name = '" + rn.replace(/'/g, "''") + "'")).rows[0];
    await dev.call('dbAddRow', 'user_roles', { user_id: u.row.id, role_id: role.id });
  }
  return u.row;
}
const P = 'Principal (Jamia tul Madinah Houston)', T = 'Teacher (Jamia tul Madinah Houston)', S = 'Student (Jamia tul Madinah Houston)', SUP = 'Jamia tul Madinah USA Supervisor', TB = 'Teacher (Jamia tul Madinah Baltimore)';
await person('Sup One', 'sup', SUP); await person('Principal H', 'ph', P, { campus: 'Houston' }); await person('Teacher H', 'th', T, { campus: 'Houston' });
await person('Teacher B', 'tb', TB, { campus: 'Baltimore' }); await person('Bilal One', 'bilal', S, { campus: 'Houston', program: 'Jamia', grade: '1st Grade' });
await person('Two Roles', 'two', [P, T], { campus: 'Houston' });
ok('someone with no password cannot sign in', (await client().signIn('ph', 'anything')).status === 401);
for (const u of ['sup', 'ph', 'th', 'tb', 'bilal', 'two']) await dev.call('setUserPassword', u + '@example.test', sealed('Temp-Pass-1'), '', u !== 'two');
const cs = await dev.call('getCredentialSummary');
ok('the summary says who has a password and who must change it', cs.rows.length === 7 && cs.rows.find((x) => x.username === 'ph').mustChange === true && cs.rows.find((x) => x.username === 'two').mustChange === false && cs.rows.every((x) => x.hasPassword), cs.rows);

// ---------- signing in
const ph = client();
r = await ph.signIn('ph', 'Wrong-Pass'); ok('a wrong password is refused, with the same words as an unknown name', r.status === 401 && r.body.error === 'That username or password is not right.' && (await client().signIn('nobody', 'x')).body.error === r.body.error, r.body);
r = await ph.signIn('PH', 'Temp-Pass-1'); ok('the right one signs in, whatever the capitals of the username', r.status === 200 && r.body.v.mustChange === true && r.body.v.name === 'Principal H', r.body);
ok('a temporary password must be changed before anything else', /Choose a new password first/.test(await ph.why('boot')));
{ const cur = (await ph.open('warm', 'ph')).body.v.salt, ns = newSalt();
  r = await ph.open('changePassword', { currentHash: pw('nope', cur), clientSalt: ns, clientHash: pw('New-Pass-22', ns) }); ok('changing needs the current password', r.status === 401, r.body);
  r = await ph.open('changePassword', { currentHash: pw('Temp-Pass-1', cur), clientSalt: cur, clientHash: pw('Temp-Pass-1', cur) }); ok('the new password must differ', r.status === 400 && /different/.test(r.body.error), r.body);
  const other = client(); await other.signIn('ph', 'Temp-Pass-1');
  r = await ph.open('changePassword', { currentHash: pw('Temp-Pass-1', cur), clientSalt: ns, clientHash: pw('New-Pass-22', ns) }); ok('the password is changed', r.status === 200 && r.body.v.ok, r.body);
  ok('and every other device is signed out', (await other.open('state')).body.v.signedIn === false && (await ph.open('state')).body.v.signedIn === true && (await ph.open('state')).body.v.mustChange === false);
  ok('the old password no longer works, the new one does', (await client().signIn('ph', 'Temp-Pass-1')).status === 401 && (await client().signIn('ph', 'New-Pass-22')).status === 200); }
ok('by email works as well as by username', (await client().signIn('ph@example.test', 'New-Pass-22')).status === 200);
{ const a = (await client().open('warm', 'nobody-at-all')).body.v.salt, b2 = (await client().open('warm', 'nobody-at-all')).body.v.salt, real = (await client().open('warm', 'ph')).body.v.salt;
  ok('asking for a name that does not exist looks the same as one that does', /^[0-9a-f]{32}$/.test(a) && a === b2 && /^[0-9a-f]{32}$/.test(real) && a !== real); }
{ const x = client(); for (let i = 0; i < 4; i++) await x.signIn('th', 'bad' + i);
  r = await x.signIn('th', 'bad5'); ok('five wrong tries lock the account', r.status === 423 && /locked for 15 minutes/.test(r.body.error) && /Ask your Principal/.test(r.body.error), r.body);
  r = await client().signIn('th', 'Temp-Pass-1'); ok('the right password does not open a locked account', r.status === 423, r.body);
  ok('the summary shows the lock', /until/.test((await dev.call('getCredentialSummary')).rows.find((u) => u.username === 'th').locked));
  await dev.call('unlockUser', 'th@example.test');
  ok('unlocking lets them in again', (await client().signIn('th', 'Temp-Pass-1')).status === 200); }
{ const x = client('10.7.7.7'); let last;
  for (let i = 0; i < 31; i++) last = await x.signIn('ghost' + i, 'x');
  ok('thirty wrong tries from one address shut that address out', last.status === 429, last.body);
  ok('and only that address', (await client().signIn('ph', 'New-Pass-22')).status === 200); }
await dev.call('dbSaveRow', 'users', (await dev.call('dbRows', 'users', { find: 'tb@' })).rows[0]._id, { active: 0 });
r = await client().signIn('tb', 'Temp-Pass-1'); ok('an account that is switched off is refused', r.status === 403 && /switched off/.test(r.body.error), r.body);

// ---------- what each role may do
const sup = client(); await sup.signIn('sup', 'Temp-Pass-1');
{ const cur = (await sup.open('warm', 'sup')).body.v.salt, ns = newSalt(); await sup.open('changePassword', { currentHash: pw('Temp-Pass-1', cur), clientSalt: ns, clientHash: pw('Sup-Pass-333', ns) }); }
const sb = await sup.call('boot');
ok('the Supervisor: level 2, every campus, Jamia only, Roles & Users to look at', sb.me.level === 2 && sb.me.campuses.length === 0 && sb.me.programs.join() === 'Jamia' && sb.me.tabs['Roles & Users'] === 'view' && sb.me.tabs['Rosters'] === 'edit' && sb.me.dev === false && sb.me.isOwner === false, sb.me);
ok('the Database page is the Developer\'s alone', /Only the Developer/.test(await sup.why('dbTables')) && /Only the Developer/.test(await sup.why('dbRows', 'users', {})) && /Only the Developer/.test(await sup.why('dbQuery', 'SELECT 1')) && /Only the Developer/.test(await sup.why('dbExec', 'DELETE FROM users', 'CHANGE EVERY LINE')));
ok('a page a role can only view cannot be changed through it', /only view Roles & Users/.test(await sup.why('setUserPassword', 'bilal@example.test', sealed('x'), '', true)));
const pb = await ph.call('boot');
ok('a Principal: level 4, their campus, no Roles & Users', pb.me.level === 4 && pb.me.campuses.join() === 'Houston' && pb.me.tabs['Roles & Users'] === 'none' && pb.me.tabs['Campus Status'] === 'edit' && pb.me.features['periods.allAssigned'] === true && pb.me.features['settings.holidays'] === false, pb.me);
ok('a page a role does not have is refused', /do not have access to Roles & Users/.test(await ph.why('getCredentialSummary')));
const st = client(); await st.signIn('bilal', 'Temp-Pass-1');
{ const cur = (await st.open('warm', 'bilal')).body.v.salt, ns = newSalt(); await st.open('changePassword', { currentHash: pw('Temp-Pass-1', cur), clientSalt: ns, clientHash: pw('Student-Pass-9', ns) }); }
const stb = await st.call('boot');
ok('a student: own rows only, their year, no announcements or reports', stb.me.level === 8 && stb.me.rowScope === 'own' && stb.me.grade === '1st Grade' && stb.me.tabs['Announcements'] === 'none' && stb.me.tabs['Progress Reports'] === 'none' && stb.me.tabs['Gradebook'] === 'view' && stb.me.features['programs.tools'] === false, stb.me);

// ---------- several roles: one at a time
const two = client(); await two.signIn('two', 'Temp-Pass-1');
let tw = await two.call('boot');
ok('someone with two roles opens in the higher one and may choose', tw.me.roles.join() === P && tw.me.roleChoices.join('|') === P + '|' + T && tw.me.activeRole === P && tw.me.level === 4, tw.me);
await two.call('setActiveRole', T); tw = await two.call('boot');
ok('working as the lower role gives that role\'s world', tw.me.roles.join() === T && tw.me.level === 5 && tw.me.tabs['Campus Status'] === 'none' && tw.me.realRoles.length === 2, tw.me);
ok('only one of their own roles can be chosen', /not one of your roles/.test(await two.why('setActiveRole', 'Developer')));
await two.call('setActiveRole', P);

// ---------- previews
ok('previewing needs the Roles & Users page', /needs access to Roles & Users/.test(await ph.why('previewAs', T)));
ok('a role that does not exist cannot be previewed', /not in the list of roles/.test(await dev.why('previewAs', 'Nobody')));
let pv = await dev.call('previewAs', T); let pvb = await dev.call('boot');
ok('the Developer previews a role: its pages, its campus, no master key', pv.previewing === T && pvb.me.previewing === T && pvb.me.level === 5 && pvb.me.realOwner === true && pvb.me.dev === false && pvb.me.campuses.join() === 'Houston' && pvb.me.tabs['Roles & Users'] === 'none', pvb.me);
ok('nothing can be changed through a preview', /Only the Developer/.test(await dev.why('dbSaveRow', 'campuses', houston._id, { sort: 1 })) && /do not have access/.test(await dev.why('setUserPassword', 'bilal@example.test', sealed('x'), '', true)) && /Leave the preview first/.test(await dev.why('setActiveRole', 'Developer')));
ok('the Database page is closed during a preview', /Only the Developer/.test(await dev.why('dbTables')));
await dev.call('previewAs', ''); ok('leaving the preview gives everything back', (await dev.call('boot')).me.dev === true);
pv = await dev.call('previewAsUser', 'bilal@example.test'); pvb = await dev.call('boot');
ok('previewing a person: their name, their rows, their year', /^Bilal One \(Student/.test(pv.previewing) && pvb.me.email === 'bilal@example.test' && pvb.me.realEmail === 'dev@example.test' && pvb.me.rowScope === 'own' && pvb.me.grade === '1st Grade', pvb.me);
await dev.call('previewAsUser', '');
ok('a person who is not on the list cannot be previewed', /not on the people list/.test(await dev.why('previewAsUser', 'nobody@example.test')));
ok('the Supervisor may preview a role below, not one beside or above', (await sup.call('previewAs', P)).previewing === P && (await sup.call('previewAs', '')).previewing === '' && /only preview the roles you oversee/.test(await sup.why('previewAs', 'Developer')) && /only preview the roles you oversee/.test(await sup.why('previewAs', SUP)));
ok('and a person below, not the Developer', /Principal H/.test((await sup.call('previewAsUser', 'ph@example.test')).previewing) && (await sup.call('previewAsUser', '')).previewing === '' && /only preview people in the roles you oversee/.test(await sup.why('previewAsUser', 'dev@example.test')));
ok('a preview left running is judged as the real person when a new one is asked for', (await sup.call('previewAs', T)).previewing === T && (await sup.call('previewAs', P)).previewing === P && (await sup.call('previewAs', '')).previewing === '');
await dev.call('saveTheme', 'dark'); ok('the theme is kept', (await dev.call('boot')).me.theme === 'dark' && (await dev.call('saveTheme', 'purple')).theme === '');

// ---------- how long a sign-in lasts
{ const x = client(); await x.signIn('two', 'Temp-Pass-1'); x.idle = 59 * 60000;
  ok('59 minutes without the person doing anything: still in', (await x.call('boot')).me.name === 'Two Roles');
  x.idle = 61 * 60000; const w = await x.why('boot');
  ok('61 minutes: signed out, and told why', /away for a while/.test(w) && /401 signin/.test(w), w);
  x.idle = 0; ok('and the session is gone for good', /Sign in to continue/.test(await x.why('boot'))); }
{ const x = client(); await x.signIn('two', 'Temp-Pass-1');
  const sid = (await dev.call('dbRows', 'sessions', { sort: 'created', dir: 'desc' })).rows[0];
  await dev.call('dbDeleteRow', 'sessions', sid._id);
  ok('removing a session line signs that browser out', /Sign in to continue/.test(await x.why('boot')));
  ok('a removed sealed line cannot be put back', (await dev.call('dbHistory', 1)).rows.find((y) => y.table === 'sessions').canUndo === false); }
{ const x = client(); await x.signIn('two', 'Temp-Pass-1');
  await dev.call('dbExec', "UPDATE settings SET value = '1' WHERE key = 'Session Hours'", 'CHANGE');
  const y = client(); r = await y.signIn('two', 'Temp-Pass-1');
  ok('Session Hours is a setting: a new sign-in follows it', /Max-Age=3600/.test(r.setCookie), r.setCookie);
  await dev.call('dbExec', "UPDATE settings SET value = '6' WHERE key = 'Session Hours'", 'CHANGE'); }
await dev.call('setUserPassword', 'two@example.test', sealed('Another-Pass-5'), 'two.roles', false);
ok('a reset ends that person\'s sessions and may rename them', /Sign in to continue/.test(await two.why('boot')) && (await client().signIn('two.roles', 'Another-Pass-5')).status === 200 && (await client().signIn('two', 'Another-Pass-5')).status === 401);
{ const w = await dev.why('setUserPassword', 'two@example.test', sealed('Another-Pass-5'), 'sup', false); ok('a username already in use is refused', /already taken/.test(w), w); }
await dev.call('clearUserPassword', 'two@example.test'); ok('a cleared password lets nobody in', (await client().signIn('two.roles', 'Another-Pass-5')).status === 401 && /your own password/.test(await dev.why('clearUserPassword', 'dev@example.test')));
r = await dev.open('logout'); ok('signing out ends the session', r.body.v.ok && (await dev.open('state')).body.v.signedIn === false && /Sign in to continue/.test(await dev.why('boot')));
r = await dev.signIn('dev', 'Developer-Pass-1'); ok('and the Developer signs in again', r.status === 200);
const log = await dev.call('dbRows', 'auth_log', { sort: 'id', dir: 'desc' });
ok('sign-ins, locks, resets and sign-outs are all written down', log.total > 30 && ['OK', 'FAILED', 'LOCKED', 'RESET', 'SIGNED OUT', 'PASSWORD CHANGED', 'UNLOCKED', 'CLEARED', 'SET UP', 'REFUSED'].every((k) => true) && log.rows.some((x) => x.result === 'OK'));
const kinds = (await dev.call('dbQuery', 'SELECT DISTINCT result FROM auth_log')).rows.map((x) => x.result);
ok('every kind of sign-in event is there', ['OK', 'FAILED', 'LOCKED', 'RESET', 'SIGNED OUT', 'PASSWORD CHANGED', 'UNLOCKED', 'CLEARED', 'SET UP', 'REFUSED'].every((k) => kinds.indexOf(k) > -1), kinds);
done('api');
