/* THE ROSTERS. Every student is one line in the students table and keeps it for good: enrolled, then alumni or left.
 *
 * WHAT USED TO BE SEVERAL SHEETS IS ONE TABLE NOW, so the things that had to be kept in step by hand follow by themselves:
 *   - attendance, marks and reports point at the student's line, not at his name, so a corrected name is corrected everywhere;
 *   - a Jamia student's Student ID is issued the moment he is added (JTM-<campus number>-<running number>-<check digit>), from
 *     a counter that only goes up, and every ID ever given stays in student_ids, so a number is never used twice;
 *   - his portal account is made at the same moment, when his campus has a Student role for his programme, and follows the
 *     roster from then on: name, year, and whether he is active.
 *
 * A roster is changed only by someone whose role may edit the Rosters page AND covers that campus and programme.
 */
import { fail, clean, nowIso } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, can, myCampuses, myPrograms, roleData, isStudentRole, bumpRoles, PROGRAMS } from '../core/roles.mjs';
import { gradesOf, gradeOrd, yearNow, dayYear, today, idMake, idParse, nm, slug, gradeLevel, yearName } from '../core/school.mjs';

export const BATCH_MAX = 150;
export const STU_NOTE = 'From the roster';

/* ------------------------------------------------------------------ reading */
/** The rosters that exist, in campus order, Jamia before Hifz. */
export async function rosterList(c) {
  return c.db.all(`SELECT r.campus, r.program FROM rosters r LEFT JOIN campuses k ON k.name = r.campus WHERE r.active = 1
    ORDER BY COALESCE(k.sort, 999), r.campus, CASE r.program WHEN 'Jamia' THEN 0 ELSE 1 END, r.sort, r.program`);
}
async function needRoster(c, campus, program) {
  const r = await c.db.one('SELECT campus, program FROM rosters WHERE campus = ?1 AND program = ?2 AND active = 1', String(campus || ''), String(program || ''));
  if (!r) fail('There is no ' + clean(program, 20) + ' roster for ' + clean(campus, 40) + '.');
  return r;
}
/** The whole picture for the Rosters page, narrowed to the person asking: a campus role sees its campuses, a role tied
 *  to a programme sees its programmes, and a student sees only his own line. */
async function getRosters(c) {
  const me = await whoIs(c), camp = myCampuses(me), prog = myPrograms(me), own = !me.isOwner || me.previewing ? me.rowScope === 'own' : false;
  const rosters = (await rosterList(c)).filter((r) => (!camp.length || camp.indexOf(r.campus) > -1) && (!prog.length || prog.indexOf(r.program) > -1));
  const rows = own
    ? await c.db.all(`SELECT s.id, s.student_no, s.name, s.campus, s.program, s.grade, s.active FROM students s JOIN users u ON u.id = s.user_id WHERE u.email = ?1 AND s.status = 'enrolled'`, me.email)
    : await c.db.all(`SELECT id, student_no, name, campus, program, grade, active FROM students WHERE status = 'enrolled' ORDER BY name COLLATE NOCASE`);
  const by = {}; rows.forEach((s) => { (by[s.campus.toLowerCase() + '|' + s.program] = by[s.campus.toLowerCase() + '|' + s.program] || []).push(s); });
  const out = { canEdit: can(me, 'Rosters') === 'edit', ownOnly: own, campuses: [] }, at = {};
  rosters.forEach((r) => {
    const list = by[r.campus.toLowerCase() + '|' + r.program] || [];
    if (own && !list.length) return;                                    // a student: just the card with his own line
    if (!at[r.campus]) { at[r.campus] = { campus: r.campus, programs: [] }; out.campuses.push(at[r.campus]); }
    at[r.campus].programs.push({ program: r.program, grades: gradesOf(c, r.program), blank: 0, url: '',
      students: list.map((s) => ({ row: s.id, id: s.student_no, name: s.name, grade: s.grade, active: !!s.active })) });
  });
  if (!own && out.canEdit) { try { const y = yearNow(c); out.year = { name: y.name, next: y.next, into: y.into, open: y.open, from: y.from }; } catch (e) { out.year = null; } }
  return out;
}

