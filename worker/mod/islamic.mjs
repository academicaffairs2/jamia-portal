/* ISLAMIC STUDIES: subjects and books for each campus and year, and the assignments posted for the classes.
 *
 * WHOSE CLASSES. A teacher posts assignments for the classes he teaches and for nothing else, one class at a time.
 * A Principal and everyone above, and a role that sees every period, are not limited (their campus rule still applies).
 * An assignment given a grade type becomes a column of that class's gradebook and stays in step with it; removing the
 * assignment removes the column.
 */
import { fail, clean, cleanText } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, can, myCampuses, myGrade, requireCampus } from '../core/roles.mjs';
import { sameGrade, gradeKey, gradesOf } from '../core/school.mjs';
import { setupHooks } from '../core/auth.mjs';
import { classRows, myTeachingKeys } from './classes.mjs';
import { saveUserSetting, userMap } from './settings.mjs';
import { gbCfg, gbClasses, typeList, classList, syncAssignment, marksForStudent, stamp } from './gradebook.mjs';

const SUBJECTS = ['Tajweed', 'Quran', 'Uloom ul Quran', 'Hadith', 'Uloom ul Hadith', 'Fiqh', 'Uloom ul Fiqh', 'Aqeedah', 'Sarf', 'Nahw', 'Balagah', 'Mantiq', 'Arabic Literature', 'Urdu',
  'Basic Islamic Studies', 'Tasawwuf', 'Philosophy', 'Munazarah', 'Seerah', 'Inheritance', 'Research'];
setupHooks.push(async (c) => { await c.db.run('INSERT OR IGNORE INTO subjects (name, sort) SELECT value, key + 1 FROM json_each(?1)', JSON.stringify(SUBJECTS)); });

/** The campuses this person may see here: their own for a campus role, all of them for campus-free ranks. */
async function campusesFor(c, me) {
  const mine = myCampuses(me);
  return (await c.db.all('SELECT name FROM campuses WHERE active = 1 ORDER BY sort, id')).map((r) => r.name).filter((n) => !mine.length || mine.indexOf(n) > -1);
}
async function subjectList(c) { return (await c.db.all('SELECT name FROM subjects ORDER BY sort, id')).map((r) => r.name); }

/* ------------------------------------------------------------------ whose classes */
/** -> null (not limited), or one entry per campus and year the person teaches in: [{ campus, grade, subjects, keys }].
 *  subjects: what the teaching grid has in their squares ([] = none placed yet, so any subject of the list may be chosen). */
async function scopeOf(c, me) {
  let keys = null; try { keys = await myTeachingKeys(c); } catch (e) { keys = null; }
  if (keys === null || myGrade(me)) return null;                        // not limited; a student never posts at all
  const by = {}, out = [];
  (await classRows(c)).forEach((r) => {
    if (keys.indexOf(r.key) < 0) return;
    const grade = r.grade || r.year, k = r.campus + '|' + gradeKey(grade);
    if (!by[k]) out.push(by[k] = { campus: r.campus, grade: grade, subjects: [], keys: [] });
    by[k].keys.push(r.key);
  });
  if (out.length) (await gbClasses(c)).forEach((x) => { if (x.status !== 'open') return; out.forEach((o) => { if (o.keys.indexOf(x.key) > -1 && o.subjects.indexOf(x.subject) < 0) o.subjects.push(x.subject); }); });
  out.forEach((o) => o.subjects.sort());
  return out;
}
/** Is this campus, year and subject one of the person's own classes? An assignment for all campuses or all years never is. keys: the periods
 *  the post counts in, when it names them: then it is theirs only if one of those periods is. */
function isMine(scope, campus, grade, subject, keys) {
  if (scope === null) return true;
  const ks = String(keys == null ? '' : keys).split(/[,\s]+/).filter(Boolean);
  if (ks.length) return scope.some((x) => (x.keys || []).some((k) => ks.indexOf(k) > -1));
  return scope.some((x) => x.campus === String(campus || '') && sameGrade(x.grade, grade) && (!subject || !x.subjects.length || x.subjects.indexOf(String(subject)) > -1));
}
/** The classes a person may post an assignment for. A class is one period of one year with the subject the Gradebook has for it; a period
 *  the Gradebook has no subject for yet is offered once, without a subject (it cannot be graded), as long as the class is running. */
