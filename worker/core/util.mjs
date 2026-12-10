/* Small tools every part of the server uses. Nothing here knows about the portal's rules. */

/** An error meant for the person: its message is shown to them as it is. Anything else is logged and hidden. */
export class UserError extends Error {
  constructor(message, status) { super(message); this.name = 'UserError'; this.status = status || 400; }
}
export const fail = (message, status) => { throw new UserError(message, status); };

const enc = new TextEncoder();
export const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(String(text))));
export async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(String(text))));
}
export function randomHex(bytes) { const a = new Uint8Array(bytes || 32); crypto.getRandomValues(a); return hex(a); }
/** Compares every character, so a wrong guess takes the same time as a near miss. */
export function sameText(a, b) {
  a = String(a); b = String(b); let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return d === 0;
}

export function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers || {}) });
}

/** One line of text: trimmed, inner spaces collapsed, never longer than max. */
export function clean(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }
/** Several lines of text, trimmed, line ends kept. */
export function cleanText(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max || 5000); }
export const lower = (v) => clean(v, 320).toLowerCase();
export const truthy = (v) => v === true || v === 1 || /^(true|yes|on|1)$/i.test(String(v).trim());

/* ---- dates. Stored as text: a moment is ISO in UTC ("2026-12-10T09:30:00Z"), a day is "2026-12-10" in the campus's own zone. ---- */
export const nowIso = (ms) => new Date(ms === undefined ? Date.now() : ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const dayFmt = new Map();
function partsIn(tz, ms) {
  let f = dayFmt.get(tz);
  if (!f) {
    try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' }); }
    catch (e) { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' }); }
    dayFmt.set(tz, f);
  }
  const o = {}; f.formatToParts(new Date(ms === undefined ? Date.now() : ms)).forEach((p) => { o[p.type] = p.value; });
  return o;
}
/** "2026-12-10" as that day is called in the zone. */
export function dayIn(tz, ms) { const p = partsIn(tz, ms); return p.year + '-' + p.month + '-' + p.day; }
/** "09:30" in the zone. */
export function timeIn(tz, ms) { const p = partsIn(tz, ms); return p.hour + ':' + p.minute; }
/** 0 Sunday .. 6 Saturday, for the zone. */
export function weekdayIn(tz, ms) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partsIn(tz, ms).weekday); }
export const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T12:00:00Z'));
/** Moves a day text by n days. */
export function addDays(day, n) { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function validTz(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }

/** A text is safe to put in a CSV cell or to show in a spreadsheet: a leading = + - @ is defused. */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