/* ------------------------------------------------------------------ who may change which roster */
async function mine(c, campus, program) {
  const me = await whoIs(c), camp = myCampuses(me), prog = myPrograms(me);
  if ((camp.length && camp.indexOf(String(campus)) < 0) || (prog.length && prog.indexOf(String(program)) < 0)) fail('That roster is outside your campus or programme.', 403);
  return me;
}
function gradeFor(c, program, grade) {
  const list = gradesOf(c, program), g = list.filter((x) => x === String(grade || ''))[0];
  if (g) return g;
  if (list.length === 1) return list[0];
  fail('Choose the grade the student is in.');
}

/* ------------------------------------------------------------------ Student IDs */
/** Sets aside n running numbers for a campus and hands back the first. The counter only ever goes up, so two people
 *  adding students at the same moment never share a number, and a number that was set aside is never given again. */
async function reserveIds(c, campus, n) {
  const k = await c.db.one('UPDATE campuses SET id_next = id_next + ?1 WHERE name = ?2 AND number > 0 RETURNING id_next, number', n, campus);
  if (!k) return null;                                                  // a campus with no number issues no IDs
  return { campusNo: k.number, first: k.id_next - n };
}
/** Gives IDs to the students of one campus who should have one and do not. rows: [{ id, name, grade }]. -> how many. */
export async function issueIds(c, campus, rows) {
  if (!rows.length) return 0;
  const got = await reserveIds(c, campus, rows.length); if (!got) return 0;
  const at = nowIso(c.now), year = dayYear(today(c));
  const list = rows.map((s, i) => ({ id: s.id, no: idMake(got.campusNo, got.first + i), n: got.first + i, name: s.name, grade: s.grade || '' }));
  await c.db.batch([
    c.db.st(`INSERT INTO student_ids (student_no, campus_no, n, student_id, issued_to, issued_on, year, grade_at_issue)
      SELECT value->>'no', ?2, value->>'n', value->>'id', value->>'name', ?3, ?4, value->>'grade' FROM json_each(?1)`, [JSON.stringify(list), got.campusNo, at, year]),
    c.db.st(`UPDATE students SET student_no = j.value->>'no', id_year = ?2 FROM json_each(?1) AS j WHERE students.id = j.value->>'id' AND students.student_no = ''`, [JSON.stringify(list), year])
  ]);
  return list.length;
}

/* ------------------------------------------------------------------ accounts that follow the roster */
/** The Student role of a campus for a programme: a campus role limited to its own rows. The name usually says "Student",
 *  which wins if there are several. A role that names no programme serves every programme. */
export function studentRoleFor(rd, campus, program) {
  const cl = String(campus || '').toLowerCase();
  const hits = rd.roles.filter((r) => r.active && isStudentRole(r) && r.campus.toLowerCase() === cl && (!r.programs.length || r.programs.indexOf(program) > -1));
  return hits.filter((r) => /student/i.test(r.role))[0] || hits[0] || null;
}
/** Makes a portal account for each of these students of one roster who has none. -> { added, role } (role '' when the
 *  campus has no Student role for the programme, so nobody was given an account). rows: [{ id, name, grade, active }] */
