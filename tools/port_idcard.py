#!/usr/bin/env python3
"""Builds src/views/idcard.html from the card maker inside the old roster script (ID_CARD_HTML_ in rosters/ids_Houston_Code.gs).
The drawing, the QR code, the engraving files and their true size are kept exactly. What changes: it opens as a box on the
Rosters page instead of inside a spreadsheet, its styles and element names are fenced off from the portal's own, and a made
card is counted by the portal."""
import io, re, subprocess, json
dump = r"""
const fs = require('fs'); const s = fs.readFileSync('/mnt/user-data/outputs/rosters/ids_Houston_Code.gs', 'utf8');
const i = s.indexOf('const ID_CARD_HTML_ = ['), j = s.lastIndexOf('];');
process.stdout.write(JSON.stringify((0, eval)(s.slice(i + 'const ID_CARD_HTML_ = '.length, j + 1)).join('')));
"""
html = json.loads(subprocess.run(['node', '-e', dump], capture_output=True, text=True, check=True).stdout)
css = re.search(r'<style>(.*?)</style>', html, re.S).group(1)
body = html[html.index('<body>') + 6: html.index('<script>')]
scripts = re.findall(r'<script>(.*?)</script>', html, re.S)
assert len(scripts) == 2 and scripts[0].startswith('var qrcode=')
qr, main = scripts

# styles: every rule lives under .idc, so nothing here touches the portal and nothing of the portal's leaks in unasked
rules = []
for r in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
    sel, decl = r[0].strip(), r[1].strip()
    if sel == 'body': rules.append('.idc{' + decl + '}'); continue
    rules.append(','.join('.idc ' + x.strip() for x in sel.split(',')) + '{' + decl + '}')
css = '\n'.join(rules)

# three class names the portal also uses (its menu is .side, Bootstrap has .row, a status colour is .ok): given names of their own
for k in ['side', 'row', 'ok']:
    assert ('class="' + k + '"') in body and ('.idc .' + k) in css, k
    body = body.replace('class="' + k + '"', 'class="idc-' + k + '"'); css = re.sub(r'\.idc \.' + k + r'(?![a-zA-Z0-9_-])', '.idc .idc-' + k, css)
# element names: idc_ in front of each, and the script looks them up the same way
ids = re.findall(r'id="([a-z]+)"', body)
css = re.sub(r'#(' + '|'.join(sorted(set(ids), key=len, reverse=True)) + r')(?![0-9a-zA-Z_-])', r'#idc_\1', css)   # the element names in the styles follow the renamed elements
assert '#idc_pf{' in css and '#idc_fff' not in css
body = re.sub(r'id="([a-z]+)"', r'id="idc_\1"', body); body = re.sub(r'for="([a-z]+)"', r'for="idc_\1"', body)
def rep(a, b, n=1):
    global main
    assert main.count(a) == n, (main.count(a), a[:80])
    main = main.replace(a, b)
rep("var DATA = /*DATA*/null;\n", "")
rep("  $('hname').textContent = DATA.name; $('hid').textContent = DATA.id;", "  $('hname').textContent = DATA.name; $('hid').textContent = DATA.id; $('msg').textContent = '';")
rep("function $(id) { return document.getElementById(id); }", "function $(id) { return document.getElementById('idc_' + id); }")
rep("try { google.script.run.withSuccessHandler(function (r) { if (r) made(r.cards, r.lastOn, r.last); }).idCardMade(DATA.id, st.black ? 'Black' : 'White'); } catch (e) {}",
    "api('idCardMade', DATA.id, st.black ? 'Black' : 'White').then(function (r) { if (r) { made(r.cards, r.lastOn, r.last); if (window.IDC && IDC.onMade) IDC.onMade(DATA, r); } }, function () {});")
