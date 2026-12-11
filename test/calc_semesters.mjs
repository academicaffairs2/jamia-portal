// The year's points: each semester scored on its own full scale, the semesters with something entered averaged. No server needed.
import { rpScore, semesters } from '../worker/mod/reports.mjs';
let pass = 0, failed = 0; const ok = (name, cond, got) => { if (cond) pass++; else { failed++; console.log('FAIL ' + name + (got !== undefined ? ' :: ' + JSON.stringify(got) : '')); } };
const near = (a, b) => a !== null && Math.abs(a - b) < 0.01;
const blank = () => ({ P: 0, T: 0, A: 0, E: 0, n: 0, pct: null }), fin = (o) => { o.n = o.P + o.T + o.A; o.pct = o.n ? (o.P + o.T) / o.n : null; return o; };
function ctxOf(today, R, conduct, evals, exams, terms) {
  const ctx = { yr: { name: '2026-27', a: 2026, start: '2026-08-01', end: '2027-07-31' }, today: today, end: today, per: [], cls: [], labels: {}, terms: terms || [], exams: exams || {}, adj: {}, conduct: conduct || {}, evals: evals || {}, gradebook: false, minMarks: 3, minDays: 5, weights: [10, 10, 10, 10, 10, 10], sem: null };
  ctx.count = (kind, ref, sid, month, span) => { const o = blank(), r = R[kind + '|' + ref + '|' + sid]; if (!r) return o; Object.keys(r).forEach((m) => { if (month && m !== month) return; if (span && (m < span[0] || m > span[1])) return; if (m > today.slice(0, 7)) return; const x = r[m]; o.P += x[0]; o.T += x[1]; o.A += x[2]; o.E += x[3]; }); return fin(o); };
  return ctx;
}
const st = { sid: 7, id: 7, grade: '1st Grade', hifz: false };
// Semester 1: muzakara 8 of 10 present. Semester 2: 5 of 10. Conduct 9s then 6s. Evaluations 36 then 18. Exams 90% then 70%.
const R = { 'pd|muzakara|7': { '2026-10': [8, 0, 2, 0], '2027-02': [5, 0, 5, 0] } };
const conduct = { 7: [{ day: '2026-10-05', period: '2026-10a', v: [9, 9, 9, 9, 9, 9] }, { day: '2027-02-05', period: '2027-02a', v: [6, 6, 6, 6, 6, 6] }] };
const evals = { 7: { '2026-10': 36, '2027-02': 18 } };
const exams = { 7: { 'Semester 1': { c1: [90, 100, 'Nahw'] }, 'Semester 2': { c2: [70, 100, 'Nahw'] } } };
ok('the semesters are August to December and January to July unless the Gradebook dates them', semesters(ctxOf('2026-12-11', {})).map((x) => x.a + '>' + x.b).join() === '2026-08>2026-12,2027-01>2027-07' && semesters(ctxOf('2026-12-11', {}, {}, {}, {}, [{ name: 'Fall', start: '2026-08-15', end: '2026-12-18' }, { name: 'Spring', start: '2027-01-05', end: '2027-06-20' }])).map((x) => x.name + x.a + x.b).join() === 'Fall2026-082026-12,Spring2027-012027-06');
let c = ctxOf('2026-12-11', R, conduct, evals, { 7: { 'Semester 1': exams[7]['Semester 1'] } }), s = rpScore(st, c);
ok('before the second semester begins the year is the first semester', near(s.pd, 5 * 30 + 0.8 * 30) && near(s.bc, 54) && near(s.ac, 360) && near(s.ic, 540) && !s.sems, [s.pd, s.bc, s.ac, s.ic]);
c = ctxOf('2027-03-15', R, conduct, evals, exams); s = rpScore(st, c);
ok('once it has, each semester is scored on the full scale and the two are averaged', near(s.pd, ((150 + 24) + (150 + 15)) / 2) && near(s.bc, (54 + 36) / 2) && near(s.ac, (360 + 180) / 2) && near(s.ic, (540 + 420) / 2), [s.pd, s.bc, s.ac, s.ic]);
ok('the six areas and the conduct areas still add up to their totals', near(s.areas.reduce((a, b) => a + b.pts, 0), s.pd) && near(s.conduct.cats.reduce((a, b) => a + b.pts, 0), s.bc) && near(s.tcs, s.pd + s.bc + s.ac + s.ic));
ok('and the report can show each semester beside the year', s.sems.length === 2 && near(s.sems[0].ac, 360) && near(s.sems[1].ac, 180) && near(s.sems[0].ic, 540) && near(s.sems[1].bc, 36), s.sems);
c.sem = semesters(c)[0]; s = rpScore(st, c);
ok('a report for the first semester scores it alone', s.sem === 'Semester 1' && near(s.pd, 174) && near(s.bc, 54) && near(s.ac, 360) && near(s.ic, 540), [s.pd, s.bc, s.ac, s.ic]);
c.sem = semesters(c)[1]; s = rpScore(st, c);
ok('and one for the second, the second', near(s.pd, 165) && near(s.bc, 36) && near(s.ac, 180) && near(s.ic, 420), [s.pd, s.bc, s.ac, s.ic]);
// only the first semester has anything entered
c = ctxOf('2027-03-15', { 'pd|muzakara|7': { '2026-10': [8, 0, 2, 0] } }, { 7: [conduct[7][0]] }, { 7: { '2026-10': 36 } }, { 7: { 'Semester 1': exams[7]['Semester 1'] } }); s = rpScore(st, c);
ok('a semester with nothing entered is left out of the average, not counted as nothing', near(s.pd, 174) && near(s.bc, 54) && near(s.ac, 360) && near(s.ic, 540), [s.pd, s.bc, s.ac, s.ic]);
c = ctxOf('2027-03-15', {}, {}, {}, {}); s = rpScore(st, c);
ok('nothing entered at all: Personal Development keeps its full points, the rest wait', near(s.pd, 180) && s.bc === null && s.ac === null && s.ic === null && s.tier.kind === 'pending', [s.pd, s.bc, s.ac, s.ic]);
c = ctxOf('2027-03-15', R, conduct, evals, exams); s = rpScore(st, c, '2027-02');
ok('one month alone is still one month', near(s.pd, 165) && near(s.bc, 36) && near(s.ac, 180), [s.pd, s.bc, s.ac]);
console.log('semesters: ' + pass + ' passed, ' + failed + ' failed'); if (failed) process.exitCode = 1;
