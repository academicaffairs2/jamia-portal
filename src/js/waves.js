/* Ribbons of fine lines that flow in slow waves, with a soft light travelling along them. Used behind the sign-in card
   (gold) and behind the portal's pages (Index.html). Every line is one unbroken stroke and the light is a gradient along
   it, so nothing moves in steps. It stops when the tab is hidden and stays still for people who ask for less motion.
     JTM_WAVES(canvas, { size(): [w, h], color(): [r, g, b], base, peak, ribbons: [...], fps, seed })  ->  { start(), stop() }
   With a seed, the bends come from the seed and the time from the clock, so two canvases given the same seed draw the
   same ribbons in step: the opening / signing-out screen and the sign-in screen are then one continuous scene.

   WHERE IT IS DRAWN. Not on the page's own thread. The page is busiest exactly when this is on screen (signing in, opening
   the portal, drawing a page), and a picture drawn there freezes while the page works and then leaps to catch up. So the
   canvas is handed to a small worker (JTM_FX below) that does nothing but draw: the motion keeps its pace whatever the
   page is doing. A browser without that (or one that refuses the worker) draws on the page as before.
   HOW TIME MOVES. Each frame moves time on by the time since the last frame, never by more than a frame or two, so a
   pause shows as a pause and not as a jump. A seeded scene is then eased back toward the clock a little each frame. */

