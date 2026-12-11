/* THE HELP CENTER: the guide, a form to report a problem or ask for something, the person's own reports, and what is new.
 *
 * THE GUIDE lives in the help_entries table, one line per entry, so it is changed there (the Developer's Database page) and never
 * in the code. A brand-new portal copies its starting guide from worker/seed/help.mjs the first time the Help Center is opened.
 * A REPORT is kept in help_reports. The portal sends no emails: the Developer reads the reports in the Reports Inbox here, sets a
 * status and types a reply, and the sender sees both under My Reports (with a mark on the Help Center in the menu until they look).
 */
import { fail, clean, cleanText, nowIso } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, isDev } from '../core/roles.mjs';
import { badgeCounters } from './session.mjs';
import { stamp } from './gradebook.mjs';
import { purgeHooks } from './rolesadmin.mjs';
import { HELP_SEED } from '../seed/help.mjs';

const TYPES = ['Something is broken', 'I cannot find how to do something', 'Request or idea', 'Wrong information', 'Other'];
const STATUSES = ['New', 'Looking Into It', 'Waiting For You', 'Done', 'Closed'];
const LIMIT = 5;                                                         // reports one person may send in an hour
async function seed(c) {
  const have = await c.db.one('SELECT COUNT(*) AS n FROM help_entries'); if (have.n) return;
  if ((c.set || {})['Help Seeded'] === 'yes') return;                    // the guide was emptied on purpose: it is not filled again
  await c.db.batch([
    c.db.st(`INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT value->>0, value->>1, value->>2, value->>3, value->>4, value->>5, value->>6, (key + 1) * 10 FROM json_each(?1)`, [JSON.stringify(HELP_SEED)]),
    c.db.st(`INSERT INTO settings (key, value, updated_at) VALUES ('Help Seeded', 'yes', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [nowIso(c.now)])
  ]);
}
const meOf = (me) => ({ email: String(me.email || '').toLowerCase(), name: me.name || '', role: (me.roles || []).join(', '), campus: (me.campuses || []).join(', ') });
const shape = (r, full) => Object.assign({ id: r.id, when: r.at, type: r.type, tab: r.tab, what: full ? r.what : String(r.what).slice(0, 600), status: r.status || 'New', reply: r.reply || '' },
  full ? { email: r.email, name: r.name, role: r.role, campus: r.campus, expected: r.expected, device: r.device, lastError: r.last_error, repliedBy: r.replied_by, repliedAt: r.replied_at } : {});

/** The guide, the person's own reports, and for the Developer how many reports are waiting. */
async function getHelp(c) {
  const me = await whoIs(c), w = meOf(me); await seed(c);
  const [en, mine, open] = await c.db.batch([
    c.db.st('SELECT grp, question, answer, tab, who, keys, edit_only FROM help_entries WHERE hide = 0 AND question <> \'\' ORDER BY sort, id LIMIT 600'),
    c.db.st('SELECT * FROM help_reports WHERE email = ?1 ORDER BY at DESC, id DESC LIMIT 30', [w.email]),
    c.db.st(`SELECT COUNT(*) AS n FROM help_reports WHERE status = 'New'`)
  ]);
  return { extra: (en.results || []).map((r) => ({ g: String(r.grp || 'More'), q: String(r.question), a: String(r.answer || ''), tab: String(r.tab || ''), who: String(r.who || ''), keys: String(r.keys || ''), edit: !!r.edit_only })),
    mine: (mine.results || []).map((r) => shape(r, false)), types: TYPES, inbox: isDev(me), waiting: isDev(me) ? ((open.results || [])[0] || {}).n || 0 : 0, statuses: STATUSES };
}
/** r: { type, tab, what, expected, device, lastError } -> { id } */
async function sendHelpReport(c, r) {
  r = r || {}; const me = await whoIs(c), w = meOf(me);
  const type = TYPES.indexOf(String(r.type)) > -1 ? String(r.type) : 'Other', what = cleanText(r.what, 4000);
  if (what.length < 10) fail('Please describe what happened in a sentence or two.');
  if (!w.email) fail('Sign in first, so that the reply can reach you.');
  /* A report's id starts with the moment it was made, so "in the last hour" is read from the ids themselves. */
  const recent = ((await c.db.one('SELECT COUNT(*) AS n FROM help_reports WHERE email = ?1 AND id > ?2', w.email, 'H' + nowIso(c.now - 3600000))) || {}).n || 0;
  if (recent >= LIMIT) fail('You have sent ' + LIMIT + ' reports in the last hour. Please wait a little before sending another.');
  const id = 'H' + nowIso(c.now) + '-' + Math.random().toString(36).slice(2, 6);
  await c.db.run('INSERT INTO help_reports (id, at, email, name, role, campus, type, tab, what, expected, device, last_error) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)',
    id, stamp(c), w.email, w.name, clean(w.role, 200), clean(w.campus, 120), type, clean(r.tab, 60), what, cleanText(r.expected, 2000), clean(r.device, 300), clean(r.lastError, 500));
  const emailed = await mailReport(c, { id: id, type: type, name: w.name, email: w.email, role: clean(w.role, 200), campus: clean(w.campus, 120), tab: clean(r.tab, 60), what: what, expected: cleanText(r.expected, 2000), device: clean(r.device, 300), lastError: clean(r.lastError, 500) });
  return { id: id, emailed: emailed };
}
/** Sends the report to the Developer's inbox as well, once the portal has been given a way to send email.
 *    RESEND_API_KEY   a secret in Cloudflare: the key of a free Resend account. Without it nothing is sent and nothing breaks.
 *    HELP_EMAIL_TO    the inbox (or the Settings key "Help Email To", which wins). With Resend's free test sender this must
 *                     be the address the Resend account was opened with: that sender delivers to no one else.
 *  The report is kept in the portal whether or not the email goes: null not set up, true sent, false the sender refused. */
async function mailReport(c, r) {
  const env = c.env || {}, key = String(env.RESEND_API_KEY || '').trim(), to = String((c.set || {})['Help Email To'] || env.HELP_EMAIL_TO || '').trim();
  if (!key || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return null;
  const lines = ['A report was sent from the Help Center.', '', 'Kind: ' + r.type, 'From: ' + r.name + ' <' + r.email + '>', 'Role: ' + (r.role || 'none'), 'Campus: ' + (r.campus || 'none'), 'Page: ' + (r.tab || 'not said'), '', 'What happened:', r.what];
  if (r.expected) lines.push('', 'What was expected:', r.expected);
  if (r.lastError) lines.push('', 'Last error on the page: ' + r.lastError);
  if (r.device) lines.push('', 'Device: ' + r.device);
  let link = ''; try { link = new URL(c.req.url).origin + '/#report=' + r.id; } catch (e) {}
  lines.push('', 'Answer, close or delete it in the portal' + (link ? ': ' + link : ': Help Center, Reports Inbox, report ' + r.id) + '.');
  try {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 5000);
    const res = await fetch(String(env.RESEND_URL || 'https://api.resend.com/emails'), { method: 'POST', signal: stop.signal, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ from: String(env.HELP_EMAIL_FROM || 'Jamia tul Madinah Portal <onboarding@resend.dev>'), to: [to], subject: 'Portal help: ' + r.type + ' from ' + r.name, text: lines.join('\n') }) });
    clearTimeout(timer);
    return res.ok;
  } catch (e) { return false; }
}
/** Removes one of the person's own reports. Someone else's report is never touched. */
async function deleteHelpReport(c, id) {
  const me = await whoIs(c), w = meOf(me), r = await c.db.one('SELECT id, email FROM help_reports WHERE id = ?1', String(id || ''));
  if (!r) fail('That report could not be found. It may already be deleted.');
  if (String(r.email).toLowerCase() !== w.email && !isDev(me)) fail('You can only delete your own reports.', 403);   // the Developer may delete any, from the inbox
  await c.db.run('DELETE FROM help_reports WHERE id = ?1', r.id); return true;
}
/** The sender has looked at My Reports: the mark on the menu goes. */
async function helpSeen(c) { const me = await whoIs(c); await c.db.run('UPDATE help_reports SET seen = 1 WHERE email = ?1 AND seen = 0', meOf(me).email); return true; }

/* ---- the Developer's inbox */
async function helpInbox(c, q) {
  q = q || {}; const where = [], args = [];
  if (STATUSES.indexOf(q.status) > -1) { args.push(q.status); where.push('status = ?' + args.length); } else if (q.status === 'open') where.push(`status NOT IN ('Done', 'Closed')`);
  const rows = await c.db.all('SELECT * FROM help_reports' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY at DESC, id DESC LIMIT 300', ...args);
  const n = await c.db.all('SELECT status, COUNT(*) AS n FROM help_reports GROUP BY status'), counts = {}; n.forEach((x) => { counts[x.status] = x.n; });
  return { rows: rows.map((r) => shape(r, true)), counts: counts, statuses: STATUSES };
}
/** q: { status, reply }. The sender sees both, and is shown a mark on the Help Center until they look. */
async function helpReply(c, id, q) {
  q = q || {}; const me = await whoIs(c), r = await c.db.one('SELECT id, status, reply FROM help_reports WHERE id = ?1', String(id || '')); if (!r) fail('That report is no longer there. The sender may have deleted it.');
  const status = STATUSES.indexOf(q.status) > -1 ? q.status : r.status, reply = cleanText(q.reply, 4000), changed = status !== r.status || reply !== r.reply;
  if (changed) await c.db.run('UPDATE help_reports SET status = ?1, reply = ?2, replied_by = ?3, replied_at = ?4, seen = 0 WHERE id = ?5', status, reply, me.name || me.email || '', stamp(c), r.id);
  return { ok: true, status: status, reply: reply };
}

badgeCounters.push(async (c, me) => {
  const mine = ((await c.db.one('SELECT COUNT(*) AS n FROM help_reports WHERE email = ?1 AND seen = 0', String(me.email || '').toLowerCase())) || {}).n || 0;
  const waiting = isDev(me) ? ((await c.db.one(`SELECT COUNT(*) AS n FROM help_reports WHERE status = 'New'`)) || {}).n || 0 : 0;
  return mine + waiting ? { 'Help Center': mine + waiting } : {};
});
purgeHooks.push(async (c, u) => { const r = await c.db.run('DELETE FROM help_reports WHERE email = ?1', u.email); return { 'help reports': r.changes }; });

register({
  getHelp: { rule: 'session', run: getHelp },
  sendHelpReport: { rule: 'session', write: true, run: sendHelpReport },
  deleteHelpReport: { rule: 'session', write: true, run: deleteHelpReport },
  helpSeen: { rule: 'session', write: true, run: helpSeen },
  helpInbox: { rule: 'dev', run: helpInbox },
  helpReply: { rule: 'dev', write: true, run: helpReply }
});
