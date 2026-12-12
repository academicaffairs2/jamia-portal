/* ADMISSIONS: the public admission form and the Admissions tab that reviews what it brings in.
 *
 * THE FORM     /apply, open to anyone, no sign-in. It asks the questions in admform.mjs. Sending it is three steps:
 *                admApply  the answers, and the list of documents to follow. Answers the reference number and a one-time
 *                          upload key (kept here only as its SHA-256, and only until the documents are in).
 *                admPart   one part of one document, as base64 text (the browser does the converting, as in the Resource Center).
 *                admDone   the documents are in: the application appears in the Admissions tab as New.
 *              If the browser stops half way, the hourly sweep finishes the application after three hours without the missing parts.
 * GUARDS       Anyone on the internet can send it, so: a hidden field that people never fill (a robot that fills it is told
 *              "thank you" and nothing is kept), 5 applications an hour from one address, 300 a day in all, every answer checked
 *              against the form (lengths, choices, dates), documents only as PDF, JPG or PNG with their first bytes checked,
 *              5 MB a file, 16 files and 25 MB an application, and all documents together kept under DOCS_MAX so the
 *              database never fills. Past that, the application is still taken, without its documents, and the applicant is
 *              told to bring them.
 * THE TAB      Admissions (view to read, edit to decide). A person tied to campuses sees only applications to those campuses.
 *              Every change of status and every note is kept on the application, newest first, and in the audit log.
 * PRIVACY      Applications hold medical and discipline answers and identity documents: only the Admissions tab shows them,
 *              documents come down only through the signed-in file door, and nothing about the applicant goes in a link. */
import { fail, clean, cleanText, lower, nowIso, isDay, randomHex, sha256 } from '../core/util.mjs';
import { register, audit, saveSettings, jobs, fileDoors, openCalls } from '../core/api.mjs';
import { whoIs, can, isDev, myCampuses } from '../core/roles.mjs';
import { throttled, strike, CODE_ABC } from '../core/auth.mjs';
import { SECTIONS, FIELDS, DOCS, REQUIREMENTS, FORM_VER, shown } from './admform.mjs';

const MB = 1000000;
export const LIMITS = { fileMax: 5 * MB, files: 16, appMax: 25 * MB, perDoc: 4, part: 700000 };
const DOCS_MAX = 120 * MB, IP_MAX = 5, DAY_MAX = 300, UPLOAD_HOURS = 3;
const STATUS = { new: 'New', review: 'Under Review', approved: 'Approved', rejected: 'Rejected' };
const MIME = { 'application/pdf': { ext: 'pdf', head: ['JVBER'] }, 'image/jpeg': { ext: 'jpg', head: ['/9j/'] }, 'image/png': { ext: 'png', head: ['iVBORw0KGgo'] } };
const b64Len = (n) => Math.ceil(n / 3) * 4;
const docKeys = {}; DOCS.forEach((d) => { docKeys[d.k] = d.label; });

