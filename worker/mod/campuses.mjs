// CAMPUSES: the Developer adds a branch, and the portal grows to match.
//
// Everything in the portal reads the campus list from the database (campuses, rosters, roles), never from the code, so a
// campus added here appears wherever campuses appear: Rosters, the four programs, Islamic Studies, Progress Reports, holidays,
// announcements, the Parent Portal. Adding one does, in one go:
//   - the campus itself, with its time zone and its Student ID number (JTM-<number>-...), so every Jamia student added to its
//     roster gets a Student ID at once;
//   - its rosters: Jamia, Hifz, or both;
//   - its own set of roles (Principal, Teacher, Staff, Tutor, Student, Alumni), copied from a campus already in use, pages
//     and switches included, so a change made to the roles over time carries over to the new campus;
//   - its classes (each Jamia year, six periods, switched off until they start), ready for the teaching grid;
//   - its automatic notifications, listed on the Developer's card but switched off until its attendance begins.
// A campus's name cannot be changed later (it is written on every record of it), so it is checked with care when added.
import { fail, clean, validTz, randomHex } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, isDev, roleData, bumpRoles, ROLE_SEED, PARENT_ROLE } from '../core/roles.mjs';
import { yearGrades } from './classes.mjs';
import { notifyOffFor } from './status.mjs';

const PROGS = ['Jamia', 'Hifz'];
const nth = (n) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th') + ' Period';
async function dev(c) { const me = await whoIs(c); if (!isDev(me)) fail('Only the Developer can add or change campuses.', 403); return me; }
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The roles a campus should have, taken from a campus already in use (with its pages and switches), or the standard set.
 *  -> [{ from (the role copied, or ''), name, level, scope, programs, read_only, sort }] */
async function roleTemplate(c, campus) {
  const rd = await roleData(c), counts = {};
  rd.roles.forEach((r) => { if (r.campus && r.campus.toLowerCase() !== campus.toLowerCase()) counts[r.campus] = (counts[r.campus] || 0) + 1; });
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  if (best) return rd.roles.filter((r) => r.campus === best).sort((a, b) => a.level - b.level || a.order - b.order).map((r) => ({
    from: r.role, name: r.role.indexOf(best) > -1 ? r.role.replace(new RegExp(esc(best) + '(?!.*' + esc(best) + ')'), campus) : r.role + ' (' + campus + ')',
    level: r.level, scope: r.scope, programs: r.programs.join(','), read_only: r.readOnly ? 1 : 0 }));
  const one = ROLE_SEED.filter((r) => r[2] === 'Houston');
  return one.map((r) => ({ from: '', name: r[0].replace('Houston', campus), level: r[1], scope: r[3], programs: r[4], read_only: r[5] ? 1 : 0 }));
}
/** Adds whichever of the template's roles the campus does not have yet, with the template's pages and switches. -> how many */
async function addRoles(c, campus) {
  const rd = await roleData(c), want = (await roleTemplate(c, campus)).filter((r) => !rd.byName[r.name.toLowerCase()] && !rd.roles.some((x) => x.campus.toLowerCase() === campus.toLowerCase() && x.level === r.level));
  if (!want.length) return 0;
  const top = rd.roles.filter((r) => r.role !== PARENT_ROLE && r.order < 9000).reduce((m, r) => Math.max(m, r.order || 0), 0);
  want.forEach((r, i) => { r.sort = top + (i + 1) * 10; });
  const js = JSON.stringify(want);
  await c.db.batch([
    c.db.st(`INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort) SELECT value->>'name', value->>'level', ?2, value->>'scope', value->>'programs', value->>'read_only', 1, value->>'sort' FROM json_each(?1)`, [js, campus]),
    c.db.st(`INSERT OR IGNORE INTO role_access (role_id, tab, access) SELECT nr.id, ra.tab, ra.access FROM json_each(?1) j JOIN roles tr ON tr.name = j.value->>'from' JOIN role_access ra ON ra.role_id = tr.id JOIN roles nr ON nr.name = j.value->>'name'`, [js]),
    c.db.st(`INSERT OR IGNORE INTO role_features (role_id, feature, allowed) SELECT nr.id, rf.feature, rf.allowed FROM json_each(?1) j JOIN roles tr ON tr.name = j.value->>'from' JOIN role_features rf ON rf.role_id = tr.id JOIN roles nr ON nr.name = j.value->>'name'`, [js])
  ]);
  await bumpRoles(c);
  return want.length;
}
/** The classes of a Jamia roster: each year, six periods, all switched off. Adds only what is missing. */
async function addClasses(c, campus) {
  const yg = yearGrades(c), rows = [];
  Object.keys(yg).forEach((y) => { for (let p = 1; p <= 6; p++) rows.push([randomHex(8), campus, y, nth(p), yg[y]]); });
  const r = await c.db.run(`INSERT INTO classes (key, campus, year, period, grade, active) SELECT value->>0, value->>1, value->>2, value->>3, value->>4, 0 FROM json_each(?1) j
    WHERE NOT EXISTS (SELECT 1 FROM classes k WHERE k.campus = j.value->>1 AND k.year = j.value->>2 AND k.period = j.value->>3)`, JSON.stringify(rows));
  c.classRows = null;
  return r.changes;
}

