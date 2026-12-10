#!/usr/bin/env python3
"""Builds src/views/help.html from the old portal's HelpView.html.
Kept: the guide with its search, the report form with its suggestions, My Reports, What's New.
Changed: nothing is emailed (the reply comes back in the portal, and the sender's reports are marked seen when they look), and the
Developer has a Reports Inbox here to set a status and reply."""
import io
s = io.open('/mnt/user-data/outputs/HelpView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)

i = s.index('<!-- HELP CENTER:'); j = s.index('-->', i) + 3
s = s[:i] + """<!-- HELP CENTER: the guide (searchable), a form to report a problem or ask for something, the person's own reports with their status,
     what is new, and for the Developer the inbox of everyone's reports. The guide is the help_entries table: it is asked for only
     when this page is opened, never when the portal opens, and kept for the rest of the visit. -->""" + s[j:]
rep('<div class="mb-3"><div class="eyebrow">Help Center</div><h2 class="mb-0" style="font-size:1.5rem">Guide &amp; Support</h2>', '<div class="mb-3"><h2 class="mb-0" style="font-size:1.5rem">Help Center</h2>')
rep("/* The guide rows of the Help tab become entries.", "/* The guide lines become entries.")
# the page name of a menu button
rep("if (!f.tab) { var b = document.getElementById('b' + (window.__LASTPG || 0)); f.tab = window.navName(b); }", "if (!f.tab) { var b = document.getElementById('b' + (window.__LASTPG || 0)); f.tab = pageName(b); }")
rep("if (!b.hidden && b.id !== 'b15') { var t = window.navName(b); if (t && out.indexOf(t) < 0) out.push(t); }", "if (!b.hidden && b.id !== 'b15') { var t = pageName(b); if (t && out.indexOf(t) < 0) out.push(t); }")
rep("  function pages() {", "  function pageName(b) { if (!b) return ''; var t = ''; [].forEach.call(b.childNodes, function (n) { if (n.nodeType === 3) t += n.nodeValue; }); return t.trim(); }\n  function pages() {")
# no email
rep("""<a href="#" onclick="HLP.ask(); return false;">Report a problem or ask a question</a>, and it reaches the portal team by email.</div>'""", """<a href="#" onclick="HLP.ask(); return false;">Report a problem or ask a question</a>, and it reaches the portal team.</div>'""")
rep("say(r && r.emailed === false ? 'Your report was saved. The email could not be sent, but it is on the list.' : 'Report sent. Thank you. You can follow it under My Reports.');", "say('Report sent. Thank you. The reply will appear under My Reports.');")
rep("""    if (!confirm('Delete this report? It is removed from your list and from the reports list. The email already sent is not recalled.')) return;
    btn.disabled = true;
    GS().withSuccessHandler(function () { if (S.D) S.D.mine = (S.D.mine || []).filter(function (r) { return r.id !== btn.dataset.id; }); draw(); say('Report deleted'); })
      .withFailureHandler(function (e) { btn.disabled = false; say(String((e && e.message) || 'That could not be deleted.').replace(/^PREVIEW_READONLY:\\s*/, ''), true); }).deleteHelpReport(btn.dataset.id);""",
    """    JTM.confirm('Delete this report? It is removed from your list and from the Reports Inbox.', { title: 'Delete Report', ok: 'Delete', danger: true }).then(function (yes) {
      if (!yes) return; btn.disabled = true;
      api('deleteHelpReport', btn.dataset.id).then(function () { if (S.D) S.D.mine = (S.D.mine || []).filter(function (r) { return r.id !== btn.dataset.id; }); draw(); say('Report deleted'); }, function (e) { btn.disabled = false; say(e.message || 'That could not be deleted.', true); });
    });""")
rep(".replace(/^PREVIEW_READONLY:\\s*/, '')", "", 1)
# the parts along the top: the Developer also has the inbox; opening My Reports clears the mark on the menu
rep("""    el('subs').innerHTML = [['guide', 'Guide'], ['report', 'Report a Problem'], ['mine', 'My Reports' + (mine.length ? ' (' + mine.length + ')' : '')], ['news', "What's New"]].map(function (t) {""",
    """    var subs = [['guide', 'Guide'], ['report', 'Report A Problem'], ['mine', 'My Reports' + (mine.length ? ' (' + mine.length + ')' : '')], ['news', "What's New"]];
    if (S.D && S.D.inbox) subs.push(['inbox', 'Reports Inbox' + (S.D.waiting ? ' (' + S.D.waiting + ' new)' : '')]);
    if (S.sub === 'inbox' && !(S.D && S.D.inbox)) S.sub = 'guide';
    el('subs').innerHTML = subs.map(function (t) {""")
rep("    if (S.sub === 'report') drawReport(); else if (S.sub === 'mine') drawMine(); else if (S.sub === 'news') drawNews(); else drawGuide();",
    "    if (S.sub === 'report') drawReport(); else if (S.sub === 'mine') { drawMine(); seen(); } else if (S.sub === 'news') drawNews(); else if (S.sub === 'inbox') drawInbox(); else drawGuide();")
rep("  function drawNews() {", """  /* Looking at My Reports clears the mark the menu shows for a new reply. */
  function seen() { if (S.seen || !S.D || !(S.D.mine || []).length || (window.ME && ME.previewing)) return; S.seen = true; window.quietly(function () { api('helpSeen').then(function () { if (window.navBadges) window.navBadges(); }, function () { S.seen = false; }); }); }

  /* ---------------------------------------------------------------- the Developer's inbox: every report, a status and a reply */
  function drawInbox() {
    var box = el('body'); if (!S.I) { box.innerHTML = '<div class="skel"><i></i><i></i></div>'; loadInbox(); return; }
    var I = S.I, f = S.If || 'open', n = function (k) { return I.counts[k] || 0; }, open = 0; Object.keys(I.counts).forEach(function (k) { if (k !== 'Done' && k !== 'Closed') open += I.counts[k]; });
    var chips = [['open', 'Open (' + open + ')'], ['New', 'New (' + n('New') + ')'], ['Done', 'Done (' + n('Done') + ')'], ['Closed', 'Closed (' + n('Closed') + ')'], ['all', 'All']];
    box.innerHTML = '<div class="hp-chips mt-0">' + chips.map(function (c) { return '<button class="hp-chip' + (f === c[0] ? ' on' : '') + '" onclick="HLP.inbox(\\'' + c[0] + '\\')">' + h(c[1]) + '</button>'; }).join('') + '</div>' +
      (I.rows.length ? I.rows.map(function (r, i) {
        var done = /^(done|closed)/i.test(r.status);
        return '<div class="hp-rep"><div class="d-flex flex-wrap align-items-center gap-2"><b>' + h(r.name || r.email) + '</b><span class="small mute">' + h([r.role, r.campus].filter(Boolean).join(', ')) + '</span><span class="hp-pill ' + (done ? 'done' : 'new') + '">' + h(r.status) + '</span><span class="small mute ms-auto">' + h(r.when) + '</span></div>' +
          '<div class="small mt-1"><b>' + h(r.type) + '</b>' + (r.tab ? ', ' + h(r.tab) : '') + '</div><div class="mt-1" style="white-space:pre-wrap;overflow-wrap:anywhere">' + h(r.what) + '</div>' +
          (r.expected ? '<div class="small mt-1"><span class="mute">Expected:</span> ' + h(r.expected) + '</div>' : '') + (r.lastError ? '<div class="small mt-1"><span class="mute">Last error shown:</span> ' + h(r.lastError) + '</div>' : '') +
          '<details class="small mt-1"><summary class="mute" style="cursor:pointer">Device and sign-in name</summary><div class="mute" style="overflow-wrap:anywhere">' + h(r.email) + '<br>' + h(r.device || 'Not recorded') + '</div></details>' +
          '<div class="row g-2 mt-1"><div class="col-md-3"><label class="small" for="hp_is' + i + '">Status</label><select id="hp_is' + i + '" class="form-select form-select-sm">' + I.statuses.map(function (x) { return '<option' + (x === r.status ? ' selected' : '') + '>' + h(x) + '</option>'; }).join('') + '</select></div>' +
          '<div class="col-md-9"><label class="small" for="hp_ir' + i + '">Reply (the sender sees it under My Reports)</label><textarea id="hp_ir' + i + '" class="form-control form-control-sm" rows="2" maxlength="4000">' + h(r.reply) + '</textarea></div></div>' +
          '<div class="d-flex align-items-center gap-2 mt-2"><button class="btn btn-dark btn-sm" onclick="HLP.reply(' + i + ', this)">Save Reply</button>' + (r.repliedAt ? '<span class="small mute">Last answered ' + h(r.repliedAt) + (r.repliedBy ? ' by ' + h(r.repliedBy) : '') + '</span>' : '') + '</div></div>'; }).join('')
        : '<div class="hp-empty">' + (f === 'open' ? 'No report is waiting.' : 'Nothing here.') + '</div>');
  }
  function loadInbox() { var f = S.If || 'open'; api('helpInbox', { status: f === 'all' ? '' : f }).then(function (d) { S.I = d; if (S.sub === 'inbox') drawInbox(); }, function (e) { el('body').innerHTML = '<div class="hp-empty">' + h(e.message) + '</div>'; }); }
  function inbox(f) { S.If = f; S.I = null; drawInbox(); }
  function reply(i, btn) {
    var r = S.I.rows[i]; btn.disabled = true;
    api('helpReply', r.id, { status: el('is' + i).value, reply: el('ir' + i).value }).then(function () { say('Saved. ' + (r.name || 'The sender') + ' sees it under My Reports.'); S.I = null; S.at = 0; loadInbox(); load(); if (window.navBadges) window.navBadges(); }, function (e) { btn.disabled = false; say(e.message, true); });
  }
  function drawNews() {""")
rep("window.HLP = { del: delReport, open: open,", "JTM.page(15, { open: open });\n  window.HLP = { inbox: inbox, reply: reply, del: delReport, open: open,")
rep('btn btn-sm btn-outline-danger py-0', 'btn btn-sm btn-outline-danger')
rep("  .hp-card { background:var(--card);", "  .is-subs { display:flex; gap:.25rem; border-bottom:1px solid var(--line); margin-bottom:.9rem; overflow-x:auto; scrollbar-width:none; } .is-subs::-webkit-scrollbar { display:none; }\n  .is-sub { border:0; background:none; padding:.55rem 1rem; font-weight:600; color:var(--mute); border-bottom:3px solid transparent; cursor:pointer; white-space:nowrap; flex:0 0 auto; } .is-sub.on { color:var(--ink); border-color:var(--accent); }\n  .hp-card { background:var(--card);")
rep("""['guide', 'Guide'], ['report', 'Report A Problem']""", """['guide', 'Guide'], ['report', 'Report A Problem']""")
rep(""">Back to the Guide</button>""", """>Back To The Guide</button>""")
for bad in ['by email', 'email could not', 'if (!confirm(', 'settings sheet', 'Help tab', 'PREVIEW_READONLY']:
    assert bad not in s, bad
for ch in ['—', '–', '‘', '’', '“', '”']:
    assert ch not in s, repr(ch)
io.open('src/views/help.html', 'w', encoding='utf-8').write(s)
print('help.html', len(s))
