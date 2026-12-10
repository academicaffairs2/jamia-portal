// The Resource Center: folders, links, and files that travel in parts. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed, BASE } from './lib.mjs';
import { createHash, randomBytes } from 'node:crypto';
const dev = await setupSite();
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' }), th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' }), t2 = await person(dev, 'Teacher Two', 't2', ROLE.T('Houston'), { campus: 'Houston' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan' }); await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');
const PART = 720000;
const raw = (who, method, path, body, extra) => fetch(BASE + path, { method: method, headers: Object.assign({ 'x-jtm': '1', 'content-type': 'text/plain' }, who.cookie ? { cookie: who.cookie } : {}, extra || {}), body: body });
async function send(who, folder, name, bytes) {
  const s = await who.call('resStart', folder, { name: name, size: bytes.length });
  for (let n = 0; n < s.parts; n++) { const r = await raw(who, 'POST', '/api/file/res?item=' + s.id + '&n=' + n, bytes.subarray(n * s.part, (n + 1) * s.part).toString('base64')); const b = await r.json(); if (!b.ok) throw new Error(b.error); }
  await who.call('resFinish', s.id); return s;
}
async function fetchFile(who, f) { const out = []; for (let n = 0; n < f.parts; n++) { const r = await raw(who, 'GET', '/api/file/res/' + f.id + '?n=' + n); if (!r.ok) throw new Error((await r.json()).error); out.push(Buffer.from(await r.text(), 'base64')); } return Buffer.concat(out); }
const sha = (b) => createHash('sha256').update(b).digest('hex');

let d = await ali.call('listResources', 0, '');
ok('it starts empty, and a student may read but not add', d.files.length === 0 && d.folders.length === 0 && d.canEdit === false && d.path.length === 1 && d.fileMax === 20000000 && d.max === 250000000 && /only view/.test(await ali.why('resAddLink', 0, { name: 'x', link: 'https://example.org/x' })));
// folders
ok('folders are made by a Principal and above', /Principal and above/.test(await th.why('resAddFolder', 0, 'Mine')));
const books = (await ph.call('resAddFolder', 0, 'Books')).id, y1 = (await ph.call('resAddFolder', books, '1st Year')).id;
ok('a folder needs a name of its own', /Give the folder a name/.test(await ph.why('resAddFolder', 0, '  ')) && /already has a folder named books/i.test(await ph.why('resAddFolder', 0, 'books')));
d = await ph.call('listResources', y1, '');
ok('a folder knows the way back to the top', d.path.map((p) => p.name).join(' / ') === 'Resource Center / Books / 1st Year' && d.canEdit && d.senior);
// a link
ok('a link must be a full https address with a title', /starts with https/.test(await th.why('resAddLink', books, { name: 'Lecture', link: 'http://example.org/v' })) && /starts with https/.test(await th.why('resAddLink', books, { name: 'Lecture', link: 'javascript:alert(1)' })) && /Give the link a title/.test(await th.why('resAddLink', books, { name: '', link: 'https://example.org/v' })));
const link = (await th.call('resAddLink', books, { name: 'Recorded Lecture', link: 'https://example.org/video/1', note: 'One hour' })).id;
// a file in one part, and one in three
const small = Buffer.from('Bismillah. A short note for the Resource Center.\n'), big = randomBytes(PART * 2 + 12345);
const s1 = await send(th, books, 'note.txt', small), s2 = await send(th, y1, 'Nahw: Book 1?.pdf', big);
d = await ali.call('listResources', y1, ''); const f2 = d.files[0];
ok('a sent file shows once it is whole, under a safe name, with its size and who added it', d.files.length === 1 && f2.name === 'Nahw Book 1 .pdf' && f2.size === big.length && f2.parts === 3 && f2.by === 'Teacher H' && f2.view === true && f2.mime === 'application/pdf' && f2.mine === false, f2);
ok('it comes back exactly as it went up, for anyone who can open the page', sha(await fetchFile(ali, f2)) === sha(big) && (await fetchFile(ali, { id: s1.id, parts: 1 })).toString() === small.toString());
d = await th.call('listResources', books, '');
ok('a folder lists its folders, files and links', d.folders.length === 1 && d.folders[0].n === 1 && d.files.map((f) => f.kind + ':' + f.name).join() === 'file:note.txt,link:Recorded Lecture' && d.files[1].link === 'https://example.org/video/1' && d.used === small.length + big.length);
// the door is guarded
ok('nobody gets a file without signing in', (await raw({ cookie: '' }, 'GET', '/api/file/res/' + s2.id + '?n=0')).status === 401);
ok('a part that does not exist is refused', (await raw(ali, 'GET', '/api/file/res/' + s2.id + '?n=9')).status === 400 && (await raw(ali, 'GET', '/api/file/res/999?n=0')).status === 400 && (await raw(ali, 'GET', '/api/file/other/1?n=0')).status === 404);
let st = await th.call('resStart', books, { name: 'half.bin', size: 1000 });
ok('a student cannot send a part, and nobody can send into someone else\'s file', (await raw(ali, 'POST', '/api/file/res?item=' + st.id + '&n=0', 'AAAA')).status === 403 && /not being sent by you/.test((await (await raw(t2, 'POST', '/api/file/res?item=' + st.id + '&n=0', 'AAAA')).json()).error));
ok('a part must be the right size and really base64', /did not arrive as it was sent/.test((await (await raw(th, 'POST', '/api/file/res?item=' + st.id + '&n=0', 'AAAA')).json()).error) && /did not arrive as it was sent/.test((await (await raw(th, 'POST', '/api/file/res?item=' + st.id + '&n=0', '<'.repeat(1336))).json()).error) &&
  (await raw(th, 'POST', '/api/file/res?item=' + st.id + '&n=0', 'A'.repeat(1200000))).status === 413 && (await raw(th, 'POST', '/api/file/res?item=' + st.id + '&n=0', 'AAAA', { 'x-jtm': '0' })).status === 403);
ok('a file that did not arrive whole is thrown away, not shown', /did not arrive whole/.test(await th.why('resFinish', st.id)) && (await th.call('listResources', books, '')).files.length === 2 && (await dev.call('dbQuery', 'SELECT COUNT(*) AS n FROM res_items WHERE id = ' + st.id)).rows[0].n === 0);
// limits
ok('one file is 20 MB at most, never empty, and never a second of the same name in a folder', /One file can be 20 MB at most/.test(await th.why('resStart', books, { name: 'film.mp4', size: 20000001 })) && /is empty/.test(await th.why('resStart', books, { name: 'zero.txt', size: 0 })) && /already has note.txt/i.test(await th.why('resStart', books, { name: 'NOTE.txt', size: 5 })));
// who may change what
ok('a file is changed by whoever added it or by a Principal and above', /added by Teacher H/.test(await t2.why('resSaveItem', s1.id, { name: 'mine.txt' })) && /added by Teacher H/.test(await t2.why('resDeleteItem', s1.id)));
let r = await th.call('resSaveItem', s1.id, { name: 'Welcome note', note: 'Read first', folder: y1 });
d = await th.call('listResources', y1, '');
ok('renaming keeps the ending so the file still opens, and it can be moved with a note', r.name === 'Welcome note.txt' && d.files.map((f) => f.name).join() === 'Nahw Book 1 .pdf,Welcome note.txt' && d.files[1].note === 'Read first' && d.files[1].mine === true);
ok('search looks in every folder, by name and note', (await ali.call('listResources', 0, 'nahw')).files.length === 1 && (await ali.call('listResources', 0, 'read first')).files[0].folder === '1st Year' && (await ali.call('listResources', 0, 'lecture')).files[0].kind === 'link' && (await ali.call('listResources', 0, 'zzz')).files.length === 0);
ok('the Move To list has every folder with its way from the top', (await th.call('resFolders')).map((x) => x.path).join('|') === 'Resource Center (top)|Books|Books / 1st Year');
// removing
ok('a folder with something in it is not removed', /not empty/.test(await ph.why('resDeleteFolder', books)) && /cannot be removed/.test(await ph.why('resDeleteFolder', 0)));
await ph.call('resDeleteItem', s2.id);
ok('removing a file removes its parts and gives the room back', (await dev.call('dbTables')).tables.filter((t) => t.name === 'res_parts')[0].rows === 1 && (await th.call('listResources', 0, '')).used === small.length && (await raw(ali, 'GET', '/api/file/res/' + s2.id + '?n=0')).status === 400);
await th.call('resDeleteItem', s1.id); await ph.call('resRenameFolder', y1, 'First Year');
ok('a folder is renamed, and removed once it is empty', (await ph.call('listResources', books, '')).folders[0].name === 'First Year' && (await ph.call('resDeleteFolder', y1)).ok === true && (await ph.call('listResources', books, '')).folders.length === 0);
ok('the parts of files cannot be read from the Database page', /sealed/.test(await dev.why('dbQuery', 'SELECT * FROM res_parts')) && (await dev.call('dbTables')).tables.filter((t) => t.name === 'res_parts')[0].cols.map((x) => x.name).join() === 'item_id,n');
done('resources');
