#!/usr/bin/env python3
"""Builds src/views/reports.html from the old portal's ReportsView.html.
The block drawing, the sheet layout, the PDF maker, exam scores and tier adjustments are kept as they were.
What changes: figures are live (no sheet reads, no Update Now), the PDF tools come from the portal itself,
a report can be saved to the portal's own archive, and page 9 is drawn here (Generate Reports, Archive)."""
import io, re, sys
src = io.open('/mnt/user-data/outputs/ReportsView.html', encoding='utf-8').read()
s = src
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
def cut(start, end, keep_end=True):
    """Removes from the first 'start' up to 'end' (end stays when keep_end)."""
    global s
    i = s.index(start); j = s.index(end, i)
    s = s[:i] + (s[j:] if keep_end else s[j + len(end):])

# 1. the PDF tools are the portal's own files
rep("lib('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js'", "lib('/vendor/html2canvas.min.js'")
rep("lib('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'", "lib('/vendor/jspdf.umd.min.js'")
rep("The PDF tools could not be loaded. Check the connection and try again.", "The PDF tools could not be loaded. Check your internet connection and try again.")

# 2. state
rep("var S = { reading: -1, ci: 0, hifz: false, asked: false, opt: null, preset: 'year', from: '', to: '', doc: null, q: '', exam: null, tiers: null, mine: null, busy: false };",
    "var S = { ci: 0, hifz: false, asked: false, full: null, opt: null, preset: 'year', from: '', to: '', doc: null, last: null, q: '', exam: null, tiers: null, mine: null, busy: false, tab: 'gen', arch: null, af: { campus: '', kind: '', search: '' } };")
rep("/* The reports page. Everything it shows comes from Reports.gs as a list of blocks; this file only draws them. */",
    "/* The reports page. Everything it shows comes from the server as a list of blocks; this file only draws them. */")

# 3. generating: remember what was asked, so the same report can be saved to the archive
rep("""    call('rpReport', [kind, a], function (doc) {
      S.doc = doc; show(doc.title, '<button id="rv_pdf" class="btn btn-dark btn-sm" onclick="RPT.pdf()">Download PDF</button>');
      if (el('rv_scroll').clientWidth < 700) flow(doc);                       // a phone: one readable column; the PDF is still made of full sheets
      else { el('rv_scroll').innerHTML = '<div id="rv_pages"></div>'; pages(doc, el('rv_pages')); fit(); }
      el('rv_scroll').scrollTop = 0;
    }, oops);
  }""", """    call('rpReport', [kind, a], function (doc) { S.last = { kind: kind, q: a }; paper(doc, S.opt && S.opt.canSave); }, oops);
  }
  /* Puts a report on the screen. keep: offer Save To Archive (a report opened from the archive is already there). */
  function paper(doc, keep) {
    S.doc = doc;
    show(doc.title, (keep ? '<button id="rv_keep" class="btn btn-outline-dark btn-sm" onclick="RPT.keep()" title="Keeps this report as it stands today. Later changes do not alter it.">Save To Archive</button>' : '') + '<button id="rv_pdf" class="btn btn-dark btn-sm" onclick="RPT.pdf()">Download PDF</button>');
    if (el('rv_scroll').clientWidth < 700) flow(doc);                         // a phone: one readable column; the PDF is still made of full sheets
    else { el('rv_scroll').innerHTML = '<div id="rv_pages"></div>'; pages(doc, el('rv_pages')); fit(); }
    if (doc.saved) { var n = document.createElement('div'); n.className = 'rv-kept'; n.textContent = 'Saved to the archive by ' + doc.saved.by + ' on ' + when(doc.saved.at) + '. It shows the figures as they stood then.'; el('rv_scroll').insertBefore(n, el('rv_scroll').firstChild); }
    el('rv_scroll').scrollTop = 0;
  }
  function keep() {
    var b = el('rv_keep'); if (!S.last || !b || b.disabled) return; b.disabled = true; b.textContent = 'Saving';
    call('rpArchiveSave', [S.last.kind, S.last.q], function () { b.textContent = 'Saved To Archive'; S.arch = null; say('Saved to the archive'); }, function (x) { b.disabled = false; b.textContent = 'Save To Archive'; say(x.message, true); });
  }""")

