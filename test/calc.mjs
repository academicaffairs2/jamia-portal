// The result a teacher sees while typing (the page's gbCalc) and the one the server keeps (calc) must always agree. No server needed.
import fs from 'node:fs';
import vm from 'node:vm';
import { calc } from '../worker/mod/gradebook.mjs';
const html = fs.readFileSync(new URL('../src/views/gradebook.html', import.meta.url), 'utf8');
const at = html.indexOf('function gbCalc('); if (at < 0) throw new Error('gbCalc is not in the page');
let depth = 0, end = -1;
for (let i = html.indexOf('{', at); i < html.length; i++) { if (html[i] === '{') depth++; else if (html[i] === '}') { depth--; if (!depth) { end = i + 1; break; } } }
const gbCalc = vm.runInNewContext('(' + html.slice(at, end) + ')');
let seed = 20261210; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (a) => a[Math.floor(rnd() * a.length)];
const TYPES = ['Participation', 'Homework', 'Quizzes', 'Projects', 'Exams', 'Old Type'];
let same = 0, differ = 0, first = '';
for (let n = 0; n < 4000; n++) {
  const items = [], marks = {}, w = {};
  TYPES.slice(0, 5).forEach((t) => { if (rnd() < 0.9) w[t] = pick([0, 5, 10, 15, 20, 25, 40, 50]); });
  const count = Math.floor(rnd() * 9);
  for (let i = 0; i < count; i++) {
    const it = { id: 'i' + i, type: pick(TYPES), max: pick([0, 5, 10, 20, 33, 50, 100, '25', 7.5]) }; items.push(it);
    const v = pick([undefined, '', null, 'E', 'A', 'M', 0, 'x', String(Math.round(rnd() * Number(it.max || 10) * 2) / 2), Math.round(rnd() * Number(it.max || 10) * 10) / 10]);
    if (v !== undefined) marks[it.id] = v;
  }
  const mz = rnd() < 0.5, es = rnd() < 0.5, a = JSON.stringify(calc(items, marks, w, mz, es)), b = JSON.stringify(gbCalc(items, marks, w, mz, es));
  if (a === b) same++; else { differ++; if (!first) first = JSON.stringify({ items, marks, w, mz, es }) + '\n server ' + a + '\n page   ' + b; }
}
// a few fixed cases, worked by hand
const fixed = [
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Homework', max: 20 }], { a: 40, b: 18 }, { Exams: 50, Homework: 50 }, true, true, 85],
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Homework', max: 20 }], { a: 40 }, { Exams: 50, Homework: 50 }, true, true, 80],          // empty type spread
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Homework', max: 20 }], { a: 40 }, { Exams: 50, Homework: 50 }, true, false, 40],         // empty type counts as nothing earned
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Exams', max: 50 }], { a: 40, b: 'M' }, { Exams: 100 }, true, true, 40],                // missing is zero
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Exams', max: 50 }], { a: 40, b: 'M' }, { Exams: 100 }, false, true, 80],               // missing left out
  [[{ id: 'a', type: 'Exams', max: 50 }, { id: 'b', type: 'Exams', max: 50 }], { a: 'E', b: 'A' }, { Exams: 100 }, true, true, null]              // nothing to count
];
let hand = 0; fixed.forEach((f) => { const r = calc(f[0], f[1], f[2], f[3], f[4]), p = gbCalc(f[0], f[1], f[2], f[3], f[4]); if (r.pct === f[5] && p.pct === f[5]) hand++; else { differ++; first = first || 'by hand: wanted ' + f[5] + ' got ' + r.pct + ' / ' + p.pct; } });
if (first) console.log('FAIL', first);
console.log('calc: ' + (same + hand) + ' passed, ' + differ + ' failed');
process.exit(differ ? 1 : 0);