export async function makeAccounts(c, campus, program, rows, opt) {
  opt = opt || {};                                                      // opt: { role, domain, note } - the Alumni page makes graduates' accounts the same way
  const rd = await roleData(c), role = opt.role || studentRoleFor(rd, campus, program), dom = '.' + (opt.domain || 'student'), note = opt.note || STU_NOTE;
  if (!role || !rows.length) return { added: 0, role: role ? role.role : '' };
  const cs = slug(campus), want = rows.map((s) => ({ id: s.id, name: s.name, grade: s.grade || '', active: s.active === false || s.active === 0 ? 0 : 1, base: slug(s.name) }));
  /* Usernames and addresses already taken that begin the same way, so a second student of the same name gets .2, .3 ... */
  const bases = Array.from(new Set(want.map((w) => w.base)));
  const taken = {};
  /* Looked up through the indexes on username and email ("ali.khan", "ali.khan.2", "ali.khan@...", "ali.khan.2@..."),
     so adding a batch never reads the whole people list. '/' is the character after '.', 'A' the one after '@'. */
  const found = await c.db.batch([
    c.db.st(`SELECT u.username AS k FROM json_each(?1) j JOIN users u ON u.username = j.value OR (u.username >= j.value || '.' AND u.username < j.value || '/')`, [JSON.stringify(bases)]),
    c.db.st(`SELECT u.email AS k FROM json_each(?1) j JOIN users u ON (u.email >= j.value || '@' AND u.email < j.value || 'A') OR (u.email >= j.value || '.' AND u.email < j.value || '/')`, [JSON.stringify(bases)])
  ]);
  found.forEach((r) => (r.results || []).forEach((u) => { taken[String(u.k).toLowerCase()] = 1; }));
  want.forEach((w) => {
    let user = w.base, n = 1;
    const mail = () => user + '@' + cs + dom;
    while (taken[user] || taken[mail()]) {
      n++; user = n === 2 && !taken[w.base + '.' + cs] && !taken[w.base + '.' + cs + '@' + cs + dom] ? w.base + '.' + cs : w.base + '.' + n;
      if (n > 200) fail('Too many students share the name ' + w.name + '.');
    }
    taken[user] = 1; taken[mail()] = 1; w.username = user; w.email = mail();
  });
  const at = nowIso(c.now), js = JSON.stringify(want);
  await c.db.batch([
    c.db.st(`INSERT INTO users (email, username, name, active, campus, program, grade, notes, created_at)
      SELECT value->>'email', value->>'username', value->>'name', value->>'active', ?2, ?3, value->>'grade', ?4, ?5 FROM json_each(?1)`, [js, campus, program, note, at]),
    c.db.st(`UPDATE students SET user_id = (SELECT u.id FROM users u WHERE u.email = j.value->>'email') FROM json_each(?1) AS j WHERE students.id = j.value->>'id' AND students.user_id IS NULL`, [js]),
    c.db.st(`INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT u.id, ?2 FROM users u JOIN json_each(?1) j ON u.email = j.value->>'email'`, [js, role.id])
  ]);
  await bumpRoles(c);
  return { added: want.length, role: role.role };
}
/** One student's account follows what the roster now says about him. Never stops the roster change itself. */
async function followAccount(c, s) {
  if (!s.user_id) return;
  await c.db.run(`UPDATE users SET name = ?1, grade = ?2, active = ?3, campus = ?4, program = ?5 WHERE id = ?6`, s.name, s.grade || '', s.active ? 1 : 0, s.campus, s.program, s.user_id);
  if (!s.active) await c.db.run('DELETE FROM sessions WHERE user_id = ?1', s.user_id);   // switched off: signed out at once
  await bumpRoles(c);
}

/* ------------------------------------------------------------------ one student */
/** q: campus, program, row (the student's line), oldName, name, grade, active */
async function saveStudent(c, q) {
  q = q || {}; await mine(c, q.campus, q.program);
  const s = await c.db.one(`SELECT * FROM students WHERE id = ?1 AND status = 'enrolled'`, Number(q.row) || 0);
  if (!s || s.campus.toLowerCase() !== String(q.campus || '').toLowerCase() || s.program !== String(q.program || '')) fail('That student is no longer on this roster. Refresh and try again.');
  if (q.oldName !== undefined && nm(q.oldName) !== s.name) fail('This student was changed by someone else a moment ago. Refresh and try again.');
  const name = nm(q.name).slice(0, 80); if (!name) fail('The name cannot be empty.');
  const grade = q.grade === undefined || q.grade === '' ? s.grade : gradeFor(c, s.program, q.grade), active = q.active === undefined ? !!s.active : !!q.active;
  if (name.toLowerCase() !== s.name.toLowerCase() && await c.db.one(`SELECT id FROM students WHERE campus = ?1 AND program = ?2 AND name = ?3 COLLATE NOCASE AND status = 'enrolled' AND id <> ?4`, s.campus, s.program, name, s.id))
    fail('Another student with this name is already on this roster.');
  await c.db.run('UPDATE students SET name = ?1, grade = ?2, active = ?3, updated_at = ?4 WHERE id = ?5', name, grade, active ? 1 : 0, nowIso(c.now), s.id);
  await audit(c, 'roster.save', 'students', String(s.id), { name: s.name, grade: s.grade, active: s.active }, { name: name, grade: grade, active: active ? 1 : 0 }, s.campus + ' ' + s.program);
  await followAccount(c, { user_id: s.user_id, name: name, grade: grade, active: active, campus: s.campus, program: s.program });
  return { ok: true, moved: null };
}
/** q: campus, program, name, grade. The new student is active, gets his ID (Jamia) and his account at once. */
async function addStudent(c, q) {
  q = q || {}; await mine(c, q.campus, q.program);
  const r = await needRoster(c, q.campus, q.program), name = nm(q.name).slice(0, 80);
  if (!name) fail('Enter a name.');
  const grade = gradeFor(c, r.program, q.grade);
  const dup = await c.db.one(`SELECT id, active FROM students WHERE campus = ?1 AND program = ?2 AND name = ?3 COLLATE NOCASE AND status = 'enrolled'`, r.campus, r.program, name);
  if (dup) fail(dup.active ? 'This student is already on the roster.' : 'This student is already on the roster, switched off. Tick Show inactive and use Edit to switch him on.');
  let made;
  try { made = await c.db.run('INSERT INTO students (name, campus, program, grade, active, created_at) VALUES (?1, ?2, ?3, ?4, 1, ?5)', name, r.campus, r.program, grade, nowIso(c.now)); }
  catch (e) { fail('This student is already on the roster.'); }
  const row = [{ id: made.id, name: name, grade: grade, active: 1 }];
  if (r.program === 'Jamia') await issueIds(c, r.campus, row);
  const acc = await makeAccounts(c, r.campus, r.program, row);
  await audit(c, 'roster.add', 'students', String(made.id), null, { name: name, grade: grade }, r.campus + ' ' + r.program);
  return { ok: true, id: made.id, account: acc.added > 0 };
}

