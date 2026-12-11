/* REPORTS: the documents. Each report is a list of blocks the page draws on letter-size sheets and saves as a PDF.
 * The figures come from reports.mjs. Four reports: a campus, one year of it, one class, one student.
 *
 * WHAT WAS NOT FILLED IN. A day counts as not filled when it was due, has passed, and nothing was entered. Counting starts
 * at the first entry on record this year, so something that has not started yet is listed as "nothing entered", not as
 * hundreds of gaps. Holidays and excused days are never due.
 */
import { fail, addDays } from '../core/util.mjs';
import { register, saveSettings } from '../core/api.mjs';
import { whoIs } from '../core/roles.mjs';
import { sameGrade, gradeOrd, today } from '../core/school.mjs';
import { HOL_PROGS, daysOff } from './settings.mjs';
import { gbPeriods, gbCfg, gbClasses, stamp } from './gradebook.mjs';
import { PROGS, prog, slotsOf, dueOn, progCampuses, selfStudent } from './programs.mjs';
import { classDays } from './attendance.mjs';
import { RP_MAX, semesters, rpWho, rpCampusOk, rpStudents, rpCtx, rpGradebook, rpScore, rpConduct, rpEval, yearSpan, nice, r1, pctTxt, yrOf, rpPdAreas, pdNote, RP_MONTHS, lastOf, offLine, periodLabel } from './reports.mjs';
import { yearMonths } from './evals.mjs';

const cell = (v, c) => (c ? { v: v, c: c } : v);
const tierCell = (t) => ({ v: t.kind === 'hifz' ? 'none for Hifz' : t.kind === 'pending' ? 'pending' : (t.n ? ['', 'Bronze', 'Silver', 'Gold', 'Diamond'][t.n] : 'No tier') + (t.kind === 'rule' ? ', by rule' : t.kind === 'adjusted' ? ', adjusted' : ''), tier: t.n === null ? -1 : t.n });
const pts = (v) => (v === null || v === undefined ? 'not entered' : String(Math.round(v)));
const foot = (ctx, w) => 'Generated ' + nice(ctx.today) + ' by ' + w.name + ', from what was entered up to that moment.';
const hero = (kind, title, sub, range, ctx) => ({ t: 'hero', kind: kind, title: title, sub: sub, range: range.label, dates: nice(range.from) + ' to ' + nice(range.to), year: ctx.yr.name });
function chunk(blocks, b, size) {
  const rows = b.rows || []; if (rows.length <= size) { blocks.push(b); return; }
  for (let i = 0; i < rows.length; i += size) blocks.push(Object.assign({}, b, { rows: rows.slice(i, i + size), title: b.title + (i ? ' (continued)' : ''), sub: i ? '' : b.sub, note: i + size >= rows.length ? b.note : '' }));
}
const daysBetween = (a, b) => { const out = []; for (let d = a, n = 0; d <= b && n < 400; d = addDays(d, 1), n++) out.push(d); return out; };
const progText = (progs) => (progs && progs.length ? HOL_PROGS.filter((p) => progs.indexOf(p[0]) > -1).map((p) => p[1]).join(', ') : '');
const excusedOf = (ctx, prog) => ctx.hol.filter((h) => h.kind === 'excused' && (h.campus === 'ALL' || String(h.campus).toLowerCase() === ctx.campus.toLowerCase()) && (!prog || !h.progs || h.progs.indexOf(prog) > -1));
/** The excused days inside two dates, as one line for a report. '' when there are none. */
function excNote(ctx, from, to, prog) {
  const hits = excusedOf(ctx, prog).filter((h) => h.end >= from && h.start <= to); if (!hits.length) return '';
  const say = (h) => { const a = h.start < from ? from : h.start, b = h.end > to ? to : h.end, why = []; if (h.note && h.note !== 'Excused day') why.push(h.note); if (!prog && h.progs) why.push(progText(h.progs) + ' only'); return (a === b ? nice(a) : nice(a, true) + ' to ' + nice(b)) + (why.length ? ' (' + why.join(', ') + ')' : ''); };
  return 'Excused days in these dates, left out of ' + (prog || hits.every((h) => !h.progs) ? 'every count' : 'the counts of the programs named') + ': ' + hits.slice(0, 6).map(say).join('; ') + (hits.length > 6 ? '; and ' + (hits.length - 6) + ' more' : '') + '.';
}

/* ------------------------------------------------------------------ the dates */
export function presets(ctx) {
  const t = ctx.today, yr = ctx.yr, end = t > yr.end ? yr.end : t, clip = (d) => (d < yr.start ? yr.start : d > end ? end : d);
  const p = t.split('-').map(Number), back = new Date(Date.UTC(p[0], p[1] - 4, p[2])).toISOString().slice(0, 10);
  const term = (ctx.terms || []).filter((x) => x.name === ctx.term && x.start && x.end)[0];
  /* A semester's dates score that semester alone (see rpScore); the one today falls in comes first, an earlier one after Full Year. */
  const sems = semesters(ctx), now = sems.filter((x) => x.a <= t.slice(0, 7) && t.slice(0, 7) <= x.b)[0] || null;
  const sem = term ? [term.start, term.end] : (t.slice(5, 7) >= '08' ? [yr.a + '-08-01', yr.a + '-12-31'] : [(yr.a + 1) + '-01-01', yr.end]);
  return [{ k: 'month', label: 'This Month', from: clip(t.slice(0, 8) + '01'), to: end }, { k: 'three', label: 'Last 3 Months', from: clip(addDays(back, 1)), to: end },
    { k: 'semester', label: now ? now.name : 'This Semester', from: clip(sem[0]), to: clip(sem[1]), sem: now ? now.name : '' }, { k: 'year', label: 'Full Year', from: yr.start, to: end }]
    .concat(sems.map((x, i) => ({ k: 'sem' + (i + 1), label: x.name, from: clip(x.a + '-01'), to: clip(lastOf(x.b)), sem: x.name, begun: x.a + '-01' <= end })).filter((x) => (!now || x.sem !== now.name) && x.begun));
}
function rangeOf(ctx, q) {
  const pre = presets(ctx), ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  let hit = pre.filter((x) => x.k === (q && q.preset))[0];
  if (!hit && q && ok(q.from) && ok(q.to)) {
    if (q.from > q.to) fail('The first date is after the last date.');
    hit = { k: 'custom', label: 'Custom Dates', from: q.from < ctx.yr.start ? ctx.yr.start : q.from, to: q.to > ctx.yr.end ? ctx.yr.end : q.to };
    if (hit.from > hit.to) fail('Those dates are outside the ' + ctx.yr.name + ' academic year.');
  }
  return hit || pre[3];
}

