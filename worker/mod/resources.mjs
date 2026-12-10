/* THE RESOURCE CENTER: folders of files and links that everyone who can open the page may read.
 *
 * The files are kept by the portal itself, so nobody needs a Google account or a shared folder: a file is there for whoever is
 * signed in and can open this page, and for nobody else. A file is stored in parts (res_parts), each part as base64 text that the
 * browser makes on the way up and reads on the way down, so the server never handles the bytes themselves. That keeps the portal
 * on Cloudflare's free plan, and sets two limits, both shown on the page:
 *     one file     at most FILE_MAX (20 MB)
 *     everything   at most LIBRARY_MAX (250 MB) - stored as text that is a third larger; the free database holds 500 MB in all,
 *                  and the rest of the portal needs room
 * Something larger (a long video, a scanned set of books) is added as a LINK to where it lives.
 *
 * A file is sent up part by part and only shows once every part has arrived (ready = 1). A send that broke off is swept away later.
 * WHO MAY CHANGE WHAT: anyone whose role may edit this page adds folders, files and links. A file or link is renamed, moved or
 * removed by the person who added it or by a Principal and above; folders by a Principal and above.
 */
import { fail, clean, nowIso } from '../core/util.mjs';
import { register, fileDoors, jobs, audit } from '../core/api.mjs';
import { whoIs, can } from '../core/roles.mjs';

const MB = 1000000, PART = 720000, FILE_MAX = 20 * MB, LIBRARY_MAX = 250 * MB, DEPTH_MAX = 6;   // PART divides by 3, so a full part is exactly 960,000 letters of base64
const b64Len = (bytes) => 4 * Math.ceil(bytes / 3);
/* What the browser may show in a tab of its own. Anything else is saved, never run: a web page or a drawing with a script in it must not open as part of the portal. */
const INLINE = { 'application/pdf': 1, 'image/png': 1, 'image/jpeg': 1, 'image/gif': 1, 'image/webp': 1, 'text/plain': 1, 'audio/mpeg': 1, 'audio/mp4': 1, 'audio/wav': 1, 'audio/ogg': 1, 'video/mp4': 1, 'video/webm': 1 };
const BY_EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', csv: 'text/csv', zip: 'application/zip', rtf: 'application/rtf', epub: 'application/epub+zip' };
const mimeOf = (name) => BY_EXT[(String(name).match(/\.([a-z0-9]{1,5})$/i) || ['', ''])[1].toLowerCase()] || 'application/octet-stream';
const fileName = (v) => clean(String(v == null ? '' : v).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' '), 140);
const stampOf = (c) => nowIso(c.now);
async function who(c) { const me = await whoIs(c); return { me: me, edit: can(me, 'Resource Center') === 'edit' && !me.previewing, senior: (me.isOwner && !me.previewing) || me.level <= 4, email: String(me.email || '').toLowerCase(), name: me.name || me.email || '' }; }
async function folderRow(c, id) { id = Number(id) || 0; if (!id) return { id: 0, parent_id: 0, name: 'Resource Center' }; const f = await c.db.one('SELECT id, parent_id, name FROM res_folders WHERE id = ?1', id); if (!f) fail('That folder is no longer there.'); return f; }
async function pathOf(c, f) { const out = [{ id: f.id, name: f.name }]; let cur = f, n = 0; while (cur.id && n++ < 20) { cur = await folderRow(c, cur.parent_id); out.unshift({ id: cur.id, name: cur.name }); } return out; }
async function used(c) { return ((await c.db.one(`SELECT COALESCE(SUM(size), 0) AS n FROM res_items WHERE kind = 'file'`)) || {}).n || 0; }
const mayTouch = (w, item) => w.edit && (w.senior || String(item.added_by || '').toLowerCase() === w.email);