/* ---------------------------------------------------------------- settings */
const isOpen = (c) => String((c.set || {})['Admissions Open'] || 'yes').toLowerCase() !== 'no';
const closedNote = (c) => clean((c.set || {})['Admissions Closed Note'] || '', 400);
async function campusNames(c) { return (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id')).map((r) => r.name); }
async function docsUsed(c) { return (await c.db.one('SELECT COALESCE(SUM(size), 0) AS n FROM adm_files')).n; }

/* ---------------------------------------------------------------- the public side */
async function admForm(c) {
  return { open: isOpen(c), note: closedNote(c), campuses: await campusNames(c), sections: SECTIONS, docs: DOCS, requirements: REQUIREMENTS, limits: LIMITS, ver: FORM_VER };
}

/** Every answer checked against the form. Returns the answers to keep (a hidden follow-up question is dropped). */
function checkAnswers(raw, campuses, today) {
  const a = {}, out = {}, missing = [];
  FIELDS.forEach((f) => { const v = raw && Object.prototype.hasOwnProperty.call(raw, f.k) ? raw[f.k] : ''; a[f.k] = f.type === 'textarea' ? cleanText(v, 3000) : clean(v, f.type === 'sign' ? 120 : 200); });
  FIELDS.forEach((f) => {
    if (!shown(f, a)) return;
    let v = a[f.k];
    const name = '"' + f.label + '"';
    if (v) {
      if (f.type === 'yesno' && v !== 'Yes' && v !== 'No') fail('Choose Yes or No for ' + name + '.');
      if (f.type === 'check') v = v === 'Yes' || v === 'true' || v === '1' ? 'Yes' : '';
      if (f.type === 'select') { const opts = f.opts === 'campuses' ? campuses : f.opts; const hit = opts.filter((o) => lower(o) === lower(v))[0]; if (!hit) fail('Choose one of the choices for ' + name + '.'); v = hit; }
      if (f.type === 'date') {
        if (!isDay(v) || v < '1900-01-01' || v > '2100-12-31') fail(name + ' is not a date.');
        if (f.past && v > today) fail(name + ' cannot be in the future.');
      }
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) fail(name + ' is not an email address.');
      if (f.type === 'tel') { const d = v.replace(/\D/g, '').length; if (d < 7 || d > 15 || /[^0-9+()\-.\s]/.test(v.replace(/\s*(ext|x)\.?\s*\d+$/i, ''))) fail(name + ' is not a phone number.'); }
    }
    if (f.req && !v) missing.push(f.label);
    if (v) out[f.k] = v;
  });
  if (missing.length) fail('Please fill in: ' + missing.slice(0, 6).join(', ') + (missing.length > 6 ? ' and ' + (missing.length - 6) + ' more' : '') + '.');
  return out;
}
function checkFiles(list) {
  list = Array.isArray(list) ? list : [];
  if (list.length > LIMITS.files) fail('An application can carry ' + LIMITS.files + ' files at most.');
  const per = {}; let total = 0;
  return list.map((f) => {
    const slot = clean(f && f.slot, 20), mime = clean(f && f.mime, 40), size = Math.floor(Number(f && f.size)), m = MIME[mime];
    if (!docKeys[slot]) fail('A document is in a place the form does not have.');
    per[slot] = (per[slot] || 0) + 1; if (per[slot] > LIMITS.perDoc) fail('Each document can be ' + LIMITS.perDoc + ' files at most.');
    let name = clean(f && f.name, 120).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '') || 'document';
    if (!m) fail(name + ' is not a PDF, JPG or PNG. Send a PDF or a photo instead.');
    if (!(size > 0)) fail(name + ' is empty.');
    if (size > LIMITS.fileMax) fail(name + ' is ' + Math.ceil(size / MB) + ' MB. A file can be ' + LIMITS.fileMax / MB + ' MB at most.');
    total += size; if (total > LIMITS.appMax) fail('The documents come to more than ' + LIMITS.appMax / MB + ' MB. Send smaller files (a scan as a PDF, or a photo).');
    if (!new RegExp('\\.' + m.ext + '$', 'i').test(name) && !(m.ext === 'jpg' && /\.jpe?g$/i.test(name))) name = name.replace(/\.[a-z0-9]{1,5}$/i, '') + '.' + m.ext;
    return { slot: slot, mime: mime, size: size, name: name, parts: Math.ceil(size / LIMITS.part) };
  });
}
async function newRef(c) {
  for (let i = 0; i < 8; i++) {
    const b = crypto.getRandomValues(new Uint8Array(8)); let s = ''; for (let j = 0; j < 8; j++) s += CODE_ABC[b[j] % CODE_ABC.length];
    const ref = 'JTM-' + s.slice(0, 4) + '-' + s.slice(4);
    if (!(await c.db.one('SELECT id FROM adm_apps WHERE ref = ?1', ref))) return ref;
  }
  fail('Please send the application again.', 500);
}
const todayUtc = (c) => nowIso(c.now).slice(0, 10);

