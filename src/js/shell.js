/* THE FRAME AROUND EVERY PAGE: the menu, who is signed in, the opening screen, moving between pages.
   Each page lives in its own file under /views and is fetched the first time it is opened. */
(function () {
  const ICON = {
    "Planner": '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    "Campus Status": '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    "Settings": '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    "Rosters": '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    "Academic Coursework": '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    "Behavior & Conduct": '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    "Personal Development": '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
    "Islamic Studies": '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    "Progress Reports": '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
    "Announcements": '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    "Resource Center": '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    "Action Center": '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    "Roles & Users": '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    "Gradebook": '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    "Help Center": '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    "Alumni": '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
    "Admissions": '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
    "Parent Portal": '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><circle cx="12" cy="13" r="2"/><path d="M8.5 21v-1a3.5 3.5 0 0 1 7 0v1"/>',
    "Other Attendance": '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    "Database": '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>'
  };
  /* Every page has a number, the same ones the portal has always used, so a page's own script can say go(4). */
  const NUM = { 'Campus Status': 1, 'Planner': 2, 'Settings': 3, 'Rosters': 4, 'Academic Coursework': 5, 'Behavior & Conduct': 6, 'Personal Development': 7, 'Islamic Studies': 8,
    'Progress Reports': 9, 'Announcements': 10, 'Resource Center': 11, 'Action Center': 12, 'Roles & Users': 13, 'Gradebook': 14, 'Help Center': 15, 'Alumni': 16, 'Admissions': 17, 'Database': 18, 'Other Attendance': 19, 'Parent Portal': 20 };
  /* The file under /views that holds each page. A page with no file yet shows the Under Maintenance card. */
  const VIEW = { 1: 'status', 2: 'planner', 3: 'settings', 4: 'rosters', 10: 'announcements', 12: 'action', 5: { lib: 'programs' }, 6: { lib: 'programs' }, 7: { lib: 'programs' }, 8: ['islamic', 'attendance'], 9: { lib: 'reports' }, 11: 'resources', 13: 'roles', 15: 'help', 16: { lib: 'alumni' }, 17: 'admissions', 14: 'gradebook', 18: 'database', 19: { lib: 'programs' }, 20: { lib: 'parents' } };   // { lib }: one file draws several pages
  const SCRIPTS = { 2: ['/vendor/rrule.min.js', '/vendor/fullcalendar.min.js', '/vendor/fullcalendar-rrule.min.js'] };   // libraries a page needs, loaded in this order before it
  const NEEDS = { 8: [14], 3: [14] };                               // Settings carries the Gradebook's set-up card, which that page's file draws                                            // Islamic Studies shows the Gradebook as one of its parts, so it brings that page's file too
  /* The Gradebook is a part of Islamic Studies for everyone who has that page; only someone without it gets the Gradebook as a page of its own. */
  const has = function (me, name) { const t = (me && me.tabs) || {}; return name in t && t[name] !== 'none'; };
  JTM.gbInside = function (me) { me = me || window.ME; return has(me, 'Islamic Studies') && has(me, 'Gradebook'); };
  JTM.after = {};
  JTM.reroute = function (n) {
    if (n !== NUM['Gradebook'] || !JTM.gbInside()) return n;
    const to = NUM['Islamic Studies'];
    if (window.ISV && ISV.show) ISV.show('gradebook'); else JTM.after[to] = function () { if (window.ISV && ISV.show) ISV.show('gradebook'); };
    return to;
  };
  const NAME = {}; Object.keys(NUM).forEach(function (k) { NAME[NUM[k]] = k; });
  window.TABMAP = {}; Object.keys(NUM).forEach(function (k) { window.TABMAP[k.toLowerCase()] = 'b' + NUM[k]; });
  JTM.NUM = NUM; JTM.pages = {}; JTM.loaded = {};
  /* A page's script hands over what the frame should call: { open: when the page is shown, warm: to load quietly in advance } */
  JTM.page = function (n, hooks) { JTM.pages[n] = hooks || {}; };

  const clean = function (t) { return String(t == null ? '' : t).split('<').join('').split('>').join('').split('&').join('&amp;'); };
  const reload = function () { location.reload(); };

  /* ---------------------------------------------------------------- the menu and the pages */
  function buildMenu(menu, me) {
    const nav = document.querySelector('.nav-list'), main = document.querySelector('.main');
    nav.innerHTML = '';
    const groups = (menu || []).map(function (g) { return { label: g.label, items: g.items.slice() }; });
    if (me.dev) { const last = groups[groups.length - 1]; if (last) last.items.push('Database'); else groups.push({ label: 'General', items: ['Database'] }); }
    groups.forEach(function (g) {
      const h = document.createElement('div'); h.className = 'navsec'; h.textContent = g.label; nav.appendChild(h);
      g.items.forEach(function (name) {
        const n = NUM[name]; if (!n) return;
        const b = document.createElement('button'); b.id = 'b' + n; b.className = 'navb'; b.type = 'button';
        b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICON[name] || '') + '</svg>' + esc(name);
        b.addEventListener('click', function () { window.go(n); });
        nav.appendChild(b);
        if (!$('pg' + n)) { const pg = document.createElement('div'); pg.id = 'pg' + n; pg.hidden = true; main.appendChild(pg); }
      });
    });
  }
  function maintenance(n) {
    const name = NAME[n] || 'This page';
    return '<div class="mb-3"><h2 class="mb-0" style="font-size:1.5rem">' + esc(name) + '</h2></div>' +
      '<div class="soon-card"><svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>' +
      '<h3 class="serif">Under Maintenance</h3><div class="mute">' + esc(name) + ' is not ready yet. We are still building it, and it will appear here when it is.</div></div>';
  }
  /* Brings a page's file in, once. The scripts inside it run in the order they are written. */
  function ensureView(n) {
    if (JTM.loaded[n]) return JTM.loaded[n];
    const pg = $('pg' + n), lib = VIEW[n] && VIEW[n].lib, files = VIEW[n] && !lib ? [].concat(VIEW[n]) : null;
    if (!files && !lib) { pg.innerHTML = maintenance(n); return (JTM.loaded[n] = Promise.resolve()); }
    pg.innerHTML = '<div class="skel" aria-label="Loading"><i></i><i></i><i></i></div>';
    const get = function (file) { return fetch('/views/' + file, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('The page could not be loaded (' + r.status + ').'); return r.text(); }); };
    const frag = function (html) { return document.createRange().createContextualFragment(html); };
    if (lib) {                                                          // the shared file is fetched once, kept out of sight, and asked to draw this page
      return (JTM.loaded[n] = JTM.lib(lib).then(function () { pg.innerHTML = ''; const h = JTM.pages[n]; if (h && h.mount) h.mount(pg); }).catch(function (e) { return broke(n, pg, e); }));
    }
    const script = function (src) { return new Promise(function (ok, bad) { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = function () { bad(new Error('A file the page needs did not load (' + src + ').')); }; document.head.appendChild(el); }); };
    const libs = (SCRIPTS[n] || []).reduce(function (p, src) { return p.then(function () { return script(src); }); }, Promise.resolve());
    return (JTM.loaded[n] = Promise.all([Promise.all(files.map(get)), Promise.all((NEEDS[n] || []).map(ensureView)), libs]).then(function (got) {
      pg.innerHTML = '';
      got[0].forEach(function (html) { pg.appendChild(frag(html)); });
    }).catch(function (e) { return broke(n, pg, e); }));
  }
  const LIBS = {};
  JTM.ensure = function (n) { return ensureView(n); };
  /* A shared file: fetched once, kept out of sight. Pages are drawn from it, and a part of the frame may use it without any page being open. */
  JTM.lib = function (lib) {
    if (!LIBS[lib]) LIBS[lib] = fetch('/views/' + lib, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('The page could not be loaded (' + r.status + ').'); return r.text(); })
      .then(function (html) { const box = document.createElement('div'); box.id = 'lib_' + lib; document.body.appendChild(box); box.appendChild(document.createRange().createContextualFragment(html)); }, function (e) { LIBS[lib] = null; throw e; });
    return LIBS[lib];
  };
  /* A page whose file did not arrive says so, with a way to try again. */
  function broke(n, pg, e) {
    JTM.loaded[n] = null;
    pg.innerHTML = '<div class="soon-card"><h3 class="serif">This page did not load</h3><div class="mute">' + esc((e && e.message) || 'The page could not be loaded.') + ' Check your internet connection.</div><button type="button" class="btn btn-dark btn-sm mt-3" data-retry>Try Again</button></div>';
    const b = pg.querySelector('[data-retry]'); if (b) b.addEventListener('click', function () { window.go(n); });
    throw e;
  }
  window.go = function (n) {
    n = +n; if (JTM.reroute) n = JTM.reroute(n) || n;                   // a page that lives inside another one (the Gradebook inside Islamic Studies)
    const pg = $('pg' + n), bt = $('b' + n); if (!pg) return;
    if (bt && bt.hidden && !(window.ME && ME.dev)) return;               // not on this person's menu
    if (n !== 15) window.__LASTPG = n;                                  // the Help Center's report form starts on the page the person came from
    document.querySelectorAll('.main > div[id^="pg"]').forEach(function (p) { if (/^pg[0-9]+$/.test(p.id)) p.hidden = p !== pg; });
    document.querySelectorAll('.navb').forEach(function (b) { b.classList.toggle('active', b === bt); });
    if (!window.SEENPG) window.SEENPG = {};
    if (!SEENPG[n]) { SEENPG[n] = 1; pg.classList.add('pg-in'); pg.addEventListener('animationend', function () { pg.classList.remove('pg-in'); }, { once: true }); }   // the page animation plays the first time only
    if (bt && window.navReveal) navReveal(bt);                          // a phone: the strip of pages slides so the open one is in view
    try { sessionStorage.setItem('JTM_PG', String(n)); } catch (e) {}
    ensureView(n).then(function () { const q = JTM.after[n]; JTM.after[n] = null; if (q) { try { q(); } catch (e) {} } const h = JTM.pages[n]; if (h && h.open && !pg.hidden) h.open(); }, function () {});
  };
  JTM.current = function () { const a = document.querySelector('.navb.active'); return a ? +String(a.id).replace('b', '') : 0; };

    /* The frozen header carries who you are signed in as, and - for a Principal and above - a list of everyone on their team. */
  window.showWhoAmI = function (me) {
    var box = document.getElementById('whoami'); if (!box || !me) return;
    var role = (me.roles && me.roles[0]) || (me.isOwner ? 'Developer' : '');
    if (!role && !me.email) { box.hidden = true; return; }
    var ini = String(me.name || me.email || '?').split(' ').filter(Boolean).slice(0, 2).map(function (w) { return w[0].toUpperCase(); }).join('') || '?';
    var clean = function (t) { return String(t == null ? '' : t).split('<').join('').split('>').join('').split('&').join('&amp;'); };
    var many = (me.roleChoices || []).length > 1 && !me.previewing;
    var short = function (r) { return String(r).replace(/\s*\(Jamia tul Madinah\s*([^)]*)\)\s*$/i, function (m0, c) { return c ? ', ' + c : ''; }); };   // "Principal (Jamia tul Madinah Houston)" reads "Principal, Houston"
    var pick = many ? '<select class="rolepick" aria-label="Work as" title="Work as one of your roles" onchange="switchRole(this.value)">' + me.roleChoices.map(function (r) { return '<option value="' + clean(r).split('"').join('&quot;') + '"' + (r === me.activeRole ? ' selected' : '') + '>' + clean(short(r)) + '</option>'; }).join('') + '</select>' : '';
    var roleHtml = many ? '' : '<span>' + clean(role || 'no role yet') + '</span>';
    box.classList.toggle('many', many);
    window.ME_ROLES = many ? { list: me.roleChoices.slice(), on: me.activeRole } : null;
    box.innerHTML = '<span class="dot">' + clean(ini) + '</span><span class="rt"><b>' + clean(me.name || me.email || 'Signed in') + '</b>' + roleHtml + '</span>' +
      '<button type="button" class="pbtn" title="My account" onclick="toggleAccount()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>' +
      (me.level <= 4 ? '<button type="button" class="pbtn" title="My Team" onclick="togglePeople()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/></svg></button>' : '') + pick;
    box.hidden = false;
    if (window.RPT && RPT.badge) { try { RPT.badge(me); } catch (e) {} }      // a student's tier sits in this card and opens My Overview (ReportsView.html)
  };
  /* Working as another of one's own roles: the page starts again in that role (like a preview, but everything can be saved). */
  window.switchRole = function (role) {
    if (!role || (window.ME_ROLES && role === ME_ROLES.on)) return;
    var p = document.getElementById('peopleList'); if (p) p.hidden = true;
    window.showBootScreen('Opening as ' + role);
    api('setActiveRole', role).then(reload, function (e) { reveal(true); window.toast(e.message, true); });
  };
  window.openChangePassword = function () {
    var p = document.getElementById('peopleList'); if (p) p.hidden = true;
    if (window.LG) { LG.setState({ signedIn: true, name: ME.realName || ME.name, username: ME.realUsername || ME.username }); LG.openChange(false); }
  };
  window.openChangeUsername = function () {
    var p = document.getElementById('peopleList'); if (p) p.hidden = true;
    if (window.LG) { LG.setState({ signedIn: true, name: ME.name, username: ME.username }); LG.openUname(); }
  };
  window.openSettingsTab = function () { var p = document.getElementById('peopleList'); if (p) p.hidden = true; window.go(NUM['Settings']); };
  window.toggleAccount = function () {
    var p = document.getElementById('peopleList'); if (!p) return;
    if (!p.hidden && p.dataset.kind === 'acct') { p.hidden = true; return; }
    p.dataset.kind = 'acct';
    var sb = document.getElementById('b' + NUM['Settings']), hasSet = sb && !sb.hidden;   // the Settings page, only for people whose menu has it
    p.innerHTML = '<div class="ph">My account</div>' +
      (hasSet ? '<div class="pr" style="cursor:pointer" onclick="openSettingsTab()"><b>Settings</b></div>' : '') +
      /* the roles are switched from the card with the person's name (the Work as list), so they are not repeated here */
      (window.ME && ME.previewing ? '' : '<div class="pr" style="cursor:pointer" onclick="openChangeUsername()"><b>Change my username</b>' + (ME.username ? '<small style="display:block;opacity:.7">Now: ' + String(ME.username).replace(/[^A-Za-z0-9._@-]/g, '') + '</small>' : '') + '</div>' +
        '<div class="pr" style="cursor:pointer" onclick="openChangePassword()"><b>Change my password</b></div>') +
      '<div class="pr" style="cursor:pointer" onclick="LG.signOut()"><b>Sign out</b></div>';
    p.hidden = false;
  };
    /* The people list arrives with boot() and is kept here, so the menu opens at once; it is fetched only when boot did not carry it. */
  window.PEOPLE = null; window.PEOPLE_AT = 0;
  window.setPeople = function (d) { if (d && d.people) { window.PEOPLE = d.people; window.PEOPLE_AT = Date.now(); } };
  function paintPeople(p, list, q) {
    var clean = function (t) { return String(t == null ? '' : t).split('<').join('').split('>').join(''); };
    q = String(q || '').trim().toLowerCase();
    var shown = !q ? list : list.filter(function (u) { return (String(u.name) + ' ' + u.email + ' ' + u.role + ' ' + u.campus).toLowerCase().indexOf(q) > -1; });
    var out = '', last = '';
    shown.forEach(function (u) {
      var head = clean(u.short || u.role || 'Other') + (u.campus ? ' - ' + clean(u.campus) : '') + (u.grade ? ' - ' + clean(u.grade) : '');
      if (head !== last) { out += '<div class="ph">' + head + '</div>'; last = head; }
      var attr = function (t) { return clean(t).split('&').join('&amp;').split('"').join('&quot;'); };
      out += '<div class="pr" style="cursor:pointer" title="See their planner and Action Center" data-mail="' + attr(u.email) + '" data-name="' + attr(u.name) + '" onclick="quickLook(this.dataset.mail, this.dataset.name)"><div><b>' + clean(u.name) + '</b><small>' + clean(u.email) + '</small></div></div>';   // the role is the group heading, so the name gets the whole width
    });
    if (!shown.length) out = '<div class="pe">' + (q ? 'Nobody matches "' + clean(q) + '"' : 'Nobody is on your team yet') + '</div>';
    var box = p.querySelector('.pbody'); if (box) box.innerHTML = out;
    var c = p.querySelector('.pcount'); if (c) c.textContent = (q ? shown.length + ' of ' : '') + list.length + (list.length === 1 ? ' person on your team' : ' people on your team');
  }
  window.togglePeople = function () {
    var p = document.getElementById('peopleList'); if (!p) return;
    if (!p.hidden && p.dataset.kind === 'people') { p.hidden = true; return; }
    p.dataset.kind = 'people'; p.hidden = false;
    p.innerHTML = '<div class="ph pcount">Your Team</div><input class="pf" type="search" placeholder="Search by name, email, role or campus" autocomplete="off"><div class="pbody"><div class="pe">Loading...</div></div>';
    var f = p.querySelector('.pf');
    var show = function (list) { paintPeople(p, list, f.value); f.oninput = function () { paintPeople(p, list, f.value); }; if (list.length > 8) JTM.focusSoon(f, 30); };
    if (window.PEOPLE && Date.now() - window.PEOPLE_AT < 5 * 60000) { show(window.PEOPLE); return; }
    GS().withFailureHandler(function (e) { var box = p.querySelector('.pbody'); if (box) box.innerHTML = '<div class="pe">' + (e.message || 'Could not load') + '</div>'; })
      .withSuccessHandler(function (d) { window.setPeople(d); show((d && d.people) || []); }).getPeopleBelow();
  };
  /* THE QUICK LOOK: one person's planner for the next week and their Action Center, in a card over the page. One server
     call (peekWork), nothing saved, no reload - the full preview is a button on the card for when clicking through is needed. */
  window.quickLook = function (email, name) {
    email = String(email || '').trim(); if (!email) return;
    var esc = function (t) { return String(t == null ? '' : t).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;'); };
    var pl = document.getElementById('peopleList'); if (pl) pl.hidden = true;
    var old = document.getElementById('qlBox'); if (old) old.remove();
    var box = document.createElement('div'); box.id = 'qlBox'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Quick look');
    var close = function () { box.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    var frame = function (inner, sub) {
      box.innerHTML = '<div class="ql-card"><div class="ql-head"><h4>' + esc(name || email) + '</h4><span class="small mute">' + esc(sub || email) + '</span>' +
        '<button type="button" class="btn-close ms-auto" aria-label="Close" data-ql="close"></button></div>' + inner +
        '<div class="ql-foot"><span class="small mute me-auto">This is what they see right now. Nothing was opened or changed.</span>' +
        '<button type="button" class="btn btn-sm btn-outline-dark" data-ql="full">Open The Portal As Them</button><button type="button" class="btn btn-sm btn-dark" data-ql="close">Close</button></div></div>';
    };
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-ql]') : null;
      if (e.target === box || (b && b.dataset.ql === 'close')) return close();
      if (b && b.dataset.ql === 'full') { close(); JTM.preview({ user: email }, name || email); }
    });
    document.addEventListener('keydown', onKey);
    frame('<div class="ql-body"><div><div class="skel"><i></i><i></i><i></i></div></div><div><div class="skel"><i></i><i></i><i></i></div></div></div>');
    document.body.appendChild(box);
    GS().withFailureHandler(function (e) { if (!box.isConnected) return; frame('<div class="ql-body"><div class="text-danger">' + esc((e && e.message) || 'That could not be loaded.') + '</div></div>'); })
      .withSuccessHandler(function (d) {
        if (!box.isConnected || !d) return;
        var r = window.qlRender(d);
        frame(r.body, r.sub + ' - ' + email);
      }).peekWork(email);
  };
  /* ONE PICTURE OF SOMEONE'S WORK, used by the card above and by Roles & Users: their planner for the next 7 days with
     their open to-dos, and everything waiting in their Action Center (requests sent to them, reminders, and the
     automatic notifications), then what they are waiting on from others. d is what peekWork answers.
     Returns { body: the two columns, sub: the line under the name }. */
  window.qlRender = function (d) {
    var esc = function (t) { return String(t == null ? '' : t).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;'); };
    var dayName = function (k, today) {
      var day = new Date(k + 'T00:00'), n = Math.round((day - new Date(today + 'T00:00')) / 864e5);
      return (n === 0 ? 'Today, ' : n === 1 ? 'Tomorrow, ' : '') + day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    };
    var P = d.planner, A = d.action, left = '', right = '', whole = !!d.role;      // whole: a role in general, not one person
    if (!P) left = '<div class="ql-none">The Planner is not on their menu.</div>';
    else if (P.error) left = '<div class="text-danger small">' + esc(P.error) + '</div>';
    else {
      left = (P.days || []).map(function (day) {
        return '<div class="ql-day">' + esc(dayName(day.day, d.today)) + '</div>' + (day.items.length ? day.items.map(function (x) {
          return '<div class="ql-it"><span class="t">' + esc(x.time || 'all day') + '</span><span>' + esc(x.title) + '</span><span class="s">' + esc(x.announcement ? 'Announcement' : x.from ? 'from ' + x.from : x.shared ? 'Shared' : (x.category || '')) + '</span></div>';
        }).join('') : '<div class="ql-none">Nothing</div>');
      }).join('');
      if (!whole) left += '<div class="eyebrow mt-3 mb-1">OPEN TO-DOS (' + (P.todos || []).length + ')</div>' + ((P.todos || []).length ? P.todos.map(function (t) {
        return '<div class="ql-it' + (t.overdue ? ' hi' : '') + '"><span>' + esc(t.text) + '</span><span class="s">' + esc(t.overdue ? 'overdue, ' + t.day : (t.day || '')) + '</span></div>'; }).join('') : '<div class="ql-none">None</div>');
    }
    if (!A) right = '<div class="ql-none">The Action Center is not on their menu.</div>';
    else if (A.error) right = '<div class="text-danger small">' + esc(A.error) + '</div>';
    else {
      var card = function (x, who) { return '<div class="ql-it' + (x.overdue || x.priority === 'Urgent' || x.priority === 'High' ? ' hi' : '') + '"><span>' + esc(x.title) + '</span><span class="s">' + esc([who, x.due, x.status || x.source].filter(Boolean).join(' - ')) + '</span></div>'; };
      right = ((A.items || []).length ? A.items.map(function (x) { return card(x, x.kind === 'request' && x.from ? 'from ' + x.from : x.kind === 'status' ? x.source : ''); }).join('') : '<div class="ql-none">' + (whole ? 'Nothing waiting for this role as a whole' : 'Nothing waiting for them') + '</div>') +
        (A.autoError ? '<div class="text-danger small mt-1">The automatic notifications could not be read: ' + esc(A.autoError) + '</div>' : '');
      if (!whole) right += '<div class="eyebrow mt-3 mb-1">WAITING ON OTHERS (' + ((A.counts && A.counts.sent) || 0) + ')</div>' +
        ((A.sent || []).length ? A.sent.map(function (x) { return card(x, x.to ? 'to ' + x.to : ''); }).join('') : '<div class="ql-none">None</div>');
    }
    return { body: '<div class="ql-body"><div><div class="eyebrow mb-1">' + (whole ? 'SHARED PLANNER ENTRIES, NEXT 7 DAYS' : 'THEIR PLANNER, NEXT 7 DAYS') + '</div>' + left + '</div>' +
        '<div><div class="eyebrow mb-1">' + (whole ? 'SENT TO THE WHOLE ROLE' : 'THEIR ACTION CENTER') + ' (' + ((A && A.counts && A.counts.inbox) || 0) + ')</div>' + right + '</div></div>',
      sub: ((d.roles || []).join(', ') || 'no active role') + (d.active === false ? ' - not active' : '') };
  };
  document.addEventListener('click', function (e) {
    var p = document.getElementById('peopleList');
    if (p && !p.hidden && !e.target.closest('#peopleList') && !e.target.closest('.pbtn')) p.hidden = true;
  });
  /* Looking at the portal as someone else, or as a role. The server remembers the preview; the page starts again inside it. */
  JTM.preview = function (what, label) {                                // what: { user: email } | { role: name } | null to leave
    window.showBootScreen(what ? 'Opening as ' + (label || what.user || what.role) : 'Leaving the preview');
    const p = !what ? api('previewAs', '') : what.user ? api('previewAsUser', what.user) : api('previewAs', what.role);
    p.then(reload, function (e) { reveal(true); window.toast(e.message, true); });
  };
  window.exitPreview = function () {
    var b = document.getElementById('pvExit'); if (b) { b.disabled = true; b.textContent = 'Leaving...'; }
    try {                                                               // land back on that person's planner and Action Center (a role preview goes back to that role)
      var me = window.ME || {}, person = me.realEmail && me.email !== me.realEmail ? me.email : '';
      sessionStorage.setItem('JTM_AFTER_PV', JSON.stringify({ who: person, role: person ? '' : (me.previewing || '') }));
    } catch (e) {}
    JTM.preview(null);
  };
  window.applyAccess = function (me) {
    if (!me) return;
    if (me.previewing && !document.getElementById('pvBar')) {           // the way out never sits inside a page the previewed role might not be able to open
      var bar = document.createElement('div'); bar.id = 'pvBar';
      bar.innerHTML = '<span>Previewing as <b>' + clean(me.previewing) + '</b>. Click through their pages. Nothing can be saved while a preview is running.</span>' +
        '<button id="pvExit" type="button" class="btn btn-sm btn-outline-dark ms-auto" onclick="exitPreview()">Exit Preview</button>';
      var main = document.querySelector('.main'); if (main) main.insertBefore(bar, main.firstChild);
    }
    var gbBtn = document.getElementById('b' + NUM['Gradebook']), gbIn = JTM.gbInside(me);
    Object.keys(NUM).forEach(function (name) {
      var btn = document.getElementById('b' + NUM[name]); if (!btn) return;
      var off = name === 'Database' ? !me.dev : (me.tabs || {})[name] === 'none' || !(name in (me.tabs || {}));
      if (btn === gbBtn && gbIn) off = true;                            // the Gradebook is a part of Islamic Studies for everyone who has that page
      btn.hidden = off;
    });
    document.querySelectorAll('.navsec').forEach(function (h) {         // a group whose items are all gone loses its heading too
      var any = false, n = h.nextElementSibling;
      while (n && n.classList.contains('navb')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
      h.hidden = !any;
    });
    if (!me.known) {
      var m = document.querySelector('.main');
      if (m && !document.getElementById('noAccess')) {
        var d = document.createElement('div'); d.id = 'noAccess'; d.className = 'soon-card';
        d.innerHTML = '<h3 class="serif">No access yet</h3><div class="mute">Your account has no role in this portal yet. Ask your Principal. They will escalate it and get it taken care of.</div>';
        m.appendChild(d);
      }
    }
  };
  /* A circle on each menu page showing how many unresolved things it is carrying. Refreshed after anything is answered. */
  window.applyBadges = function (m) {
    m = m || {};
    Object.keys(NUM).forEach(function (name) {
      var btn = document.getElementById('b' + NUM[name]); if (!btn) return;
      var n = m[name] || 0, dot = btn.querySelector('.nbadge');
      if (!n) { if (dot) dot.hidden = true; return; }
      if (!dot) { dot = document.createElement('span'); dot.className = 'nbadge'; btn.appendChild(dot); }
      dot.textContent = n > 99 ? '99+' : n; dot.hidden = false;
    });
  };
  window.navBadges = function () { window.quietly(function () { GS().withFailureHandler(function () {}).withSuccessHandler(applyBadges).getNavBadges(); }); };

    /* A frame animates only once, when it is first created. Switching tabs, re-showing it or refreshing the page behind it never replays the animation. */
  new MutationObserver(function (ms) { ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) {
    if (n.nodeType !== 1) return; var f = n.tagName === 'IFRAME' ? [n] : Array.prototype.slice.call(n.querySelectorAll('iframe'));
    f.forEach(function (x) { if (x._seen) return; x._seen = 1; x.classList.add('opening'); x.addEventListener('animationend', function () { x.classList.remove('opening'); }, { once: true }); });
  }); }); }).observe(document.body, { childList: true, subtree: true });
  /* Only one chip, sub-tab or month tab can be lit at a time: the moment one is clicked the others go dark, even while the page is still loading. */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.chipb, .subt, .shtab, .is-chip, .is-sub'); if (!b || !b.parentNode) return;
    var g = ['chipb', 'subt', 'shtab', 'is-chip', 'is-sub'].filter(function (c) { return b.classList.contains(c); })[0];
    Array.prototype.forEach.call(b.parentNode.children, function (x) { if (x !== b && x.classList.contains(g)) x.classList.remove('on'); }); b.classList.add('on');
  });

  /* ---------------------------------------------------------------- light and dark */
  function setTheme(t, skipSave) {
    document.documentElement.setAttribute('data-bs-theme', t);
    try { if (!skipSave) localStorage.setItem('JTM_THEME', t); } catch (e) {}
    const b = $('themeBtn'); if (b) { b.setAttribute('aria-checked', t === 'dark' ? 'true' : 'false'); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); }
    if (!skipSave && window.SIGNED_IN && !(window.ME && ME.previewing)) window.quietly(function () { GS().withFailureHandler(function () {}).saveTheme(t); });
  }
  window.setTheme = setTheme;                                         // the Settings page's Theme box
  window.toggleTheme = function () { setTheme(document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'); };
  setTheme(document.documentElement.getAttribute('data-bs-theme'), true);
  $('topDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  /* ---------------------------------------------------------------- the opening screen */
    /* The opening / signing-out screen borrows the sign-in scene: a copy of its skyline and its gold ribbons (JTM_GOLD, LoginView.html),
     drawn from the same seed and clock so the two screens are one continuous picture. It draws only while the screen is up. */
  let bootFx = null;
  function dressBoot() {
    try {
      const bs = $('bootScreen'); if (!bs) return;
      if (!bs.querySelector('.lg-scene')) {
        const src = document.querySelector('#lg_wrap .lg-scene'); if (!src) return;
        const sc = src.cloneNode(true), cv = sc.querySelector('canvas'); if (cv) cv.id = 'boot_lat';      // a copy must not share the sign-in canvas's id
        bs.insertBefore(sc, bs.firstChild); bootFx = null;
      }
      const c = bs.querySelector('.lg-scene canvas'); if (!c || !c.getContext || !window.JTM_GOLD) return;
      if (!bootFx) {
        const fx = bootFx = window.JTM_GOLD(c, function () {
          const b = $('bootScreen');
          if (!b || !b.contains(c) || b.style.display === 'none' || !document.body.classList.contains('booting')) { setTimeout(fx.stop, 0); return [0, 0]; }   // the screen has gone: stop drawing
          return [window.innerWidth, window.innerHeight];
        });
      }
      bootFx.start();
    } catch (e) {}                                                        // decoration only
  }
  dressBoot();
  let revealed = false, revealHeld = false;
  function welcomeWait() { try { return window.LG && LG.welcomeLeft ? LG.welcomeLeft() : 0; } catch (e) { return 0; } }
  /* Shows the portal. The welcome card is a step, not a flash: when the portal is ready sooner, it waits out the card's one second. */
  function reveal(now) {
    if (!now) { const left = welcomeWait(); if (left > 0) { if (!revealHeld) { revealHeld = true; setTimeout(function () { revealHeld = false; reveal(); }, left + 20); } return; } }
    revealed = true;
    try { if (window.LG && LG.welcomeOff) LG.welcomeOff(); } catch (e) {}
    document.body.classList.remove('booting');
    const bs = $('bootScreen'); if (bs) { bs.style.opacity = '0'; bs.style.pointerEvents = 'none'; setTimeout(function () { if (!document.body.classList.contains('booting')) bs.style.display = 'none'; }, 450); }
  }
  /** Puts the opening screen (the bouncing logo) back up with a message, "Signing out" for one. */
  window.showBootScreen = function (text) {
    const bs = $('bootScreen'); if (!bs) return;
    bs.style.display = ''; bs.style.opacity = '1'; bs.style.pointerEvents = 'auto';
    const m = $('bootMsg'); if (m) m.textContent = text || 'Opening';
    const r = $('bootRetry'); if (r) r.hidden = true;
    document.body.classList.add('booting');
    dressBoot();
    const lg = document.getElementById('lg_wrap'); if (lg) lg.classList.remove('on');
    if (window.LGFX) window.LGFX(false);
  };
  function bootMsg(t, retry) { const r = $('bootRetry'); if (r) r.hidden = !retry; const m = $('bootMsg'); if (m) m.textContent = t; }

  /* OPENING. First the server says whether anyone is signed in on this browser (state). Then one call, boot, answers who
     they are, what their role may open, and the menu. Nothing is shown until the role has been applied, so there is
     never a flash of pages that then disappear. */
  window.bootApp = function () {
    bootMsg('Opening', false);
    api('state').then(function (st) {
      if (st.setup) { LG.showSetup(); return null; }
      if (!st.signedIn) {
        const f = LG.takeFlash(), why = f.indexOf('why:') === 0 ? f.slice(4) : '';
        LG.showLogin(st, why || (f === 'signedout' ? 'You have signed out successfully.' : st.why === 'idle' ? 'You were signed out after being away for a while. Sign in again.' : st.why === 'expired' ? 'Your sign-in ran out. Sign in again.' : ''), why ? 'bad' : f === 'signedout' ? 'good' : 'info');
        return null;
      }
      window.SIGNED_IN = true; LG.takeFlash();
      if (!LG.state()) LG.setState(st);
      if (st.mustChange) { LG.openChange(true); return null; }
      return api('boot');
    }).then(function (b) { if (b) bootDone(b); }).catch(function (e) {
      if (revealed) { window.toast((e && e.message) || 'Could not reach the server.', true); return; }
      const lg = document.getElementById('lg_wrap'); if (lg) lg.classList.remove('on');
      const bs = $('bootScreen'); if (bs) { bs.style.display = ''; bs.style.opacity = '1'; }
      bootMsg((e && e.message) || 'Could not reach the server.', true);
    });
  };
  function bootDone(b) {
    const me = b.me; window.ME = me; window.BOOT = b; window.CAMPUSES = b.campuses || [];
    window.IDLE_MIN = (b.site && b.site.idleMinutes) || 60;
    if (b.site && b.site.name) { $('title').textContent = b.site.name; $('brandName').textContent = b.site.name; document.title = b.site.name; }
    buildMenu(b.menu, me);
    try { showWhoAmI(me); } catch (e) { console.error(e); }
    applyAccess(me);
    if (me.theme) { let local = ''; try { local = localStorage.getItem('JTM_THEME') || ''; } catch (e) {} if (!local) setTheme(me.theme, true); }
    /* Where to start: the page this tab was on (a reload, a role switch), else the first page on the menu. */
    let first = 0, last = 0; try { last = +sessionStorage.getItem('JTM_PG') || 0; } catch (e) {}
    const open = function (n) { const bt = $('b' + n); return !!bt && !bt.hidden; };
    document.querySelectorAll('.nav-list .navb').forEach(function (bt) { if (!first && !bt.hidden) first = +bt.id.slice(1); });
    let back = null; try { back = JSON.parse(sessionStorage.getItem('JTM_AFTER_PV') || 'null'); sessionStorage.removeItem('JTM_AFTER_PV'); } catch (e) {}
    if (back && !me.previewing && open(NUM['Roles & Users'])) { window.PV_RETURN = back; last = NUM['Roles & Users']; }   // back from a preview: straight to that person
    let start = last && open(last) ? last : (me.alumni && open(NUM.Alumni) ? NUM.Alumni : first);   // a graduate opens on the Alumni page
    try { let h0 = location.hash; try { h0 = decodeURIComponent(h0); } catch (x) {} const m = /^#report=([A-Za-z0-9:._-]{4,80})$/.exec(h0); if (m) { history.replaceState(null, '', location.pathname + location.search); if (open(NUM['Help Center'])) { window.HELP_LINK = m[1]; start = NUM['Help Center']; } } } catch (e) {}   // the link in a help report's email
    if (start) window.go(start);
    reveal();
    setTimeout(function () { try { window.inBackground(navBadges); } catch (e) {} }, 60);   // the menu circles are fetched once the portal is showing
    setTimeout(warmUp, 2500);
    /* A student's tier sits in the card with their name. It opens My Overview. */
    if (me.alumni) setTimeout(function () { JTM.lib('alumni').then(function () { if (window.ALM) ALM.start(); }, function () {}); }, 300);   // the graduation card on his Planner, and the welcome
    if (me.rowScope === 'own' && !me.alumni && !(me.isOwner && !me.previewing)) setTimeout(function () { JTM.lib('reports').then(function () { if (window.RPT) RPT.badge(me); }, function () {}); }, 400);
  }
    /* The ribbons of light behind the pages and the menu: the sign-in screen's movement (JTM_WAVES, LoginView.html), in gold,
     quieter and slower so it never competes with the work in front of it. It starts once the portal has opened. */
  (function bgWaves() {
    let fx = null;
    const wait = setInterval(function () {
      try {
        if (document.body.classList.contains('booting')) return;
        clearInterval(wait);
        const c = $('bgPat'); if (!c || !c.getContext || !window.JTM_WAVES) return;
        fx = window.JTM_WAVES(c, { size: function () { return [window.innerWidth, window.innerHeight]; }, dpr: 1.5, fps: 24, speed: 0.8,
          color: function () { return document.documentElement.getAttribute('data-bs-theme') === 'dark' ? [236, 204, 128, 1.1] : [168, 118, 20, 1.55]; },   // deeper gold, and stronger, on the light background
          base: 0.13, peak: 0.78,
          ribbons: [ { y0: 0.86, y1: 0.30, m: [0.95, 0.55], amp: 0.07, k: 0.9, sp: 0.22, wd: 0.20, k2: 0.8, sp2: 0.15, n: 15, hs: 0.09, hw: 0.24 },
                     { y0: 0.10, y1: 0.42, m: [0.20, 0.40], amp: 0.05, k: 1.1, sp: 0.18, wd: 0.13, k2: 1.0, sp2: 0.13, n: 11, hs: 0.08, hw: 0.2 } ] });
        window.BGFX = fx; fx.start();
        const hc = $('headPat');                                            // the brand card at the top of the menu: two ribbons that cross, in the same gold
        if (hc && hc.getContext) {
          const hfx = window.HEADFX = window.JTM_WAVES(hc, { size: function () { return [hc.clientWidth, hc.clientHeight]; }, dpr: 2, fps: 20, speed: 0.7,
            color: function () { return [241, 220, 156, 1]; }, base: 0.09, peak: 0.7,
            ribbons: [ { y0: 0.98, y1: 0.30, amp: 0.10, k: 0.8, sp: 0.22, wd: 0.30, k2: 0.9, sp2: 0.17, n: 12, hs: 0.11, hw: 0.30 },
                       { y0: 0.34, y1: 0.92, amp: 0.08, k: 1.1, sp: 0.19, wd: 0.22, k2: 1.0, sp2: 0.14, n: 9, hs: 0.09, hw: 0.26 } ] });
          hfx.start();
        }
      } catch (e) { clearInterval(wait); }                                  // decoration only
    }, 600);
  })();
  JTM.every(function () { if (revealed) navBadges(); }, 120000);   // rests while nobody is using the portal (core.js)
  /* A few seconds after opening, the other pages quietly load one at a time, so clicking them later is instant. */
  function warmUp() {
    const steps = Object.keys(VIEW).map(Number).filter(function (n) { const bt = $('b' + n); return bt && !bt.hidden && n !== JTM.current(); });
    const next = function () {
      const n = steps.shift(); if (n === undefined || window.SIGNING_OUT) return;
      ensureView(n).then(function () { const h = JTM.pages[n]; if (h && h.warm) { try { window.inBackground(h.warm); } catch (e) {} } }, function () {});
      setTimeout(next, 1500);
    };
    next();
  }
  window.bootApp();
})();
