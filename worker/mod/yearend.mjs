/* THE CLOSE OF THE YEAR: the one place that moves the whole school into the next academic year.
 *
 * Nothing here runs by itself. A person who may edit Roles & Users opens "Close The Academic Year", reads the checklist
 * (yeStatus: what is still missing, who graduates, who moves where - it changes nothing) and then closes the year. The page
 * runs the close as a row of short steps (yeStep), in this order:
 *   backup     the Jamia rosters as they stand are kept (year_roster_before), with what the close will do with each student
 *   records    each active Jamia student's final points and tier for the year, kept for good (year_records)
 *   roster     each campus: every active student up one year, graduates to the alumni. Inactive students and students added
 *              for the new year stay where they are. One campus is one all-or-nothing change, so a roster is never half moved.
 *   switch     the portal's academic year becomes the new one; the semesters start again. Assignments, marks, exam scores
 *              and adjustments belong to the year they were made in, so nothing has to be moved or deleted.
 *   accounts   graduates' accounts become alumni accounts, campus by campus; then student accounts follow the rosters
 * Every step can be pressed again without doing its work twice: what is finished is remembered (year_close).
 *
 * THE YEAR IS HELD. It is written into Settings ("Academic Year") and only a close changes it, so the rosters and the portal
 * can never be in two different years.
 */
import { fail, nowIso } from '../core/util.mjs';
import { register, audit, saveSettings } from '../core/api.mjs';
import { whoIs, can } from '../core/roles.mjs';
import { yearNow, today, gradeLevel, JAMIA_GRADES, gradeKey, sameGrade, yearName } from '../core/school.mjs';
import { syncAccounts } from './students.mjs';
import { jamiaCampuses, toAlumniAccounts, alumniAccounts } from './alumni.mjs';
import { gbCfg, gbClasses, gbPeriods, stamp } from './gradebook.mjs';
import { rpCtx, rpStudents, rpGradebook, tierRow, examCols } from './reports.mjs';

const STEPS = ['backup', 'records', 'roster', 'switch', 'accounts'];
const outcome = (x) => (x.act === 'up' ? 'Moved up to ' + yearName(x.to) : x.act === 'alumni' ? 'Graduated' : x.act === 'stay' ? 'Stayed in ' + yearName(x.grade) : x.act === 'fresh' ? 'New for the next year' : x.act === 'inactive' ? 'Inactive' : 'Year not recognised');
const setSetting = (c, key, value) => saveSettings(c, { [key]: value });
/** What the close into academic year "into" would do with each enrolled Jamia student. Changes nothing.
 *  picks: { hold: [keys of Dora Tul Hadith students who are NOT graduating], early: [keys of students of a lower year who ARE] }.
 *  A student's key is the number of his line. */
async function plan(c, into, picks) {
  const hold = {}, early = {}; ((picks || {}).hold || []).forEach((k) => { hold[String(k)] = 1; }); ((picks || {}).early || []).forEach((k) => { early[String(k)] = 1; });
  const rows = await c.db.all(`SELECT id, student_no, name, campus, grade, active, starts, id_year, user_id FROM students WHERE program = 'Jamia' AND status = 'enrolled' ORDER BY name COLLATE NOCASE`), by = {};
  rows.forEach((r) => {
    const level = gradeLevel(r.grade), key = String(r.id); let act = 'up', to = '';
    if (!r.active) act = 'inactive';
    else if (!level) act = 'unknown';
    else if (early[key]) act = 'alumni';
    else if ((Number(r.id_year) || 0) >= into || (Number(r.starts) || 0) >= into) act = 'fresh';   // new for the year being opened: by the date of his ID, or by the batch he was added in
    else if (level >= 6) act = hold[key] ? 'stay' : 'alumni';
    else to = JAMIA_GRADES[level];
    (by[r.campus] = by[r.campus] || []).push({ sid: r.id, key: key, id: r.student_no, name: r.name, grade: r.grade, level: level, act: act, to: to, user: r.user_id || 0, active: r.active ? 1 : 0 });
  });
  return by;
}
const tally = (list) => { const n = { up: 0, alumni: 0, stay: 0, fresh: 0, inactive: 0, unknown: 0 }; (list || []).forEach((x) => { n[x.act]++; }); return n; };
async function closeRow(c, into) { const r = await c.db.one('SELECT * FROM year_close WHERE into_year = ?1', into); if (!r) return null; let st = {}; try { st = JSON.parse(r.state) || {}; } catch (e) {} return { row: r, st: st }; }

