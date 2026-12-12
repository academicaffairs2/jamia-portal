/* WHAT EVERY PAGE OF THE PORTAL SHARES: asking the server, messages, the person's own activity, passwords.
   Loaded first, before any page. Nothing here draws a page of its own. */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fail = e => window.toast((e && e.message) || String(e || 'Something went wrong'), true);
window.JTM = window.JTM || {};
/* Small helpers several pages use. Set on window, not declared, so a page that has its own copy of one does not clash. */
window.tm = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

(function () {
  window.ROSTER_VER = 0;   // goes up whenever a roster changes, so open forms know to reload
  let n = 0, lastBtn = null, lastT = 0, tt, saving = 0;
  document.addEventListener('click', function (e) { const b = e.target.closest && e.target.closest('button, .btn, a.navb'); if (b) { lastBtn = b; lastT = Date.now(); } }, true);
  /* A confirm() box stops the clock for as long as it is open, so a call made right after "OK" still belongs to the button that opened it. */
  ['confirm', 'alert', 'prompt'].forEach(function (name) { const orig = window[name]; if (typeof orig !== 'function') return; window[name] = function () { const r = orig.apply(window, arguments); lastT = Date.now(); return r; }; });

  /* A menu tab's name only: the button's own words, without the count circle (.nbadge) or the icon. */
  window.navName = function (b) {
    if (!b) return '';
    return Array.prototype.filter.call(b.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.nodeValue; }).join(' ').replace(/\s+/g, ' ').trim();
  };
  /* A short message in the corner. bad: in red, and it stays longer. act: { label, run } adds one button to it (Undo, say). */
  window.toast = function (msg, bad, act) {
    let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '') + (act ? ' act' : '');
    if (act && act.run) { const b = document.createElement('button'); b.type = 'button'; b.textContent = act.label || 'Undo'; b.addEventListener('click', function () { t.className = ''; act.run(); }); t.appendChild(b); }
    clearTimeout(tt); tt = setTimeout(function () { t.className = ''; }, act ? 9000 : bad ? 6000 : 2500);
  };
  /* A QUESTION IN THE PAGE ITSELF, instead of the browser's own grey box. -> a promise of true (the button was pressed) or false.
     o: { title, ok: the button's words, danger: a red button, type: a word that must be typed first, cancel } */
  /* Puts the cursor in a box a moment after a card opens, unless the person has already put it in a box themselves.
     On a slow phone the moment can be a long one, and pulling the cursor away then sends what they type into the wrong box. */
  window.JTM.focusSoon = function (el, ms) {
    setTimeout(function () {
      try {
        const a = document.activeElement;
        if (!el || a === el || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.offsetParent !== null)) return;
        el.focus();
      } catch (e) {}
    }, ms || 0);
  };
  /* A form that fades in takes the cursor for itself once the fade ends, which would pull it out of a box the person (or
     focusSoon) had already put it in. This remembers the box and hands the cursor back. */
  (function () {
    let box = null;
    document.addEventListener('focusin', function (e) {
      const t = e.target; if (!t || !t.tagName) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) box = t; else if (!(t.classList && t.classList.contains('modal'))) box = null;
    }, true);
    document.addEventListener('shown.bs.modal', function (e) {
      const m = e.target;
      try { if (box && m && m.contains(box) && document.activeElement === m && box.offsetParent !== null) box.focus(); } catch (x) {}
    });
  })();
  /* A form takes about a third of a second to fade in or out, and longer on a slow phone. Asked to close while it is still
     fading in (Save pressed quickly), or to open while it is still fading out, it would do nothing at all: the form stayed
     on screen after a save, and a second press saved the same thing twice. Now the request waits for the fade and then runs. */
  (function () {
    const M = window.bootstrap && window.bootstrap.Modal; if (!M || M.prototype._jtmPatient) return;
    const hide = M.prototype.hide, show = M.prototype.show; M.prototype._jtmPatient = true;
    M.prototype.hide = function () {
      const self = this, el = this._element;
      if (el && this._isShown === true && this._isTransitioning === true) {
        self._jtmOpenNext = null;
        if (!self._jtmCloseNext) { self._jtmCloseNext = true; el.addEventListener('shown.bs.modal', function () { if (self._jtmCloseNext) { self._jtmCloseNext = false; hide.call(self); } }, { once: true }); }
        return;
      }
      self._jtmOpenNext = null;
      return hide.call(this);
    };
    M.prototype.show = function (from) {
      const self = this, el = this._element;
      if (el && this._isShown === false && this._isTransitioning === true) {
        const first = !self._jtmOpenNext; self._jtmOpenNext = { from: from };
        if (first) el.addEventListener('hidden.bs.modal', function () { const o = self._jtmOpenNext; self._jtmOpenNext = null; if (o) show.call(self, o.from); }, { once: true });
        return;
      }
      self._jtmCloseNext = false;
      return show.call(this, from);
    };
  })();
  window.JTM.confirm = function (text, o) {
    o = o || {};
    return new Promise(function (done) {
      const old = document.getElementById('jtmAsk'); if (old) old.remove();
      const box = document.createElement('div'); box.id = 'jtmAsk'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'jtmAskT');
      box.innerHTML = '<div class="ask-card"><h4 id="jtmAskT"></h4><div class="ask-text"></div>' +
        (o.type ? '<label class="ask-type"><span></span><input class="form-control" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' : '') +
        '<div class="ask-foot"><button type="button" class="btn btn-outline-dark btn-sm" data-a="no"></button><button type="button" class="btn btn-sm ' + (o.danger ? 'btn-danger' : 'btn-dark') + '" data-a="yes"></button></div></div>';
      box.querySelector('h4').textContent = o.title || 'Are you sure?';
      box.querySelector('.ask-text').textContent = text || '';
      const yes = box.querySelector('[data-a=yes]'), no = box.querySelector('[data-a=no]'), inp = box.querySelector('input');
      yes.textContent = o.ok || 'Yes'; no.textContent = o.cancel || 'Cancel';
      if (inp) { box.querySelector('.ask-type span').textContent = 'Type ' + o.type + ' to go ahead'; yes.disabled = true; inp.addEventListener('input', function () { yes.disabled = inp.value.trim() !== o.type; }); }
      const back = document.activeElement;
      const close = function (v) { document.removeEventListener('keydown', key, true); box.remove(); try { if (back && back.focus) back.focus(); } catch (e) {} lastT = Date.now(); done(v); };
      const key = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
        else if (e.key === 'Enter' && !yes.disabled && (!inp || document.activeElement === inp)) { e.preventDefault(); close(true); }
        else if (e.key === 'Tab') { const f = [inp, no, yes].filter(function (x) { return x && !x.disabled; }), i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
      };
      box.addEventListener('mousedown', function (e) { if (e.target === box) close(false); });
      yes.addEventListener('click', function () { close(true); }); no.addEventListener('click', function () { close(false); });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(box);
      (inp || (o.danger ? no : yes)).focus();
    });
  };
  /* ONE OF A FEW: the same card as JTM.confirm, with a button for each choice. -> a promise of the value picked, or null when it was closed.
     JTM.choose('Set All', 'The score every student gets', [1, 2, 3]) */
  window.JTM.choose = function (title, text, options) {
    return new Promise(function (done) {
      const old = document.getElementById('jtmAsk'); if (old) old.remove();
      const box = document.createElement('div'); box.id = 'jtmAsk'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'jtmAskT');
      box.innerHTML = '<div class="ask-card"><h4 id="jtmAskT"></h4><div class="ask-text"></div><div class="ask-pick"></div><div class="ask-foot"><button type="button" class="btn btn-outline-dark btn-sm" data-a="no">Cancel</button></div></div>';
      box.querySelector('h4').textContent = title || 'Choose one'; box.querySelector('.ask-text').textContent = text || '';
      const pick = box.querySelector('.ask-pick'), no = box.querySelector('[data-a=no]'), back = document.activeElement;
      (options || []).forEach(function (o) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-outline-dark'; b.textContent = o && o.label !== undefined ? o.label : o; b.addEventListener('click', function () { close(o && o.value !== undefined ? o.value : o); }); pick.appendChild(b); });
      const close = function (v) { document.removeEventListener('keydown', key, true); box.remove(); try { if (back && back.focus) back.focus(); } catch (e) {} done(v); };
      const key = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        else if (e.key === 'Tab') { const f = [].slice.call(box.querySelectorAll('button')), i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
      };
      box.addEventListener('mousedown', function (e) { if (e.target === box) close(null); });
      no.addEventListener('click', function () { close(null); });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(box);
      (pick.querySelector('button') || no).focus();
    });
  };
  /* A FILE OF LINES (CSV), read and written the way spreadsheets do it: commas, quotes around a cell that needs them,
     a quote inside a cell written twice. parse -> an array of lines, each an array of cells. */
  window.JTM.csv = {
    parse: function (text) {
      text = String(text || ''); if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
      const rows = []; let row = [], cell = '', q = false, i = 0; const n = text.length;
      while (i < n) {
        const ch = text[i];
        if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += ch; i++; continue; }
        if (ch === '"' && cell === '') { q = true; i++; continue; }
        if (ch === ',') { row.push(cell); cell = ''; i++; continue; }
        if (ch === '\r') { i++; continue; }
        if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
        cell += ch; i++;
      }
      if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
      return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
    },
    cell: function (v) { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; },
    /* hands a file to the person: name, and its text */
    save: function (name, text, type) {
      const a = document.createElement('a'), url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: type || 'text/csv;charset=utf-8' }));
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
  };
  /* On a phone the pages are a strip that scrolls sideways: bring the open one into view. */
  window.navReveal = function (btn) {
    try {
      const nl = btn && btn.closest && btn.closest('.nav-list'); if (!nl || nl.scrollWidth <= nl.clientWidth + 2) return;
      const left = nl.scrollLeft + btn.getBoundingClientRect().left - nl.getBoundingClientRect().left - (nl.clientWidth - btn.offsetWidth) / 2;
      if (nl.scrollTo) nl.scrollTo({ left: Math.max(0, left), behavior: 'smooth' }); else nl.scrollLeft = Math.max(0, left);
    } catch (e) {}
  };
  /* THE HEIGHT OF EVERY FORM AND SHEET BOX. Everyone starts at the same fixed height. Dragging the bar under a box changes
     it - for every box, for this sitting only: it is kept for this browser tab, never sent to the server, and goes back to
     the standard height when the person signs out (or double-clicks the bar). */
  window.FH = (function () {
    const root = document.documentElement;
    const put = h => root.style.setProperty('--fh', h + 'px');
    const clamp = h => Math.max(320, Math.min(2600, Math.round(h)));
    try { localStorage.removeItem('fh'); const v = +sessionStorage.getItem('JTM_FH'); if (v) put(clamp(v)); } catch (e) {}   // 'fh' was the old remembered height
    function set(h) { h = clamp(h); put(h); try { sessionStorage.setItem('JTM_FH', h); } catch (e) {} }
    function reset(quiet) { root.style.removeProperty('--fh'); try { sessionStorage.removeItem('JTM_FH'); } catch (e) {} if (!quiet && window.toast) window.toast('Back to the standard height'); }
    function down(e) {
      const bar = e.currentTarget, el = bar.previousElementSibling; if (!el) return;
      const off = +bar.dataset.off || 0, y0 = e.clientY, h0 = el.getBoundingClientRect().height + off; let cur = 0;
      try { bar.setPointerCapture(e.pointerId); } catch (err) {}
      bar.classList.add('drag'); document.body.classList.add('fh-drag');
      const mv = function (ev) { if (Math.abs(ev.clientY - y0) < 3 && !cur) return; cur = clamp(h0 + ev.clientY - y0); put(cur); };
      const up = function () {
        bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
        bar.classList.remove('drag'); document.body.classList.remove('fh-drag');
        if (cur) set(cur);                                                // a plain click changes nothing
      };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up); e.preventDefault();
    }
    return { set: set, reset: reset, down: down, bar: function (off) { return '<div class="fh-bar" data-off="' + (off || 0) + '" title="Drag to make this box taller or shorter. Double-click for the standard height." onpointerdown="FH.down(event)" ondblclick="FH.reset()"><span></span></div>'; } };
  })();
  /* A student's own lines of a sheet, as a readable card: who, a tally of their attendance marks, then one small card per entry.
     grid = { v, b, n, rows } with the header first and only that student's rows (scopeGrid_ on the server). Shared by the
     Academic / Conduct / Personal Development tabs and the class-period sheets. */
  window.studentCards = function (grid, opts) {
    opts = opts || {};
    const e = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    const STATUS = /^(present|absent|tardy|late|excused)$/i, cap = function (t) { t = String(t).toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
    const me = window.ME || {}, who = opts.name || me.name || '', grade0 = opts.grade || me.grade || '';
    const initials = String(who).split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
    const head = function (sub) { return '<div class="stu-head"><div class="stu-avatar">' + e(initials) + '</div><div><div class="stu-name">' + e(who || 'Your records') + '</div><div class="stu-sub">' + e(sub) + '</div></div></div>'; };
    const subBits = [grade0, opts.campus, opts.tab].filter(Boolean).join(' · ');
    if (!grid || !grid.v || !grid.v.length) return '<div class="stu-wrap">' + head(subBits) + '<div class="stu-empty">This tab is empty.</div></div>';
    const hdr = grid.v[0].map(function (h) { return String(h == null ? '' : h); }), rows = grid.v.slice(1);
    if (grid.noName) return '<div class="stu-wrap">' + head(subBits) + '<div class="stu-empty">Your account has no name on it yet, so your lines cannot be picked out. Ask your teacher or your Principal: they will escalate it and get your name added.</div></div>';
    const nameCol = hdr.findIndex(function (h) { return /^(student name|student|name)$/i.test(h.trim()); });
    const gradeCol = hdr.findIndex(function (h) { return /^grade/i.test(h.trim()); });
    const dateCol = hdr.findIndex(function (h) { return /^(entry date|date|timestamp|month|week)/i.test(h.trim()); });
    const grade = (rows[0] && gradeCol > -1 && rows[0][gradeCol]) || grade0;
    const sub = [grade, opts.campus, opts.tab].filter(Boolean).join(' · ');
    if (!rows.length) return '<div class="stu-wrap">' + head(sub) + '<div class="stu-empty">Nothing with your name in this tab yet.</div></div>';
    // the tally of attendance marks across every one of the student's cells
    const tally = {}; let marks = 0;
    rows.forEach(function (r) { r.forEach(function (x, ci) { if (ci !== nameCol && STATUS.test(String(x).trim())) { const k = cap(String(x).trim()); tally[k] = (tally[k] || 0) + 1; marks++; } }); });
    let h = '<div class="stu-wrap">' + head(sub);
    if (marks) h += '<div class="stu-tiles">' + ['Present', 'Absent', 'Tardy', 'Late', 'Excused'].filter(function (k) { return tally[k] !== undefined || (k !== 'Late'); }).map(function (k) { return '<div class="stu-tile ' + k + '"><b>' + (tally[k] || 0) + '</b><span>' + k + '</span></div>'; }).join('') + '</div>';
    const dayLike = function (hd) { return /\b(mon|tue|wed|thu|fri|sat|sun)\b|\d{1,2}\/\d{1,2}|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(hd); };
    const label = function (hd) { return hd.split('\n')[0].trim(); };
    const ordered = dateCol > -1 ? rows.slice().reverse() : rows;                       // logs: newest entry first
    h += '<div class="stu-cards">' + ordered.map(function (r, i) {
      const title = dateCol > -1 && r[dateCol] ? String(r[dateCol]) : (opts.tab || 'Entry') + (ordered.length > 1 ? ' ' + (ordered.length - i) : '');
      const days = [], kv = [];
      r.forEach(function (x, ci) {
        const v = String(x == null ? '' : x).trim(); if (ci === nameCol || ci === gradeCol || ci === dateCol || v === '') return;
        const hd = hdr[ci] || ('Column ' + (ci + 1)), st = STATUS.test(v) ? cap(v) : '';
        if (dayLike(hd) && st) days.push('<div class="stu-day ' + st + '"><small title="' + e(hd) + '">' + e(label(hd)) + '</small><b>' + e(st) + '</b></div>');
        else kv.push('<div><span>' + e(label(hd)) + '</span><span>' + (st ? '<span class="stu-pill ' + st + '">' + e(st) + '</span>' : e(v)) + '</span></div>');
      });
      return '<div class="stu-card"><div class="stu-ct">' + e(title) + (dateCol > -1 && opts.tab ? '<small>' + e(opts.tab) + '</small>' : '') + '</div>' +
        (kv.length ? '<div class="stu-kv">' + kv.join('') + '</div>' : '') + (days.length ? '<div class="stu-days">' + days.join('') + '</div>' : '') +
        (!kv.length && !days.length ? '<div class="mute small">No marks recorded yet.</div>' : '') + '</div>';
    }).join('') + '</div>';
    return h + (grid.trimmed ? '<div class="small mute mt-2">Showing the latest entries.</div>' : '') + '</div>';
  };
  /* THE PERSON'S OWN ACTIVITY. A key, a click, a tap, the wheel or moving the mouse counts; the portal's own background calls
     do not. Shared between tabs of this browser (localStorage), so working in one tab keeps the others signed in.
     Every call tells the server how long ago that was (api's 4th argument, Auth.gs: authResolve_), and the page itself
     signs out after IDLE_MIN minutes, with a warning two minutes before. */
  (function () {
    var KEY = 'JTM_ACT', last = Date.now(), wrote = 0, mm = 0, warned = false;
    function stored() { try { return Number(localStorage.getItem(KEY)) || 0; } catch (e) { return 0; } }
    function mark() {
      var t = Date.now(); last = t;
      if (t - wrote > 10000) { wrote = t; try { localStorage.setItem(KEY, String(t)); } catch (e) {} }
      if (warned) unwarn();
    }
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (k) { document.addEventListener(k, mark, { capture: true, passive: true }); });
    document.addEventListener('mousemove', function () { var t = Date.now(); if (t - mm > 5000) { mm = t; mark(); } }, { capture: true, passive: true });
    window.idleMs = function () { return Math.max(0, Date.now() - Math.max(last, stored())); };
    window.IDLE_MIN = window.IDLE_MIN || 60;
    function unwarn() { warned = false; var w = document.getElementById('idleWarn'); if (w) w.remove(); }
    if (typeof setInterval === 'function') setInterval(function () {
      var on = window.SIGNED_IN && !window.SIGNING_OUT; if (!on) { if (warned) unwarn(); return; }
      var lim = (Number(window.IDLE_MIN) || 60) * 60000, idle = window.idleMs();
      if (idle >= lim) { unwarn(); if (window.LG && LG.signOut) LG.signOut('You were signed out after ' + window.IDLE_MIN + ' minutes without activity. Please sign in again.'); return; }
      if (idle >= lim - 120000 && !warned) {
        warned = true; var w = document.createElement('div'); w.id = 'idleWarn'; w.setAttribute('role', 'alert');
        w.innerHTML = '<span>You have not used the portal for a while. You will be signed out in two minutes.</span><button type="button" class="btn btn-dark btn-sm">Stay Signed In</button>';
        document.body.appendChild(w);
      }
    }, 15000);
  })();

  /* TIMED REFRESHES. JTM.every(fn, ms, { idle }) is setInterval for anything that asks the server again on a timer: the menu
     circles, the Planner, Campus Status, the lists that watch for new posts. It runs fn every ms only while the page is on
     screen, someone is signed in, and the person has used the portal within the last `idle` milliseconds (three minutes
     unless said otherwise). A portal left open and untouched therefore stops asking, and the first tick after the person
     comes back runs whatever is overdue, so what they see is fresh within a few seconds of touching it.
     -> { ms, stop() }: ms may be changed later. */
  (function () {
    const list = [];
    window.JTM.awake = function (idle) { return !document.hidden && !!window.SIGNED_IN && !window.SIGNING_OUT && !window.JTM_STALE && (window.idleMs ? window.idleMs() : 0) < (idle || 180000); };
    window.JTM.every = function (fn, ms, opt) {
      const t = { fn: fn, ms: Math.max(5000, +ms || 60000), idle: (opt && opt.idle) || 180000, at: Date.now(), off: false, stop: function () { t.off = true; const i = list.indexOf(t); if (i > -1) list.splice(i, 1); } };
      list.push(t); return t;
    };
    const beat = function () {
      const now = Date.now();
      list.slice().forEach(function (t) {
        if (t.off || now - t.at < t.ms || !window.JTM.awake(t.idle)) return;
        t.at = now; try { t.fn(); } catch (e) { console.error(e); }
      });
    };
    if (typeof setInterval === 'function') setInterval(beat, 5000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(beat, 300); });
  })();

  /* ASKING THE SERVER.
     api('name', a, b)  -> a promise of the answer; a refusal is thrown as an Error carrying the server's own words.
     GS().withSuccessHandler(f).withFailureHandler(g).name(a, b)  -> the same call in the older style the pages were first written in.
     Either way: the button that was pressed shows a wheel until the answer comes, a thin bar runs along the top, and at
     most six calls travel at once. Work started by the portal itself (inBackground) waits for anything the person clicked. */
  const OPEN_CALLS = { state: 1, setup: 1, warm: 1, login: 1, logout: 1, changePassword: 1, changeUsername: 1, codeCheck: 1, codeClaim: 1 };
  const Q = { max: 6, active: 0, wait: [], bg: [], bgActive: 0 };
  function qPump() {
    while (Q.wait.length && Q.active < Q.max) { Q.active++; Q.wait.shift()(); }
    if (Q.bg.length && !Q.wait.length && Q.bgActive === 0 && Q.active < 2) { Q.active++; Q.bgActive++; Q.bg.shift()(); }
  }
  function qRun(fn, low) { (low ? Q.bg : Q.wait).push(fn); qPump(); }
  function qDone(low) { Q.active = Math.max(0, Q.active - 1); if (low) Q.bgActive = Math.max(0, Q.bgActive - 1); qPump(); }
  window.gsCalm = function () { n = 0; saving = 0; try { document.body.classList.remove('loading', 'saving'); } catch (e) {} };   // signing out: no wheel or busy bar is left behind
  window.inBackground = function (fn) { const was = window.__BG; window.__BG = true; try { return fn(); } finally { window.__BG = was; } };
  window.quietly = function (fn) { const was = window.__QUIET; window.__QUIET = true; try { return fn(); } finally { window.__QUIET = was; } };

  /* WHAT EACH CALL COST. The server says how long it worked and how much of the database it used (x-jtm-cost); the page adds
     how long the whole trip took and where Cloudflare received and ran it. Kept in this tab only, the latest 600 calls, and
     shown on the Developer's Speed screen (Database page). Nothing here is sent anywhere. */
  window.JTM.speed = { list: [], clear: function () { this.list.length = 0; } };
  function noteCost(name, t0, res, low) {
    try {
      const c = String(res.headers.get('x-jtm-cost') || '').split(';').map(Number), ray = String(res.headers.get('cf-ray') || ''), ran = String(res.headers.get('cf-placement') || '');
      const L = window.JTM.speed.list;
      L.push({ fn: name, at: Date.now(), ms: Math.round(performance.now() - t0), server: c.length === 5 ? c[0] : null, trips: c.length === 5 ? c[1] : null, n: c.length === 5 ? c[2] : null,
        read: c.length === 5 ? c[3] : null, written: c.length === 5 ? c[4] : null, edge: ray.indexOf('-') > -1 ? ray.slice(ray.lastIndexOf('-') + 1) : '', ran: ran, bg: !!low });
      if (L.length > 600) L.splice(0, L.length - 600);
    } catch (e) {}
  }

  /* One trip to the server. -> { ok, v } or throws { message, status, code } */
  async function trip(name, args, low) {
    let res; const t0 = performance.now();
    try {
      res = await fetch(OPEN_CALLS[name] ? '/api/open/' + name : '/api/call', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-jtm': '1' },
        body: JSON.stringify(OPEN_CALLS[name] ? { args: args, idle: window.idleMs ? window.idleMs() : 0 } : { fn: name, args: args, idle: window.idleMs ? window.idleMs() : 0 }) });
    } catch (e) { throw { message: 'The portal could not reach the server. Check your internet connection and try again.', status: 0, code: 'network' }; }
    let b = null; try { b = await res.json(); } catch (e) {}
    noteCost(name, t0, res, low);
    if (!b) throw { message: res.status === 429 ? 'Too many requests at once. Wait a moment and try again.' : 'The server gave an answer the portal could not read (' + res.status + '). Try again.', status: res.status, code: res.status >= 500 || res.status === 429 ? 'network' : '' };
    if (!b.ok) throw { message: b.error || 'Something went wrong.', status: res.status, code: b.code || '', why: b.why || '' };
    return b.v;
  }
  function call(name, args, ok, bad) {
    const low = !!window.__BG, quiet = !!window.__QUIET, btn = low || quiet ? null : (Date.now() - lastT < 400 ? lastBtn : null);   // a call made right after a click belongs to that button
    if (window.JTM_STALE && !OPEN_CALLS[name]) return;                 // signed out: this page asks the server nothing more
    const gen = window.JTM_GEN | 0;                                    // which sign-in the call belongs to: an answer for an earlier one is dropped
    const isRead = /^(get|list|who|boot|db(Tables|Rows|History|Query|Export)$)/.test(name);
    const clearBtn = function (b) { b._w = 0; b.classList.remove('working'); b.removeAttribute('aria-busy'); clearTimeout(b._wt); };
    if (btn) {
      btn._w = (btn._w || 0) + 1; n++; document.body.classList.add('loading');
      if (!btn.classList.contains('navb')) { btn.classList.add('working'); btn.setAttribute('aria-busy', 'true'); }   // the menu never shows a wheel: the thin bar along the top is enough there
      clearTimeout(btn._wt); btn._wt = setTimeout(function () { clearBtn(btn); }, 30000);   // a call that never answers must not leave the button dead
    }
    if (!isRead && !quiet) { saving++; document.body.classList.add('saving'); }
    let ended = false;
    const end = function () {
      if (ended) return; ended = true;
      if (!isRead && !quiet && --saving <= 0) { saving = 0; document.body.classList.remove('saving'); }
      if (!btn) return;
      if (--btn._w <= 0) clearBtn(btn);
      if (--n <= 0) { n = 0; document.body.classList.remove('loading'); }
    };
    let tries = 0;
    const fire = function () {
      if (window.JTM_STALE && !OPEN_CALLS[name]) { qDone(low); end(); return; }
      tries++;
      trip(name, args, low).then(function (v) {
        qDone(low); end(); if (gen !== (window.JTM_GEN | 0)) return;
        if (ok) { try { ok(v); } catch (e) { console.error(e); window.toast('The page hit a problem showing that. Reload the page and try again.', true); } }
      }, function (e) {
        if (isRead && tries < 2 && e.code === 'network') { setTimeout(fire, 700); return; }   // one quiet retry for a read that hit a hiccup
        if (e.code === 'wait' && tries < 8) { setTimeout(fire, 500); return; }                // a brand-new site is still making its tables: nothing was done, so ask again
        qDone(low); end();
        if (window.SIGNING_OUT || gen !== (window.JTM_GEN | 0)) return;
        if (!OPEN_CALLS[name] && (e.code === 'signin' || e.code === 'setup')) { if (window.authLost) window.authLost(e.why === 'idle' ? 'idle' : e.code === 'setup' ? 'setup' : ''); return; }
        if (!OPEN_CALLS[name] && e.code === 'mustchange') { if (window.LG) LG.openChange(true); return; }
        if (bad) bad(e); else if (!quiet) window.toast(e.message || 'Something went wrong', true);
      });
    };
    if (OPEN_CALLS[name]) { Q.active++; fire(); return; }              // sign in / out never wait behind other calls
    qRun(fire, low);
  }
  window.api = function (name) {
    const args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (res, rej) { call(name, args, res, function (e) { const err = new Error(e.message); err.status = e.status; err.code = e.code; rej(err); }); });
  };
  /* FILES travel in parts, as base64 text that the browser makes and reads (the server only stores and returns it).
     JTM.files.send(door, file, startFn, finishFn, onProgress) -> promise; JTM.files.fetch(door, id, parts, mime, onProgress) -> promise of a Blob. */
  window.JTM.files = (function () {
    const fail = function (res, b) { const e = new Error((b && b.error) || (res.status === 413 ? 'That part of the file is too large.' : 'The file could not be moved (' + res.status + '). Try again.')); e.status = res.status; e.code = (b && b.code) || ''; return e; };
    const lost = function (e) { if (e.code === 'signin' && window.authLost) window.authLost(''); return e; };
    const b64 = function (blob) { return new Promise(function (ok, bad) { const r = new FileReader(); r.onload = function () { const t = String(r.result); ok(t.slice(t.indexOf(',') + 1)); }; r.onerror = function () { bad(new Error('The file could not be read from this device.')); }; r.readAsDataURL(blob); }); };
    async function put(door, query, text) {
      let res; try { res = await fetch('/api/file/' + door + '?' + query, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'text/plain', 'x-jtm': '1' }, body: text }); }
      catch (e) { throw new Error('The portal could not reach the server. Check your internet connection and try again.'); }
      let b = null; try { b = await res.json(); } catch (e) {}
      if (!b || !b.ok) throw lost(fail(res, b));
      return b.v;
    }
    async function part(door, id, n) {
      let res; try { res = await fetch('/api/file/' + door + '/' + id + '?n=' + n, { credentials: 'same-origin', cache: 'no-store' }); }
      catch (e) { throw new Error('The portal could not reach the server. Check your internet connection and try again.'); }
      if (!res.ok) { let b = null; try { b = await res.json(); } catch (e) {} throw lost(fail(res, b)); }
      const bin = atob(await res.text()), out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return {
      /* start(file) -> promise of { id, parts, part }; finish(id) -> promise. Each part is tried twice before giving up. */
      send: async function (door, file, start, finish, onProgress) {
        const s = await start(file);
        for (let n = 0; n < s.parts; n++) {
          const text = await b64(file.slice(n * s.part, Math.min(file.size, (n + 1) * s.part)));
          try { await put(door, 'item=' + s.id + '&n=' + n, text); } catch (e) { if (e.status && e.status < 500) throw e; await new Promise(function (r) { setTimeout(r, 900); }); await put(door, 'item=' + s.id + '&n=' + n, text); }
          if (onProgress) onProgress((n + 1) / s.parts);
        }
        return finish(s.id);
      },
      fetch: async function (door, id, parts, mime, onProgress) {
        const out = [];
        for (let n = 0; n < parts; n++) {
          let b; try { b = await part(door, id, n); } catch (e) { if (e.status && e.status < 500) throw e; await new Promise(function (r) { setTimeout(r, 900); }); b = await part(door, id, n); }
          out.push(b); if (onProgress) onProgress((n + 1) / parts);
        }
        return new Blob(out, { type: mime || 'application/octet-stream' });
      },
      save: function (blob, name) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }
    };
  })();
  window.GS = function () {
    let ok = null, bad = null;
    const chain = new Proxy({}, { get: function (_, k) {
      if (k === 'withSuccessHandler') return function (f) { ok = f; return chain; };
      if (k === 'withFailureHandler') return function (f) { bad = f; return chain; };
      return function () { call(String(k), Array.prototype.slice.call(arguments), ok, bad); };
    } });
    return chain;
  };

  /* PASSWORDS NEVER LEAVE THE BROWSER AS TYPED. The page turns a password into a long number here (600,000 rounds of
     PBKDF2 with that person's own salt) and only that number travels. The server seals it again before keeping it. */
  const hexOf = function (buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); };
  const bytesOf = function (hex) { const a = new Uint8Array(hex.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(hex.substr(i * 2, 2), 16); return a; };
  window.JTM.pw = {
    rounds: 600000,
    salt: function () { const a = new Uint8Array(16); crypto.getRandomValues(a); return hexOf(a); },
    hash: async function (password, saltHex) {
      if (!window.crypto || !crypto.subtle) throw new Error('This browser cannot sign in safely here. Open the portal with its https:// address in an up-to-date browser.');
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
      return hexOf(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesOf(saltHex), iterations: window.JTM.pw.rounds }, key, 256));
    },
    /* '' when the password may be used, otherwise what is wrong with it */
    check: function (password, username, name) {
      const p = String(password || ''), low = p.toLowerCase();
      if (p.length < 8) return 'Use at least 8 characters.';
      if (p.length > 200) return 'That password is too long.';
      if (/^\d+$/.test(p)) return 'A password cannot be only numbers.';
      if (username && low === String(username).toLowerCase()) return 'A password cannot be the same as the username.';
      if (name && low === String(name).toLowerCase().replace(/\s+/g, '')) return 'A password cannot be the person\'s own name.';
      if (/^(password|passw0rd|qwerty|letmein|welcome|bismillah|12345678|abcdefgh)\d*$/i.test(p)) return 'That password is one of the first anyone would guess. Choose another.';
      return '';
    },
    /* a new password made ready to send: its own fresh salt and the number */
    seal: async function (password) { const s = window.JTM.pw.salt(); return { clientSalt: s, clientHash: await window.JTM.pw.hash(password, s) }; },
    /* a readable temporary password for someone else: three short words' worth of letters and digits, no look-alikes */
    make: function () { const A = 'abcdefghjkmnpqrstuvwxyz', D = '23456789', r = new Uint32Array(12); crypto.getRandomValues(r); let o = ''; for (let i = 0; i < 12; i++) { o += i % 4 === 3 ? D[r[i] % D.length] : A[r[i] % A.length]; if (i % 4 === 3 && i < 11) o += '-'; } return o; }
  };

})();