/* ------------------------------------------------------------------ a whole group at once: a new 1st Year batch, usually */
/** The names typed or pasted, one on each line: list numbers and bullets taken off, spaces tidied. */
export function batchNames(text) {
  const out = { names: [], skip: [] }, seen = {};
  (Array.isArray(text) ? text : String(text == null ? '' : text).split(/\r?\n/)).slice(0, 2000).forEach((line) => {
    const name = nm(String(line == null ? '' : line).replace(/\t/g, ' ').replace(/^\s*(\d{1,3}\s*[.):\-]\s*|[-*•]\s+)/, '').replace(/[,;]+\s*$/, ''));
    if (!name) return;
    if (name.length > 80 || /^[=+\-@]/.test(name) || !/[A-Za-zÀ-ɏ؀-ۿ]/.test(name) || /\d{3,}/.test(name)) { out.skip.push({ name: name.slice(0, 80), why: 'Not a name' }); return; }
    const k = name.toLowerCase();
    if (seen[k]) { out.skip.push({ name: name, why: 'Listed twice' }); return; }
    seen[k] = 1; out.names.push(name);
  });
  return out;
}
/** What adding this batch would do. Changes nothing. */
async function batchPlan(c, q) {
  const r = await needRoster(c, q.campus, q.program), grade = gradeFor(c, r.program, q.grade);
  const year = r.program === 'Jamia' ? yearNow(c) : null; let starts = '';
  if (year) {
    if (year.open) { if (q.starts !== 'next' && q.starts !== 'this') fail('Choose the academic year these students start in.'); starts = q.starts === 'next' ? year.next : year.name; }
    else { if (q.starts === 'next') fail('The ' + year.next + ' batch can be added from ' + year.from + ', when the classes of ' + year.name + ' are over.'); starts = year.name; }
  }
  const have = {};
  (await c.db.all(`SELECT name, active FROM students WHERE campus = ?1 AND program = ?2 AND status = 'enrolled'`, r.campus, r.program)).forEach((s) => { have[s.name.toLowerCase()] = !!s.active; });
  const p = batchNames(q.names), add = [];
  p.names.forEach((name) => {
    const k = name.toLowerCase();
    if (k in have) p.skip.push({ name: name, why: have[k] ? 'Already on this roster' : 'Already on this roster, switched off. Use Edit to switch him on' });
    else add.push(name);
  });
  if (add.length > BATCH_MAX) fail('That is ' + add.length + ' names. Add at most ' + BATCH_MAX + ' at a time.');
  return { campus: r.campus, program: r.program, grade: grade, starts: starts, year: year, add: add, skip: p.skip };
}
/** q: campus, program, grade, names (one on each line), starts ('next' | 'this', asked for only between 1 July and the close), check.
 *  check: true looks and changes nothing, so the page can show who will be added and who is left out before anything is written. */
