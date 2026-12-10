/* What the school's own words mean: the years of the programme, the academic year, the Student ID.
 * No page of its own. The students, the classes, the gradebook and the reports all read from here. */
import { fail, clean, dayIn } from './util.mjs';

/** The time zone the portal's own dates are in (the academic year, "today" on the planner). Settings: Your Time Zone. */
export const portalTz = (c) => String((c.set || {})['Your Time Zone'] || 'America/Chicago');
export const today = (c) => dayIn(portalTz(c), c.now);

/* ------------------------------------------------------------------ years of the programme */
export const JAMIA_GRADES = ['1st Grade', '2nd Grade', '3rd Grade', '4th Grade', '5th Grade', 'Dora Tul Hadith'];
/** The grade choices of a roster. Settings may replace the Jamia list ("Jamia Grades": names separated by |). */
export function gradesOf(c, program) {
  if (/hifz/i.test(String(program))) return ['Hifz'];
  const own = String((c.set || {})['Jamia Grades'] || '').split('|').map((x) => clean(x, 40)).filter(Boolean);
  return own.length ? own : JAMIA_GRADES.slice();
}
/** "1st Grade", "Grade 1", "1st Year" and "1" all mean the same class; "Dora Tul Hadith", "Dora-e-Hadith" and "Grade 6" too. */
export function gradeKey(g) {
  const s = String(g || '').trim().toLowerCase(); if (!s) return '';
  if (/hifz/.test(s)) return 'hifz';
  if (/dora|daura|dawra|doura|hadith/.test(s)) return 'dora';
  const m = s.match(/\d+/); if (m) return parseInt(m[0], 10) === 6 ? 'dora' : 'g' + parseInt(m[0], 10);
  return s;
}
export const sameGrade = (a, b) => { const x = gradeKey(a), y = gradeKey(b); return !!x && x === y; };
/** A sort key: 1st, 2nd ... then Dora, then Hifz, then anything else, then no grade. */
export function gradeOrd(g) { const k = gradeKey(g); if (!k) return 99; if (k === 'dora') return 50; if (k === 'hifz') return 60; const m = /^g(\d+)$/.exec(k); return m ? Number(m[1]) : 70; }
/** 1 to 5 for the numbered years, 6 for Dora Tul Hadith, 0 when it cannot be told. */
export function gradeLevel(g) { const k = gradeKey(g), m = /^g(\d+)$/.exec(k); return k === 'dora' ? 6 : (m && +m[1] >= 1 && +m[1] <= 5 ? +m[1] : 0); }
/** How a class is called on the Islamic Studies pages: "1st Year", never "1st Grade". */
export function yearName(g) {
  const lv = gradeLevel(g); if (lv === 6) return 'Dora Tul Hadith'; if (!lv) return clean(g, 40);
  return lv + (lv === 1 ? 'st' : lv === 2 ? 'nd' : lv === 3 ? 'rd' : 'th') + ' Year';
}
/** 1st, 2nd ... by the number in front; anything without a number last. */
export const numOrd = (a, b) => { const n = (s) => { const m = /^\s*(\d+)/.exec(String(s || '')); return m ? Number(m[1]) : 1e9; }; return n(a) - n(b) || String(a).localeCompare(String(b)); };

/* ------------------------------------------------------------------ the academic year */
export const yearText = (a) => a + '-' + String((a + 1) % 100).padStart(2, '0');
/** The academic year a day falls in, as the year it starts: July to December count as that year, January to June as the year before. */
export function dayYear(day) { const m = /^(\d{4})-(\d{2})/.exec(String(day || '')); return m ? (+m[2] >= 7 ? +m[1] : +m[1] - 1) : 0; }
/** The year the school is in. It is HELD in Settings ("Academic Year") and only the close of the year changes it, so the
 *  rosters and the portal can never be in two different years. When Settings has none yet, it is worked out from today
 *  (the school year starts in August). open: the year is over (from 1 July) but has not been closed yet. */
export function yearNow(c) {
  const t = today(c); let name = String((c.set || {})['Academic Year'] || '').trim();
  if (!name) { const y = +t.slice(0, 4), m = +t.slice(5, 7); name = yearText(m >= 8 ? y : y - 1); }
  const a = parseInt(name.slice(0, 4), 10);
  if (!a) fail('The academic year in Settings ("' + clean(name, 20) + '") does not start with a year, for example 2026-27.');
  return { name: name, a: a, into: a + 1, next: yearText(a + 1), opens: (a + 1) + '-07-01', today: t, open: t >= (a + 1) + '-07-01', from: '1 July ' + (a + 1) };
}

/* ------------------------------------------------------------------ the Student ID: JTM-<campus number>-<running number>-<check digit> */
/** Luhn check digit over the campus number and the running number. */
export function idCheck(digits) {
  let t = 0;
  String(digits).split('').reverse().forEach((ch, i) => { let n = parseInt(ch, 10) * (i % 2 === 0 ? 2 : 1); if (n > 9) n -= 9; t += n; });
  return String((10 - t % 10) % 10);
}
export function idMake(campusNo, n) { const num = String(n).length < 4 ? ('0000' + n).slice(-4) : String(n); return 'JTM-' + campusNo + '-' + num + '-' + idCheck(String(campusNo) + num); }
/** null unless it is a well formed ID with the right check digit. */
export function idParse(s) {
  const m = /^JTM-(\d{3})-(\d{4,6})-(\d)$/.exec(String(s == null ? '' : s).trim().toUpperCase());
  if (!m || idCheck(m[1] + m[2]) !== m[3]) return null;
  return { id: m[0], campus: parseInt(m[1], 10), n: parseInt(m[2], 10) };
}

/* ------------------------------------------------------------------ names */
/** A person's name as it is kept: spaces tidied, nothing else changed. */
export const nm = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
/** Letters and digits only, dots between the words: for a username or the made-up address of a student. */
export function slug(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 40) || 'student';
}