/* ONE FRAME, and how time moves. Runs on the page or inside the worker, so it uses nothing but its arguments. */
function JTM_WAVES_CORE() {
  var EPOCH = 1767225600000;                                             // 1 Jan 2026: a clock that never wraps, so there is no daily jump
  function clock(speed) { return (Date.now() - EPOCH) / 1000 * speed; }
  function bump(d) { d = Math.abs(d); if (d >= 1) return 0; var c = Math.cos(d * Math.PI / 2); return c * c; }
  /* s: { fps, speed, seeded, t, last }. True when a frame is due at "now" (milliseconds from the frame callback). */
  function advance(s, now) {
    var gap = 1000 / (s.fps || 30);
    if (s.last && now - s.last < gap - 4) return false;
    var dt = s.last ? Math.min(0.055, Math.max(0, (now - s.last) / 1000)) : 0; s.last = now;
    if (!s.seeded) { s.t += dt * s.speed; return true; }
    var off = clock(s.speed) - s.t;
    if (!dt || Math.abs(off) > 4 * s.speed) s.t += off;                  // the first frame, or the computer slept: take the clock's time
    else s.t += dt * s.speed + (off - dt * s.speed) * 0.02;              // otherwise glide to it
    return true;
  }
  /* g: a 2D context. s: { W, H, D, rgb, lift, base, peak, R }. */
  function paint(g, s) {
    var W = s.W, H = s.H, t = s.t, R = s.R, lift = s.lift || 1, base = s.base * lift, peak = Math.min(1, s.peak * lift), step = Math.max(10, W / 120), i, j, x;
    g.setTransform(s.D, 0, 0, s.D, 0, 0); g.clearRect(0, 0, W, H); g.lineCap = 'round'; g.lineJoin = 'round';
    for (i = 0; i < R.length; i++) {
      var r = R[i], small = W < 700, n = small ? Math.ceil(r.n * 0.7) : r.n, ya = small && r.m ? r.m[0] : r.y0, yb = small && r.m ? r.m[1] : r.y1, span = 1 + 2 * r.hw, c1 = ((t * r.hs + r.ho) % span) - r.hw, c2 = ((t * r.hs * 0.63 + r.ho + 0.55) % span) - r.hw;
      var grad = g.createLinearGradient(0, 0, W, 0);                      // the light: two soft swells that drift along the ribbon
      for (j = 0; j <= 16; j++) { var p = j / 16, a = base + (peak - base) * Math.min(1, bump((p - c1) / r.hw) + 0.6 * bump((p - c2) / (r.hw * 0.8))); grad.addColorStop(p, 'rgba(' + s.rgb + ',' + a.toFixed(3) + ')'); }
      g.strokeStyle = grad;
      for (j = 0; j < n; j++) {
        var u = n > 1 ? j / (n - 1) - 0.5 : 0;
        g.beginPath();
        for (x = -step; x <= W + step; x += step) {
          var q = x / W, y = (ya + (yb - ya) * q) * H + r.amp * H * Math.sin(6.2832 * r.k * q + r.ph + t * r.sp) + u * r.wd * H * Math.sin(6.2832 * r.k2 * q + r.ph2 + t * r.sp2 + u * 1.1);
          if (x === -step) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.globalAlpha = 1 - 2.2 * u * u; g.lineWidth = 1.1; g.stroke();   // the ribbon's edges are fainter than its middle
        if (j === (n >> 1)) { g.globalAlpha = 0.16; g.lineWidth = 16; g.stroke(); g.globalAlpha = 0.22; g.lineWidth = 6; g.stroke(); }   // a soft glow along its heart
      }
    }
    g.globalAlpha = 1;
  }
  return { clock: clock, advance: advance, paint: paint };
}

/* THE WORKER. It holds every scene of this page, each with its own canvas, and draws the ones that are running. */
function JTM_WAVES_WORKER() {
  var core = self.JTM_CORE, S = {}, raf = 0;
  var tick = self.requestAnimationFrame ? function (f) { return self.requestAnimationFrame(f); } : function (f) { return setTimeout(function () { f(Date.now()); }, 16); };
  function fit(s) { var w = Math.round(s.W * s.D), h = Math.round(s.H * s.D); if (s.c.width !== w) s.c.width = w; if (s.c.height !== h) s.c.height = h; }
  function draw(s) { fit(s); core.paint(s.g, s); s.frames++; }
  function loop(now) {
    raf = 0; var any = false, id, s;
    for (id in S) {
      s = S[id]; if (!s.on || s.still || !s.W || !s.H) continue; any = true;
      var was = s.last;
      if (core.advance(s, now)) { if (was && now - was > s.gap) s.gap = now - was; try { draw(s); } catch (e) { s.on = false; } }
    }
    if (any) raf = tick(loop);
  }
  self.onmessage = function (e) {
    var m = e.data || {}, s = S[m.id];
    if (m.type === 'ping') { var ok = false; try { ok = !!(new OffscreenCanvas(2, 2)).getContext('2d'); } catch (x) {} self.postMessage({ type: 'pong', ok: ok }); return; }
    if (m.type === 'init') { S[m.id] = { c: m.canvas, g: m.canvas.getContext('2d'), R: m.R, base: m.base, peak: m.peak, fps: m.fps, speed: m.speed, seeded: m.seeded, t: m.t, last: 0, on: false, still: false, W: 0, H: 0, D: 1, rgb: '0,0,0', lift: 1, frames: 0, gap: 0 }; return; }
    if (m.type === 'stats') { var out = {}, k; for (k in S) { out[k] = { frames: S[k].frames, gap: Math.round(S[k].gap), on: S[k].on, w: S[k].c.width, h: S[k].c.height }; S[k].gap = 0; } self.postMessage({ type: 'stats', n: m.n, scenes: out }); return; }
    if (!s) return;
    if (m.type === 'size') { s.W = m.W; s.H = m.H; s.D = m.D; s.rgb = m.rgb; s.lift = m.lift; if (s.on && s.still) { if (s.seeded) s.t = core.clock(s.speed); try { draw(s); } catch (x) {} } }
    if (m.type === 'run') {
      s.on = m.on; s.still = m.still; s.last = 0;
      if (s.on && s.still && s.W && s.H) { if (s.seeded) s.t = core.clock(s.speed); try { draw(s); } catch (x) {} }   // one quiet picture, no motion
    }
    if (m.type === 'drop') { delete S[m.id]; return; }
    if (!raf) raf = tick(loop);
  };
}

/* The page's side of the worker: made once, the first time a scene asks. cb(worker) or cb(null) when it cannot be had. */
window.JTM_FX = (function () {
  var w = null, state = 0, wait = [], seq = 0, scenes = {}, asks = {};       // state: 0 not asked, 1 asking, 2 yes, 3 no
  function settle(ok) {
    if (state > 1) return; state = ok ? 2 : 3;
    if (!ok && w) { try { w.terminate(); } catch (e) {} w = null; }
    try { console.info('[JTM] background animation drawn ' + (ok ? 'by its own worker' : 'on the page')); } catch (e) {}
    var q = wait; wait = []; q.forEach(function (f) { try { f(ok ? w : null); } catch (e) {} });
  }
  function ask(cb) {
    if (state === 2) return cb(w); if (state === 3) return cb(null);
    wait.push(cb); if (state === 1) return; state = 1;
    try {
      if (!window.Worker || !window.OffscreenCanvas || !window.Blob || !window.URL || !HTMLCanvasElement.prototype.transferControlToOffscreen) return settle(false);
      var src = 'self.JTM_CORE = (' + JTM_WAVES_CORE.toString() + ')();\n(' + JTM_WAVES_WORKER.toString() + ')();';
      w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === 'pong') settle(m.ok === true);
        if (m.type === 'stats' && asks[m.n]) { var f = asks[m.n]; delete asks[m.n]; f(m.scenes); }
      };
      w.onerror = function (e) {                                          // it would not start, or it broke: every scene goes back to the page
        try { e.preventDefault(); } catch (x) {}
        if (state === 2) { state = 3; try { w.terminate(); } catch (x) {} w = null; Object.keys(scenes).forEach(function (id) { try { scenes[id](); } catch (x) {} }); scenes = {}; }
        else settle(false);
      };
      w.postMessage({ type: 'ping' });
      setTimeout(function () { settle(false); }, 3000);
    } catch (e) { settle(false); }
  }
  return { ask: ask, id: function () { return 'w' + (++seq); }, keep: function (id, back) { scenes[id] = back; }, mode: function () { return state === 2 ? 'worker' : state === 3 ? 'page' : 'starting'; },
    stats: function (cb) { if (!w || state !== 2) return cb(null); var n = ++seq; asks[n] = cb; w.postMessage({ type: 'stats', n: n }); } };
})();