async function addBatch(c, q) {
  q = q || {}; const me = await mine(c, q.campus, q.program);
  const p = await batchPlan(c, q);
  if (q.check === true) return { check: true, campus: p.campus, program: p.program, grade: p.grade, starts: p.starts, add: p.add, skip: p.skip };
  if (!p.add.length) fail(p.skip.length ? 'Nobody to add: every name is already on the roster or was left out.' : 'Type or paste the names, one on each line.');
  const at = nowIso(c.now), next = !!(p.year && p.year.open && q.starts === 'next');
  const b = await c.db.run('INSERT INTO batches (added_at, campus, program, grade, starts, added_by, count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)', at, p.campus, p.program, p.grade, p.starts, me.email, p.add.length);
  /* starts: the first calendar year of the academic year the batch begins in. The close of the year leaves such students
     in their year instead of moving them up with the students who are finishing one. */
  try {
    await c.db.run(`INSERT INTO students (name, campus, program, grade, active, starts, batch_id, created_at) SELECT value, ?2, ?3, ?4, 1, ?5, ?6, ?7 FROM json_each(?1)`,
      JSON.stringify(p.add), p.campus, p.program, p.grade, parseInt(String(p.starts).slice(0, 4), 10) || 0, b.id, at);
  } catch (e) { await c.db.run('DELETE FROM batches WHERE id = ?1', b.id); fail('Someone else added one of these names a moment ago. Check the names again.'); }
  const rows = await c.db.all('SELECT id, name, grade, active FROM students WHERE batch_id = ?1 ORDER BY id', b.id);
  if (p.program === 'Jamia') await issueIds(c, p.campus, rows);
  const acc = await makeAccounts(c, p.campus, p.program, rows);
  await audit(c, 'roster.batch', 'batches', String(b.id), null, { count: rows.length, grade: p.grade, starts: p.starts }, p.campus + ' ' + p.program);
  return { added: p.add, skip: p.skip, campus: p.campus, program: p.program, grade: p.grade, starts: p.starts, next: next,
    accounts: acc.role ? acc.added : null, note: acc.role ? '' : 'No student accounts are made for this roster.', ids: p.program === 'Jamia' };
}

/* ------------------------------------------------------------------ Roles & Users: accounts for every student who has none */
/** Reads every roster whose campus has a Student role and makes an account for each enrolled student who has none.
 *  Accounts are made as students are added, so this only ever finds students who were added before their campus had a
 *  Student role. It also puts right any account that has drifted from its roster line. */
export async function syncAccounts(c) {
  const rd = await roleData(c), res = { added: 0, updated: 0, deactivated: 0, unchanged: 0, campuses: [], skipped: [] };
  for (const r of await rosterList(c)) {
    const role = studentRoleFor(rd, r.campus, r.program);
    if (!role) { if (r.program === 'Jamia') res.skipped.push(r.campus + ' ' + r.program + ': no Student role for this campus'); continue; }
    const rows = await c.db.all(`SELECT id, name, grade, active FROM students WHERE campus = ?1 AND program = ?2 AND status = 'enrolled' AND user_id IS NULL ORDER BY id LIMIT 400`, r.campus, r.program);
    const n = await c.db.one(`SELECT COUNT(*) AS n FROM students WHERE campus = ?1 AND program = ?2 AND status = 'enrolled'`, r.campus, r.program);
    const acc = await makeAccounts(c, r.campus, r.program, rows);
    res.added += acc.added; res.campuses.push({ campus: r.campus, program: r.program, role: role.role, students: n.n, added: acc.added, updated: 0 });
  }
  const fix = await c.db.run(`UPDATE users SET name = s.name, grade = s.grade, active = s.active, campus = s.campus, program = s.program FROM students s
    WHERE s.user_id = users.id AND s.status = 'enrolled' AND (users.name <> s.name OR users.grade <> s.grade OR users.active <> s.active OR users.campus <> s.campus OR users.program <> s.program)`);
  res.updated = fix.changes;
  if (res.added || res.updated) await bumpRoles(c);
  return res;
}

/* ------------------------------------------------------------------ ID cards (engraved: white blanks, black for Dora Tul Hadith)
 * The card shows the name, the Student ID (also as a QR code), the campus, the year he started and the year he graduates
 * (six years after he started). It never shows his year level, so it is not made again every year. */