async function classesFor(c, me, scope) {
  const mine = myCampuses(me), own = scope === null ? null : [].concat.apply([], scope.map((x) => x.keys || []));
  const gbc = (await gbClasses(c)).filter((x) => x.status === 'open'), out = [];
  (await classRows(c)).forEach((r) => {
    if ((mine.length && mine.indexOf(r.campus) < 0) || (own && own.indexOf(r.key) < 0)) return;
    const base = { key: r.key, campus: r.campus, grade: r.grade || r.year, year: r.year, period: r.period }, subs = {}, pname = String(r.name || '').trim();
    gbc.forEach((x) => { if (x.key === r.key) subs[x.subject] = 1; });
    const names = Object.keys(subs).filter(Boolean).sort();
    if (!names.length && !r.active) return;                            // a class that is not running and has no subject is not offered
    if (!names.length) out.push(Object.assign({ id: r.key + '|', subject: '', book: '' }, base));
    names.forEach((n) => out.push(Object.assign({ id: r.key + '|' + n, subject: n, book: pname ? (names.length > 1 ? pname + ': ' + n : pname) : '' }, base)));
  });
  return out;
}
/** A teacher sees the posts of the classes he teaches, and posts made for a whole year or campus that one of his classes is in. */
function seesPost(scope, r) {
  if (!scope.length) return false;
  if (String(r.periods || '').trim()) return isMine(scope, r.campus, r.grade, r.subject, r.periods);
  const campus = String(r.campus || ''), grade = String(r.grade || ''), subject = String(r.subject || '');
  return scope.some((x) => (!campus || x.campus === campus) && (!grade || sameGrade(x.grade, grade)) && (!subject || !x.subjects.length || x.subjects.indexOf(subject) > -1));
}