async function admApply(c, answers, files, hp) {
  if (!isOpen(c)) fail(closedNote(c) || 'Applications are closed right now.');
  const ipKey = 'adm:' + c.ip, until = await throttled(c, ipKey);
  if (until) fail('Too many applications have come from this connection. Please try again in an hour.', 429);
  if (clean(hp, 200)) { await strike(c, ipKey, IP_MAX, 3600000, 3600000); return { ref: 'JTM-' + randomHex(4).toUpperCase(), token: '', files: [] }; }   // a robot: thanked, nothing kept
  const day = await c.db.one('SELECT COUNT(*) AS n FROM adm_apps WHERE at >= ?1', nowIso(c.now - 86400000));
  if (day.n >= DAY_MAX) fail('The form has taken a great many applications today. Please try again tomorrow.', 429);
  const a = checkAnswers(answers, await campusNames(c), todayUtc(c));
  let list = checkFiles(files), noRoom = false;
  if (list.length) { const sum = list.reduce((t, f) => t + f.size, 0); if ((await docsUsed(c)) + sum > DOCS_MAX) { list = []; noRoom = true; } }
  const flags = [];
  if (['d_convict', 'd_group', 'd_school'].some((k) => a[k] === 'Yes')) flags.push('discipline');
  if (['m_ill', 'm_allergy', 'm_cond', 'm_special'].some((k) => a[k] === 'Yes')) flags.push('medical');
  const ref = await newRef(c), token = list.length ? randomHex(32) : '', at = nowIso(c.now);
  const made = await c.db.run(`INSERT INTO adm_apps (ref, status, campus, first, last, dob, phone, email, guardian, flags, data, at, updated_at, token_hash)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13)`, ref, list.length ? 'upload' : 'new', a.campus || '', a.s_first || '', a.s_last || '', a.s_dob || '', a.s_phone || '',
    lower(a.s_email || ''), clean([a.p_first, a.p_last].filter(Boolean).join(' '), 120), flags.join(','), JSON.stringify({ ver: FORM_VER, a: a }), at, token ? await sha256(token) : '');
  const out = [];
  if (list.length) {
    await c.db.batch(list.map((f) => c.db.st('INSERT INTO adm_files (app_id, slot, name, mime, size, parts, ready, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)', [made.id, f.slot, f.name, f.mime, f.size, f.parts, at])));
    (await c.db.all('SELECT id, parts FROM adm_files WHERE app_id = ?1 ORDER BY id', made.id)).forEach((r, i) => out.push({ i: i, id: r.id, parts: r.parts }));
  }
  if (noRoom) await addNote(c, made.id, 'status', 'The documents were not sent: there was no room left for documents. Ask the applicant to bring them.', null);
  await strike(c, ipKey, IP_MAX, 3600000, 3600000);
  return { ref: ref, token: token, files: out, part: LIMITS.part, noRoom: noRoom };
}
async function byToken(c, token) {
  token = String(token || ''); if (!/^[0-9a-f]{64}$/.test(token)) fail('This upload has run out. The application was received; bring the documents to your campus office.');
  const app = await c.db.one('SELECT id, ref, status, at FROM adm_apps WHERE token_hash = ?1', await sha256(token));
  if (!app || app.status !== 'upload' || Date.parse(app.at) < c.now - UPLOAD_HOURS * 3600000) fail('This upload has run out. The application was received; bring the documents to your campus office.');
  return app;
}
async function admPart(c, token, fileId, n, data) {
  const app = await byToken(c, token), f = await c.db.one('SELECT id, mime, size, parts, ready FROM adm_files WHERE id = ?1 AND app_id = ?2', Number(fileId) || 0, app.id);
  n = Number(n);
  if (!f || f.ready) fail('That document is not part of this application.');
  if (!(n >= 0 && n < f.parts) || n !== Math.floor(n)) fail('That part does not belong to the document.');
  const bytes = n === f.parts - 1 ? f.size - LIMITS.part * (f.parts - 1) : LIMITS.part, text = String(data || '');
  if (text.length !== b64Len(bytes) || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) fail('That part did not arrive as it was sent. Please try again.');
  if (n === 0 && !MIME[f.mime].head.some((h) => text.indexOf(h) === 0)) fail('That file is not really a ' + MIME[f.mime].ext.toUpperCase() + '. Send a PDF or a photo.');
  await c.db.run('INSERT INTO adm_parts (file_id, n, data) VALUES (?1, ?2, ?3) ON CONFLICT(file_id, n) DO UPDATE SET data = excluded.data', f.id, n, text);
  return { n: n };
}
/** The documents are in (or as many as made it): the application goes to the Admissions tab. */
async function finish(c, appId, why) {
  const files = await c.db.all(`SELECT f.id, f.name, f.size, f.parts, COUNT(p.n) AS got, COALESCE(SUM(length(p.data)), 0) AS letters FROM adm_files f LEFT JOIN adm_parts p ON p.file_id = f.id
    WHERE f.app_id = ?1 GROUP BY f.id`, appId);
  const whole = [], broken = [];
  files.forEach((f) => { const want = (f.parts - 1) * b64Len(LIMITS.part) + b64Len(f.size - LIMITS.part * (f.parts - 1)); (f.got === f.parts && f.letters === want ? whole : broken).push(f); });
  const list = [c.db.st('UPDATE adm_apps SET status = \'new\', token_hash = \'\', updated_at = ?1 WHERE id = ?2', [nowIso(c.now), appId])];
  if (whole.length) list.push(c.db.st('UPDATE adm_files SET ready = 1 WHERE id IN (' + whole.map((f) => f.id).join(',') + ')'));
  broken.forEach((f) => { list.push(c.db.st('DELETE FROM adm_parts WHERE file_id = ?1', [f.id])); list.push(c.db.st('DELETE FROM adm_files WHERE id = ?1', [f.id])); });
  await c.db.batch(list);
  if (broken.length) await addNote(c, appId, 'status', (why || 'Some documents did not finish sending') + ': ' + broken.map((f) => f.name).join(', ') + '. Ask the applicant to bring them.', null);
  return { received: whole.map((f) => f.name), missing: broken.map((f) => f.name) };
}
async function admDone(c, token) { const app = await byToken(c, token); const r = await finish(c, app.id); r.ref = app.ref; return r; }

