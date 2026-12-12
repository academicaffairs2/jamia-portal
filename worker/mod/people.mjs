/* PEOPLE: passwords set by an administrator, and (from stage 2) the Roles & Users page. */
import { fail, lower, nowIso } from '../core/util.mjs';
import { register, audit } from '../core/api.mjs';
import { whoIs, roleData, userBy, allUsers, levelOf, isDev, subordinates, standing } from '../core/roles.mjs';
import { putPassword, endSessions, authLog } from '../core/auth.mjs';

/** The person an administrator is about to act on, after checking the administrator stands over them.
 *  The Developer may act on anyone. Everyone else only on people of a lower rank than their own. */
async function target(c, email) {
  const me = await whoIs(c), who = lower(email), u = who ? await userBy(c, 'email', who) : null;
  if (!u) fail('That person is not on the people list.');
  if (!isDev(me)) {
    const rd = await roleData(c);
    if (u.isOwner || levelOf(u, rd) <= me.level) fail('You can only do that for people in the roles you oversee.', 403);
  }
  return u;
}

register({
  /** Sets or resets someone's password, and may set the username at the same time. The page has already hashed the
   *  password (see core/auth.mjs): pw is { clientSalt, clientHash }. A reset ends every session that person had. */
  setUserPassword: { rule: ['Roles & Users', 'edit'], run: async (c, email, pw, username, mustChange) => {
    const u = await target(c, email), uname = lower(username);
    if (uname && uname !== u.username.toLowerCase()) {
      if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(uname)) fail('A username is 3 to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.');
      if (await c.db.one('SELECT id FROM users WHERE (username = ?1 OR email = ?1) AND id <> ?2', uname, u.id)) fail('That username is already taken.');
      await c.db.run('UPDATE users SET username = ?1 WHERE id = ?2', uname, u.id);
    }
    await putPassword(c, u.id, (pw || {}).clientSalt, (pw || {}).clientHash, mustChange !== false);
    await authLog(c, uname || u.username, 'RESET', 'set by ' + c.user.username);
    await audit(c, 'password.set', 'users', String(u.id), null, null, u.email);
    return { ok: true, username: uname || u.username };
  } },
  /** Takes the password away entirely: that person cannot sign in until one is set again. */
  clearUserPassword: { rule: ['Roles & Users', 'edit'], run: async (c, email) => {
    const u = await target(c, email);
    if (u.id === c.user.id) fail('You cannot take away your own password.');
    await c.db.run('DELETE FROM creds WHERE user_id = ?1', u.id);
    await endSessions(c, u.id, '');
    await authLog(c, u.username, 'CLEARED', 'by ' + c.user.username);
    await audit(c, 'password.clear', 'users', String(u.id), null, null, u.email);
    return { ok: true };
  } },
  unlockUser: { rule: ['Roles & Users', 'edit'], run: async (c, email) => {
    const u = await target(c, email);
    await c.db.run('UPDATE creds SET failed = 0, locked_until = 0 WHERE user_id = ?1', u.id);
    await authLog(c, u.username, 'UNLOCKED', 'by ' + c.user.username);
    return true;
  } },
  /** Who has a password, who must change it, who is locked out. */
  getCredentialSummary: { rule: ['Roles & Users', 'view'], run: async (c) => {
    const creds = {}, codes = {}; (await c.db.all('SELECT user_id, must_change, locked_until, updated_at FROM creds')).forEach((r) => { creds[r.user_id] = r; });
    (await c.db.all('SELECT user_id, made_at, expires FROM signup_codes')).forEach((r) => { codes[r.user_id] = r; });   // a sign-up code waiting to be used
    return { loginsOn: true, googleOn: false, domain: '', rows: (await allUsers(c)).map((u) => { const cr = creds[u.id], k = codes[u.id]; return { id: u.id, email: u.email, name: u.name, active: u.active, username: u.username, hasPassword: !!cr, mustChange: !!(cr && cr.must_change),
      locked: cr && cr.locked_until > c.now ? 'until ' + nowIso(cr.locked_until) : '', code: k ? { made: k.made_at, expires: nowIso(k.expires), expired: k.expires <= c.now } : null }; }) };
  } }
});

/* ------------------------------------------------------------------ my team */
const gradeOrd = (g) => { const m = /(\d+)/.exec(String(g || '')); return m ? Number(m[1]) : 99; };
/** Everyone the signed-in person stands over, for the My Team list in the menu. Principals and above only. */
async function getPeopleBelow(c) {
  const me = await whoIs(c);
  if (!me.known || me.level > 4) return { level: me.level, roles: me.roles, people: [] };
  const rd = await roleData(c), users = await allUsers(c);
  const people = subordinates(me, rd, users).map((u) => {
    const top = standing(u.roles.map((n) => rd.byName[String(n).toLowerCase()]));   // their highest role, or Student when they are a student as well
    return { email: u.email, name: u.name || u.email, role: top ? top.role : '', short: top ? String(top.role).split('(')[0].trim() : '',
      campus: top ? top.campus : '', level: top ? top.level : 99, grade: top && top.scope === 'own' ? String(u.grade || '') : '' };
  }).sort((a, b) => a.level - b.level || String(a.campus).localeCompare(String(b.campus)) || gradeOrd(a.grade) - gradeOrd(b.grade) || a.name.localeCompare(b.name));
  return { level: me.level, roles: me.roles, people: people };
}
register({ getPeopleBelow: { rule: 'session', run: getPeopleBelow } });