# 4. the Generate Reports page: figures are live, nothing is read from sheets
rep("""  function host() { return el('rp_gen'); }
  function open() {
    if (!host()) return; if (S.opt) return draw();
    host().innerHTML = '<div class="skel"><i></i><i></i><i></i></div>';
    call('rpOptions', [], function (o) {
      S.opt = o; S.ci = 0; draw();
      if (o.canRefresh) { var ci = -1; o.campuses.forEach(function (c, i) { if (ci < 0 && !c.read) ci = i; }); if (ci > -1) firstRead(ci); }   // a campus never read: read it now, without being asked
    }, function (x) { host().innerHTML = '<div class="rv-card"><b>' + e(x.message) + '</b></div>'; });
  }""", """  function host() { return el('rp_gen'); }
  function open() {
    if (!host()) return; if (S.opt) return draw();
    host().innerHTML = '<div class="skel"><i></i><i></i><i></i></div>';
    call('rpOptions', [], function (o) { S.opt = o; S.ci = 0; pastTab(); draw(); }, function (x) { S.none = x.message; host().innerHTML = '<div class="rv-card"><b>' + e(x.message) + '</b></div>'; });
  }""")
rep("""'" onclick="RPT.campus(' + i + ')">' + e(x.campus) + (x.read ? '' : ' (not read)') + '</button>'""", """'" onclick="RPT.campus(' + i + ')">' + e(x.campus) + '</button>'""")
rep("""<span class="small mute">' + (c.read ? 'Figures as of ' + e(c.read) : '') + '</span></div>';""", """<span class="small mute">Live figures</span></div>';""")
cut("    if (!c.read) h += '<div class=\"rv-warn\"><b>The sheets of this campus have not been read yet.</b>", "    h += '<div class=\"rv-pick\">';")
cut("    if (o.canRefresh) h += '<button class=\"btn btn-outline-dark btn-sm\" onclick=\"RPT.refresh(' + ci + ', this)\"", "    if (o.excusedDev) h +=")
rep("""The list is kept in Settings.">Excused Days</button>';""", """The list is kept in Settings.">Excused Days</button>';""")
rep("""from ' + e(o.source) + ' for the Islamic Curriculum. The sheets are read ' + e(o.cadence || 'once a week') + (o.canRefresh ? ', and whenever Update Now is pressed.' : '.') + '</div>';""",
    """from ' + e(o.source) + ' for the Islamic Curriculum. Every figure is worked out at the moment a report is opened, from what has been entered in the portal.</div>';""")
cut("  function firstRead(ci) {", "  /* ---------------------------------------------------------------- exam scores")
rep("  /* ---------------------------------------------------------------- exam scores", "\n  /* ---------------------------------------------------------------- exam scores")

# 5. tiers and adjustments
rep("Each line shows what the sheets work out and, when it was adjusted", "Each line shows what the portal works out and, when it was adjusted")
rep("""'. The tier each student stands at for the year so far' + (d.read ? ', from the sheets as read ' + e(d.read) : '') + '. '""".replace("'. The", "The", 1), "PLACEHOLDER", 0) if False else None
rep("""The tier each student stands at for the year so far' + (d.read ? ', from the sheets as read ' + e(d.read) : '') + '. '""", """The tier each student stands at for the year so far, worked out now from what has been entered. '""")
rep("""      (d.canRefresh ? '<button id="rv_tnow" class="btn btn-dark btn-sm" onclick="RPT.tiersNow(this)" title="Reads this campus\\'s sheets again and brings every tier up to date">Update Tiers Now</button>' : '') + '</div>' +""", """      '</div>' +""")
rep("Leave a box empty to keep what the sheets work out.", "Leave a box empty to keep what the portal works out.")
rep("  function tiersNow(btn) { var ci = S.tiers.ci; refresh(ci, btn, function () { tiers(ci); }); }\n", "")