rep("'The card could not be drawn. Close this box and try again.'", "'The card could not be drawn. Close this box and try again.'")
body = body.replace('July counts as the upcoming year. Check that Started and Graduating are right for this student.', 'The academic year has not been closed yet. Check that Started and Graduating are right for this student.')
assert 'google.script' not in main and 'DATA = ' not in main
# the pictures and typefaces are the same for every card: read once, kept
i = main.index("var LOGO_FRONT = "); j = main.index("\n", i)
assets = main[i:j]; main = main[:i] + main[j + 1:]

out = """<!-- ID CARDS. The card maker for the engraver: a student's card drawn at true size (86 x 54 mm), front and back, as pure
     black-and-white files. Opened from the Rosters page. Built by tools/port_idcard.py from the roster script's card maker. -->
<style>
.idc-over{position:fixed;inset:0;z-index:1087;background:rgba(10,24,22,.62);overflow:auto;padding:3vh 12px}
.idc-over[hidden]{display:none}
.idc-box{max-width:1010px;margin:0 auto;background:#fff;border-radius:14px;box-shadow:0 24px 60px -24px rgba(0,0,0,.6);overflow:hidden}
.idc-bar{display:flex;align-items:center;gap:.6rem;padding:.6rem .9rem;border-bottom:1px solid #dfe6e3;background:#f4f8f6;color:#0f1d2e}
.idc-bar b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 1.05rem Newsreader,Georgia,serif}
.idc-bar button{font:600 .86rem Inter,system-ui,sans-serif;padding:.4rem .8rem;border:1px solid #9fb0aa;border-radius:8px;background:#fff;color:#0f1d2e;cursor:pointer;min-height:36px}
.idc-list{padding:.8rem 1rem 1rem;color:#0f1d2e;font:14px/1.45 Inter,system-ui,sans-serif}
.idc-list h4{font:700 .95rem Inter,system-ui,sans-serif;margin:.9rem 0 .35rem}.idc-list h4:first-child{margin-top:0}
.idc-list table{width:100%;border-collapse:collapse}.idc-list td,.idc-list th{padding:.4rem .5rem;border-top:1px solid #e3e9e6;text-align:left;vertical-align:middle}
.idc-list th{font-size:.74rem;color:#3f4e61;border-top:0;white-space:nowrap}.idc-list td.m{font-family:Consolas,Menlo,monospace;white-space:nowrap}
.idc-list .need{font-weight:600;color:#7a4b00}.idc-list .mk{font:600 .82rem Inter,system-ui,sans-serif;padding:.35rem .7rem;border:1px solid #0f766e;border-radius:8px;background:#0f766e;color:#fff;cursor:pointer;min-height:36px;white-space:nowrap}
.idc-list .sm{color:#3f4e61;font-size:.84rem}.idc-list input[type=search]{width:100%;max-width:320px;padding:.4rem .6rem;border:1px solid #b9c4c0;border-radius:8px;font:inherit;margin:.2rem 0 .5rem}
@media (max-width:760px){.idc .wrap{flex-direction:column}.idc .idc-side{width:auto}.idc #idc_pb{width:60%}.idc-list .hide-s{display:none}}
""" + css + """
</style>
<div id="idc_over" class="idc-over" hidden role="dialog" aria-modal="true" aria-labelledby="idc_title">
  <div class="idc-box"><div class="idc-bar"><b id="idc_title">ID Cards</b><button type="button" id="idc_back" hidden>Back To The List</button><button type="button" id="idc_close">Close</button></div>
    <div id="idc_listbox" class="idc-list"></div>
    <div id="idc_card" class="idc" hidden>""" + body.strip() + """</div>
  </div>
</div>
<script>
(function () {
""" + qr + """
""" + assets + """
  var LIST = null, FIND = '';
  function el(id) { return document.getElementById(id); }
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  /* ---------------------------------------------------------------- one card (the roster script's card maker, unchanged in what it draws) */
  function card(DATA) {
""" + main + """
  }
  /* ---------------------------------------------------------------- the list: who needs a card, then everyone */
  function show(which) { el('idc_listbox').hidden = which !== 'list'; el('idc_card').hidden = which !== 'card'; el('idc_back').hidden = which !== 'card' || !LIST; }
  function close() { el('idc_over').hidden = true; document.body.style.overflow = ''; }
  function open(campus) {
    LIST = null; FIND = ''; el('idc_over').hidden = false; document.body.style.overflow = 'hidden'; el('idc_title').textContent = 'ID Cards, ' + campus; show('list');
    el('idc_listbox').innerHTML = '<div class="sm">Reading the roster...</div>';
    api('idCards', campus).then(function (d) { LIST = d; draw(); }, function (x) { el('idc_listbox').innerHTML = '<div class="need">' + e(x.message) + '</div>'; });
  }
  function rows(list) {
    return '<table><tr><th>Student</th><th>Student ID</th><th class="hide-s">Year</th><th>Card</th><th></th></tr>' + list.map(function (x) {
      return '<tr><td>' + e(x.name) + '</td><td class="m">' + e(x.id) + '</td><td class="hide-s">' + e(x.year) + '</td><td>' + (x.need ? '<span class="need">' + e(x.need) + '</span>' : '<span class="sm">' + x.cards + ' made' + (x.last ? ', last one ' + e(x.last.toLowerCase()) : '') + '</span>') + '</td>' +
        '<td style="text-align:right"><button type="button" class="mk" data-sid="' + x.sid + '">' + (x.need ? 'Make Card' : 'Make Again') + '</button></td></tr>'; }).join('') + '</table>';
  }
  function draw() {
    var d = LIST, q = FIND.toLowerCase(), need = d.list.filter(function (x) { return x.need; }), rest = d.list.filter(function (x) { return !x.need && (!q || (x.name + ' ' + x.id).toLowerCase().indexOf(q) > -1); }), had = document.activeElement && document.activeElement.id === 'idc_find';
    var h = '<h4>Cards To Make (' + need.length + ')</h4>' + (need.length ? rows(need) : '<div class="sm">Every active student has the card he should have.</div>') +
      '<h4>Students Who Have Their Card (' + d.list.filter(function (x) { return !x.need; }).length + ')</h4><input type="search" id="idc_find" placeholder="Search by name or ID" aria-label="Search students" value="' + e(FIND) + '">' +
      (rest.length ? rows(rest) : '<div class="sm">' + (q ? 'Nobody matches.' : 'Nobody yet.') + '</div>') +
      '<div class="sm" style="margin-top:.8rem">White blanks for every student, black for Dora Tul Hadith. A returning student keeps the card he has unless he asks for a new one; a student entering Dora Tul Hadith is listed here for a black one. The card is counted when its front file is downloaded.</div>';
    el('idc_listbox').innerHTML = h;
    var f = el('idc_find'); f.oninput = function () { FIND = this.value; draw(); }; if (had) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }
  function one(sid) {
    api('idCardData', sid).then(function (d) { el('idc_title').textContent = 'ID Card: ' + d.name; show('card'); card(d); }, function (x) { toast(x.message, true); });
  }
  el('idc_listbox').addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-sid]') : null; if (b) one(+b.getAttribute('data-sid')); });
  el('idc_close').onclick = close;
  el('idc_back').onclick = function () { el('idc_title').textContent = 'ID Cards, ' + LIST.campus; show('list'); draw(); };
  el('idc_over').addEventListener('click', function (ev) { if (ev.target === el('idc_over')) close(); });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !el('idc_over').hidden) close(); });
  window.IDC = { open: open, close: close,
    onMade: function (d, r) { if (!LIST) return; LIST.list.forEach(function (x) { if (x.id === d.id) { x.cards = r.cards; x.last = r.last; x.lastOn = r.lastOn; x.need = !x.cards ? x.need : (x.level === 6 && x.last !== 'Black' ? 'Black card for Dora Tul Hadith' : ''); } }); } };
})();
</script>
"""
for ch in ['—', '–', '‘', '’', '“', '”']:
    assert ch not in out.replace('\\u2588', ''), repr(ch)
io.open('src/views/idcard.html', 'w', encoding='utf-8').write(out)
print('idcard.html', len(out), 'ids', len(ids))