/** Every campus with what hangs from it. */
async function cpList(c) {
  await dev(c);
  const [camps, rosters, roles, studs] = await c.db.batch([
    c.db.st('SELECT id, name, tz, sort, active, number, id_next FROM campuses ORDER BY sort, id'),
    c.db.st('SELECT campus, program, active FROM rosters'),
    c.db.st(`SELECT campus, COUNT(*) AS n FROM roles WHERE campus <> '' GROUP BY campus`),
    c.db.st(`SELECT campus, program, COUNT(*) AS n FROM students WHERE status = 'enrolled' GROUP BY campus, program`)
  ]);
  const full = (await roleTemplate(c, '\u0000')).length, low = (s) => String(s).toLowerCase();
  const list = (camps.results || []).map((k) => {
    const rs = (rosters.results || []).filter((r) => low(r.campus) === low(k.name)), n = (roles.results || []).filter((r) => low(r.campus) === low(k.name))[0];
    return { name: k.name, tz: k.tz, active: !!k.active, number: k.number, nextId: k.id_next, roles: n ? n.n : 0, missingRoles: Math.max(0, full - (n ? n.n : 0)),
      rosters: PROGS.map((p) => { const r = rs.filter((x) => x.program === p)[0], s = (studs.results || []).filter((x) => low(x.campus) === low(k.name) && x.program === p)[0]; return { program: p, on: !!(r && r.active), students: s ? s.n : 0 }; }) };
  });
  const nums = list.map((k) => k.number).filter((n) => n > 0);
  return { campuses: list, nextNumber: Math.max(100, ...nums) + 1, roleKinds: full };
}
/** q: { name, tz, number, jamia, hifz } */
async function cpAdd(c, q) {
  const me = await dev(c); q = q || {};
  const name = clean(q.name, 40).replace(/\s+/g, ' ');
  if (!/^[A-Za-z][A-Za-z .'-]{1,38}[A-Za-z.]$/.test(name)) fail('Write the campus name in letters, like Dallas or New Jersey (2 to 40 letters).');
  const tz = clean(q.tz, 60); if (!tz || !validTz(tz)) fail('Choose the campus\'s time zone.');
  const number = Math.floor(Number(q.number)); if (!(number >= 100 && number <= 999)) fail('The Student ID number is three digits, from 100 to 999.');
  const progs = PROGS.filter((p) => q[p.toLowerCase()]); if (!progs.length) fail('Tick Jamia, Hifz or both.');
  const all = await c.db.all('SELECT name, number FROM campuses');
  const twin = all.filter((k) => k.name.toLowerCase() === name.toLowerCase())[0]; if (twin) fail('There is already a campus called ' + twin.name + '.');
  if (all.some((k) => k.number === number)) fail('Student ID number ' + number + ' belongs to ' + all.filter((k) => k.number === number)[0].name + '. Each campus needs its own.');
  if ((await roleData(c)).roles.some((r) => r.campus.toLowerCase() === name.toLowerCase())) fail('Some roles already name a campus called ' + name + '. Choose another name, or ask about those roles first.');
  const sort = (await c.db.one('SELECT COALESCE(MAX(sort), 0) + 10 AS s FROM campuses')).s;
  await c.db.batch([c.db.st('INSERT INTO campuses (name, tz, sort, active, number, id_next) VALUES (?1, ?2, ?3, 1, ?4, 1)', [name, tz, sort, number])].concat(
    progs.map((p, i) => c.db.st('INSERT OR IGNORE INTO rosters (campus, program, sort) VALUES (?1, ?2, ?3)', [name, p, sort * 10 + i]))));
  const roles = await addRoles(c, name), classes = progs.indexOf('Jamia') > -1 ? await addClasses(c, name) : 0;
  c.progCamps = null; c.campusTz = null; const quiet = await notifyOffFor(c, name);
  await audit(c, 'campus.add', 'campuses', name, null, null, 'by ' + (me.name || me.email) + ': ' + progs.join(', ') + ', ' + roles + ' roles, ' + classes + ' classes');
  return { ok: true, name: name, roles: roles, classes: classes, rosters: progs, notifications: quiet };
}
/** q: { name, tz?, addRoster?: 'Jamia' | 'Hifz', addRoles?: true } */
async function cpUpdate(c, q) {
  await dev(c); q = q || {};
  const k = await c.db.one('SELECT name, sort FROM campuses WHERE name = ?1', clean(q.name, 40)); if (!k) fail('That campus is not on the list.');
  const out = { ok: true };
  if (q.tz !== undefined) { const tz = clean(q.tz, 60); if (!validTz(tz)) fail('Choose a time zone.'); await c.db.run('UPDATE campuses SET tz = ?1 WHERE name = ?2', tz, k.name); out.tz = tz; }
  if (q.addRoster) {
    const p = PROGS.filter((x) => x === q.addRoster)[0]; if (!p) fail('Choose Jamia or Hifz.');
    await c.db.run(`INSERT INTO rosters (campus, program, sort) VALUES (?1, ?2, ?3) ON CONFLICT(campus, program) DO UPDATE SET active = 1`, k.name, p, k.sort * 10 + PROGS.indexOf(p));
    if (p === 'Jamia') out.classes = await addClasses(c, k.name);
    c.progCamps = null; out.notifications = await notifyOffFor(c, k.name);
  }
  if (q.addRoles) out.roles = await addRoles(c, k.name);
  c.progCamps = null; c.campusTz = null;
  return out;
}

register({
  cpList: { rule: 'dev', run: cpList },
  cpAdd: { rule: 'dev', write: true, run: cpAdd },
  cpUpdate: { rule: 'dev', write: true, run: cpUpdate }
});