# 6. a student's own overview: the server sends the figures, and the same blocks draw them
i = s.index("  function badge(me) {"); j = s.index("  function mine() {")
s = s[:i] + """  function mineDoc(d) {
    var b = [{ t: 'hero', kind: 'My Overview', title: d.name, sub: d.campus + ' Campus, ' + d.year, range: 'This year so far', dates: 'Worked out now', year: d.academicYear,
      tier: { n: d.tier.n, kind: d.tier.kind, label: d.tier.label, sub: d.hifz ? d.tier.why : 'for the ' + d.academicYear + ' year so far', adjusted: d.tier.adjusted, why: d.tier.why } }];
    if (!d.hifz) b.push({ t: 'scale', tcs: d.tcs, tier: d.tier.n, kind: d.tier.kind, next: d.tier.next, why: d.tier.why, adjusted: d.tier.adjusted, note: '' });
    b.push({ t: 'gauges', title: 'The four programs', sub: 'points earned this year, of the points each one carries', items: d.gauges });
    if (d.rules && d.rules.length) b.push({ t: 'rules', title: 'Tier rules checked', items: d.rules });
    b.push({ t: 'foot', text: 'Worked out from what has been entered in the portal up to this moment.', name: d.name });
    return { title: 'My Overview', blocks: b, data: { tier: d.tier, tcs: d.tcs, adjusted: d.tier.adjusted, hifz: d.hifz } };
  }
  function badge(me) {
    var box = el('whoami'); if (!box || !me || me.rowScope !== 'own' || me.alumni || (me.isOwner && !me.previewing)) return;
    var paint = function (doc) {
      S.mine = doc; var old = box.querySelector('.tierbtn'); if (old) old.remove(); if (!doc || !doc.data || !doc.data.tier) return;
      var t = doc.data.tier, b = document.createElement('button'); b.type = 'button'; b.className = 'tierbtn'; b.title = 'My Overview'; b.onclick = mine;
      b.innerHTML = '<span class="d rv-t' + tcls(t.n) + '" style="display:block" data-n="' + (t.kind === 'hifz' ? 'H' : t.kind === 'pending' ? '?' : t.n || '0') + '"><canvas></canvas></span><span>' + e(t.label) + (doc.data.adjusted ? ' (adjusted)' : '') + '<small>' + (t.kind === 'hifz' ? 'My Overview' : num(doc.data.tcs) + ' of 1,200. Open My Overview') + '</small></span>';
      box.appendChild(b); box.classList.add('tiered'); center(b);
    };
    /* Asked from the server every time the portal opens, so an adjustment or a mark entered a minute ago is what the student sees.
       Nothing about the tier is kept in the browser. */
    api('rpMine').then(function (d) { paint(d ? mineDoc(d) : null); if (d && !el('rv_over').hidden && el('rv_title').textContent === 'My Overview') flow(S.mine); }, function () {});
  }
  /* The card shows the tier at once; the whole overview (attendance class by class, each subject, work marked Missing) is asked for when it is opened. */
  function mine() {
    if (!S.mine) return; show('My Overview', ''); flow(S.full || S.mine);
    api('rpMineDoc').then(function (doc) { if (!doc) return; S.full = doc; if (!el('rv_over').hidden && el('rv_title').textContent === 'My Overview') { var top = el('rv_scroll').scrollTop; flow(doc); el('rv_scroll').scrollTop = top; } }, function () {});
  }
""" + s[s.index("  window.addEventListener('resize', fit);"):]