/** One folder: what is in it, the way back to the top, and what this person may do. id 0 (or nothing) is the top. q: search every folder. */
async function listResources(c, id, q) {
  const w = await who(c), find = clean(q, 60);
  if (find) {
    const like = '%' + find.replace(/[%_]/g, ' ') + '%';
    const items = await c.db.all(`SELECT i.id, i.folder_id, i.kind, i.name, i.mime, i.size, i.parts, i.link, i.note, i.added_by, i.added_name, i.added_at, f.name AS folder FROM res_items i LEFT JOIN res_folders f ON f.id = i.folder_id
      WHERE i.ready = 1 AND (i.name LIKE ?1 OR i.note LIKE ?1) ORDER BY i.name COLLATE NOCASE LIMIT 200`, like);
    return { id: 0, search: find, path: [{ id: 0, name: 'Resource Center' }], folders: [], files: items.map((i) => shape(w, i)), canEdit: w.edit, senior: w.senior, used: await used(c), max: LIBRARY_MAX, fileMax: FILE_MAX, part: PART };
  }
  const f = await folderRow(c, id);
  const [fo, it] = await c.db.batch([
    c.db.st('SELECT f.id, f.name, f.created_at, (SELECT COUNT(*) FROM res_items i WHERE i.folder_id = f.id AND i.ready = 1) + (SELECT COUNT(*) FROM res_folders x WHERE x.parent_id = f.id) AS n FROM res_folders f WHERE f.parent_id = ?1 ORDER BY f.name COLLATE NOCASE', [f.id]),
    c.db.st('SELECT id, folder_id, kind, name, mime, size, parts, link, note, added_by, added_name, added_at FROM res_items WHERE folder_id = ?1 AND ready = 1 ORDER BY name COLLATE NOCASE LIMIT 1000', [f.id])
  ]);
  return { id: f.id, name: f.name, path: await pathOf(c, f), folders: (fo.results || []).map((x) => ({ id: x.id, name: x.name, n: x.n, updated: x.created_at })), files: (it.results || []).map((i) => shape(w, i)),
    canEdit: w.edit, senior: w.senior, used: await used(c), max: LIBRARY_MAX, fileMax: FILE_MAX, part: PART };
}
function shape(w, i) {
  return { id: i.id, kind: i.kind, name: i.name, mime: i.mime, size: i.size, link: i.kind === 'link' ? i.link : '', note: i.note, by: i.added_name, updated: i.added_at, folder: i.folder === undefined ? undefined : (i.folder || 'Resource Center'),
    folderId: i.folder_id, parts: i.parts || 0, view: i.kind === 'file' && !!INLINE[i.mime], mine: mayTouch(w, i) };
}
async function resAddFolder(c, parent, name) {
  const w = await who(c); if (!w.senior) fail('Folders are made by a Principal and above. Ask your Principal. They will escalate it and get it taken care of.', 403);
  const p = await folderRow(c, parent), n = fileName(name); if (!n) fail('Give the folder a name.');
  if ((await pathOf(c, p)).length > DEPTH_MAX) fail('Folders can be ' + DEPTH_MAX + ' deep at most.');
  if (await c.db.one('SELECT id FROM res_folders WHERE parent_id = ?1 AND name = ?2 COLLATE NOCASE', p.id, n)) fail('This folder already has a folder named ' + n + '.');
  const made = await c.db.run('INSERT INTO res_folders (parent_id, name, created_by, created_at) VALUES (?1, ?2, ?3, ?4)', p.id, n, w.email, stampOf(c));
  return { id: made.id, name: n };
}
async function resRenameFolder(c, id, name) {
  const w = await who(c); if (!w.senior) fail('Folders are changed by a Principal and above.', 403);
  const f = await folderRow(c, id), n = fileName(name); if (!f.id) fail('The top of the Resource Center cannot be renamed.'); if (!n) fail('Give the folder a name.');
  if (await c.db.one('SELECT id FROM res_folders WHERE parent_id = ?1 AND name = ?2 COLLATE NOCASE AND id <> ?3', f.parent_id, n, f.id)) fail('There is already a folder named ' + n + ' here.');
  await c.db.run('UPDATE res_folders SET name = ?1 WHERE id = ?2', n, f.id); return { ok: true, name: n };
}
/** A folder is removed only when it is empty, so nothing is ever lost by one press. */
async function resDeleteFolder(c, id) {
  const w = await who(c); if (!w.senior) fail('Folders are removed by a Principal and above.', 403);
  const f = await folderRow(c, id); if (!f.id) fail('The top of the Resource Center cannot be removed.');
  const n = await c.db.one('SELECT (SELECT COUNT(*) FROM res_items WHERE folder_id = ?1) + (SELECT COUNT(*) FROM res_folders WHERE parent_id = ?1) AS n', f.id);
  if (n.n) fail('This folder is not empty. Move or remove what is in it first.');
  await c.db.run('DELETE FROM res_folders WHERE id = ?1', f.id); await audit(c, 'resource.folder.delete', 'res_folders', String(f.id), { name: f.name }, null, '');
  return { ok: true };
}
/** A link to something kept elsewhere (a long video, a large set of books). */
async function resAddLink(c, folder, q) {
  const w = await who(c), f = await folderRow(c, folder); q = q || {};
  const name = fileName(q.name), link = clean(q.link, 600); if (!name) fail('Give the link a title.');
  if (!/^https:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(link)) fail('The link must be a full web address that starts with https://');
  const made = await c.db.run(`INSERT INTO res_items (folder_id, kind, name, link, note, ready, added_by, added_name, added_at) VALUES (?1, 'link', ?2, ?3, ?4, 1, ?5, ?6, ?7)`, f.id, name, link, clean(q.note, 300), w.email, w.name, stampOf(c));
  return { id: made.id };
}
/** Before a file is sent: its name and size are checked and a place is made for it. -> { id, parts } */
async function resStart(c, folder, q) {
  const w = await who(c), f = await folderRow(c, folder); q = q || {};
  const name = fileName(q.name), size = Math.floor(Number(q.size)); if (!name) fail('The file has no name.');
  if (!(size > 0)) fail(name + ' is empty.');
  if (size > FILE_MAX) fail(name + ' is ' + Math.ceil(size / MB) + ' MB. One file can be ' + (FILE_MAX / MB) + ' MB at most. Add something larger as a link to where it is kept.');
  if ((await used(c)) + size > LIBRARY_MAX) fail('The Resource Center is full (' + (LIBRARY_MAX / MB) + ' MB). Remove files that are no longer needed, or add this one as a link.');
  if (await c.db.one('SELECT id FROM res_items WHERE folder_id = ?1 AND name = ?2 COLLATE NOCASE AND ready = 1', f.id, name)) fail('This folder already has ' + name + '. Rename one of them, or remove the old one first.');
  const parts = Math.ceil(size / PART);
  const made = await c.db.run(`INSERT INTO res_items (folder_id, kind, name, mime, size, parts, note, ready, added_by, added_name, added_at) VALUES (?1, 'file', ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9)`, f.id, name, mimeOf(name), size, parts, clean(q.note, 300), w.email, w.name, stampOf(c));
  return { id: made.id, parts: parts, part: PART };
}
/** After the last part: the file is checked to be whole, then shown. */
async function resFinish(c, id) {
  const w = await who(c), i = await c.db.one('SELECT id, name, size, parts, added_by, ready FROM res_items WHERE id = ?1', Number(id) || 0);
  if (!i || String(i.added_by).toLowerCase() !== w.email) fail('That file is not being sent by you.');
  const got = await c.db.one('SELECT COUNT(*) AS n, COALESCE(SUM(length(data)), 0) AS letters FROM res_parts WHERE item_id = ?1', i.id);
  const want = (i.parts - 1) * b64Len(PART) + b64Len(i.size - PART * (i.parts - 1));
  if (got.n !== i.parts || got.letters !== want) { await drop(c, i.id); fail(i.name + ' did not arrive whole. Send it again.'); }
  await c.db.run('UPDATE res_items SET ready = 1, updated_at = ?1 WHERE id = ?2', stampOf(c), i.id);
  return { ok: true, id: i.id };
}
const drop = (c, id) => c.db.batch([c.db.st('DELETE FROM res_parts WHERE item_id = ?1', [id]), c.db.st('DELETE FROM res_items WHERE id = ?1', [id])]);
async function itemRow(c, id) { const i = await c.db.one('SELECT * FROM res_items WHERE id = ?1 AND ready = 1', Number(id) || 0); if (!i) fail('That file is no longer there.'); return i; }
/** q: { name, note, folder } - any of them. Renames, changes the note, or moves it to another folder. */
async function resSaveItem(c, id, q) {
  const w = await who(c), i = await itemRow(c, id); q = q || {};
  if (!mayTouch(w, i)) fail('This was added by ' + (i.added_name || 'someone else') + '. It can be changed by them or by a Principal and above.', 403);
  let name = i.name, folder = i.folder_id;
  if (q.name !== undefined) { name = fileName(q.name); if (!name) fail('Give it a name.'); if (i.kind === 'file') { const ext = (i.name.match(/\.[a-z0-9]{1,5}$/i) || [''])[0]; if (ext && name.toLowerCase().slice(-ext.length) !== ext.toLowerCase()) name += ext; } }   // a file keeps its ending, so it still opens
  if (q.folder !== undefined) folder = (await folderRow(c, q.folder)).id;
  if ((name.toLowerCase() !== i.name.toLowerCase() || folder !== i.folder_id) && await c.db.one('SELECT id FROM res_items WHERE folder_id = ?1 AND name = ?2 COLLATE NOCASE AND ready = 1 AND id <> ?3', folder, name, i.id)) fail('That folder already has ' + name + '.');
  await c.db.run('UPDATE res_items SET name = ?1, folder_id = ?2, note = ?3, updated_at = ?4 WHERE id = ?5', name, folder, q.note === undefined ? i.note : clean(q.note, 300), stampOf(c), i.id);
  return { ok: true, name: name };
}
async function resDeleteItem(c, id) {
  const w = await who(c), i = await itemRow(c, id);
  if (!mayTouch(w, i)) fail('This was added by ' + (i.added_name || 'someone else') + '. It can be removed by them or by a Principal and above.', 403);
  await drop(c, i.id); await audit(c, 'resource.delete', 'res_items', String(i.id), { name: i.name, kind: i.kind, size: i.size, added_by: i.added_by }, null, '');
  return { ok: true };
}
/** Every folder, as a flat list with its way from the top: for the Move To box. */
async function resFolders(c) {
  const rows = await c.db.all('SELECT id, parent_id, name FROM res_folders ORDER BY name COLLATE NOCASE LIMIT 2000'), by = {}; rows.forEach((r) => { by[r.id] = r; });
  const way = (r) => { const out = [r.name]; let cur = r, n = 0; while (cur.parent_id && by[cur.parent_id] && n++ < 20) { cur = by[cur.parent_id]; out.unshift(cur.name); } return out.join(' / '); };
  return [{ id: 0, path: 'Resource Center (top)' }].concat(rows.map((r) => ({ id: r.id, path: way(r) })).sort((a, b) => a.path.localeCompare(b.path)));
}