openCalls.admForm = (c) => admForm(c);
openCalls.admApply = (c, a) => admApply(c, a[0], a[1], a[2]);
openCalls.admPart = (c, a) => admPart(c, a[0], a[1], a[2], a[3]);
openCalls.admDone = (c, a) => admDone(c, a[0]);

/* ---------------------------------------------------------------- the Admissions tab */
async function me(c) { const m = await whoIs(c); return { m: m, camps: myCampuses(m).map(lower), edit: can(m, 'Admissions') === 'edit', senior: isDev(m) || (m.isOwner && !m.previewing) || m.level <= 2 }; }
const inScope = (w, app) => !w.camps.length || w.camps.indexOf(lower(app.campus)) > -1;
async function appRow(c, w, id) {
  const a = await c.db.one('SELECT * FROM adm_apps WHERE id = ?1 AND status <> \'upload\'', Number(id) || 0);
  if (!a || !inScope(w, a)) fail('That application is not there, or it is for a campus you do not look after.');
  return a;
}
async function addNote(c, appId, kind, text, w) {
  const u = c.user || {};
  await c.db.run('INSERT INTO adm_notes (app_id, kind, text, at, by_email, by_name) VALUES (?1, ?2, ?3, ?4, ?5, ?6)', appId, kind, text, nowIso(c.now), w ? lower(u.email) : '', w ? clean(u.name || u.email, 120) : 'The portal');
}
function card(r) {
  return { id: r.id, ref: r.ref, status: r.status, campus: r.campus, first: r.first, last: r.last, dob: r.dob, phone: r.phone, email: r.email, guardian: r.guardian,
    flags: r.flags ? r.flags.split(',') : [], at: r.at, updated: r.updated_at, decidedAt: r.decided_at || '', decidedBy: r.decided_by || '', docs: r.docs || 0, notes: r.notes || 0 };
}
async function admList(c) {
  const w = await me(c), rows = await c.db.all(`SELECT a.id, a.ref, a.status, a.campus, a.first, a.last, a.dob, a.phone, a.email, a.guardian, a.flags, a.at, a.updated_at, a.decided_at, a.decided_by,
    (SELECT COUNT(*) FROM adm_files f WHERE f.app_id = a.id AND f.ready = 1) AS docs, (SELECT COUNT(*) FROM adm_notes n WHERE n.app_id = a.id AND n.kind = 'note') AS notes
    FROM adm_apps a WHERE a.status <> 'upload' ORDER BY a.id DESC LIMIT 3000`);
  return { apps: rows.filter((r) => inScope(w, r)).map(card), open: isOpen(c), note: closedNote(c), canEdit: w.edit, senior: w.senior && w.edit,
    used: await docsUsed(c), max: DOCS_MAX, campuses: w.camps.length ? (await campusNames(c)).filter((n) => w.camps.indexOf(lower(n)) > -1) : await campusNames(c), statuses: STATUS };
}
async function admGet(c, id) {
  const w = await me(c), a = await appRow(c, w, id);
  let data = {}; try { data = JSON.parse(a.data || '{}'); } catch (e) {}
  const files = await c.db.all('SELECT id, slot, name, mime, size, parts FROM adm_files WHERE app_id = ?1 AND ready = 1 ORDER BY id', a.id);
  const notes = await c.db.all('SELECT id, kind, text, at, by_name FROM adm_notes WHERE app_id = ?1 ORDER BY id DESC LIMIT 300', a.id);
  return { app: card(Object.assign({}, a, { docs: files.length })), answers: data.a || {}, sections: SECTIONS, docs: DOCS, files: files, notes: notes.map((n) => ({ id: n.id, kind: n.kind, text: n.text, at: n.at, by: n.by_name })) };
}
async function admStatus(c, id, status, note) {
  const w = await me(c), a = await appRow(c, w, id);
  if (!STATUS[status]) fail('That is not a status.');
  if (a.status === status) return { ok: true, same: true };
  const decided = status === 'approved' || status === 'rejected', at = nowIso(c.now), u = c.user || {};
  await c.db.run('UPDATE adm_apps SET status = ?1, decided_at = ?2, decided_by = ?3, updated_at = ?4 WHERE id = ?5', status, decided ? at : '', decided ? clean(u.name || u.email, 120) : '', at, a.id);
  note = cleanText(note, 1500);
  await addNote(c, a.id, 'status', 'Moved from ' + STATUS[a.status] + ' to ' + STATUS[status] + '.' + (note ? ' ' + note : ''), w);
  await audit(c, 'admissions.status', 'adm_apps', a.ref, { status: a.status }, { status: status }, note);
  return { ok: true };
}
async function admNote(c, id, text) {
  const w = await me(c), a = await appRow(c, w, id); text = cleanText(text, 2000);
  if (!text) fail('Write the note first.');
  await addNote(c, a.id, 'note', text, w);
  await c.db.run('UPDATE adm_apps SET updated_at = ?1 WHERE id = ?2', nowIso(c.now), a.id);
  return { ok: true };
}
async function admRemoveDocs(c, id) {
  const w = await me(c), a = await appRow(c, w, id), files = await c.db.all('SELECT id, name FROM adm_files WHERE app_id = ?1', a.id);
  if (!files.length) fail('This application has no documents.');
  await c.db.batch([c.db.st('DELETE FROM adm_parts WHERE file_id IN (SELECT id FROM adm_files WHERE app_id = ?1)', [a.id]), c.db.st('DELETE FROM adm_files WHERE app_id = ?1', [a.id])]);
  await addNote(c, a.id, 'status', 'The documents were removed (' + files.length + (files.length === 1 ? ' file' : ' files') + ').', w);
  await audit(c, 'admissions.documents', 'adm_apps', a.ref, { files: files.map((f) => f.name) }, null, 'removed');
  return { ok: true };
}
async function admDelete(c, id) {
  const w = await me(c); if (!w.senior) fail('Only the Developer and the USA Supervisor can delete an application.', 403);
  const a = await appRow(c, w, id);
  await c.db.batch([c.db.st('DELETE FROM adm_parts WHERE file_id IN (SELECT id FROM adm_files WHERE app_id = ?1)', [a.id]), c.db.st('DELETE FROM adm_files WHERE app_id = ?1', [a.id]),
    c.db.st('DELETE FROM adm_notes WHERE app_id = ?1', [a.id]), c.db.st('DELETE FROM adm_apps WHERE id = ?1', [a.id])]);
  await audit(c, 'admissions.delete', 'adm_apps', a.ref, { name: a.first + ' ' + a.last, campus: a.campus, status: a.status }, null, '');
  return { ok: true };
}
async function admSettings(c, q) {
  const w = await me(c); if (!w.senior) fail('Only the Developer and the USA Supervisor can open or close the form.', 403);
  q = q || {}; const obj = {};
  if (q.open !== undefined) obj['Admissions Open'] = q.open ? 'yes' : 'no';
  if (q.note !== undefined) obj['Admissions Closed Note'] = clean(q.note, 400);
  await saveSettings(c, obj); await audit(c, 'admissions.settings', 'settings', 'Admissions', null, obj, '');
  return { ok: true, open: isOpen(c), note: closedNote(c) };
}
register({
  admList: { rule: ['Admissions', 'view'], run: admList },
  admGet: { rule: ['Admissions', 'view'], run: admGet },
  admStatus: { rule: ['Admissions', 'edit'], run: admStatus },
  admNote: { rule: ['Admissions', 'edit'], run: admNote },
  admRemoveDocs: { rule: ['Admissions', 'edit'], run: admRemoveDocs },
  admDelete: { rule: ['Admissions', 'edit'], run: admDelete },
  admSettings: { rule: ['Admissions', 'edit'], run: admSettings }
});