# 7. the archive, page 9 itself, and what the page exposes
rep("""  window.RPT = { open: open, gen: gen, pdf: pdf, close: close, setRange: setRange, setDate: function (k, v) { S[k] = v; }, refresh: refresh, pick: pick,""",
    """  /* ---------------------------------------------------------------- the archive
     Reports saved with Save To Archive, kept as they stood that day. Principals and above see their campuses; a teacher sees his own. */
  var KIND = { campus: 'Campus', year: 'Year', 'class': 'Class', student: 'Student' };
  function when(s) { var m = /^(\\d{4}-\\d{2}-\\d{2})[ T](\\d{2}):(\\d{2})/.exec(String(s || '')); if (!m) return String(s || ''); var h = +m[2]; return nice(m[1]) + ', ' + ((h + 11) % 12 + 1) + ':' + m[3] + (h < 12 ? ' AM' : ' PM'); }
  function archOpen(again) {
    var box = el('rp_arch'); if (!box) return; if (S.arch && !again) return archDraw();
    if (!S.arch) box.innerHTML = '<div class="skel"><i></i><i></i><i></i></div>';
    var f = S.af, mark = (S.archAsk = (S.archAsk || 0) + 1);
    call('rpArchiveList', [{ campus: f.campus, kind: f.kind, search: f.search }], function (d) { if (mark !== S.archAsk) return; S.arch = d; archDraw(); }, function (x) { box.innerHTML = '<div class="rv-card"><b>' + e(x.message) + '</b></div>'; });
  }
  function archDraw() {
    var d = S.arch, f = S.af, box = el('rp_arch'), had = document.activeElement && document.activeElement.id === 'rp_asearch';
    var h = '<div class="rv-afilter">' + (d.campuses.length > 1 ? '<select class="form-select form-select-sm" aria-label="Campus" onchange="RPT.archSet(\\'campus\\', this.value)"><option value="">All campuses</option>' + d.campuses.map(function (c) { return '<option' + (f.campus === c ? ' selected' : '') + '>' + e(c) + '</option>'; }).join('') + '</select>' : '') +
      '<select class="form-select form-select-sm" aria-label="Kind of report" onchange="RPT.archSet(\\'kind\\', this.value)"><option value="">Every kind</option>' + Object.keys(KIND).map(function (k) { return '<option value="' + k + '"' + (f.kind === k ? ' selected' : '') + '>' + KIND[k] + ' reports</option>'; }).join('') + '</select>' +
      '<input id="rp_asearch" type="search" class="form-control form-control-sm" placeholder="Search by name" aria-label="Search the archive" value="' + e(f.search) + '" oninput="RPT.archFind(this.value)"></div>';
    if (!d.rows.length) h += '<div class="rv-card"><b>' + (f.campus || f.kind || f.search ? 'No saved report matches.' : 'No report has been saved yet.') + '</b><div class="small mute">' + (d.canSave ? 'Open a report under Generate Reports and press Save To Archive. It is kept here exactly as it stood that day.' : 'Reports saved to the archive appear here.') + '</div></div>';
    else {
      h += '<div class="rv-alist">' + d.rows.map(function (r) {
        return '<div class="rv-arow"><button type="button" class="rv-aopen" onclick="RPT.archView(' + r.id + ')"><span class="rv-akind k-' + e(r.kind) + '">' + (KIND[r.kind] || '') + '</span><span class="rv-aname"><b>' + e(r.subject || r.title) + '</b><small>' + e([r.range, r.year, d.campuses.length > 1 ? r.campus : '', r.islamic ? 'Islamic Studies only' : ''].filter(Boolean).join(', ')) + '</small></span>' +
          '<span class="rv-awho">Saved ' + e(when(r.at)) + '<small>by ' + e(r.by) + '</small></span></button>' + (r.canDelete ? '<button type="button" class="btn btn-outline-danger btn-sm" onclick="RPT.archDrop(' + r.id + ')" aria-label="Remove ' + e(r.title) + ' from the archive">Remove</button>' : '') + '</div>';
      }).join('') + '</div><div class="small mute mt-2">' + d.rows.length + (d.rows.length === 1 ? ' saved report' : ' saved reports') + (d.more ? '. Showing the newest 300: narrow the list to find an older one.' : '.') + (d.own ? ' You see the reports you saved yourself.' : '') + '</div>';
    }
    box.innerHTML = h; if (had) { var i = el('rp_asearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  function archView(id) { show('Opening the report', ''); wait('Opening the saved report'); call('rpArchiveGet', [id], function (doc) { S.last = null; paper(doc, false); }, oops); }
  function archDrop(id) {
    var r = (S.arch.rows || []).filter(function (x) { return x.id === id; })[0]; if (!r) return;
    JTM.confirm('Remove "' + r.title + '" from the archive? It cannot be brought back. The figures it was made from are not touched.', { title: 'Remove Saved Report', ok: 'Remove', danger: true }).then(function (yes) {
      if (!yes) return;
      call('rpArchiveDelete', [id], function () { S.arch.rows = S.arch.rows.filter(function (x) { return x.id !== id; }); archDraw(); say('Removed from the archive'); });
    });
  }
  var findT = 0;
  function archFind(v) { S.af.search = v; clearTimeout(findT); findT = setTimeout(function () { archOpen(true); }, 350); }

  /* ---------------------------------------------------------------- past years
     What each close of the year kept: every Jamia student's final points and tier, and what became of him. Principals and above. */
  function pastOpen(year) {
    var box = el('rp_past'); if (!box) return; if (S.past && !year) return pastDraw();
    if (!S.past) box.innerHTML = '<div class="skel"><i></i><i></i><i></i></div>';
    call('yeRecords', [{ year: year || '' }], function (d) { S.past = d; pastDraw(); }, function (x) { box.innerHTML = '<div class="rv-card"><b>' + e(x.message) + '</b></div>'; });
  }
  function pastDraw() {
    var d = S.past, box = el('rp_past'), camps = [], f = S.pastCampus || ''; d.rows.forEach(function (r) { if (camps.indexOf(r.campus) < 0) camps.push(r.campus); }); if (camps.indexOf(f) < 0) f = '';
    if (!d.years.length) { box.innerHTML = '<div class="rv-card"><b>No academic year has been closed yet.</b><div class="small mute">When a year is closed, each Jamia student\\'s final points and tier for that year are kept here for good.</div></div>'; return; }
    var rows = d.rows.filter(function (r) { return !f || r.campus === f; }), pt = function (v) { return v === null || v === undefined ? '<span class="mute">none</span>' : num(v); };
    var h = '<div class="rv-afilter"><select class="form-select form-select-sm" aria-label="Academic year" onchange="RPT.past(this.value)">' + d.years.map(function (y) { return '<option value="' + e(y.year) + '"' + (y.year === d.year ? ' selected' : '') + '>' + e(y.year) + '</option>'; }).join('') + '</select>' +
      (camps.length > 1 ? '<select class="form-select form-select-sm" aria-label="Campus" onchange="RPT.pastCampus(this.value)"><option value="">All campuses</option>' + camps.map(function (k) { return '<option' + (f === k ? ' selected' : '') + '>' + e(k) + '</option>'; }).join('') + '</select>' : '') + '</div>';
    h += '<div class="rv-panel" style="max-width:none"><div class="small mute mb-2">The final figures of ' + e(d.year) + ', as they stood when the year was closed. They do not change.</div><div style="overflow:auto"><table class="rv-grid"><thead><tr><th>Student</th>' + (camps.length > 1 && !f ? '<th>Campus</th>' : '') + '<th>Student ID</th><th>Year</th><th>Islamic</th><th>Academic</th><th>Development</th><th>Conduct</th><th>Composite</th><th>Tier</th><th>At The Close</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + e(r.name) + '</td>' + (camps.length > 1 && !f ? '<td>' + e(r.campus) + '</td>' : '') + '<td class="text-nowrap">' + e(r.student_no || '') + '</td><td>' + e(String(r.grade || '').replace(/^(\\d+(?:st|nd|rd|th))\\s+Grade$/i, '$1 Year')) + '</td><td>' + pt(r.ic) + '</td><td>' + pt(r.ac) + '</td><td>' + pt(r.pd) + '</td><td>' + pt(r.bc) + '</td><td>' + (r.tier === null && r.ic === null ? '<span class="mute">pending</span>' : pt(r.tcs)) + '</td>' +
        '<td><span class="rv-tp p' + tcls(r.tier) + '">' + e(r.tier_name || 'No tier') + '</span>' + (r.adjusted ? ' <span class="rv-adj">Adjusted</span>' : '') + '</td><td>' + e(r.outcome || '') + '</td></tr>'; }).join('') +
      (rows.length ? '' : '<tr><td colspan="11" class="mute">No student of your campuses is on record for this year.</td></tr>') + '</tbody></table></div></div>';
    box.innerHTML = h;
  }

  /* ---------------------------------------------------------------- page 9 */
  var TABS = ['gen', 'arch', 'past'];
  function pastTab() { var b = el('rp_t_past'); if (b) b.hidden = !(S.opt && !S.opt.teacher); }                    // the records of past years are for Principals and above
  function tab(t) {
    if (!el('rp_gen')) return; if (t === 'past' && el('rp_t_past').hidden) t = 'gen';
    S.tab = t;
    TABS.forEach(function (k) { el('rp_' + k).hidden = k !== t; el('rp_t_' + k).className = 'rp-sub' + (k === t ? ' on' : ''); el('rp_t_' + k).setAttribute('aria-selected', k === t); });
    if (t === 'gen') open(); else if (t === 'arch') archOpen(false); else pastOpen('');
  }
  JTM.page(9, {
    mount: function (pg) {
      pg.innerHTML = '<div class="mb-3"><h2 class="mb-0" style="font-size:1.5rem">Progress Reports</h2><div class="small mute">Generate a report for a campus, a year, a class or a student, enter exam scores, and keep reports in the archive.</div></div>' +
        '<div class="rp-subs" role="tablist"><button type="button" role="tab" id="rp_t_gen" class="rp-sub on" onclick="RPT.tab(\\'gen\\')">Generate Reports</button><button type="button" role="tab" id="rp_t_arch" class="rp-sub" onclick="RPT.tab(\\'arch\\')">Archive</button><button type="button" role="tab" id="rp_t_past" class="rp-sub" onclick="RPT.tab(\\'past\\')" hidden>Past Years</button></div>' +
        '<div id="rp_gen"></div><div id="rp_arch" hidden></div><div id="rp_past" hidden></div>'; pastTab();
    },
    open: function () { tab(S.tab); },
    warm: function () { if (!S.opt) api('rpOptions').then(function (o) { if (!S.opt) { S.opt = o; S.ci = 0; pastTab(); } }, function () {}); }
  });
  window.RPT = { open: open, gen: gen, pdf: pdf, close: close, setRange: setRange, setDate: function (k, v) { S[k] = v; }, pick: pick, keep: keep, tab: tab, past: function (y) { pastOpen(y); }, pastCampus: function (k) { S.pastCampus = k; pastDraw(); }, archSet: function (k, v) { S.af[k] = v; archOpen(true); }, archFind: archFind, archView: archView, archDrop: archDrop,""")