/* ------------------------------------------------------------------ what was not filled in */
/** The days on which something was entered this year: { isl: { classId: [days] }, pg: { 'ac||' | 'pd|kind|session': [days] } } */
async function entered(ctx) {
  if (ctx.entered) return ctx.entered;
  const c = ctx.c, out = { isl: {}, pg: {} }, ids = ctx.per.map((p) => p.id);
  const [a, b] = await c.db.batch([
    c.db.st('SELECT class_id, day FROM att_days WHERE day >= ?1 AND day <= ?2 AND class_id IN (SELECT value FROM json_each(?3))', [ctx.yr.start, ctx.yr.end, JSON.stringify(ids)]),
    c.db.st('SELECT prog, kind, session, day FROM pg_days WHERE campus = ?1 AND day >= ?2 AND day <= ?3', [ctx.campus, ctx.yr.start, ctx.yr.end])
  ]);
  (a.results || []).forEach((r) => { (out.isl[r.class_id] = out.isl[r.class_id] || []).push(r.day); });
  (b.results || []).forEach((r) => { const k = r.prog + '|' + r.kind + '|' + r.session; (out.pg[k] = out.pg[k] || []).push(r.day); });
  return (ctx.entered = out);
}
function span(days, from, end, isDue) {
  const have = {}; let first = ''; (days || []).forEach((d) => { have[d] = 1; if (!first || d < first) first = d; });
  if (!first || first > end) return null;
  const out = { entered: 0, due: 0, miss: [] };
  daysBetween(first > from ? first : from, end).forEach((d) => { if (have[d]) { out.entered++; out.due++; } else if (isDue(d)) { out.due++; out.miss.push(d); } });
  return out;
}
const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
async function gaps(ctx, from, to, grade) {
  const c = ctx.c, end = to < ctx.today ? to : addDays(ctx.today, -1), E = await entered(ctx), gb = await rpGradebook(ctx), programs = [], people = {}, weeks = {}, unused = [], campus = ctx.campus, cd = classDays(c);
  const off = (d, prog) => !!offLine(ctx.hol, d, campus, prog), names = (l, none) => (l && l.length ? l.join(', ') : none);
  const add = (person, role, what, r, label) => {
    const p = people[person + '|' + what] || (people[person + '|' + what] = { person: person, role: role, what: what, entered: 0, due: 0, missing: 0, units: 0, gaps: [], idle: 0 });
    p.entered += r.entered; p.due += r.due; p.missing += r.miss.length; p.units++; r.miss.forEach((d) => { p.gaps.push(d + '|' + (label || '')); });
  };
  const row = (program, what, who, r) => { programs.push({ program: program, what: what, who: who, entered: r.entered, due: r.due, missing: r.due - r.entered }); };
  // Islamic Studies: every class period, every class day. It belongs to the teachers on the teaching grid for that period.
  const tot = { entered: 0, due: 0 }; let n = 0, ge = 0, gd = 0;
  const teachersOf = (p) => (p.names && p.names.length ? p.names : ['No teacher on the teaching grid']);
  const blank = (person, what) => people[person + '|' + what] || (people[person + '|' + what] = { person: person, role: 'Teacher', what: what, entered: 0, due: 0, missing: 0, units: 0, gaps: [], idle: 0 });
  ctx.per.filter((p) => !grade || sameGrade(p.grade, grade)).forEach((p) => {
    const label = yrOf(p.grade) + ', ' + p.period, r = span(E.isl[p.id], from, end, (d) => cd.indexOf(weekday(d)) > -1 && !off(d, 'isl')), who = teachersOf(p);
    if (!r) { unused.push('Class attendance, ' + label); who.forEach((t) => { blank(t, 'Class attendance').idle++; }); }
    else {
      n++; tot.entered += r.entered; tot.due += r.due;
      r.miss.forEach((d) => { const w = addDays(d, -((weekday(d) + 6) % 7)); weeks[w] = (weeks[w] || 0) + 1; });
      who.forEach((t) => { add(t, 'Teacher', 'Class attendance', r, label); });
    }
    const mine = ctx.cls.filter((x) => x.key === p.key && x.term === ctx.term && x.status === 'open');
    who.forEach((t) => { const b = blank(t, 'Gradebook marks, this semester'); if (!mine.length) b.idle++; });
    mine.forEach((x) => {
      const td = gb.todo[x.id], dueN = td ? td[1] : 0, left = td ? td[0] : 0;
      who.forEach((t) => { const b = blank(t, 'Gradebook marks, this semester'); if (!dueN) { b.idle++; return; } b.units++; b.entered += Math.max(dueN - left, 0); b.due += dueN; b.missing += left; });
      ge += Math.max(dueN - left, 0); gd += dueN;
    });
  });
  if (n) row('Islamic Studies', 'Class attendance, ' + n + (n === 1 ? ' period' : ' periods'), 'Teachers', tot);
  if (gd) row('Islamic Studies', 'Gradebook marks, this semester', 'Teachers', { entered: ge, due: gd });
  const listOf = () => Object.keys(people).map((k) => { const p = people[k]; p.gaps = p.gaps.sort().slice(-3); return p; }).sort((a, b) => b.missing - a.missing || a.person.localeCompare(b.person));
  const weeksOf = () => { const out = [], mon = addDays(end, -((weekday(end) + 6) % 7)); for (let i = 7; i >= 0; i--) { const w = addDays(mon, -7 * i); out.push({ l: nice(w, true), v: weeks[w] || 0 }); } return out; };
  if (grade) return { programs: programs, people: listOf(), weeks: weeksOf(), unused: unused, total: programs.reduce((a, b) => a + b.missing, 0) };
  // Academic Coursework: its attendance on its expected days, and one evaluation a month for each student.
  const tutors = names(ctx.people[7], 'No Tutor listed'), acSlot = slotsOf(PROGS.ac, c.set)[0];
  { const r = span(E.pg['ac||'], from, end, (d) => dueOn(acSlot, d) && !off(d, 'ac'));
    if (r) { row('Academic Coursework', 'Attendance', 'Tutors', r); add(tutors, 'Tutor', 'Academic Coursework attendance', r, ''); } else unused.push('Academic Coursework attendance'); }
  { const roster = (await rpStudents(c, campus, true)).length, r = { entered: 0, due: 0, miss: [] }; let started = false;
    yearMonths(ctx.yr.a).forEach((mk) => {
      const last = lastOf(mk), got = Object.keys(ctx.evals).filter((sid) => ctx.evals[sid][mk] !== undefined).length; if (got) started = true;
      if (!started || last > end || last < from) return;
      const due = Math.max(roster, got); r.entered += got; r.due += due; for (let j = got; j < due; j++) r.miss.push(last);
    });
    if (r.due) { row('Academic Coursework', 'Monthly evaluations', 'Tutors', r); add(tutors, 'Tutor', 'Monthly evaluations', r, 'evaluations'); } }
  // Personal Development: the Principal's. Each kind on its own expected days.
  if ((await progCampuses(c, true)).indexOf(campus) > -1) {
    const principal = names(ctx.people[4], 'No Principal listed'), pdTot = { entered: 0, due: 0 }, slots = slotsOf(prog('pd', c), c.set); let pdN = 0;
    rpPdAreas(c.set).forEach((a) => {
      let any = false;
      slots.filter((s) => s.kind === a.k).forEach((s) => {
        const r = span(E.pg['pd|' + s.kind + '|' + s.session], from, end, (d) => dueOn(s, d) && !off(d, 'pd')); if (!r) return;
        any = true; pdTot.entered += r.entered; pdTot.due += r.due; add(principal, 'Principal', 'Personal Development attendance', r, a.name + (s.session ? ', ' + s.session : ''));
      });
      if (any) pdN++; else unused.push('Personal Development, ' + a.name);
    });
    if (pdN) row('Personal Development', pdN + (pdN === 1 ? ' kind of attendance' : ' kinds of attendance'), 'Principal', pdTot);
    // Behavior & Conduct: the Staff's. One entry in each half of the month.
    const have = {}; let first = ''; Object.keys(ctx.conduct).forEach((sid) => ctx.conduct[sid].forEach((e) => { const h = e.period.slice(0, 7) + (e.period.slice(7) === 'a' ? '-01' : '-15'); have[h] = 1; if (!first || h < first) first = h; }));
    if (first) {
      const r = { entered: 0, due: 0, miss: [] };
      daysBetween(ctx.yr.start, end).forEach((d) => {
        const day = d.slice(8); if (day !== '01' && day !== '15') return; const hEnd = day === '01' ? d.slice(0, 8) + '14' : lastOf(d.slice(0, 7));
        if (d < first || hEnd > end || hEnd < from) return;
        if (have[d]) { r.entered++; r.due++; } else if (!off(d, 'bc')) { r.due++; r.miss.push(d); }
      });
      if (r.due) { row('Behavior & Conduct', 'Entries for each half of the month', 'Staff', r); add(names(ctx.people[6], 'No Staff listed'), 'Staff', 'Conduct entries', r, ''); }
    } else unused.push('Behavior & Conduct entries');
  }
  return { programs: programs, people: listOf(), weeks: weeksOf(), unused: unused, total: programs.reduce((a, b) => a + b.missing, 0) };
}
/** The "By person" table: one line for each person, listing everything they fill in. */
function peopleRows(people) {
  const by = {}, order = [];
  people.forEach((p) => { const k = p.person + '|' + p.role; if (!by[k]) { by[k] = { person: p.person, role: p.role, items: [], missing: 0 }; order.push(k); } by[k].items.push(p); by[k].missing += p.missing; });
  return order.map((k) => by[k]).sort((a, b) => b.missing - a.missing || a.person.localeCompare(b.person)).map((g) => {
    const what = [], gapsOut = [];
    g.items.forEach((p) => {
      const att = /attendance/.test(p.what), teacher = p.role === 'Teacher';
      const idle = p.idle ? (att && teacher ? 'No attendance entered yet' + (p.due ? ' in ' + p.idle + (p.idle === 1 ? ' period' : ' periods') : '') : !att && teacher ? 'No assignments posted' + (p.due ? ' in ' + p.idle + (p.idle === 1 ? ' class' : ' classes') : '') : '') : '';
      what.push(p.what + (p.units > 1 && teacher && att ? ', ' + p.units + ' periods' : '') + ': ' + (p.due ? p.entered + ' of ' + p.due + ' (' + Math.round(p.entered / p.due * 100) + '%)' + (idle ? '. ' + idle : '') : (idle || 'Nothing yet')));
      const gt = p.gaps.map((x) => { const y = x.split('|'); return nice(y[0], true) + (y[1] && y[1] !== 'evaluations' ? ' (' + y[1] + ')' : ''); }).join('; ');
      if (gt) gapsOut.push((g.items.length > 1 ? p.what.split(',')[0] + ': ' : '') + gt);
    });
    return [g.person, g.role, { lines: what }, cell(g.missing, g.missing ? 'bad' : 'good'), gapsOut.length ? { lines: gapsOut } : 'none'];
  });
}