/* Documents come down in parts through the signed-in file door; nothing goes up through it (applicants use admPart). */
fileDoors.adm = {
  tab: 'Admissions',
  async put() { fail('Documents are added through the admission form.'); },
  async get(c, id, url) {
    const w = await me(c), f = await c.db.one('SELECT f.id, f.parts, f.app_id, a.campus FROM adm_files f JOIN adm_apps a ON a.id = f.app_id WHERE f.id = ?1 AND f.ready = 1', Number(id) || 0);
    if (!f || !inScope(w, f)) fail('That document is no longer there.');
    const n = Number(url.searchParams.get('n')); if (!(n >= 0 && n < f.parts) || n !== Math.floor(n)) fail('That part does not belong to the document.');
    const r = await c.db.one('SELECT data FROM adm_parts WHERE file_id = ?1 AND n = ?2', f.id, n);
    if (!r) fail('A part of this document is missing.');
    return r.data;
  }
};

/* An applicant whose browser stopped half way: the application is finished without the missing documents. */
jobs.hourly.push(async (c) => {
  const old = await c.db.all('SELECT id FROM adm_apps WHERE status = \'upload\' AND at < ?1 LIMIT 10', nowIso(c.now - UPLOAD_HOURS * 3600000));
  for (const a of old) await finish(c, a.id, 'Some documents never finished sending');
});