rep("exam: exam, examSave: examSave, examGrade: function () { return S.exam.d.grade; }, tiers: tiers, tiersNow: tiersNow, adjOpen: adjOpen,", "exam: exam, examSave: examSave, examGrade: function () { return S.exam.d.grade; }, tiers: tiers, adjOpen: adjOpen,")
i = s.index("    excused: function () {"); j = s.index("    } };", i)
s = s[:i] + """    excused: function () {                                                             // the list lives in Settings, beside the holidays
      close(); window.go(3);
      var n = 0, t = setInterval(function () { var x = document.getElementById('exc_card'); if (x && !x.hidden && x.offsetParent) { clearInterval(t); x.scrollIntoView({ behavior: 'smooth', block: 'start' }); } else if (++n > 60) clearInterval(t); }, 150);
""" + s[j:]

# 8. styles for the archive and the page tabs
rep("</style>", """  .rp-subs { display:flex; gap:.25rem; border-bottom:1px solid var(--line); margin-bottom:.9rem; overflow-x:auto; }
  .rp-sub { border:0; background:none; padding:.55rem 1rem; font-weight:600; color:var(--mute); border-bottom:3px solid transparent; cursor:pointer; white-space:nowrap; }
  .rp-sub.on { color:var(--ink); border-color:var(--accent); }
  .rv-afilter { display:flex; flex-wrap:wrap; gap:.5rem; margin-bottom:.8rem; } .rv-afilter select { width:auto; } .rv-afilter input { flex:1; min-width:180px; max-width:340px; }
  .rv-alist { background:var(--card); border:1px solid var(--line); border-radius:14px; box-shadow:var(--shadow); overflow:hidden; }
  .rv-arow { display:flex; align-items:center; gap:.6rem; padding:.3rem .7rem .3rem .3rem; border-top:1px solid var(--line); } .rv-arow:first-child { border-top:0; }
  .rv-aopen { flex:1; min-width:0; display:flex; align-items:center; gap:.75rem; border:0; background:none; color:var(--ink); text-align:left; padding:.45rem .5rem; border-radius:10px; cursor:pointer; }
  .rv-aopen:hover { background:var(--soft); }
  .rv-akind { flex:none; width:68px; text-align:center; font-size:.72rem; font-weight:700; border-radius:8px; padding:.3rem 0; background:var(--soft); border:1px solid var(--line); }
  .rv-akind.k-campus { color:#115f54; } .rv-akind.k-year { color:#8a6400; } .rv-akind.k-class { color:#1d5fa8; } .rv-akind.k-student { color:#7a3f8f; }
  [data-bs-theme="dark"] .rv-akind.k-campus { color:#7fd9c6; } [data-bs-theme="dark"] .rv-akind.k-year { color:#ecc56a; } [data-bs-theme="dark"] .rv-akind.k-class { color:#8fc1f5; } [data-bs-theme="dark"] .rv-akind.k-student { color:#d9a7ea; }
  .rv-aname { flex:1; min-width:0; } .rv-aname b { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .rv-aname small, .rv-awho small { display:block; color:var(--mute); font-size:.78rem; }
  .rv-awho { flex:none; text-align:right; font-size:.8rem; color:var(--mute); white-space:nowrap; }
  .rv-kept { max-width:816px; margin:0 auto .7rem; padding:.5rem .8rem; border-radius:10px; background:#fff4dc; color:#6b4a05; border:1px solid #f0d48a; font-size:.86rem; }
  @media (max-width:760px) { .rv-awho { display:none; } .rv-akind { width:58px; } .rv-arow .btn { padding:.5rem .6rem; } .rv-aopen { min-height:44px; } .rv-bar .btn { padding:.45rem .6rem; } }
</style>""")