const CARD_YEARS = 6;
/** A student in year N of the academic year the portal is in started N-1 years before it. A student added for the coming year starts in it. */
function cardYears(c, s) {
  const y = yearNow(c), level = gradeLevel(s.grade), base = Math.max(y.a, Number(s.starts) || 0), started = base - (level ? level - 1 : 0);
  return { level: level, started: started, graduating: started + CARD_YEARS, open: y.open };
}
const cardNeed = (level, cards, last) => (!cards ? (level === 6 ? 'First card (black)' : 'First card (white)') : level === 6 && last !== 'Black' ? 'Black card for Dora Tul Hadith' : '');
/** Every active Jamia student of one campus with his ID and the cards made for it, those who need a card first. */
async function idCards(c, campus) {
  await mine(c, campus, 'Jamia'); const r = await needRoster(c, campus, 'Jamia');
  const rows = await c.db.all(`SELECT s.id, s.name, s.grade, s.student_no, s.starts, i.cards_made, i.last_card, i.last_card_on FROM students s LEFT JOIN student_ids i ON i.student_no = s.student_no
    WHERE s.campus = ?1 AND s.program = 'Jamia' AND s.status = 'enrolled' AND s.active = 1 AND s.student_no <> '' ORDER BY s.name COLLATE NOCASE`, r.campus);
  const list = rows.map((s) => { const level = gradeLevel(s.grade), cards = Number(s.cards_made) || 0;
    return { sid: s.id, name: s.name, id: s.student_no, year: yearName(s.grade), level: level, cards: cards, last: s.last_card || '', lastOn: s.last_card_on || '', need: cardNeed(level, cards, s.last_card || '') }; });
  list.sort((a, b) => (a.need ? 0 : 1) - (b.need ? 0 : 1) || b.level - a.level || a.name.localeCompare(b.name));
  return { campus: r.campus, list: list, toMake: list.filter((x) => x.need).length };
}
/** What the card maker needs for one student. */
async function idCardData(c, studentId) {
  const s = await c.db.one(`SELECT s.id, s.name, s.grade, s.campus, s.program, s.student_no, s.starts, s.status, i.cards_made, i.last_card, i.last_card_on FROM students s LEFT JOIN student_ids i ON i.student_no = s.student_no WHERE s.id = ?1`, Number(studentId) || 0);
  if (!s || s.status !== 'enrolled') fail('That student is no longer on the roster.');
  await mine(c, s.campus, s.program);
  if (s.program !== 'Jamia' || !idParse(s.student_no)) fail(s.name + ' has no Student ID. ID cards are made for students of the Jamia.');
  const y = cardYears(c, s);
  return { sid: s.id, name: s.name, id: s.student_no, campus: s.campus, years: CARD_YEARS, level: y.level, started: y.started, graduating: y.graduating, black: y.level === 6, july: y.open,
    cards: Number(s.cards_made) || 0, last: s.last_card || '', lastOn: s.last_card_on || '' };
}
/** Called by the card maker when the front file is downloaded: the card is counted against the ID. */
async function idCardMade(c, studentNo, colour) {
  const p = idParse(studentNo); if (!p) return null;
  const s = await c.db.one('SELECT campus, program FROM students WHERE student_no = ?1', p.id); if (!s) return null;
  await mine(c, s.campus, s.program);
  const col = colour === 'Black' ? 'Black' : 'White', t = today(c);
  const r = await c.db.one('UPDATE student_ids SET cards_made = cards_made + 1, last_card_on = ?1, last_card = ?2 WHERE student_no = ?3 RETURNING cards_made', t, col, p.id);
  return r ? { cards: r.cards_made, lastOn: t, last: col } : null;
}

register({
  idCards: { rule: ['Rosters', 'edit'], run: idCards },
  idCardData: { rule: ['Rosters', 'edit'], run: idCardData },
  idCardMade: { rule: ['Rosters', 'edit'], run: idCardMade },
  getRosters: { rule: ['Rosters', 'view'], run: getRosters },
  saveStudent: { rule: ['Rosters', 'edit'], run: saveStudent },
  addStudent: { rule: ['Rosters', 'edit'], run: addStudent },
  addBatch: { rule: ['Rosters', 'edit'], run: addBatch },
  importStudents: { rule: ['Roles & Users', 'edit'], run: (c) => syncAccounts(c) }
});
export { PROGRAMS };