/* ------------------------------------------------------------------ the reports */
/** A student. mode: 'full' (Principal and above), 'islamic' (a teacher: Islamic Studies only, and only their own periods), 'own' (the student himself:
 *  everything a Principal sees, except what was worked out before an adjustment and the note written with it). */
function studentDoc(st, ctx, range, mode, keys, w) {
  const sc = rpScore(st, ctx), from = range.from, to = range.to, blocks = [], pg = (ctx.gb.pages[st.sid] || []), full = mode !== 'islamic', t = sc.tier;
  const h = hero('Student Report', st.name, ctx.campus + ' Campus, ' + st.year, range, ctx);
  if (full) h.tier = { n: t.n, kind: t.kind, label: t.label, sub: t.kind === 'hifz' ? t.why : sc.sem ? 'for ' + sc.sem + ' alone' : 'for the ' + ctx.yr.name + ' year so far', adjusted: t.kind === 'adjusted', why: t.why };
  blocks.push(h);
  { const xn = excNote(ctx, from, to); if (xn) blocks.push({ t: 'note', text: xn }); }
  const mine = ctx.per.filter((p) => sameGrade(p.grade, st.grade) && (!keys || keys.indexOf(p.key) > -1));
  let aP = 0, aN = 0, hin = 0, hof = 0; const missing = [];
  const attRows = mine.map((p) => {
    const k = ctx.inRange('isl', String(p.id), st.sid), ss = pg.filter((s) => s.key === p.key); aP += k.P + k.T; aN += k.n;
    let hi = 0, ho = 0;
    ss.forEach((s) => { (s.items || []).forEach((i) => { if (i.date && (i.date < from || i.date > to)) return; if (i.mark === '') return; ho++; if (String(i.mark) === 'M') missing.push([s.name || s.subject, i.title, i.date ? nice(i.date, true) : '']); else hi++; }); });
    hin += hi; hof += ho;
    const names = periodLabel(p.name, ctx.cls.filter((x) => x.key === p.key && x.term === ctx.term && x.status === 'open')) || ss.map((s) => s.subject || s.name).join(', ');
    const res = ss.filter((s) => s.pct !== null && s.pct !== undefined);
    return [p.period, names || 'not set', (p.names || []).join(', ') || 'not set', k.P, k.T, k.A, k.E, cell(pctTxt(k.pct), k.pct !== null && k.pct < 0.9 ? 'bad' : ''), ho ? hi + ' / ' + ho : 'none', res.length ? Math.round(res.reduce((a, s) => a + s.pct, 0) / res.length) + '%' : 'none'];
  });
  const tut = ctx.inRange('ac', '', st.sid), cr = rpConduct(ctx, st.sid, from, to), ev = rpEval(ctx, st.sid, from, to);
  if (full) {
    if (t.kind !== 'hifz') blocks.push({ t: 'scale', tcs: Math.round(sc.tcs), tier: t.n, kind: t.kind, next: t.next || '', why: t.why, adjusted: t.kind === 'adjusted' || !!(sc.adj && sc.adj.parts.length > 0),
      note: sc.adj ? (t.kind === 'adjusted' ? (mode === 'full' && t.was ? 'Worked out from what was entered: ' + t.was + '.' : '') : 'A score was adjusted by the administration' + (sc.adj.at ? ' on ' + nice(sc.adj.at.slice(0, 10)) : '') + '.') + (mode === 'full' && sc.adj.note ? ' Note: ' + sc.adj.note : '') : '' });
    const adjd = (k) => !!(sc.adj && sc.adj.parts.indexOf(k) > -1), g = [];
    if (!st.hifz) g.push({ name: 'Islamic Curriculum', pts: sc.ic, max: 600, note: sc.ic === null ? 'Scores not entered yet' : sc.isl.src + (sc.isl.sems > 1 ? ', average of ' + sc.isl.sems + ' semesters' : ''), adjusted: adjd('ic') });
    g.push({ name: 'Academic Coursework', pts: sc.ac, max: 360, note: sc.evals.n ? sc.evals.n + (sc.evals.n === 1 ? ' monthly evaluation entered' : ' monthly evaluations entered') : 'No evaluation entered yet', adjusted: adjd('ac') });
    g.push({ name: 'Personal Development', pts: sc.pd, max: 180, note: pdNote(sc.areas), adjusted: adjd('pd') });
    g.push({ name: 'Behavior & Conduct', pts: sc.bc, max: 60, note: sc.conduct.n ? sc.conduct.n + (sc.conduct.n === 1 ? ' entry' : ' entries') + ', weighted by area' : 'No entry yet', adjusted: adjd('bc') });
    blocks.push({ t: 'gauges', title: 'The four programs', sub: 'points earned this year, of the points each one carries', items: g });
    if (!st.hifz) blocks.push({ t: 'rules', title: 'Tier rules checked', items: t.rules });
  }
  const k = [];
  if (!st.hifz) { k.push({ v: pctTxt(aN ? aP / aN : null), l: 'class attendance across ' + mine.length + (mine.length === 1 ? ' period' : ' periods') }); k.push({ v: hof ? hin + ' of ' + hof : 'none', l: 'assignments handed in' }); }
  if (full) { k.push({ v: ev.avg === null ? 'none' : r1(ev.avg) + ' / 36', l: 'average tutor evaluation' }); k.push({ v: cr.n ? r1(cr.cats.reduce((a, x) => a + (x.avg || 0), 0) / (cr.cats.length || 1)) + ' / 10' : 'none', l: 'conduct, average of ' + (cr.cats.length || 6) + ' areas' }); }
  if (st.hifz) k.push({ v: pctTxt(tut.pct), l: 'Academic Coursework sessions attended' });
  blocks.push({ t: 'kpis', title: 'In these dates', items: k });
  if (full) {
    // Month by month covers the three programs that are entered every month. Each month stands on its own; a program with nothing
    // entered in a month takes the year's figure, so an unfilled month does not read as a fall.
    const bars = [];
    yearMonths(ctx.yr.a).forEach((mk, i) => {
      if (mk + '-01' > ctx.today) return;
      const ms = rpScore(st, ctx, mk), part = (x) => (sc.adj && sc.adj.parts.indexOf(x) > -1 ? sc[x] : ms.calc[x] === null ? (sc[x] || 0) : ms.calc[x]);
      bars.push({ l: RP_MONTHS[i], v: Math.round(part('ac') + part('pd') + part('bc')) });
    });
    if (bars.length) blocks.push({ t: 'cols', title: 'Month by month', sub: 'Academic, Development and Conduct together, of 600 points', max: 600, items: bars, small: true,
      note: 'Each bar uses only what was entered in that month.' + (st.hifz ? '' : ' The Islamic Curriculum is not in it: examinations are entered twice a year.') });
  }
  blocks.push({ t: 'break' });
  blocks.push({ t: 'title', title: st.name + ', the detail', sub: ctx.campus + ' Campus, ' + st.year });
  if (!st.hifz) {
    blocks.push({ t: 'table', title: 'Islamic Studies, class by class', sub: 'from the class attendance and the Gradebook', head: ['Period', 'Class', 'Teacher', 'Present', 'Tardy', 'Absent', 'Excused', 'Attended', 'Handed in', 'Result'], num: [3, 4, 5, 6, 7, 8, 9], rows: attRows,
      note: attRows.length ? 'Attendance is worked out from the days that were entered. Tardy counts as attended and Excused is left out.' : 'No class period is running for this year yet.' });
    if (sc.isl.subjects.length && (full || keys === null)) blocks.push({ t: 'table', title: 'Islamic subjects', sub: sc.isl.src + ', this year', head: ['Subject', 'Result'], num: [1], rows: sc.isl.subjects.map((s) => [s.name, cell(pctTxt(s.pct), s.rule && s.pct < 0.6 ? 'bad' : '')]), half: true });
    if (missing.length) blocks.push({ t: 'table', title: 'Work not handed in', sub: 'marked Missing by the teacher', head: ['Subject', 'Assignment', 'Due'], rows: missing.slice(0, 12), note: missing.length > 12 ? 'And ' + (missing.length - 12) + ' more.' : '', half: true });
  }
  if (full) {
    blocks.push({ t: 'table', title: 'Personal Development', sub: Math.round(sc.pd) + ' of 180 this year', head: ['Area', 'Entered', 'Tardy', 'Attended', 'Points'], num: [1, 2, 3, 4], half: true,
      rows: sc.areas.map((a) => [a.name, a.n + a.E ? a.n + a.E : 'none', a.T || '', pctTxt(a.pct), r1(a.pts)]),
      note: 'Each area is the attended share of what was entered, turned into its points (' + pdNote(sc.areas) + '). An area with nothing entered gives full points, because that is not the student\'s doing.' });
    blocks.push({ t: 'table', title: 'Behavior & Conduct', sub: sc.bc === null ? 'no entry yet' : Math.round(sc.bc) + ' of 60 this year', head: ['Area', 'Average', 'Weight', 'Points'], num: [1, 2, 3], half: true,
      rows: sc.conduct.cats.map((x) => [x.name, x.avg === null ? 'none' : r1(x.avg), x.weight, x.pts === null ? 'none' : r1(x.pts)]),
      note: sc.conduct.n ? 'The average of the ' + sc.conduct.n + (sc.conduct.n === 1 ? ' entry' : ' entries') + ' made this year, each area scored 1 to 10 and weighted by its share of the 60 points.' : '' });
    blocks.push({ t: 'cols', title: 'Academic Coursework', sub: sc.ac === null ? 'no evaluation entered yet' : Math.round(sc.ac) + ' of 360 this year', max: 36, half: true, items: sc.evals.months.filter((m) => m.k <= ctx.today.slice(0, 7)).map((m) => ({ l: m.m, v: m.v, none: m.v === null || m.v === undefined })),
      note: 'The tutor\'s monthly evaluation, out of 36. The average of the months entered is scaled to 360. Academic Coursework sessions attended in these dates: ' + (tut.n ? (tut.P + tut.T) + ' of ' + tut.n : 'none entered') + '.' });
  }
  blocks.push({ t: 'foot', text: foot(ctx, w), name: st.name });
  return { title: st.name + ', ' + range.label, blocks: blocks, data: { id: st.id, name: st.name, year: st.year, tcs: sc.tcs, ic: sc.ic, ac: sc.ac, pd: sc.pd, bc: sc.bc, tier: full ? { n: t.n, kind: t.kind, label: t.label, why: t.why, next: t.next || '' } : null, adjusted: !!sc.adj } };
}
/** One line per student: used by the campus and year reports. */
function lines(ctx, list) {
  return list.map((st) => {
    const sc = rpScore(st, ctx); let p = 0, n = 0;
    ctx.per.filter((x) => sameGrade(x.grade, st.grade)).forEach((x) => { const k = ctx.inRange('isl', String(x.id), st.sid); p += k.P + k.T; n += k.n; });
    return { st: st, sc: sc, att: n ? p / n : null, attP: p, attN: n, tut: ctx.inRange('ac', '', st.sid).pct };
  });
}
async function groupDoc(ctx, range, grade, w, withHifz) {
  const all = await rpStudents(ctx.c, ctx.campus, !!(w.hifz && withHifz)), list = all.filter((s) => !grade || sameGrade(s.grade, grade));
  if (!list.length) fail('There are no students on the roster for that report.');
  const ls = lines(ctx, list), jam = ls.filter((l) => !l.st.hifz), hifz = ls.filter((l) => l.st.hifz), gp = await gaps(ctx, range.from, range.to, grade), blocks = [], years = [];
  jam.forEach((l) => { if (years.indexOf(l.st.year) < 0) years.push(l.st.year); });
  const avg = (xs, f) => { const v = xs.map(f).filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const scored = jam.filter((l) => l.sc.ic !== null); let aP = 0, aN = 0; jam.forEach((l) => { aP += l.attP; aN += l.attN; });
  const attention = jam.filter((l) => ['rule', 'none', 'adjusted'].indexOf(l.sc.tier.kind) > -1).map((l) => { const t = l.sc.tier; return [l.st.name, l.st.year, t.kind === 'adjusted' ? 'Was ' + String(t.was || '').toLowerCase() + '. ' + t.why : t.why, tierCell(t)]; });
  const what = grade ? yrOf(grade) : ctx.campus + ' Campus';
  blocks.push(hero(grade ? 'Year Report' : 'Campus Report', what, grade ? ctx.campus + ' Campus, ' + jam.length + (jam.length === 1 ? ' student' : ' students') : jam.length + ' students in ' + years.length + (years.length === 1 ? ' year' : ' years') + (hifz.length ? ', ' + hifz.length + ' Hifz' + (hifz.length === 1 ? ' student' : ' students') : ''), range, ctx));
  { const xn = excNote(ctx, range.from, range.to); if (xn) blocks.push({ t: 'note', text: xn }); }
  blocks.push({ t: 'kpis', items: [{ v: scored.length ? String(Math.round(avg(scored, (l) => l.sc.tcs))) : 'pending', l: 'average composite score, of 1,200' }, { v: pctTxt(aN ? aP / aN : null), l: 'class attendance, all periods' },
    { v: String(gp.total), l: 'attendances and entries not filled in' }, { v: String(attention.length), l: attention.length === 1 ? 'student needs attention' : 'students need attention' }] });
  if (jam.length) {
    const cnt = (f) => jam.filter(f).length, byRule = cnt((l) => l.sc.tier.kind === 'rule'), adjN = cnt((l) => l.sc.tier.kind === 'adjusted');
    blocks.push({ t: 'split', title: 'Students by tier', sub: 'the ' + ctx.yr.name + ' year so far' + (hifz.length ? '. Hifz students have no tier' : ''), items: [
      { l: 'Diamond', n: cnt((l) => l.sc.tier.n === 4), tier: 4 }, { l: 'Gold', n: cnt((l) => l.sc.tier.n === 3), tier: 3 }, { l: 'Silver', n: cnt((l) => l.sc.tier.n === 2), tier: 2 },
      { l: 'Bronze', n: cnt((l) => l.sc.tier.n === 1), tier: 1, x: byRule ? byRule + ' by a rule' : '' }, { l: 'No tier', n: cnt((l) => l.sc.tier.n === 0), tier: 0 }, { l: 'Pending', n: cnt((l) => l.sc.tier.kind === 'pending'), tier: -1 }],
      note: adjN ? adjN + ' set by the administration.' : '' });
    if (!grade) blocks.push({ t: 'table', title: 'Each year at a glance', sub: 'average points this year: Islamic of 600, Academic of 360, Development of 180, Conduct of 60', head: ['Year', 'Students', 'Islamic', 'Academic', 'Development', 'Conduct', 'Composite', 'Attendance'], num: [1, 2, 3, 4, 5, 6, 7],
      rows: years.map((y) => { const xs = jam.filter((l) => l.st.year === y), s2 = xs.filter((l) => l.sc.ic !== null); let p = 0, n = 0; xs.forEach((l) => { p += l.attP; n += l.attN; });
        return [y, xs.length, pts(avg(xs, (l) => l.sc.ic)), pts(avg(xs, (l) => l.sc.ac)), pts(avg(xs, (l) => l.sc.pd)), pts(avg(xs, (l) => l.sc.bc)), s2.length ? { v: String(Math.round(avg(s2, (l) => l.sc.tcs))), bar: avg(s2, (l) => l.sc.tcs) / 1200 } : 'pending', cell(pctTxt(n ? p / n : null), n && p / n < 0.9 ? 'bad' : '')]; }) });
  }
  blocks.push({ t: 'table', title: 'What was filled in, by program', sub: 'entered, of what was due in these dates', head: ['Program', 'What', 'Who fills it in', 'Entered', 'Due', 'Not filled'], num: [3, 4, 5],
    rows: gp.programs.map((p) => [p.program, p.what, p.who, p.entered, p.due, cell(p.missing, p.missing ? 'bad' : 'good')]),
    note: (gp.programs.length ? 'Due means a class day, sitting or month inside these dates that has passed, with holidays and excused days left out. Counting starts at the first entry on record this year.' : 'Nothing has been entered in these dates yet.') + (gp.unused.length ? ' Nothing entered at all this year: ' + gp.unused.slice(0, 8).join('; ') + (gp.unused.length > 8 ? '; and ' + (gp.unused.length - 8) + ' more' : '') + '.' : '') });
  blocks.push({ t: 'break' });
  blocks.push({ t: 'title', title: what + ', what was not filled in', sub: nice(range.from) + ' to ' + nice(range.to) });
  chunk(blocks, { t: 'table', title: 'By person', sub: 'each person once, with everything they fill in; most unfilled first', head: ['Person', 'Role', 'What they fill in, and how much is entered', 'Not filled', 'Latest gaps'], num: [3], rows: peopleRows(gp.people),
    note: 'A class attendance counts as not filled when a class day has passed and no attendance was entered for that class. It is listed under the teacher on the teaching grid for that period. Personal Development belongs to the Principal, conduct entries to the Staff, and Academic Coursework attendance and evaluations to the Tutors.' }, 16);
  if (gp.weeks.some((x) => x.v)) blocks.push({ t: 'cols', title: 'Class attendance not filled in, week by week', sub: 'the last eight weeks of these dates', items: gp.weeks, warn: true });
  if (attention.length) chunk(blocks, { t: 'table', title: 'Students who need attention', sub: 'held back by a rule, without a tier, or adjusted', head: ['Student', 'Year', 'Why', 'Tier'], rows: attention }, 18);
  blocks.push({ t: 'break' });
  blocks.push({ t: 'title', title: what + ', every student', sub: 'points for the ' + ctx.yr.name + ' year so far, attendance for ' + nice(range.from) + ' to ' + nice(range.to) });
  years.forEach((y) => {
    const xs = jam.filter((l) => l.st.year === y);
    chunk(blocks, { t: 'table', title: y, sub: xs.length + (xs.length === 1 ? ' student' : ' students'), head: ['Student', 'Islamic', 'Academic', 'Development', 'Conduct', 'Composite', 'Attendance', 'Tier'], num: [1, 2, 3, 4, 5, 6],
      rows: xs.map((l) => [l.st.name, pts(l.sc.ic), pts(l.sc.ac), pts(l.sc.pd), pts(l.sc.bc), l.sc.ic === null ? 'pending' : { v: String(Math.round(l.sc.tcs)), bar: l.sc.tcs / 1200 }, cell(pctTxt(l.att), l.att !== null && l.att < 0.9 ? 'bad' : ''), tierCell(l.sc.tier)]) }, 24);
  });
  if (hifz.length) chunk(blocks, { t: 'table', title: 'Hifz', sub: hifz.length + (hifz.length === 1 ? ' student' : ' students') + ', reports without a tier', head: ['Student', 'Academic, 360', 'Development, 180', 'Conduct, 60', 'Sessions attended', 'Tier'], num: [1, 2, 3, 4],
    rows: hifz.map((l) => [l.st.name, pts(l.sc.ac), pts(l.sc.pd), pts(l.sc.bc), pctTxt(l.tut), tierCell(l.sc.tier)]) }, 24);
  blocks.push({ t: 'foot', text: foot(ctx, w), name: grade ? yrOf(grade) + ', ' + ctx.campus : ctx.campus + ' Campus' });
  return { title: (grade ? yrOf(grade) + ', ' : '') + ctx.campus + ' Campus, ' + range.label, blocks: blocks, data: { students: ls.length, gaps: gp, attention: attention.length } };
}
async function classDoc(ctx, range, key, w) {
  const p = ctx.per.filter((x) => x.key === key)[0]; if (!p) fail('That class period is not on the list.');
  const c = ctx.c, from = range.from, to = range.to, list = (await rpStudents(c, ctx.campus, false)).filter((s) => sameGrade(s.grade, p.grade)), E = await entered(ctx), cd = classDays(c);
  const cls = ctx.cls.filter((x) => x.key === key && x.term === ctx.term), ids = {}; cls.forEach((x) => { ids[x.id] = 1; });
  const tot = { P: 0, T: 0, A: 0, E: 0 }, items = {}, spread = [0, 0, 0, 0, 0]; let rs = 0, rn = 0, need = 0;
  const rows = list.map((st) => {
    const k = ctx.inRange('isl', String(p.id), st.sid), ss = (ctx.gb.pages[st.sid] || []).filter((s) => ids[s.id]);
    ['P', 'T', 'A', 'E'].forEach((x) => { tot[x] += k[x]; });
    let miss = 0; const res = ss.filter((s) => s.pct !== null && s.pct !== undefined);
    ss.forEach((s) => { (s.items || []).forEach((i) => { if (i.date && (i.date < from || i.date > to)) return; const kk = (i.date || '') + '|' + i.title, x = items[kk] || (items[kk] = { title: i.title, type: i.type, date: i.date, max: i.max, of: 0, hin: 0, marked: 0, sum: 0, n: 0 }); x.of++; if (i.mark === '') return; x.marked++; if (String(i.mark) === 'M') { miss++; x.miss = (x.miss || 0) + 1; return; } x.hin++; const v = Number(i.mark); if (isFinite(v) && i.max) { x.sum += v / i.max; x.n++; } }); });
    const r = res.length ? res.reduce((a, s) => a + s.pct, 0) / res.length : null;
    if (r !== null) { rs += r; rn++; spread[r < 60 ? 0 : r < 70 ? 1 : r < 80 ? 2 : r < 90 ? 3 : 4]++; }
    if ((k.pct !== null && k.pct < 0.9) || (r !== null && r < 60)) need++;
    return [st.name, k.P, k.T, k.A, k.E, cell(pctTxt(k.pct), k.pct !== null && k.pct < 0.9 ? 'bad' : ''), cell(r === null ? 'none' : Math.round(r) + '%', r !== null && r < 60 ? 'bad' : ''), miss || ''];
  });
  const n = tot.P + tot.T + tot.A, gap = span(E.isl[p.id], from, to < ctx.today ? to : addDays(ctx.today, -1), (d) => cd.indexOf(weekday(d)) > -1 && !offLine(ctx.hol, d, ctx.campus, 'isl'));
  const subjects = periodLabel(p.name, cls) || 'Class', teachers = (p.names || []).join(', ') || 'no teacher set', blocks = [];
  blocks.push(hero('Class Report', subjects + ', ' + yrOf(p.grade), ctx.campus + ' Campus, ' + p.period + (ctx.term ? ', ' + ctx.term : '') + '. ' + teachers + '. ' + list.length + (list.length === 1 ? ' student.' : ' students.'), range, ctx));
  { const xn = excNote(ctx, from, to, 'isl'); if (xn) blocks.push({ t: 'note', text: xn }); }
  blocks.push({ t: 'kpis', items: [{ v: pctTxt(n ? (tot.P + tot.T) / n : null), l: 'attendance of the days entered' }, { v: rn ? Math.round(rs / rn) + '%' : 'none', l: 'class result so far' },
    { v: gap ? gap.miss.length + (gap.miss.length === 1 ? ' day' : ' days') : 'none', l: 'attendance not filled in' + (gap && gap.miss.length ? ' (' + gap.miss.slice(-3).map((d) => nice(d, true)).join(', ') + ')' : '') }, { v: String(need), l: need === 1 ? 'student needs attention' : 'students need attention' }] });
  if (rn) blocks.push({ t: 'cols', title: 'Results spread', sub: 'students by result this semester', half: true, items: ['Below 60', '60 to 69', '70 to 79', '80 to 89', '90 and up'].map((l, i) => ({ l: l, v: spread[i] })) });
  blocks.push({ t: 'split', title: 'Attendance marks', sub: gap ? 'Entered on ' + gap.entered + ' of ' + gap.due + ' class days' : 'Nothing entered in these dates', half: true, items: [{ l: 'Present', n: tot.P, c: 'good' }, { l: 'Tardy', n: tot.T, c: 'warn' }, { l: 'Absent', n: tot.A, c: 'bad' }, { l: 'Excused', n: tot.E, c: 'mute' }] });
  chunk(blocks, { t: 'table', title: 'Every student in this class', sub: '', head: ['Student', 'Present', 'Tardy', 'Absent', 'Excused', 'Attended', 'Result', 'Missing work'], num: [1, 2, 3, 4, 5, 6, 7], rows: rows }, 22);
  const il = Object.keys(items).sort().reverse().slice(0, 6).map((kk) => { const x = items[kk]; return [x.title, x.type || '', x.date ? nice(x.date, true) : '', x.max || '', x.marked + ' / ' + x.of, cell(x.miss || 0, x.miss ? 'bad' : ''), x.n ? Math.round(x.sum / x.n * 100) + '%' : 'not marked']; });
  if (il.length) blocks.push({ t: 'table', title: 'Assignments', sub: 'the most recent in these dates, as published to students', head: ['Assignment', 'Type', 'Due', 'Out of', 'Marked', 'Missing', 'Class average'], num: [3, 4, 5, 6], rows: il });
  blocks.push({ t: 'foot', text: foot(ctx, w), name: subjects + ', ' + yrOf(p.grade) });
  return { title: subjects + ', ' + yrOf(p.grade) + ', ' + p.period + ', ' + range.label, blocks: blocks, data: { students: list.length, attendance: n ? (tot.P + tot.T) / n : null } };
}

/* ------------------------------------------------------------------ what the page calls */
/** What this person may generate, already narrowed to their own campuses, classes and students. */
async function rpOptions(c) {
  const w = await rpWho(c), yr = yearSpan(c), camps = (await progCampuses(c, false)).filter((k) => !w.campuses.length || w.campuses.indexOf(k) > -1), perAll = await gbPeriods(c), out = [];
  let cfg = { term: '', terms: [] }; try { cfg = await gbCfg(c); } catch (e) {} const cls = await gbClasses(c);
  const hol = await daysOff(c), t = today(c);
  for (const k of camps) {
    const per = Object.keys(perAll).map((x) => perAll[x]).filter((p) => p.campus === k && p.active && (w.keys === null || w.keys.indexOf(p.key) > -1)).sort((a, b) => gradeOrd(a.grade) - gradeOrd(b.grade) || String(a.period).localeCompare(String(b.period), undefined, { numeric: true }));
    let students = await rpStudents(c, k, w.hifz); if (w.keys !== null) students = students.filter((s) => per.some((p) => sameGrade(p.grade, s.grade)));
    if (!students.length && !per.length) continue;
    const years = []; students.forEach((s) => { const y = years.filter((x) => x.label === s.year)[0]; if (y) y.n++; else years.push({ grade: s.grade, label: s.year, n: 1 }); });
    out.push({ campus: k, read: 'live', excused: hol.filter((h) => h.kind === 'excused' && (h.campus === 'ALL' || String(h.campus).toLowerCase() === k.toLowerCase()) && h.end >= yr.start && h.start <= yr.end).map((h) => ({ start: h.start, end: h.end, note: h.note, programs: progText(h.progs) })),
      years: years, students: students.map((s) => ({ id: s.id, name: s.name, year: s.year })),
      classes: per.map((p) => ({ key: p.key, year: yrOf(p.grade), period: p.period, subject: periodLabel(p.name, cls.filter((x) => x.key === p.key && x.term === cfg.term && x.status === 'open')) })) });
  }
  return { level: w.level, excusedDev: w.dev, teacher: w.level === 5, hifzOk: w.hifz && out.some((k) => k.students.some((x) => x.year === 'Hifz')), year: yr.name, campuses: out, presets: presets({ today: t, yr: yr, term: cfg.term, terms: cfg.terms || [] }),
    canAdjust: w.level <= 4 && w.edit, canExam: w.edit, canSource: w.level <= 2 && w.edit, canSave: w.edit, canRefresh: false, live: true, source: /gradebook/i.test(String((c.set || {})['Tier Islamic Source'] || '')) ? 'Gradebook' : 'Final examinations', last: stamp(c), cadence: '' };
}
/** kind: 'campus' | 'year' | 'class' | 'student'. q: { campus, grade, key, id, preset, from, to, hifz } */
/* ------------------------------------------------------------------ the report card */
/** A card in the layout of the school's own progress report, made to be handed to the student: it fits half a letter sheet,
 *  so two are printed on a sheet and cut apart. It carries the subjects with each semester's score, the points of the four
 *  parts, the Tier Composite Score and the tier, comments and a signature line, and none of the attendance detail behind them.
 *  Every figure is the one the tiers are worked out from (rpScore): nothing is typed in here but the comments.
 *  What is not entered yet is sent along for the person making the card; it is shown beside the card, never printed on it. */
const CARD_NOTE = 280;                                                     // what fits the comments box of a half sheet
function cardBlock(st, ctx, w, no, note, full) {
  const sc = rpScore(st, ctx), t = sc.tier, sems = semesters(ctx), names = (ctx.terms || []).length >= 2 ? ctx.terms.slice(0, 2).map((x) => x.name) : sems.map((x) => x.name);
  const cur = ctx.end.slice(0, 7), begun = sems.map((x) => x.a <= cur), grade = {}, rows = {}, order = [], missing = [];
  ctx.per.forEach((p) => { grade[p.key] = p.grade; });
  const row = (name) => { if (!rows[name]) { rows[name] = { name: name, max: [null, null], got: [null, null], ids: [null, null] }; order.push(name); } return rows[name]; };
  if (!st.hifz) ctx.cls.filter((x) => sameGrade(grade[x.key], st.grade)).forEach((x) => {
    const i = names.indexOf(x.term); if (i < 0) return; const r = row(ctx.labels[x.id] || x.subject); r.ids[i] = x.id;
    if (ctx.gradebook) { const g = ((ctx.gb && ctx.gb.res[st.sid]) || {})[x.id]; r.max[i] = 100; if (g && g.pct !== null && g.pct !== undefined) r.got[i] = r1(g.pct); }
    else { const e = ((ctx.exams[st.sid] || {})[String(x.term).replace(/\D/g, '') || String(i + 1)] || {})[x.id]; r.max[i] = e ? e[1] : 100; if (e) r.got[i] = e[0]; }
  });
  const subjects = order.map((n) => rows[n]), tot = { max: [0, 0], got: [null, null] };
  subjects.forEach((r) => [0, 1].forEach((i) => { if (r.max[i] !== null) tot.max[i] += r.max[i]; if (r.got[i] !== null) tot.got[i] = (tot.got[i] || 0) + r.got[i]; else if (r.max[i] !== null && begun[i] && (i === 0 && begun[1] || ctx.end >= lastOf(sems[i].b))) missing.push(r.name + ', ' + names[i]); }));
  const per = (k) => (sc.sems ? sc.sems.map((x) => x[k]) : begun[1] ? [null, sc.calc[k]] : [sc.calc[k], null]);
  const programs = [{ name: 'Academic Studies', max: RP_MAX.ac, sem: per('ac'), pts: sc.ac }, { name: 'Behavior & Conduct', max: RP_MAX.bc, sem: per('bc'), pts: sc.bc }, { name: 'Personal Development', max: RP_MAX.pd, sem: per('pd'), pts: sc.pd }];
  if (sc.ac === null) missing.push('Academic Studies: no evaluation entered'); if (sc.bc === null) missing.push('Behavior & Conduct: no entry');
  return { t: 'card', id: st.id, name: st.name, no: no || '', year: st.year, campus: ctx.campus, ay: ctx.yr.name, issued: nice(ctx.today), noteMax: CARD_NOTE, sems: names, source: ctx.gradebook ? 'Gradebook' : 'Final examinations', hifz: st.hifz,
    subjects: subjects, totals: tot, ic: sc.ic, icSem: per('ic'), pct: sc.ic === null ? null : Math.round(sc.ic / RP_MAX.ic * 10000) / 100, programs: programs,
    legend: [['Tier 4', '1100 to 1200', 4], ['Tier 3', '900 to 1099', 3], ['Tier 2', '600 to 899', 2], ['Tier 1', '240 to 599', 1]], tcs: sc.tcs,
    score: st.hifz || sc.ic === null ? null : Math.round(sc.tcs * 100) / 100, tier: t.n, tierKind: t.kind, tierLabel: t.label, why: t.why || '', adjusted: !!sc.adj,
    comment: note ? note.text : '', commentBy: note ? note.by_name : '', canAdjust: w.level <= 4 && w.edit && !st.hifz, calc: (() => { let b0 = sc; if (sc.adj) { ctx.noAdjust = true; try { b0 = rpScore(st, ctx); } finally { ctx.noAdjust = false; } } return { ic: b0.ic, ac: b0.ac, pd: b0.pd, bc: b0.bc, label: b0.tier.label }; })(),
    adj: (() => { const a = ctx.adj[st.sid]; return a ? { tier: a.tier, ic: a.ic, ac: a.ac, pd: a.pd, bc: a.bc, note: a.note, by: a.by, at: a.at } : null; })(),
    canComment: w.level <= 4 && w.edit, canScore: w.level <= 4 && w.edit && !ctx.gradebook && !st.hifz && !sc.adj, semKeys: names.map((n, i) => String(n).replace(/\D/g, '') || String(i + 1)), missing: missing.slice(0, 12), more: Math.max(0, missing.length - 12),
    /* What stands behind the points, kept with a released card so a parent can read it: the evaluations month by month, the six
       areas of Personal Development, the six lines of the conduct rubric, and the rules that bind the tier. */
    detail: !full ? null : { evals: sc.evals.months.filter((m) => m.v !== null).map((m) => ({ m: m.m, v: r1(m.v) })),
      areas: st.hifz ? [] : sc.areas.map((a) => ({ name: a.name, pts: r1(a.pts), max: a.max, P: a.P, T: a.T, A: a.A, E: a.E })),
      conduct: sc.conduct.cats.map((k) => ({ name: k.name, weight: k.weight, pts: k.pts === null || k.pts === undefined ? null : r1(k.pts) })),
      rules: (t.rules || []).map((x) => ({ ok: x.ok, title: x.title, text: x.text })) } };
}
/** What a release made now would be called: the first semester's name until the second begins, then the full year. */
function releaseLabel(ctx) { const sems = semesters(ctx); return sems[1].a <= ctx.end.slice(0, 7) ? 'Full Year' : sems[0].name; }
/** q.id: one student's card. q.campus and q.grade: a card for everyone in that year, in the order of the roster. */
async function cardDoc(c, w, q, full) {
  if (w.level > 4) fail('The report card is made by the Principal and above.', 403);
  const yr = yearSpan(c).name, notes = {}, nos = {};
  let campus = String(q.campus || ''), list, title, name, one = 0;
  if (q.id) {
    const row = await c.db.one(`SELECT id, campus FROM students WHERE id = ?1 AND status = 'enrolled' AND active = 1`, Number(q.id) || 0); if (!row) fail('That student is not on the roster.');
    campus = row.campus; one = row.id; await rpCampusOk(c, w, campus);
    list = await rpStudents(c, campus, w.hifz, row.id); if (!list.length) fail('That student is not on the roster.');
    name = list[0].name; title = name + ', Progress Report Card';
  } else {
    await rpCampusOk(c, w, campus);
    list = (await rpStudents(c, campus, w.hifz)).filter((s) => sameGrade(s.grade, String(q.grade || ''))); if (!list.length) fail('No students are on the roster for that year.');
    name = campus + ' ' + list[0].year; title = name + ', Progress Report Cards';
  }
  const ctx = await rpCtx(c, campus, one ? { student: one } : undefined); await ctx.setRange(presets(ctx)[3]); await rpGradebook(ctx);
  (await c.db.all(`SELECT id, student_no FROM students WHERE campus = ?1 AND status = 'enrolled'`, campus)).forEach((r) => { nos[r.id] = r.student_no; });
  (await c.db.all('SELECT student_id, text, by_name FROM report_comments WHERE year = ?1', yr)).forEach((r) => { notes[r.student_id] = r; });
  const blocks = list.map((st) => cardBlock(st, ctx, w, nos[st.sid], notes[st.sid], full)), label = releaseLabel(ctx);
  const rel = await c.db.one(`SELECT COUNT(*) AS n, MAX(released_at) AS at, MAX(released_by) AS by_name FROM report_releases WHERE year = ?1 AND label = ?2 AND student_id IN (SELECT value FROM json_each(?3))`, yr, label, JSON.stringify(list.map((st) => st.sid)));
  return { title: title, blocks: blocks.concat([{ t: 'foot', text: foot(ctx, w), name: name }]),
    data: { id: one ? String(one) : '', name: name, card: true, count: blocks.length, tcs: one ? blocks[0].tcs : null, campus: campus, year: yr, label: label, canRelease: w.level <= 4 && w.edit,
      release: rel && rel.n ? { n: rel.n, at: rel.at, by: rel.by_name } : null } };
}
/** RELEASES the cards to the students and their parents: each card is kept as it stands now, with the details behind its points,
 *  and that copy is what they see. Releasing again replaces the copy of the same name (the semester, or the full year).
 *  q: { id } one student, or { campus, grade } everyone in a year. */
async function rpRelease(c, q) {
  const w = await rpWho(c); q = q || {}; if (w.level > 4 || !w.edit) fail('Report cards are released by the Principal and above.', 403);
  const doc = await cardDoc(c, w, q, true), at = stamp(c), d = doc.data;
  const rows = doc.blocks.filter((b) => b.t === 'card').map((b) => { const k = Object.assign({}, b, { canComment: false, canScore: false, canAdjust: false, adj: null, calc: null, missing: [], more: 0, commentBy: '' }); return { sid: Number(b.id), card: JSON.stringify(k) }; });
  const js = JSON.stringify(rows); if (js.length > 900000) fail('That is too many cards to release at once. Release one year at a time.');
  await c.db.run(`INSERT INTO report_releases (year, campus, student_id, label, card, released_by, released_at) SELECT ?2, ?3, value->>'sid', ?4, value->>'card', ?5, ?6 FROM json_each(?1) WHERE true
    ON CONFLICT(year, student_id, label) DO UPDATE SET card = excluded.card, campus = excluded.campus, released_by = excluded.released_by, released_at = excluded.released_at`, js, d.year, d.campus, d.label, w.name, at);
  return { ok: true, released: rows.length, label: d.label, at: at, by: w.name, pending: doc.blocks.filter((b) => b.t === 'card' && b.missing && b.missing.length).length };
}
/** Takes a release back: the students and parents no longer see those cards. Same q as rpRelease. */
async function rpReleaseBack(c, q) {
  const w = await rpWho(c); q = q || {}; if (w.level > 4 || !w.edit) fail('Report cards are released by the Principal and above.', 403);
  const doc = await cardDoc(c, w, q, false), d = doc.data;
  const r = await c.db.run(`DELETE FROM report_releases WHERE year = ?1 AND label = ?2 AND student_id IN (SELECT value FROM json_each(?3))`, d.year, d.label, JSON.stringify(doc.blocks.filter((b) => b.t === 'card').map((b) => Number(b.id))));
  return { ok: true, removed: r.changes, label: d.label };
}
/** A student's own released cards, newest first. Anyone else gets an empty list. */
async function rpReleased(c) {
  const me = await whoIs(c); if ((me.isOwner && !me.previewing) || me.rowScope !== 'own' || !me.email) return [];
  const st = await selfStudent(c, me); if (!st) return [];
  return (await c.db.all('SELECT year, label, card, released_at FROM report_releases WHERE student_id = ?1 ORDER BY released_at DESC, id DESC LIMIT 12', st.id))
    .map((r) => { let card = null; try { card = JSON.parse(r.card); } catch (e) {} return { year: r.year, label: r.label, at: r.released_at, card: card }; }).filter((r) => r.card);
}
/** The comments on a student's report card for this academic year. A Principal and above. */
async function rpCommentSave(c, id, text) {
  const w = await rpWho(c); if (w.level > 4 || !w.edit) fail('The comments on a report card are written by the Principal and above.', 403);
  const row = await c.db.one(`SELECT id, campus FROM students WHERE id = ?1 AND status = 'enrolled'`, Number(id) || 0); if (!row) fail('That student is not on the roster.');
  await rpCampusOk(c, w, row.campus);
  const v = String(text == null ? '' : text).replace(/\r/g, '').replace(/\n{2,}/g, '\n').trim().slice(0, CARD_NOTE).trim(), yr = yearSpan(c).name;
  if (!v) await c.db.run('DELETE FROM report_comments WHERE year = ?1 AND student_id = ?2', yr, row.id);
  else await c.db.run(`INSERT INTO report_comments (year, student_id, campus, text, by_name, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(year, student_id) DO UPDATE SET text = excluded.text, by_name = excluded.by_name, at = excluded.at, campus = excluded.campus`, yr, row.id, row.campus, v, w.name, stamp(c));
  return { ok: true, text: v };
}

/** Where the Islamic Curriculum's 600 points come from: the final examinations entered here, or the Gradebook. The Supervisor and above. */
async function rpSourceSave(c, src) {
  const w = await rpWho(c); if (w.level > 2) fail('Only the Supervisor and above can change where the scores come from.', 403);
  const v = /gradebook/i.test(String(src || '')) ? 'Gradebook' : 'Final examinations';
  await saveSettings(c, { 'Tier Islamic Source': v });
  return { ok: true, source: v };
}
async function rpReport(c, kind, q) {
  const w = await rpWho(c); q = q || {};
  if (kind === 'card') return cardDoc(c, w, q);
  if (kind === 'student') {
    const row = await c.db.one(`SELECT id, campus FROM students WHERE id = ?1 AND status = 'enrolled' AND active = 1`, Number(q.id) || 0); if (!row) fail('That student is not on the roster.');
    await rpCampusOk(c, w, row.campus);
    const st = (await rpStudents(c, row.campus, w.hifz, row.id))[0]; if (!st) fail('That student is not on the roster.');
    const ctx = await rpCtx(c, row.campus, { student: row.id });
    if (w.keys !== null && !ctx.per.some((p) => w.keys.indexOf(p.key) > -1 && sameGrade(p.grade, st.grade))) fail('That student is not in one of your classes.', 403);
    const range = rangeOf(ctx, q); await ctx.setRange(range); await rpGradebook(ctx);
    return studentDoc(st, ctx, range, w.level === 5 ? 'islamic' : 'full', w.level === 5 ? w.keys : null, w);
  }
  if (kind === 'class') {
    const p = (await gbPeriods(c))[String(q.key || '')]; if (!p) fail('That class period is not on the list.');
    await rpCampusOk(c, w, p.campus); if (w.keys !== null && w.keys.indexOf(p.key) < 0) fail('That class is not one of yours.', 403);
    const ctx = await rpCtx(c, p.campus), range = rangeOf(ctx, q); await ctx.setRange(range); await rpGradebook(ctx);
    return classDoc(ctx, range, p.key, w);
  }
  if (w.level > 4) fail('Campus and year reports are for Principals and above.', 403);
  const campus = String(q.campus || ''); await rpCampusOk(c, w, campus);
  const ctx = await rpCtx(c, campus), range = rangeOf(ctx, q); await ctx.setRange(range); await rpGradebook(ctx);
  return groupDoc(ctx, range, kind === 'year' ? String(q.grade || '') : '', w, q.hifz === true);
}


/** A student's own overview in full: the same document a Principal sees for him, for the year so far, without the adjustment note. */
async function rpMineDoc(c) {
  const me = await whoIs(c); if ((me.isOwner && !me.previewing) || me.rowScope !== 'own' || !me.email) return null;
  const s = await selfStudent(c, me); if (!s) return null;
  return overviewDoc(c, s, 3, 'My Overview');
}
/** One student's whole report as he sees it himself: every program, class by class and subject by subject. For the student, or for
 *  his parent (the caller has checked who is asking). s: { id, campus }; i: which stretch of dates (0 this month, 1 three months,
 *  2 this semester, 3 the full year); title: 'My Overview' for the student, otherwise the student's name is used. */
export async function overviewDoc(c, s, i, title) {
  const st = (await rpStudents(c, s.campus, true, s.id))[0]; if (!st) return null;
  const ctx = await rpCtx(c, s.campus, { student: s.id }), ps = presets(ctx), range = ps[Number(i) >= 0 && Number(i) <= 3 ? Number(i) : 3] || ps[3]; await ctx.setRange(range); await rpGradebook(ctx);
  const doc = studentDoc(st, ctx, range, 'own', null, { name: 'the portal' });
  doc.blocks[0].kind = title || 'Progress Report'; doc.title = title || st.name + ', ' + range.label;
  doc.blocks.forEach((b) => { if (b.t === 'foot') b.text = 'Worked out from what has been entered in the portal up to this moment.'; });
  return doc;
}

/* ------------------------------------------------------------------ the archive
 * A saved report is kept exactly as it stood that day: later attendance, marks or adjustments do not change it.
 * The server builds the report again when it is saved, so what is kept is always the portal's own figures, never something sent in.
 * Principals and above see the saved reports of their campuses. A teacher sees the ones he saved himself. */
const ARCHIVE_MAX = 1500000;
const archiveMine = (w) => (w.level <= 4 ? null : String(w.me.email || '').toLowerCase());
async function rpArchiveSave(c, kind, q) {
  const w = await rpWho(c), doc = await rpReport(c, kind, q), h = doc.blocks.filter((b) => b.t === 'hero')[0] || {}, text = JSON.stringify(doc);
  if (kind === 'card') { h.title = doc.data.name; h.range = 'Report Card'; h.year = yearSpan(c).name; }
  if (text.length > ARCHIVE_MAX) fail('This report is too large to keep. Save a shorter range of dates, or one year at a time.');
  let campus = String((q && q.campus) || ''), ref = '', subject = h.title || '';
  if (kind === 'card' && !(q && q.id)) ref = String((q && q.grade) || '');
  else if (kind === 'student' || kind === 'card') { const row = await c.db.one('SELECT campus FROM students WHERE id = ?1', Number(q.id) || 0); campus = row.campus; ref = String(Number(q.id)); }
  else if (kind === 'class') { const p = (await gbPeriods(c))[String(q.key)]; campus = p.campus; ref = p.key; }
  else if (kind === 'year') ref = String(q.grade || '');
  const made = await c.db.run('INSERT INTO report_archive (kind, campus, ref, subject, title, range_label, d_from, d_to, mode, year, doc, saved_by, saved_name, saved_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)',
    kind, campus, ref, subject, doc.title, h.range || '', '', '', kind === 'student' && w.level === 5 ? 'islamic' : 'full', h.year || '', text, String(w.me.email || '').toLowerCase(), w.name, stamp(c));
  return { id: made.id, title: doc.title };
}
/** q: { campus, kind, search }. The newest 300 that match, without the reports themselves. */
async function rpArchiveList(c, q) {
  const w = await rpWho(c), mine = archiveMine(w), camps = (await progCampuses(c, false)).filter((k) => !w.campuses.length || w.campuses.indexOf(k) > -1); q = q || {};
  const where = ['campus IN (SELECT value FROM json_each(?1))'], args = [JSON.stringify(camps)];
  const add = (sql, v) => { args.push(v); where.push(sql.replace('?', '?' + args.length)); };
  if (mine !== null) add('saved_by = ?', mine);
  if (q.campus) add('campus = ?', String(q.campus));
  if (['campus', 'year', 'class', 'student'].indexOf(q.kind) > -1) add('kind = ?', q.kind);
  const find = String(q.search || '').trim().slice(0, 60); if (find) add("title LIKE '%' || ? || '%'", find.replace(/[%_]/g, ' '));
  const rows = await c.db.all('SELECT id, kind, campus, subject, title, range_label, year, mode, saved_by, saved_name, saved_at, length(doc) AS size FROM report_archive WHERE ' + where.join(' AND ') + ' ORDER BY id DESC LIMIT 301', ...args);
  const me = String(w.me.email || '').toLowerCase();
  return { campuses: camps, more: rows.length > 300, canSave: w.edit, own: mine !== null,
    rows: rows.slice(0, 300).map((r) => ({ id: r.id, kind: r.kind, campus: r.campus, subject: r.subject, title: r.title, range: r.range_label, year: r.year, islamic: r.mode === 'islamic', by: r.saved_name, at: r.saved_at, size: r.size, canDelete: w.edit && (w.level <= 4 || r.saved_by === me) })) };
}
async function archiveRow(c, w, id) {
  const r = await c.db.one('SELECT id, campus, title, doc, saved_by, saved_name, saved_at FROM report_archive WHERE id = ?1', Number(id) || 0); if (!r) fail('That report is no longer in the archive.');
  await rpCampusOk(c, w, r.campus); const mine = archiveMine(w); if (mine !== null && r.saved_by !== mine) fail('That report was saved by someone else.', 403);
  return r;
}
async function rpArchiveGet(c, id) {
  const w = await rpWho(c), r = await archiveRow(c, w, id); let doc; try { doc = JSON.parse(r.doc); } catch (e) { fail('That saved report cannot be read.'); }
  doc.saved = { by: r.saved_name, at: r.saved_at, id: r.id }; return doc;
}
async function rpArchiveDelete(c, id) {
  const w = await rpWho(c), r = await archiveRow(c, w, id);
  await c.db.run('DELETE FROM report_archive WHERE id = ?1', r.id); return { removed: true, title: r.title };
}

register({
  rpOptions: { rule: ['Progress Reports', 'view'], run: rpOptions },
  rpReport: { rule: ['Progress Reports', 'view'], run: rpReport },
  rpSourceSave: { rule: ['Progress Reports', 'edit'], write: true, run: rpSourceSave },
  rpCommentSave: { rule: ['Progress Reports', 'edit'], write: true, run: rpCommentSave },
  rpRelease: { rule: ['Progress Reports', 'edit'], write: true, run: rpRelease },
  rpReleaseBack: { rule: ['Progress Reports', 'edit'], write: true, run: rpReleaseBack },
  rpReleased: { rule: 'session', run: rpReleased },
  rpMineDoc: { rule: 'session', run: rpMineDoc },
  rpArchiveSave: { rule: ['Progress Reports', 'edit'], run: rpArchiveSave },
  rpArchiveList: { rule: ['Progress Reports', 'view'], run: rpArchiveList },
  rpArchiveGet: { rule: ['Progress Reports', 'view'], run: rpArchiveGet },
  rpArchiveDelete: { rule: ['Progress Reports', 'edit'], run: rpArchiveDelete }
});