/** THE CHECKLIST. Everything a person should look at before closing, and exactly what the close would do. Changes nothing. */
async function yeStatus(c, picks) {
  const me = await whoIs(c), y = yearNow(c), cl = await closeRow(c, y.into), st = (cl && cl.st) || {}, camps = await jamiaCampuses(c), by = await plan(c, y.into, picks);
  const out = { year: y.name, next: y.next, into: y.into, opens: y.opens, today: y.today, open: y.open, mayClose: can(me, 'Roles & Users') === 'edit', held: !!String((c.set || {})['Academic Year'] || '').trim(),
    tiersLast: '', live: true, source: /gradebook/i.test(String((c.set || {})['Tier Islamic Source'] || '')) ? 'Gradebook' : 'Final examinations', done: st, campuses: [], assignments: 0 };
  out.assignments = ((await c.db.one('SELECT COUNT(*) AS n FROM assignments WHERE year = ?1', y.name)) || {}).n || 0;
  /* what is still missing, counted for every campus at once */
  let cfg = { terms: [] }; try { cfg = await gbCfg(c); } catch (e) {}
  const per = await gbPeriods(c), classes = await gbClasses(c), have = {}, items = {}, marked = {};
  (await c.db.all('SELECT student_id, sem, cls FROM exam_scores WHERE year = ?1', y.name)).forEach((r) => { have[r.student_id + '|' + r.sem + '|' + r.cls] = 1; });
  (await c.db.all('SELECT cls, COUNT(*) AS n, SUM(CASE WHEN published = 1 THEN 1 ELSE 0 END) AS pub FROM gb_items WHERE year = ?1 GROUP BY cls', y.name)).forEach((r) => { items[r.cls] = r; });
  (await c.db.all(`SELECT i.cls, COUNT(*) AS n FROM gb_marks m JOIN gb_items i ON i.id = m.item_id JOIN students s ON s.id = m.student_id WHERE i.year = ?1 AND i.published = 1 AND m.v <> '' AND s.status = 'enrolled' AND s.active = 1 GROUP BY i.cls`, y.name))
    .forEach((r) => { marked[r.cls] = r.n; });
  for (const campus of camps) {
    const list = by[campus] || [], k = { campus: campus, moved: !!(st.ros || {})[campus], n: tally(list), students: list.map((x) => ({ key: x.key, id: x.id, name: x.name, grade: x.grade, level: x.level, act: x.act, to: x.to })), exams: null, marks: null, error: '', noId: 0 };
    if (!k.moved) {
      const active = list.filter((x) => x.active && x.level), cols = {}; let miss = 0, all = 0;
      for (const s of active) for (const sem of ['1', '2']) {
        const ck = gradeKey(s.grade) + '|' + sem, cs = cols[ck] || (cols[ck] = await examCols(c, campus, s.grade, sem));
        cs.forEach((col) => { all++; if (!have[s.sid + '|' + sem + '|' + col.id]) miss++; });
      }
      k.exams = { missing: miss, total: all };
      const mine = classes.filter((x) => x.campus === campus); let todo = 0, unpub = 0, n = 0;
      mine.forEach((x) => { const it = items[x.id]; if (!it) return; n++; unpub += it.n - it.pub; const p = per[x.key], roster = active.filter((s) => p && sameGrade(s.grade, p.grade)).length; todo += Math.max(0, it.pub * roster - (marked[x.id] || 0)); });
      k.marks = n ? { toEnter: todo, unpublished: unpub, classes: n } : { none: true };
    }
    out.campuses.push(k);
  }
  return out;
}

