/* THE FRAME AROUND EVERY PAGE: the menu, who is signed in, the opening screen, moving between pages.
   Each page lives in its own file under /views and is fetched the first time it is opened. */
(function () {
  /*ICONS*/
  /* Every page has a number, the same ones the portal has always used, so a page's own script can say go(4). */
  const NUM = { 'Campus Status': 1, 'Planner': 2, 'Settings': 3, 'Rosters': 4, 'Academic Coursework': 5, 'Behavior & Conduct': 6, 'Personal Development': 7, 'Islamic Studies': 8,
    'Progress Reports': 9, 'Announcements': 10, 'Resource Center': 11, 'Action Center': 12, 'Roles & Users': 13, 'Gradebook': 14, 'Help Center': 15, 'Alumni': 16, 'Admissions': 17, 'Database': 18 };
  /* The file under /views that holds each page. A page with no file yet shows the Under Maintenance card. */
  const VIEW = { 18: 'database' };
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
    const pg = $('pg' + n), file = VIEW[n];
    if (!file) { pg.innerHTML = maintenance(n); return (JTM.loaded[n] = Promise.resolve()); }
    pg.innerHTML = '<div class="skel" aria-label="Loading"><i></i><i></i><i></i></div>';
    return (JTM.loaded[n] = fetch('/views/' + file + '.html', { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('The page could not be loaded (' + r.status + ').');
      return r.text();
    }).then(function (html) {
      pg.innerHTML = '';
      pg.appendChild(document.createRange().createContextualFragment(html));
    }).catch(function (e) {
      JTM.loaded[n] = null;
      pg.innerHTML = '<div class="soon-card"><h3 class="serif">This page did not load</h3><div class="mute">' + esc((e && e.message) || 'The page could not be loaded.') + ' Check your internet connection.</div><button type="button" class="btn btn-dark btn-sm mt-3" data-retry>Try Again</button></div>';
      const b = pg.querySelector('[data-retry]'); if (b) b.addEventListener('click', function () { window.go(n); });
      throw e;
    }));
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
    ensureView(n).then(function () { const h = JTM.pages[n]; if (h && h.open && !pg.hidden) h.open(); }, function () {});
  };
  JTM.current = function () { const a = document.querySelector('.navb.active'); return a ? +String(a.id).replace('b', '') : 0; };

  /*WHOAMI*/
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
  window.openSettingsTab = function () { var p = document.getElementById('peopleList'); if (p) p.hidden = true; window.go(NUM['Settings']); };
  window.toggleAccount = function () {
    var p = document.getElementById('peopleList'); if (!p) return;
    if (!p.hidden && p.dataset.kind === 'acct') { p.hidden = true; return; }
    p.dataset.kind = 'acct';
    var sb = document.getElementById('b' + NUM['Settings']), hasSet = sb && !sb.hidden;   // the Settings page, only for people whose menu has it
    p.innerHTML = '<div class="ph">My account</div>' +
      (hasSet ? '<div class="pr" style="cursor:pointer" onclick="openSettingsTab()"><b>Settings</b></div>' : '') +
      (window.ME_ROLES ? '<div class="ph">Work as</div>' + ME_ROLES.list.map(function (r) { var on = r === ME_ROLES.on, t = clean(r); return '<div class="pr' + (on ? ' role-on' : '') + '" style="cursor:pointer" data-r="' + t.split('"').join('&quot;') + '" onclick="switchRole(this.dataset.r)">' + t + (on ? '<span class="rk">&#10003;</span>' : '') + '</div>'; }).join('') + '<div class="ph">Account</div>' : '') +
      (window.ME && ME.previewing ? '' : '<div class="pr" style="cursor:pointer" onclick="openChangePassword()"><b>Change my password</b></div>') +
      '<div class="pr" style="cursor:pointer" onclick="LG.signOut()"><b>Sign out</b></div>';
    p.hidden = false;
  };
  /*PEOPLE*/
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
    var gbBtn = document.getElementById('b' + NUM['Gradebook']), gbIn = !!(window.GBK && GBK.inIslamic && GBK.inIslamic(me));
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

  /*CHIPS*/

  /* ---------------------------------------------------------------- light and dark */
  function setTheme(t, skipSave) {
    document.documentElement.setAttribute('data-bs-theme', t);
    try { if (!skipSave) localStorage.setItem('JTM_THEME', t); } catch (e) {}
    const b = $('themeBtn'); if (b) { b.setAttribute('aria-checked', t === 'dark' ? 'true' : 'false'); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); }
    if (!skipSave && window.SIGNED_IN && !(window.ME && ME.previewing)) window.quietly(function () { GS().withFailureHandler(function () {}).saveTheme(t); });
  }
  window.toggleTheme = function () { setTheme(document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark'); };
  setTheme(document.documentElement.getAttribute('data-bs-theme'), true);
  $('topDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  /* ---------------------------------------------------------------- the opening screen */
  /*BOOTFX*/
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
    const start = last && open(last) ? last : first;
    if (start) window.go(start);
    reveal();
    setTimeout(function () { try { window.inBackground(navBadges); } catch (e) {} }, 60);   // the menu circles are fetched once the portal is showing
    setTimeout(warmUp, 2500);
  }
  /*BGWAVES*/
  setInterval(function () { if (!document.hidden && revealed && window.SIGNED_IN && !window.SIGNING_OUT) navBadges(); }, 120000);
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