/* ------------------------------------------------------------------ the page */
async function getIslamic(c) {
  const me = await whoIs(c), campuses = await campusesFor(c, me), g = myGrade(me);
  let hidden = []; try { hidden = JSON.parse(String((await userMap(c, c.user.id))['Islamic Hidden'] || '[]')); } catch (e) { hidden = []; }
  let gradeList = gradesOf(c, 'Jamia');
  if (g) { const own = gradeList.filter((x) => sameGrade(x, g)); gradeList = own.length ? own : [g]; }   // a student: his own year only
  const canEdit = can(me, 'Islamic Studies') === 'edit', gbOn = can(me, 'Gradebook') !== 'none'; let scope = null; if (canEdit) scope = await scopeOf(c, me);
  const fit = (x) => gradeList.filter((y) => sameGrade(y, x))[0] || x;
  let classes = []; try { if (canEdit) classes = (await classesFor(c, me, scope)).map((k) => Object.assign(k, { grade: fit(k.grade) })); } catch (e) { classes = []; }
  let gb = null; try { if (gbOn) { gb = await classList(c); gb.classes.forEach((k) => { k.grade = fit(k.grade); }); } } catch (e) { gb = null; }
  const cur = (await c.db.all('SELECT campus, grade, subject, book, link FROM curriculum ORDER BY sort, id')).filter((r) => campuses.indexOf(r.campus) > -1 && (!g || sameGrade(r.grade, g)));
  return { hidden: hidden, canEdit: canEdit, canPost: canEdit && (scope === null || classes.length > 0), teacher: canEdit && scope !== null, classes: classes, scoped: myCampuses(me).length > 0, grade: g,
    campuses: campuses, grades: gradeList, subjects: await subjectList(c), gbTypes: gbOn ? await typeList(c) : [], gb: gb,
    curriculum: cur.map((r) => ({ campus: r.campus, grade: r.grade, subject: r.subject, book: r.book || '', link: r.link || '' })) };
}
/** Replaces everything saved for one campus and year. subjects = [{name, books: [{name, link}]}], in the order shown. */
async function saveCurriculum(c, campus, grade, subjects) {
  const me = await whoIs(c); requireCampus(me, campus);
  campus = clean(campus, 60); grade = clean(grade, 60); if (!campus || !grade) fail('Choose the campus and the year.');
  const add = [], seen = {};
  (Array.isArray(subjects) ? subjects : []).slice(0, 80).forEach((s) => {
    const name = clean(s && s.name, 120); if (!name || seen[name.toLowerCase()]) return; seen[name.toLowerCase()] = 1;
    const books = ((s && s.books) || []).slice(0, 40).map((b) => ({ n: clean(b && b.name, 200), l: clean(b && b.link, 600) })).filter((b) => b.n || b.l);
    books.forEach((b) => { if (b.l && !/^https?:\/\//i.test(b.l)) fail('A download link must start with http:// or https:// (' + name + ').'); });
    if (!books.length) add.push([name, '', '']); else books.forEach((b) => add.push([name, b.n, b.l]));
  });
  await c.db.batch([
    c.db.st('DELETE FROM curriculum WHERE campus = ?1 AND grade = ?2', [campus, grade]),
    c.db.st('INSERT INTO curriculum (campus, grade, subject, book, link, sort) SELECT ?2, ?3, value->>0, value->>1, value->>2, key + 1 FROM json_each(?1)', [JSON.stringify(add), campus, grade])
  ]);
  return null;
}
/** Carries the subjects and books of one campus to another, year by year. A subject the other campus already has in that year is left
 *  exactly as it is (its books too); only what is missing is added. Nothing is ever removed. -> { subjects, years } */
async function copyCurriculum(c, from, to) {
  from = clean(from, 60); to = clean(to, 60);
  if (!from || !to || from === to) fail('Choose two different campuses.');
  const me = await whoIs(c); requireCampus(me, from); requireCampus(me, to);
  const all = await c.db.all('SELECT campus, grade, subject, book, link, sort FROM curriculum WHERE campus = ?1 OR campus = ?2 ORDER BY sort, id', from, to);
  const have = {}, add = [], years = {}, subs = {};
  all.forEach((r) => { if (r.campus === to) have[gradeKey(r.grade) + '|' + r.subject.trim().toLowerCase()] = 1; });
  all.forEach((r) => { if (r.campus !== from) return; const k = gradeKey(r.grade) + '|' + r.subject.trim().toLowerCase(); if (have[k]) return; add.push([r.grade, r.subject, r.book, r.link, r.sort]); years[gradeKey(r.grade)] = 1; subs[k] = 1; });
  if (add.length) await c.db.run('INSERT INTO curriculum (campus, grade, subject, book, link, sort) SELECT ?2, value->>0, value->>1, value->>2, value->>3, 1000 + value->>4 FROM json_each(?1)', JSON.stringify(add), to);
  return { subjects: Object.keys(subs).length, years: Object.keys(years).length };
}
/** Adds a new subject to the master list (it can then be chosen for any campus and year). */
async function addSubject(c, name) {
  name = clean(name, 120); if (!name) fail('Enter a subject name.');
  await c.db.run('INSERT OR IGNORE INTO subjects (name, sort) VALUES (?1, (SELECT COALESCE(MAX(sort), 0) + 1 FROM subjects))', name);
  return subjectList(c);
}
/** Takes a subject off the master pick list. Subjects already given to a campus and year stay where they are. */
async function deleteSubject(c, name) { await c.db.run('DELETE FROM subjects WHERE name = ?1', clean(name, 120)); return subjectList(c); }
/** Which campuses are hidden on the Islamic Studies page. Hiding only changes the view; nothing is deleted. */
async function saveHiddenCampuses(c, list) { await saveUserSetting(c, { 'Islamic Hidden': JSON.stringify((Array.isArray(list) ? list : []).map((x) => clean(x, 80)).slice(0, 100)) }); return true; }

/* ------------------------------------------------------------------ assignments */
async function getAssignments(c) {
  const me = await whoIs(c), mine = myCampuses(me), g = myGrade(me), cfg = await gbCfg(c), gbOn = can(me, 'Gradebook') !== 'none';
  let stu = null; try { if (gbOn && g) stu = await marksForStudent(c); } catch (e) { stu = null; }
  let scope = null; try { if (!g && can(me, 'Islamic Studies') === 'edit') scope = await scopeOf(c, me); } catch (e) { scope = null; }   // which posts this person may change (saveAssignment checks again)
  const per = {}; (await classRows(c)).forEach((r) => { per[r.key] = String(r.name || '').trim() || r.period; });   // what each period is called, to tell classes of one subject apart
  return (await c.db.all('SELECT * FROM assignments WHERE year = ?1 ORDER BY posted, id', cfg.year))
    .filter((r) => (!mine.length || !r.campus || mine.indexOf(r.campus) > -1) && (!g || !r.grade || sameGrade(r.grade, g)) && (scope === null || seesPost(scope, r))).map((r) => {
      const keys = String(r.periods || '').split(/[,\s]+/).filter(Boolean), m = stu && stu[r.id] ? stu[r.id] : null;
      return { id: r.id, title: r.title, description: r.description, deadline: r.deadline, campus: r.campus || '', grade: r.grade || '', subject: r.subject || '', posted: r.posted, updated: r.updated || '',
        category: r.category || '', points: Number(r.points) || 0, periods: keys, place: keys.map((k) => per[k] || '').filter(Boolean).join(', '), mine: isMine(scope, r.campus, r.grade, r.subject, r.periods),
        gb: !r.category || !gbOn ? '' : stu ? 'student' : 'staff', mark: m ? m.mark : undefined, of: m ? m.max : undefined, markNote: m ? m.note : undefined };
    });
}
/** New post, or (with an id) the edited version that replaces the old one. The original posted time is kept; "updated" is added. */
async function saveAssignment(c, a) {
  a = a || {};
  const me = await whoIs(c), title = clean(a.title, 200), desc = cleanText(a.description, 5000), dl = clean(a.deadline, 20);
  if (!title) fail('Give the assignment a title.');
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(dl)) fail('Choose a deadline.');
  const mine = myCampuses(me), scope = await scopeOf(c, me), cat = clean(a.category, 60), cfg = await gbCfg(c);
  if (myGrade(me)) fail('Students cannot post assignments.', 403);
  let campus = clean(a.campus, 60), grade = clean(a.grade, 60), subject = clean(a.subject, 120), pts = Number(a.points);
  let keys = Array.isArray(a.periods) ? a.periods.map((k) => clean(k, 40)).filter((k, i, l) => k && l.indexOf(k) === i) : [];
  const was = a.id ? await c.db.one('SELECT * FROM assignments WHERE id = ?1', String(a.id)) : null;
  if (a.id && !was) fail('That assignment is no longer there. Refresh the page.');
  if (was && a.keep === true) { campus = was.campus; grade = was.grade; subject = was.subject; keys = String(was.periods || '').split(/[,\s]+/).filter(Boolean); }   // an older post made for several classes, or for none by name: where it goes stays as it was
  else if (keys.length > 1) fail('An assignment is for one class. Post it once for each class.');
  else if (keys.length === 1) {                                         // ONE CLASS: the campus and year come from the class itself, never from the page
    const cs = (await classesFor(c, me, scope)).filter((k) => k.key === keys[0]);
    if (!cs.length) fail(scope === null ? 'That class is not on the list for your campus. Open the form again and choose the class.' : 'You can post for the classes you teach only. Open the form again and choose one of yours.');
    campus = cs[0].campus; grade = cs[0].grade;
    const subs = cs.map((k) => k.subject).filter(Boolean);
    if (subs.length) { if (subs.indexOf(subject) < 0) fail('That class does not teach ' + (subject || 'that subject') + '. Open the form again and choose the class.'); }
    else if (cat) fail('This class has no gradebook yet, so the assignment cannot be graded. Choose "Not graded".');
  } else if (scope !== null) {                                          // a teacher always names the class
    if (!scope.length) fail('You are not on the teaching grid for any period yet, so there is no class to post for. Ask your Principal. They will escalate it and get you added.');
    fail('Choose the class this assignment is for.');
  }
  if (mine.length) {                                                    // a campus role posts to its own campus only, never to "All campuses"
    if (!campus) fail('Choose the campus: your role covers ' + mine.join(', ') + '.');
    if (mine.indexOf(campus) < 0) fail('Your role only covers ' + mine.join(', ') + ', so you cannot post to ' + campus + '.');
  }
  if (cat) {                                                            // it counts in the gradebook: the subject says whose gradebook
    if (!subject) fail('Choose the subject: a graded assignment goes into that subject\'s gradebook.');
    const ty = (await typeList(c)).filter((t) => t.name === cat)[0];
    if (!ty) fail('Choose a grade type from the list, or "Not graded".');
    if (!isFinite(pts) || pts <= 0) pts = ty.points; if (pts > 10000) fail('The points must be 10,000 or less.');
  } else pts = 0;
  const now = stamp(c); let id;
  if (was) {
    if (was.campus) requireCampus(me, was.campus);
    if (!isMine(scope, was.campus, was.grade, was.subject, was.periods)) fail('That assignment belongs to a class you do not teach, so you cannot change it.', 403);
    id = was.id;
    await c.db.run('UPDATE assignments SET title = ?1, description = ?2, deadline = ?3, campus = ?4, grade = ?5, subject = ?6, updated = ?7, category = ?8, points = ?9, periods = ?10 WHERE id = ?11', title, desc, dl, campus, grade, subject, now, cat, pts, keys.join(', '), id);
  } else {
    id = 'a' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
    await c.db.run('INSERT INTO assignments (id, title, description, deadline, campus, grade, subject, posted, category, points, periods, by_email, year) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)', id, title, desc, dl, campus, grade, subject, now, cat, pts, keys.join(', '), me.email, cfg.year);
  }
  const out = { id: id };
  // The gradebook follows: a column in every class this assignment reaches. Posting never fails because of it.
  try {
    out.gb = cat ? await syncAssignment(c, { id: id, title: title, campus: campus, grade: grade, subject: subject, category: cat, points: pts, day: dl.slice(0, 10), keys: keys }) : (was ? await syncAssignment(c, null, id) : null);
    if (out.gb) out.gb.graded = !!cat;
  } catch (e) { out.gb = { error: String((e && e.message) || e) }; }
  for (const f of assignmentChanged) { try { await f(c, id); } catch (e) {} }
  return out;
}
/** Deletes a post. Its gradebook columns go with it, marks included (each mark is kept in the gradebook's log): the page asks first and says how many. */
async function deleteAssignment(c, id) {
  const me = await whoIs(c), was = await c.db.one('SELECT * FROM assignments WHERE id = ?1', String(id || ''));
  let gone = { removed: 0, marks: 0 };
  if (was) {
    if (was.campus) requireCampus(me, was.campus);
    if (!isMine(await scopeOf(c, me), was.campus, was.grade, was.subject, was.periods)) fail('That assignment belongs to a class you do not teach, so you cannot delete it.', 403);
    await c.db.run('DELETE FROM assignments WHERE id = ?1', was.id);
    try { gone = (await syncAssignment(c, null, was.id, true)) || gone; } catch (e) {}
    for (const f of assignmentChanged) { try { await f(c, was.id, true); } catch (e) {} }
  }
  return { columns: gone.removed || 0, marks: gone.marks || 0 };
}
/** Work other pages add to: what follows a posted, changed or removed assignment. Each: async (c, id, gone) => ... */
export const assignmentChanged = [];

register({
  getIslamic: { rule: ['Islamic Studies', 'view'], run: getIslamic },
  getAssignments: { rule: ['Islamic Studies', 'view'], run: getAssignments },
  saveHiddenCampuses: { rule: ['Islamic Studies', 'view'], write: true, run: saveHiddenCampuses },
  saveCurriculum: { rule: ['Islamic Studies', 'edit'], run: saveCurriculum },
  copyCurriculum: { rule: ['Islamic Studies', 'edit'], run: copyCurriculum },
  addSubject: { rule: ['Islamic Studies', 'edit'], run: addSubject },
  deleteSubject: { rule: ['Islamic Studies', 'edit'], run: deleteSubject },
  saveAssignment: { rule: ['Islamic Studies', 'edit'], run: saveAssignment },
  deleteAssignment: { rule: ['Islamic Studies', 'edit'], run: deleteAssignment }
});