/** ONE STEP OF THE CLOSE. step: backup | records | roster | switch | accounts. campus: for records, roster and the graduates' accounts.
 *  q: { next, picks }. q.next must be the year being opened, typed by the person, so a close can never start by accident. */
async function yeStep(c, step, campus, q) {
  step = String(step || ''); campus = String(campus || ''); q = q || {};
  if (STEPS.indexOf(step) < 0) fail('That step is not part of the close of the year.');
  const me = await whoIs(c), y = yearNow(c), at = stamp(c), need = await jamiaCampuses(c);
  /* A close that has turned the year and still has accounts to finish is carried on, whatever is typed. */
  const last = await c.db.one(`SELECT into_year FROM year_close WHERE finished = '' ORDER BY into_year DESC LIMIT 1`), prev = last && last.into_year === y.into - 1 ? await closeRow(c, last.into_year) : null;
  const resuming = !!(prev && prev.st.sw);
  let cl, into, yearName, nextName;
  if (resuming) { if (step !== 'accounts') return { ok: true, skipped: true, text: 'Already done.' }; cl = prev; into = prev.row.into_year; yearName = prev.row.year; nextName = prev.row.next; }
  else {
    if (!y.open) fail('The ' + y.name + ' year can be closed from 1 July ' + y.into + '. Nothing was changed.');
    if (String(q.next || '').trim() !== y.next) fail('Type ' + y.next + ' to confirm the year you are opening. Nothing was changed.');
    cl = await closeRow(c, y.into); into = y.into; yearName = y.name; nextName = y.next;
    if (cl && cl.row.finished) fail('The ' + y.name + ' year has already been closed.');
    if (!cl) { await c.db.run(`INSERT INTO year_close (into_year, year, next, by_name, started, state) VALUES (?1, ?2, ?3, ?4, ?5, '{}')`, into, y.name, y.next, me.name || me.email || '', at); cl = { row: { into_year: into }, st: {} }; }
  }
  const st = cl.st; st.rec = st.rec || {}; st.ros = st.ros || {}; st.acc = st.acc || {};
  const save = (done) => c.db.run('UPDATE year_close SET state = ?1, finished = ?2 WHERE into_year = ?3', JSON.stringify(st), done ? at : '', into);
  const res = { ok: true };
  if (step === 'backup') {
    if (st.backup) return { ok: true, skipped: true, text: 'The rosters were already kept (' + st.backup + ').' };
    if (!String((c.set || {})['Academic Year'] || '').trim()) await setSetting(c, 'Academic Year', y.name);
    const by = await plan(c, into, q.picks), all = []; Object.keys(by).forEach((k) => by[k].forEach((x) => { all.push({ id: x.sid, campus: k, name: x.name, grade: x.grade, active: x.active, act: x.act, to: x.to }); }));
    await c.db.batch([c.db.st('DELETE FROM year_roster_before WHERE into_year = ?1', [into]),
      c.db.st(`INSERT INTO year_roster_before (into_year, student_id, campus, name, grade, status, active, act, to_grade) SELECT ?2, value->>'id', value->>'campus', value->>'name', value->>'grade', 'enrolled', value->>'active', value->>'act', value->>'to' FROM json_each(?1)`, [JSON.stringify(all), into])]);
    st.backup = at; st.picks = { hold: ((q.picks || {}).hold || []).map(String), early: ((q.picks || {}).early || []).map(String) }; await save(false);
    res.text = 'The rosters as they stand were kept: ' + all.length + (all.length === 1 ? ' student.' : ' students.');
  } else if (step === 'records') {
    if (need.indexOf(campus) < 0) fail('That campus has no Jamia roster.');
    if (st.rec[campus]) return { ok: true, skipped: true, text: campus + ': the records were already saved.' };
    if (st.ros[campus]) fail(campus + ': the roster has already been moved, so the year\'s records can no longer be taken from it.');
    const by = (await plan(c, into, st.picks || q.picks))[campus] || [], act = {}; by.forEach((x) => { act[x.sid] = x; });
    const ctx = await rpCtx(c, campus); if (ctx.gradebook) await rpGradebook(ctx);
    const r1 = (v) => (v === null || v === undefined || !isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10);
    const add = (await rpStudents(c, campus, false)).map((s) => { const t = tierRow(ctx, s), x = act[s.sid];
      return { id: s.sid, no: x ? x.id : '', name: s.name, grade: s.grade, ic: r1(t.ic), ac: r1(t.ac), pd: r1(t.pd), bc: r1(t.bc), tcs: r1(t.tcs), tier: t.tier === null || t.tier === undefined ? null : t.tier, label: String(t.label || ''), adj: t.adj ? 1 : 0, out: x ? outcome(x) : '' }; });
    await c.db.batch([c.db.st('DELETE FROM year_records WHERE year = ?1 AND campus = ?2', [yearName, campus]),
      c.db.st(`INSERT INTO year_records (year, campus, student_id, student_no, name, grade, ic, ac, pd, bc, tcs, tier, tier_name, adjusted, outcome, saved_at)
        SELECT ?2, ?3, value->>'id', value->>'no', value->>'name', value->>'grade', value->>'ic', value->>'ac', value->>'pd', value->>'bc', value->>'tcs', value->>'tier', value->>'label', value->>'adj', value->>'out', ?4 FROM json_each(?1)`, [JSON.stringify(add), yearName, campus, at])]);
    st.rec[campus] = at; await save(false); res.text = campus + ': ' + add.length + (add.length === 1 ? ' student record' : ' student records') + ' saved for ' + yearName + '.';
  } else if (step === 'roster') {
    if (need.indexOf(campus) < 0) fail('That campus has no Jamia roster.');
    if (!st.rec[campus]) fail(campus + ': the year\'s records have to be saved before the roster is moved.');
    if (st.ros[campus]) return { ok: true, skipped: true, text: campus + ': the roster was already moved.' };
    const list = (await plan(c, into, st.picks || q.picks))[campus] || [], n = tally(list), up = list.filter((x) => x.act === 'up').map((x) => ({ id: x.sid, to: x.to })), out = list.filter((x) => x.act === 'alumni').map((x) => x.sid);
    st.ros[campus] = at;
    await c.db.batch([
      c.db.st(`UPDATE students SET grade = j.value->>'to', updated_at = ?2 FROM json_each(?1) AS j WHERE students.id = j.value->>'id' AND students.status = 'enrolled'`, [JSON.stringify(up), nowIso(c.now)]),
      c.db.st(`UPDATE students SET status = 'alumni', graduated = ?2, moved_on = ?3, updated_at = ?4 WHERE id IN (SELECT value FROM json_each(?1)) AND status = 'enrolled'`, [JSON.stringify(out), String(into), today(c), nowIso(c.now)]),
      c.db.st('UPDATE year_roster_before SET act = j.value->>\'act\', to_grade = j.value->>\'to\' FROM json_each(?1) AS j WHERE year_roster_before.into_year = ?2 AND year_roster_before.student_id = j.value->>\'id\'', [JSON.stringify(list.map((x) => ({ id: x.sid, act: x.act, to: x.to }))), into]),
      c.db.st('UPDATE year_close SET state = ?1 WHERE into_year = ?2', [JSON.stringify(st), into])
    ]);
    res.n = n; res.text = campus + ': ' + n.up + ' moved up, ' + n.alumni + ' graduated' + (n.stay ? ', ' + n.stay + ' stayed in the final year' : '') + ', ' + n.fresh + ' new for the year, ' + n.inactive + ' inactive' + (n.unknown ? ', ' + n.unknown + ' skipped (year not recognised)' : '') + '.';
  } else if (step === 'switch') {
    const left = need.filter((k) => !st.ros[k]);
    if (left.length) fail('These rosters have not been moved yet: ' + left.join(', ') + '. The year was not changed.');
    if (st.sw) return { ok: true, skipped: true, text: 'The portal is already in ' + nextName + '.' };
    const n = ((await c.db.one('SELECT COUNT(*) AS n FROM assignments WHERE year = ?1', yearName)) || {}).n || 0;
    st.sw = at;
    await c.db.batch([                                                  // the semesters start again: open, unlocked, no dates, the first one current
      c.db.st(`UPDATE gb_terms SET locked = 0, start = '', end = '', current = CASE WHEN id = (SELECT id FROM gb_terms ORDER BY sort, id LIMIT 1) THEN 1 ELSE 0 END`),
      c.db.st(`UPDATE gb_classes SET status = 'open', closed = ''`),
      c.db.st('UPDATE year_close SET state = ?1 WHERE into_year = ?2', [JSON.stringify(st), into])
    ]);
    await setSetting(c, 'Academic Year', nextName);
    res.text = 'The portal is now in ' + nextName + '. ' + (n ? n + (n === 1 ? ' assignment stays' : ' assignments stay') + ' with ' + yearName + ' and no longer ' + (n === 1 ? 'shows' : 'show') + '. Nothing was deleted.' : 'There were no assignments to put away.');
  } else {
    if (!st.sw) fail('The year has not been changed yet, so the accounts were left as they are.');
    if (campus) {                                                       // one campus's graduates: alumni accounts
      if (need.indexOf(campus) < 0) fail('That campus has no Jamia roster.');
      if (st.acc[campus]) return { ok: true, skipped: true, text: campus + ': the graduates\' accounts were already set up.' };
      const grads = await c.db.all(`SELECT s.id, s.name, s.user_id FROM students s JOIN year_roster_before b ON b.student_id = s.id AND b.into_year = ?1 WHERE b.campus = ?2 AND b.act = 'alumni' AND s.status = 'alumni'`, into, campus);
      const moved = await toAlumniAccounts(c, campus, grads.filter((g) => g.user_id).map((g) => g.user_id)), made = await alumniAccounts(c, campus, grads.filter((g) => !g.user_id));
      st.acc[campus] = at; await save(false);
      res.text = campus + ': ' + (grads.length ? moved + (moved === 1 ? ' graduate keeps his sign-in as an alumnus' : ' graduates keep their sign-in as alumni') + (made ? ', ' + made + ' new alumni ' + (made === 1 ? 'account' : 'accounts') + ' made' : '') + '.' : 'nobody graduated.');
    } else {
      const left = need.filter((k) => !st.acc[k]); if (left.length) fail('The graduates\' accounts of these campuses are not set up yet: ' + left.join(', ') + '.');
      const r = await syncAccounts(c); st.sync = at; await save(true);
      await audit(c, 'year.close', 'year_close', String(into), null, { year: yearName, next: nextName }, '');
      res.text = 'Student accounts: ' + r.updated + ' updated, ' + r.added + ' added' + ((r.skipped || []).length ? '. Skipped: ' + r.skipped.join('; ') : '') + '.';
    }
  }
  return res;
}
/** The final figures kept by a close. q: { year, campus } -> the years on record and that year's lines. */
async function yeRecords(c, q) {
  const me = await whoIs(c), mine = me.isOwner && !me.previewing ? [] : (me.campuses || []); q = q || {};
  if (!(me.isOwner && !me.previewing) && !(me.level <= 4)) fail('The records of past years are for Principals and above.', 403);
  const years = (await c.db.all('SELECT year, COUNT(*) AS n FROM year_records GROUP BY year ORDER BY year DESC')).map((r) => ({ year: r.year, n: r.n }));
  const year = years.some((x) => x.year === q.year) ? q.year : (years[0] || {}).year || '';
  const rows = year ? await c.db.all('SELECT campus, student_no, name, grade, ic, ac, pd, bc, tcs, tier, tier_name, adjusted, outcome, saved_at FROM year_records WHERE year = ?1 ORDER BY campus, name COLLATE NOCASE', year) : [];
  return { years: years, year: year, rows: rows.filter((r) => (!mine.length || mine.indexOf(r.campus) > -1) && (!q.campus || r.campus === q.campus)) };
}

register({
  yeStatus: { rule: ['Roles & Users', 'view'], run: yeStatus },
  yeStep: { rule: ['Roles & Users', 'edit'], run: yeStep },
  yeRecords: { rule: ['Progress Reports', 'view'], run: yeRecords }
});
