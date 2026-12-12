/* THE SIGN-IN CARD: signing in, the very first set-up, changing a password, signing out.
   The server keeps the session in a cookie the page cannot read, so nothing about it is stored by this script. */
(function () {
  var S = { state: null, busy: false, mode: 'in', forced: false, salts: {}, openAt: 0 };
  function g(id) { return document.getElementById('lg_' + id); }
  function show(k) {
    var w = document.getElementById('lg_wrap'); if (w) w.classList.toggle('on', !!k);
    if (window.LGFX) window.LGFX(!!k);
  }
  function msg(text, kind) {
    var m = g('msg'); if (!m) return;
    if (!text) { m.hidden = true; return; }
    m.className = 'lg-msg ' + (kind || 'info'); m.textContent = text; m.hidden = false;
  }
  function mode(m) {
    S.mode = m;
    g('in').hidden = m !== 'in'; g('ch').hidden = m !== 'change'; g('su').hidden = m !== 'setup'; g('cd').hidden = m !== 'code'; g('un').hidden = m !== 'uname';
    var card = document.querySelector('.lg-card'); if (card) card.classList.toggle('opening', m === 'opening');
    if (card && m === 'opening' && card.style && card.style.setProperty) card.style.setProperty('--t0', '-' + (Date.now() % 386400) + 'ms');   // 386.4 s is a whole number of every loop on the card (1.15 s, 1.4 s, 2.4 s)
    var name = S.state && S.state.name ? String(S.state.name).trim().replace(/\s+/g, ' ') : '';
    g('h').textContent = m === 'change' ? 'Change your password' : m === 'uname' ? 'Change your username' : m === 'code' ? 'New user' : m === 'setup' ? 'Set up the portal' : m === 'opening' ? 'Welcome' + (name ? ', ' + name : '') : 'Sign in';
    g('sub').textContent = m === 'change' || m === 'uname' ? (name ? 'Signed in as ' + name : '') : m === 'code' ? 'Jamia tul Madinah Portal' : m === 'setup' ? 'This is done once. It makes the Developer account.' : m === 'opening' ? 'Opening your portal' : 'Jamia tul Madinah Portal';
    if (m === 'opening') { S.openAt = Date.now(); return; }
    JTM.focusSoon(m === 'change' ? (S.forced && S.lastPass ? g('new') : g('cur')) : m === 'setup' ? g('su_code') : m === 'code' ? (S.code ? g('cuser') : g('code')) : m === 'uname' ? g('uname') : g('user'), 120);   // never pulls the cursor out of a box the person is already typing in
  }
  function hideBootScreen() { var bs = document.getElementById('bootScreen'); if (bs) bs.style.display = 'none'; }
  function busy(btn, on, working, idle) { S.busy = on; var b = g(btn); if (b) { b.disabled = on; b.textContent = on ? working : idle; } }

  /* The card for someone who is not signed in. note: a line to show above the boxes; kind: 'good' | 'bad' | 'info' */
  function showLogin(state, note, kind) {
    S.state = state || null; window.SIGNED_IN = false;
    hideBootScreen();
    var w = document.getElementById('lg_wrap'); if (w) w.classList.remove('now');
    msg(note || '', note ? (kind || 'bad') : '');
    show(true); mode('in');
  }
  function showSetup() { S.state = null; window.SIGNED_IN = false; hideBootScreen(); msg(''); show(true); mode('setup'); }
  /* The welcome card ("Welcome, <name> / Opening your portal"): it stays for at least a second, so it is a step and not a flash. */
  var WELCOME_MIN = 1000;
  function welcomeLeft() {
    var w = document.getElementById('lg_wrap');
    if (S.mode !== 'opening' || !w || !w.classList.contains('on')) return 0;
    return Math.max(0, Math.min(WELCOME_MIN, WELCOME_MIN - (Date.now() - (S.openAt || 0))));
  }
  function welcomeOff() { if (S.mode === 'opening') { show(false); S.mode = ''; } }

  /* Each person's password is mixed with their own salt before it leaves the browser. The salt is asked for as soon as a
     username has been typed, so it is already here when Sign In is pressed. A name nobody has gets a salt too, and it is
     always the same one, so asking tells nobody which usernames exist. */
  function saltFor(u) {
    u = String(u || '').trim().toLowerCase();
    if (!S.salts[u]) S.salts[u] = window.quietly(function () { return api('warm', u); }).then(function (r) { return r.salt; }, function (e) { delete S.salts[u]; throw e; });
    return S.salts[u];
  }
  function warmUp() { try { var u = String((g('user') || {}).value || '').trim(); if (u.length >= 3 && S.mode === 'in' && !S.busy) saltFor(u).catch(function () {}); } catch (e) {} }
  try {
    if (g('user')) g('user').addEventListener('change', warmUp);
    if (g('pass')) { g('pass').addEventListener('focus', warmUp); g('pass').addEventListener('input', warmUp); }   // typing, or a password manager filling both in
  } catch (e) {}

  function submit(ev) {
    ev.preventDefault();
    if (S.busy) return false;
    var u = g('user').value.trim(), p = g('pass').value;
    if (!u || !p) { msg('Enter your username and your password.', 'bad'); return false; }
    busy('go', true, 'Signing In...', 'Sign In'); msg('');
    clearTimeout(S.slow); S.slow = setTimeout(function () { if (S.busy) msg('This is taking longer than usual. Still checking, please wait.', 'info'); }, 9000);
    saltFor(u).then(function (salt) { return JTM.pw.hash(p, salt); }).then(function (h) { return api('login', u, h); }).then(function (r) {
      clearTimeout(S.slow); busy('go', false, '', 'Sign In');
      g('pass').value = ''; S.state = { signedIn: true, name: r.name, username: r.username, mustChange: !!r.mustChange };
      window.SIGNED_IN = true; S.lastPass = r.mustChange ? p : '';          // kept for one step only, so a temporary password need not be typed twice
      if (r.mustChange) { openChange(true); return; }
      msg(''); mode('opening');                                         // the card becomes the opening screen until the portal has painted
      if (window.bootApp) window.bootApp();
    }).catch(function (e) {
      clearTimeout(S.slow); busy('go', false, '', 'Sign In');
      delete S.salts[u.toLowerCase()];
      msg((e && e.message) || 'That did not work.', 'bad'); g('pass').value = ''; try { g('pass').focus(); } catch (x) {}
    });
    return false;
  }

  /* The first account. Only someone who knows the secret phrase kept in Cloudflare can make it, and only once. */
  function setup(ev) {
    ev.preventDefault();
    if (S.busy) return false;
    var code = g('su_code').value.trim(), name = g('su_name').value.trim(), u = g('su_user').value.trim(), mail = g('su_mail').value.trim(), a = g('su_new').value, b = g('su_new2').value;
    if (!code) { msg('Enter the secret phrase. It is the PORTAL_SECRET value saved in Cloudflare.', 'bad'); return false; }
    if (name.length < 2) { msg('Type your name.', 'bad'); return false; }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(u)) { msg('A username is 3 to 40 letters, numbers, dots, dashes or underscores.', 'bad'); return false; }
    var why = JTM.pw.check(a, u, name); if (why) { msg(why, 'bad'); return false; }
    if (a !== b) { msg('The two passwords are not the same.', 'bad'); return false; }
    busy('sugo', true, 'Setting Up...', 'Set Up The Portal'); msg('');
    JTM.pw.seal(a).then(function (pw) { return api('setup', { code: code, name: name, username: u, email: mail, clientSalt: pw.clientSalt, clientHash: pw.clientHash }); }).then(function (r) {
      busy('sugo', false, '', 'Set Up The Portal');
      ['su_code', 'su_new', 'su_new2'].forEach(function (k) { g(k).value = ''; });
      S.state = { signedIn: true, name: r.name || name, username: u }; window.SIGNED_IN = true;
      msg(''); mode('opening'); if (window.bootApp) window.bootApp();
    }).catch(function (e) { busy('sugo', false, '', 'Set Up The Portal'); msg((e && e.message) || 'That did not work.', 'bad'); });
    return false;
  }

  /* NEW USER: the code from the administration first (the portal says whose it is), then the person's own username and
     password. The password is hashed here, like every password, and the person is signed straight in. */
  function openCode(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    S.code = null; g('code').value = ''; g('cd1').hidden = false; g('cd2').hidden = true; g('cdgo').textContent = 'Continue';
    var h = document.getElementById('lg_hello'); if (h) h.remove();
    msg(''); mode('code'); return false;
  }
  function backToSignIn(ev) { if (ev) ev.preventDefault(); S.code = null; ['cpass', 'cpass2', 'code'].forEach(function (k) { g(k).value = ''; }); msg(''); mode('in'); return false; }
  function codeGo(ev) {
    ev.preventDefault();
    if (S.busy) return false;
    if (!S.code) {                                                        // step one: whose code is it
      var code = g('code').value.trim();
      if (!code) { msg('Type the code from your paper.', 'bad'); return false; }
      busy('cdgo', true, 'Checking...', 'Continue'); msg('');
      api('codeCheck', code).then(function (r) {
        busy('cdgo', false, '', 'Create My Sign-In');
        S.code = { code: code, name: r.name, username: r.username };
        g('cd1').hidden = true; g('cd2').hidden = false; g('cuser').value = r.username || ''; g('cpass').value = ''; g('cpass2').value = ''; meter('cpass', 'cbar');
        var hello = document.createElement('div'); hello.id = 'lg_hello'; hello.className = 'lg-hello';
        hello.textContent = 'Choose the username and password you will sign in with.' + (r.had ? ' This code replaces your old password.' : '');
        g('cd2').insertBefore(hello, g('cd2').firstChild);
        JTM.focusSoon(g('cuser'), 80);
      }).catch(function (e) { busy('cdgo', false, '', 'Continue'); msg((e && e.message) || 'That did not work.', 'bad'); });
      return false;
    }
    var u = g('cuser').value.trim(), a = g('cpass').value, b = g('cpass2').value;   // step two: their own username and password
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(u)) { msg('A username is 3 to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.', 'bad'); return false; }
    var why = JTM.pw.check(a, u, S.code.name); if (why) { msg(why, 'bad'); return false; }
    if (a !== b) { msg('The two passwords are not the same.', 'bad'); return false; }
    busy('cdgo', true, 'Setting Up...', 'Create My Sign-In'); msg('');
    JTM.pw.seal(a).then(function (pw) { return api('codeClaim', { code: S.code.code, username: u, clientSalt: pw.clientSalt, clientHash: pw.clientHash }); }).then(function (r) {
      busy('cdgo', false, '', 'Create My Sign-In');
      ['cpass', 'cpass2', 'code'].forEach(function (k) { g(k).value = ''; }); S.code = null;
      S.state = { signedIn: true, name: r.name, username: r.username }; window.SIGNED_IN = true;
      msg(''); mode('opening'); if (window.bootApp) window.bootApp();
    }).catch(function (e) {
      busy('cdgo', false, '', 'Create My Sign-In');
      if (e && (e.status === 401 || e.status === 410) && /code/i.test(e.message || '')) { openCode(); }   // the code itself failed: start again from it
      msg((e && e.message) || 'That did not work.', 'bad');
    });
    return false;
  }
  /* CHANGE MY USERNAME (the account menu): the password confirms it. */
  function openUname() {
    S.forced = false; g('uname').value = (S.state && S.state.username) || ''; g('upass').value = '';
    hideBootScreen(); msg(''); show(true); mode('uname');
  }
  function unameGo(ev) {
    ev.preventDefault();
    if (S.busy) return false;
    var want = g('uname').value.trim(), p = g('upass').value, uname = (S.state && S.state.username) || (window.ME && ME.username) || '';
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(want)) { msg('A username is 3 to 40 letters, numbers, dots, dashes or underscores, starting with a letter or number.', 'bad'); return false; }
    if (want.toLowerCase() === uname.toLowerCase()) { msg('That is already your username.', 'bad'); return false; }
    if (!p) { msg('Enter your password.', 'bad'); return false; }
    busy('ungo', true, 'Saving...', 'Change My Username'); msg('');
    delete S.salts[uname.toLowerCase()];
    saltFor(uname).then(function (salt) { return JTM.pw.hash(p, salt); }).then(function (h) { return api('changeUsername', { currentHash: h, username: want }); }).then(function (r) {
      busy('ungo', false, '', 'Change My Username'); g('upass').value = '';
      if (S.state) S.state.username = r.username; if (window.ME) { ME.username = r.username; if (ME.realUsername !== undefined) ME.realUsername = r.username; }
      show(false); msg('');
      if (window.toast) window.toast('Your username is now ' + r.username + '. Sign in with it from now on.');
    }).catch(function (e) { busy('ungo', false, '', 'Change My Username'); delete S.salts[uname.toLowerCase()]; g('upass').value = ''; msg((e && e.message) || 'That did not work.', 'bad'); });
    return false;
  }
  function openChange(forced) {
    S.forced = !!forced;
    g('cur').value = forced && S.lastPass ? S.lastPass : ''; g('new').value = ''; g('new2').value = ''; meter();
    g('curbox').hidden = !!(forced && S.lastPass);                      // the temporary password was typed a moment ago: it is not asked for twice
    g('chfoot').innerHTML = forced ? '<a href="#" onclick="LG.signOut(); return false">Sign out</a>' : '<a href="#" onclick="return LG.cancelChange(event)">Not now</a>';
    hideBootScreen();
    msg(forced ? 'Your password was set for you. Choose your own now.' : '', forced ? 'info' : '');
    show(true); mode('change');
  }
  function cancelChange(ev) { if (ev) ev.preventDefault(); if (S.forced) return false; show(false); msg(''); return false; }
  function change(ev) {
    ev.preventDefault();
    if (S.busy) return false;
    var cur = g('cur').value, a = g('new').value, b2 = g('new2').value, uname = (S.state && S.state.username) || (window.ME && ME.username) || '';
    if (!cur) { g('curbox').hidden = false; msg('Enter your current password.', 'bad'); return false; }
    if (a !== b2) { msg('The two new passwords are not the same.', 'bad'); return false; }
    var why = JTM.pw.check(a, uname, (S.state && S.state.name) || (window.ME && ME.name) || ''); if (why) { msg(why, 'bad'); return false; }
    if (a === cur) { msg('Choose a password that is different from the current one.', 'bad'); return false; }
    if (!uname) { msg('Your session ended. Sign in again.', 'bad'); mode('in'); return false; }
    busy('chgo', true, 'Saving...', 'Change My Password'); msg('');
    delete S.salts[uname.toLowerCase()];
    saltFor(uname).then(function (salt) { return Promise.all([JTM.pw.hash(cur, salt), JTM.pw.seal(a)]); }).then(function (r) {
      return api('changePassword', { currentHash: r[0], clientSalt: r[1].clientSalt, clientHash: r[1].clientHash });
    }).then(function (r) {
      busy('chgo', false, '', 'Change My Password');
      var was = S.forced; S.forced = false; S.lastPass = ''; delete S.salts[uname.toLowerCase()];
      g('cur').value = ''; g('new').value = ''; g('new2').value = '';
      if (S.state) S.state.mustChange = false;
      if (was) { msg(''); mode('opening'); if (window.bootApp) window.bootApp(); }
      else { show(false); msg(''); }
      if (window.toast) window.toast('Password changed.' + (r && r.otherSessionsEnded ? ' Your other devices have been signed out.' : ''));
    }).catch(function (e) {
      busy('chgo', false, '', 'Change My Password'); delete S.salts[uname.toLowerCase()];
      if (e && e.status === 401 && /sign in first/i.test(e.message || '')) { showLogin(null, 'Your session ended. Sign in again.'); return; }
      g('curbox').hidden = false; S.lastPass = '';
      msg((e && e.message) || 'That did not work.', 'bad');
    });
    return false;
  }
  function meter(newId, barId) {
    var p = g(newId || 'new').value, n = 0;
    if (p.length >= 8) n++; if (p.length >= 12) n++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++;
    if (/[0-9]/.test(p)) n++;
    if (/[^A-Za-z0-9]/.test(p)) n++;
    var pct = Math.min(100, n * 20), col = n <= 2 ? 'var(--bad)' : n === 3 ? 'var(--wait)' : 'var(--ok)';
    var bar = g(barId || 'bar'); bar.style.width = pct + '%'; bar.style.background = col;
  }
  function peek(id, btn) {
    var el = document.getElementById(id); if (!el) return;
    var showing = el.type === 'password';                               // about to be shown
    el.type = showing ? 'text' : 'password';
    if (!btn) btn = el.parentNode ? el.parentNode.querySelector('.peek') : null;
    if (btn) { btn.textContent = showing ? 'Hide' : 'Show'; btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password'); }
    try { el.focus(); var n = el.value.length; el.setSelectionRange(n, n); } catch (e) {}
  }
  /* SIGNING OUT. The server ends the session, then the page loads again from nothing, so the next person at this
     computer never sees anything the last one had open. why: a line for the sign-in card (being away too long, say). */
  function signOut(why) {
    if (window.SIGNING_OUT) return;
    window.SIGNING_OUT = true; window.JTM_GEN = (window.JTM_GEN | 0) + 1;
    try { sessionStorage.setItem('JTM_FLASH', typeof why === 'string' && why ? 'why:' + why : 'signedout'); } catch (e) {}
    try { var pl = document.getElementById('peopleList'); if (pl) pl.hidden = true; } catch (e) {}
    if (window.showBootScreen) window.showBootScreen('Signing out');
    var go = function () { location.reload(); }, t = setTimeout(go, 4000);
    api('logout').then(function () { clearTimeout(t); go(); }, function () { clearTimeout(t); go(); });
  }
  function takeFlash() { try { var f = sessionStorage.getItem('JTM_FLASH') || ''; sessionStorage.removeItem('JTM_FLASH'); return f; } catch (e) { return ''; } }
  /* Any call that comes back needing a session puts the sign-in card up again, on a page loaded from nothing. */
  window.authLost = function (why) {
    if (window.SIGNING_OUT) return;
    window.SIGNING_OUT = true; window.JTM_STALE = true;
    try { sessionStorage.setItem('JTM_FLASH', 'why:' + (why === 'idle' ? 'You were signed out after ' + (window.IDLE_MIN || 60) + ' minutes without activity. Sign in again.' : 'Your session ended. Sign in again.')); } catch (e) {}
    location.reload();
  };
  window.LG = { showLogin: showLogin, showSetup: showSetup, submit: submit, setup: setup, change: change, openChange: openChange, cancelChange: cancelChange, meter: meter, peek: peek,
    openCode: openCode, backToSignIn: backToSignIn, codeGo: codeGo, openUname: openUname, unameGo: unameGo,
    signOut: signOut, welcomeOff: welcomeOff, welcomeLeft: welcomeLeft, takeFlash: takeFlash, state: function () { return S.state; }, setState: function (s) { S.state = s; } };
})();