# The frame and this file both start the student's card when the portal opens. One question to the server serves both.
a = """    api('rpMine').then(function (d) { paint(d ? mineDoc(d) : null); if (d && !el('rv_over').hidden && el('rv_title').textContent === 'My Overview') flow(S.mine); }, function () {});
"""
assert s.count(a) == 1
s = s.replace(a, """    var who = String(me.email || '') + '|' + String(me.previewing || '');
    if (S.mineAsk && S.mineFor === who && Date.now() - S.mineAt < 60000) { S.mineAsk.then(function () { if (S.mineFor === who) paint(S.mine); }, function () {}); return; }
    S.mineFor = who; S.mineAt = Date.now();
    var ask = S.mineAsk = api('rpMine').then(function (d) { if (S.mineFor !== who) return; paint(d ? mineDoc(d) : null); if (d && !el('rv_over').hidden && el('rv_title').textContent === 'My Overview') flow(S.mine); });
    ask.catch(function () { if (S.mineAsk === ask) S.mineAsk = null; });
""")

# nothing of the sheet-reading days may be left
for bad in ['rpRefresh', 'firstRead', 'Update Now', '(not read)', 'not been read', 'c.read', 'cadence', 'localStorage', 'cdn.jsdelivr', 'canRefresh', 'S.reading']:
    assert bad not in s, bad
for ch in ['—', '–', '‘', '’', '“', '”']:
    assert ch not in s, repr(ch)
io.open('src/views/reports.html', 'w', encoding='utf-8').write(s)
print('reports.html', len(s))