/* ---- the file door: a part goes up or comes down as base64 text, untouched by the server */
fileDoors.res = {
  tab: 'Resource Center',
  async put(c, url, text) {
    const w = await who(c), id = Number(url.searchParams.get('item')) || 0, n = Number(url.searchParams.get('n'));
    const i = await c.db.one('SELECT id, size, parts, added_by, ready FROM res_items WHERE id = ?1', id);
    if (!i || i.ready || String(i.added_by).toLowerCase() !== w.email) fail('That file is not being sent by you.');
    if (!(n >= 0 && n < i.parts) || n !== Math.floor(n)) fail('That part does not belong to the file.');
    const bytes = n === i.parts - 1 ? i.size - PART * (i.parts - 1) : PART;
    if (text.length !== b64Len(bytes) || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) fail('That part of the file did not arrive as it was sent. Send the file again.');
    await c.db.run('INSERT INTO res_parts (item_id, n, data) VALUES (?1, ?2, ?3) ON CONFLICT(item_id, n) DO UPDATE SET data = excluded.data', i.id, n, text);
    return { n: n };
  },
  async get(c, id, url) {
    const i = await itemRow(c, id); if (i.kind !== 'file') fail('That is a link, not a file.');
    const n = Number(url.searchParams.get('n')); if (!(n >= 0 && n < i.parts) || n !== Math.floor(n)) fail('That part does not belong to the file.');
    const r = await c.db.one('SELECT data FROM res_parts WHERE item_id = ?1 AND n = ?2', i.id, n);
    if (!r) fail('A part of ' + i.name + ' is missing. Ask whoever added it to add it again.');
    return r.data;
  }
};
/* A send that broke off leaves a file that never became ready: swept away after a day. */
jobs.hourly.push(async (c) => {
  const old = nowIso(c.now - 86400000), dead = await c.db.all('SELECT id FROM res_items WHERE ready = 0 AND kind = \'file\' AND added_at < ?1 LIMIT 20', old);
  for (const d of dead) await drop(c, d.id);
});

register({
  listResources: { rule: ['Resource Center', 'view'], run: listResources },
  resFolders: { rule: ['Resource Center', 'view'], run: resFolders },
  resAddFolder: { rule: ['Resource Center', 'edit'], run: resAddFolder },
  resRenameFolder: { rule: ['Resource Center', 'edit'], run: resRenameFolder },
  resDeleteFolder: { rule: ['Resource Center', 'edit'], run: resDeleteFolder },
  resAddLink: { rule: ['Resource Center', 'edit'], run: resAddLink },
  resStart: { rule: ['Resource Center', 'edit'], run: resStart },
  resFinish: { rule: ['Resource Center', 'edit'], run: resFinish },
  resSaveItem: { rule: ['Resource Center', 'edit'], run: resSaveItem },
  resDeleteItem: { rule: ['Resource Center', 'edit'], run: resDeleteItem }
});