window.JTM_WAVES = function (canvas, o) {
  var sd = (o.seed || 0) >>> 0, rnd = !sd ? Math.random : function () { sd = (sd + 0x6D2B79F5) >>> 0; var z = sd; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
  var core = JTM_WAVES_CORE(), speed = o.speed || 1;
  var still = false; try { still = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var R = o.ribbons.map(function (r) {                                  // each visit bends the ribbons a little differently
    var j = function (v, by) { return v * (1 + (rnd() - 0.5) * by); };
    return { y0: r.y0, y1: r.y1, m: r.m, amp: j(r.amp, 0.3), k: j(r.k, 0.3), sp: j(r.sp, 0.3), wd: j(r.wd, 0.2), k2: j(r.k2, 0.3), sp2: j(r.sp2, 0.3), n: r.n, hs: j(r.hs, 0.3), hw: r.hw, ph: rnd() * 6.28, ph2: rnd() * 6.28, ho: rnd() };
  });
  var S = { R: R, base: o.base, peak: o.peak, fps: o.fps || 30, speed: speed, seeded: !!o.seed, t: o.seed ? core.clock(speed) : Math.random() * 200, last: 0, W: 0, H: 0, D: 1, rgb: '0,0,0', lift: 1 };
  var on = false, raf = 0, sig = '', poll = 0, rz = 0, wk = null, id = '', mode = 0, g = null;      // mode: 0 not decided, 1 asking, 2 worker, 3 page

  /* The size and colour, read on the page (only the page knows them). True when there is something to draw on. */
  function fit() {
    var z = o.size(), w = z[0], h = z[1]; if (!w || !h) return false;
    var col = o.color(), D = Math.min(o.dpr || 2, window.devicePixelRatio || 1);
    if (w * h * D * D > 3200000) D = Math.max(1, Math.sqrt(3200000 / (w * h)));     // a very large screen is drawn a little softer, not slower
    D = Math.round(D * 100) / 100;
    var now = w + 'x' + h + '@' + D + '|' + col.join(',');
    if (now === sig) return true; sig = now;
    S.W = w; S.H = h; S.D = D; S.rgb = col[0] + ',' + col[1] + ',' + col[2]; S.lift = col[3] || 1;
    if (mode === 2) wk.postMessage({ type: 'size', id: id, W: w, H: h, D: D, rgb: S.rgb, lift: S.lift });
    else if (mode === 3) { canvas.width = Math.round(w * D); canvas.height = Math.round(h * D); }
    return true;
  }
  function frame(now) {                                                 // the page's own drawing, when there is no worker
    raf = 0; if (!on || mode !== 3) return;
    try { if (fit() && core.advance(S, now)) core.paint(g, S); } catch (e) { on = false; return; }
    raf = requestAnimationFrame(frame);
  }
  function once() { try { if (S.seeded) S.t = core.clock(speed); if (fit()) core.paint(g, S); } catch (e) {} }
  function toPage(swap) {                                               // swap: the worker had this canvas and broke; a canvas given away cannot be taken back, so a fresh copy takes its place
    if (swap) { try { var c2 = canvas.cloneNode(false); canvas.parentNode.replaceChild(c2, canvas); canvas = c2; } catch (e) {} }
    mode = 3; wk = null; sig = '';
    try { g = canvas.getContext('2d'); } catch (e) { g = null; }
    if (!g) { on = false; return; }
    if (on) go();
  }
  function go() {
    if (mode === 2) { fit(); wk.postMessage({ type: 'run', id: id, on: !document.hidden, still: still }); if (!poll) poll = setInterval(function () { try { fit(); } catch (e) {} }, 400); return; }
    if (mode === 3) { if (still) { once(); return; } if (raf || document.hidden) return; S.last = 0; raf = requestAnimationFrame(frame); }
  }
  function start() {
    on = true;
    if (mode > 1) return go();
    if (mode === 1) return; mode = 1;
    window.JTM_FX.ask(function (w) {
      if (!w) return toPage(false);
      try {
        var off = canvas.transferControlToOffscreen(); id = window.JTM_FX.id();
        w.postMessage({ type: 'init', id: id, canvas: off, R: R, base: S.base, peak: S.peak, fps: S.fps, speed: speed, seeded: S.seeded, t: S.t }, [off]);
        wk = w; mode = 2; window.JTM_FX.keep(id, function () { toPage(true); });
      } catch (e) { return toPage(false); }                              // this canvas was already drawn on, or already given away
      if (on) go();
    });
  }
  function stop() {
    on = false; if (raf) cancelAnimationFrame(raf); raf = 0; if (poll) { clearInterval(poll); poll = 0; }
    if (mode === 2) { try { wk.postMessage({ type: 'run', id: id, on: false, still: still }); } catch (e) {} }
  }
  window.addEventListener('resize', function () { if (!on) return; clearTimeout(rz); rz = setTimeout(function () { try { if (mode === 2) fit(); else if (mode === 3 && still) once(); } catch (e) {} }, 150); });
  document.addEventListener('visibilitychange', function () {
    if (mode === 2) { if (on) { try { wk.postMessage({ type: 'run', id: id, on: !document.hidden, still: still }); } catch (e) {} } return; }
    if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; } else if (on) start();
  });
  return { start: start, stop: stop };
};

/* The gold scene: three ribbons, the same recipe wherever it is drawn (behind the sign-in card, and behind the opening /
   signing-out screen in Index.html). One seed for this browser tab keeps the two in step, even across the reload at sign-out. */
window.JTM_GOLD = function (c, size) {
  var seed = 0;
  try { seed = +sessionStorage.getItem('JTM_FX') || 0; if (!seed) { seed = 1 + Math.floor(Math.random() * 4e9); sessionStorage.setItem('JTM_FX', String(seed)); } } catch (e) {}
  if (!seed) seed = window.__JTM_FX = window.__JTM_FX || 1 + Math.floor(Math.random() * 4e9);      // storage blocked: one seed for this page
  return window.JTM_WAVES(c, { size: size, seed: seed, color: function () { return [236, 204, 128]; }, base: 0.13, peak: 0.9, fps: 30,
    ribbons: [ { y0: 0.80, y1: 0.20, m: [0.92, 0.70], amp: 0.07, k: 0.9, sp: 0.24, wd: 0.20, k2: 0.8, sp2: 0.16, n: 18, hs: 0.10, hw: 0.24 },      // m: where it runs on a phone, clear of the card
               { y0: 0.14, y1: 0.36, m: [0.05, 0.15], amp: 0.05, k: 1.2, sp: 0.20, wd: 0.13, k2: 1.1, sp2: 0.14, n: 13, hs: 0.085, hw: 0.2 },
               { y0: 0.58, y1: 0.80, m: [0.80, 0.90], amp: 0.05, k: 1.0, sp: 0.18, wd: 0.12, k2: 0.9, sp2: 0.15, n: 12, hs: 0.09, hw: 0.22 } ] });
};

/* The sign-in scene. Runs only while the card is up. */
(function () {
  var fx = null;
  window.LGFX = function (show) {
    try {
      var c = document.getElementById('lg_lat'); if (!c || !c.getContext) return;
      if (!fx) fx = window.JTM_GOLD(c, function () { var b = c.parentNode; return [b.clientWidth, b.clientHeight]; });
      if (show) fx.start(); else fx.stop();
    } catch (e) {}                                                      // the scene is decoration: it may never get in the way of signing in
  };
})();
