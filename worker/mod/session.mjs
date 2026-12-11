/* WHO AM I, and the few things a person sets for themselves: the theme, the role they work in, a preview. */
import { fail, clean, lower } from '../core/util.mjs';
import { register } from '../core/api.mjs';
import { whoIs, roleData, userBy, allUsers, bumpRoles, can, mayPreviewRole, mayPeek, TABS, FEATURES } from '../core/roles.mjs';
import { schemaVersion } from '../core/db.mjs';

/** The menu, in the groups and order the portal shows them. A page a role cannot open is left out by the page itself. */
export const MENU = [
  { label: 'Overview', items: ['Planner', 'Action Center', 'Campus Status'] },
  { label: 'Students & Staff', items: ['Rosters', 'Admissions', 'Alumni', 'Parent Portal', 'Roles & Users'] },
  { label: 'Programs', items: ['Islamic Studies', 'Academic Coursework', 'Personal Development', 'Behavior & Conduct', 'Other Attendance'] },
  { label: 'General', items: ['Announcements', 'Progress Reports', 'Gradebook', 'Settings', 'Resource Center', 'Help Center'] }
];

/** (c, me) => { 'Page name': count } functions, added by the pages that have something to count. */
export const badgeCounters = [];

async function meOut(c) {
  const me = await whoIs(c);
  return Object.assign({}, me, { dev: !me.previewing && (me.isOwner || me.level <= 1) });
}
/** Everything the page needs to draw itself after sign-in, in one call. */
async function boot(c) {
  const me = await meOut(c);
  const campuses = await c.db.all('SELECT name, tz FROM campuses WHERE active = 1 ORDER BY sort, id');
  /* Other Attendance is on the menu once the Developer has added a kind to it; until then only he sees it, to set it up. */
  let extra = false; try { extra = JSON.parse(String(c.set['Other Attendance'] || '[]')).some((k) => k && k.on !== false); } catch (e) {}
  const menu = extra || me.dev ? MENU : MENU.map((g) => Object.assign({}, g, { items: g.items.filter((t) => t !== 'Other Attendance') }));
  return { me: me, menu: menu, tabs: TABS, campuses: campuses, site: { name: c.set['Dashboard Title'] || 'Jamia tul Madinah Portal', idleMinutes: Number(c.set['Idle Minutes'] || 60) || 60 }, version: schemaVersion() };
}
async function setMine(c, cols) {
  const keys = Object.keys(cols);
  await c.db.run('UPDATE users SET ' + keys.map((k, i) => k + ' = ?' + (i + 1)).join(', ') + ' WHERE id = ?' + (keys.length + 1), ...keys.map((k) => cols[k]), c.user.id);
  Object.assign(c.user, { theme: 'theme' in cols ? cols.theme : c.user.theme, activeRole: 'active_role' in cols ? cols.active_role : c.user.activeRole,
    previewRole: 'preview_role' in cols ? cols.preview_role : c.user.previewRole, previewUser: 'preview_user' in cols ? cols.preview_user : c.user.previewUser });
  c.me = null;
}

register({
  whoAmI: { rule: 'session', run: (c) => meOut(c) },
  boot: { rule: 'session', run: boot },
  saveTheme: { rule: 'session', write: true, preview: true, run: async (c, theme) => {
    const t = theme === 'dark' || theme === 'light' ? theme : '';
    await setMine(c, { theme: t }); return { theme: t };
  } },
  /** The role a person with several roles works in. Only one of their own roles. */
  setActiveRole: { rule: 'session', write: true, run: async (c, role) => {
    const me = await whoIs(c), want = clean(role, 120);
    if (me.previewing) fail('Leave the preview first.');
    if ((me.roleChoices || []).indexOf(want) < 0) fail('That is not one of your roles.');
    await setMine(c, { active_role: want });
    return { activeRole: want };
  } },
  /** Sets or clears the ROLE being previewed, for this person only. While a preview runs the server answers every read as
   *  that role would be answered and refuses every write. Leaving a preview is open to everyone. */
  previewAs: { rule: 'session', write: true, preview: true, run: async (c, role) => {
    if (!role) { await setMine(c, { preview_role: '', preview_user: '' }); return { previewing: '' }; }
    const rd = await roleData(c), hit = rd.byName[clean(role, 120).toLowerCase()];
    if (!hit) fail('That role is not in the list of roles.');
    if (c.user.previewRole || c.user.previewUser) await setMine(c, { preview_role: '', preview_user: '' });   // judge the request as the real person
    const me = await whoIs(c);
    if (can(me, 'Roles & Users') === 'none') fail('Previewing a role needs access to Roles & Users.', 403);
    if (!mayPreviewRole(me, hit, rd)) fail('You can only preview the roles you oversee.', 403);
    await setMine(c, { preview_role: hit.role, preview_user: '' });
    return { previewing: hit.role };
  } },
  /** Previews one PERSON: their roles, their campus, their own rows. The Developer may look at anyone; everyone else only at
   *  the people they stand over. */
  previewAsUser: { rule: 'session', write: true, preview: true, run: async (c, email) => {
    const who = lower(email);
    await setMine(c, { preview_role: '', preview_user: '' });
    if (!who) return { previewing: '' };
    const me = await whoIs(c);
    if (who === me.email) return { previewing: '' };
    const rd = await roleData(c), target = await userBy(c, 'email', who);
    if (!target) fail('That person is not on the people list.');
    if (!mayPeek(me, who, rd, await allUsers(c))) fail('You can only preview people in the roles you oversee.', 403);
    await setMine(c, { preview_user: who, preview_role: '' });
    const top = target.roles.map((n) => rd.byName[n.toLowerCase()]).filter((r) => r && r.active).sort((a, b) => a.level - b.level)[0];
    return { previewing: (target.name || who) + (top ? ' (' + top.role + ')' : '') };
  } },
  featureList: { rule: 'session', run: async () => FEATURES },
  /** The count circles on the menu: { 'Page name': how many things are waiting there }. Each page adds its own counter
   *  to badgeCounters as it is built; one that fails is left out and never stops the others. */
  getNavBadges: { rule: 'session', run: async (c) => {
    const me = await whoIs(c), out = {};
    // the pages count side by side, not one after another: the answer takes as long as the slowest counter, not all of them added up
    const got = await Promise.all(badgeCounters.map((f) => Promise.resolve().then(() => f(c, me)).catch((e) => { console.error('badge counter failed', e && e.stack ? e.stack : e); return null; })));
    got.forEach((g) => Object.assign(out, g || {}));
    return out;
  } }
});
