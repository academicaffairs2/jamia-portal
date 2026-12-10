#!/usr/bin/env python3
"""Builds src/views/alumni.html from the old portal's AlumniView.html.
Kept: the graduation card, the welcome, a graduate's own record, the directory for Principals and above.
Changed: there is one alumni list in the portal now (no roster tabs), the frame tells the page when a graduate has signed in
instead of the page watching for it, and Principals and above can correct a name or class year and take a wrong line off."""
import io
s = io.open('/mnt/user-data/outputs/AlumniView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)

rep("<!-- ALUMNI (Alumni.gs). A graduate sees his own record and keeps his details up to date; Principals and above see the directory.\n     The same file puts the graduation card on a graduate's Planner and plays the welcome once on each device. -->",
    "<!-- ALUMNI. A graduate sees his own record and keeps his details up to date; Principals and above see the directory.\n     The same file puts the graduation card on a graduate's Planner and plays the welcome once on each device. -->")
rep('<div id="al_root"><div class="al-pane mute">Loading...</div></div>\n', '')
rep("fact('Student ID', m.id, m.found ? 'Given when the roster is next opened' : '')", "fact('Student ID', m.id, m.found ? 'Not issued yet' : '')")

# the frame says when a graduate has signed in (shell.js), so nothing here has to keep looking
i = s.index("  function startForGraduate() {"); j = s.index("  /* ---- the page */")
s = s[:i] + """  /* Called by the frame once a graduate's portal is open: the card goes on his Planner when that page has arrived, and the welcome plays. */
  function start() { hello(); JTM.ensure(2).then(plannerCard, function () {}); if (!D && !loading) api('getAlumni').then(function (r) { if (!D) { D = r; if (r && r.mode === 'self') cardsAgain(); if (el('al_root')) draw(); } }, function () {}); }

""" + s[j:]
rep("    if (!D) el('al_root').innerHTML = '<div class=\"al-pane mute\">Loading...</div>';", "    if (!el('al_root')) return; if (!D) el('al_root').innerHTML = '<div class=\"skel\" aria-label=\"Loading\"><i></i><i></i><i></i></div>';")
rep("function draw() { if (!D) return; if (D.mode === 'self') drawSelf(); else drawStaff(); }", "function draw() { if (!D || !el('al_root')) return; if (D.mode === 'self') drawSelf(); else drawStaff(); }")
rep("""function plannerCard() { var pg = el('pg2'); if (!pg) return;""", """function plannerCard() { var pg = el('pg2'); if (!pg || !(window.ME && ME.alumni)) return;""")

# the directory: one list, and a way to put a line right
rep("""<p class="mute">Graduates on the Alumni tab of ' + (D.campuses.length === 1 ? 'the ' + h(D.campuses[0]) + ' roster' : 'each campus roster') + '. What they are doing""",
    """<p class="mute">Graduates of ' + (D.campuses.length === 1 ? 'the ' + h(D.campuses[0]) + ' campus' : 'each campus') + '. What they are doing""")
rep("""<th>Confirmed</th><th>Account</th></tr>'""", """<th>Confirmed</th><th>Account</th>' + (D.canEdit ? '<th></th>' : '') + '</tr>'""")
rep("""return '<tr><td><b>' + h(a.name) + '</b></td><td>' + h(a.campus)""", """return '<tr><td><b>' + h(a.name) + '</b>' + (a.staff ? '<br><span class="al-chip">On staff' + (a.acctName ? ' as ' + h(a.acctName) : '') + '</span>' : '') + '</td><td>' + h(a.campus)""")
rep("""<td class="text-nowrap">' + h(acct[a.account] || '') + '</td></tr>'; }).join('') + '</table>'""",
    """<td class="text-nowrap">' + h(acct[a.account] || '') + '</td>' + (D.canEdit ? '<td class="text-end text-nowrap"><button type="button" class="btn btn-sm btn-outline-dark" onclick="ALM.edit(' + a.line + ')" aria-label="Edit ' + h(a.name) + '">Edit</button></td>' : '') + '</tr>'; }).join('') + '</table>'""")
rep("'No graduates are on an Alumni tab yet. The year-end close adds them, and Roles &amp; Users can add one by hand.'", "'No graduates are on the alumni list yet. The close of the year adds them, and Roles &amp; Users can add one by hand.'")
rep("h(a.id || 'Not given yet')", "h(a.id || 'Not issued yet')")
rep("""  function filter(k, v) { F[k] = String(v || ''); if (k === 'q') list(); else drawStaff(); }
""", """  function filter(k, v) { F[k] = String(v || ''); if (k === 'q') list(); else drawStaff(); }

  /* ---- Principals and above put a line right: the name, the class year, or take off someone added by mistake */
  var E = null;
  function edit(line) {
    var a = (D.alumni || []).filter(function (x) { return x.line === line; })[0]; if (!a) return; E = a;
    var box = el('al_edit'); if (!box) { box = document.createElement('div'); box.id = 'al_edit'; box.className = 'al-over'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'al_e_t'); document.body.appendChild(box); }
    box.innerHTML = '<div class="al-dlg"><h4 id="al_e_t">Edit ' + h(a.name) + '</h4><p class="mute" style="margin:0 0 .7rem">' + h(a.campus) + (a.id ? ', ' + h(a.id) : '') + (a.staff ? '. He is on staff: the name on his staff account is not changed here.' : '') + '</p>' +
      '<label for="al_e_name" class="form-label mb-1">Name</label><input id="al_e_name" class="form-control mb-2" maxlength="80" autocomplete="off" value="' + h(a.name) + '">' +
      '<label for="al_e_year" class="form-label mb-1">Year he graduated</label><input id="al_e_year" class="form-control" inputmode="numeric" maxlength="4" style="max-width:10rem" placeholder="For example 2027" value="' + h(a.graduated || '') + '">' +
      '<div class="small text-danger mt-2" id="al_e_err" role="alert"></div><div class="d-flex flex-wrap gap-2 mt-3"><button type="button" class="btn btn-dark" id="al_e_go" onclick="ALM.editSave()">Save</button><button type="button" class="btn btn-outline-dark" onclick="ALM.editClose()">Cancel</button>' +
      '<button type="button" class="btn btn-outline-danger ms-auto" onclick="ALM.remove()">Remove From Alumni</button></div></div>';
    box.hidden = false; box.onclick = function (ev) { if (ev.target === box) editClose(); }; try { el('al_e_name').focus(); } catch (x) {}
  }
  function editClose() { var box = el('al_edit'); if (box) box.hidden = true; E = null; }
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && E) editClose(); });
  function editSave() {
    if (!E) return; var name = String(el('al_e_name').value || '').trim(), yr = String(el('al_e_year').value || '').trim(), err = el('al_e_err'), b = el('al_e_go'), a = E;
    err.textContent = ''; if (!name) { err.textContent = 'Enter his name.'; return; } if (yr && !/^(19[5-9]\\d|20\\d\\d)$/.test(yr)) { err.textContent = 'Enter the year as four digits, for example 2027.'; return; }
    b.disabled = true;
    api('alSaveLine', { line: a.line, name: name, graduated: yr }).then(function (r) { a.name = r.name; a.graduated = r.graduated; editClose(); drawStaff(); say('Saved'); }, function (x) { b.disabled = false; err.textContent = x.message; });
  }
  function remove() {
    if (!E) return; var a = E;
    JTM.confirm('Take ' + a.name + ' off the alumni list? Use this only for someone who was added by mistake. His line and Student ID are kept on record, the Alumni role comes off his account, and an account with no other role is switched off.', { title: 'Remove From Alumni', ok: 'Remove', danger: true }).then(function (yes) {
      if (!yes) return;
      api('alRemoveLine', a.line).then(function () { D.alumni = D.alumni.filter(function (x) { return x.line !== a.line; }); editClose(); drawStaff(); say(a.name + ' was taken off the alumni list'); }, function (x) { say(x.message, true); });
    });
  }
""")
rep("window.ALM = { open: open, save: save, filter: filter, card: card, qualAdd: qualAdd, qualDel: qualDel };",
    """JTM.page(16, { mount: function (pg) { pg.innerHTML = '<div id="al_root"><div class="skel" aria-label="Loading"><i></i><i></i><i></i></div></div>'; if (D) draw(); }, open: open });
  window.ALM = { open: open, save: save, filter: filter, card: card, qualAdd: qualAdd, qualDel: qualDel, start: start, edit: edit, editSave: editSave, editClose: editClose, remove: remove };""")
rep("  .al-scroll { overflow-x:auto; }\n", """  .al-scroll { overflow-x:auto; }
  .al-over { position:fixed; inset:0; z-index:1085; display:grid; place-items:center; padding:16px; background:color-mix(in srgb,var(--ink) 55%,transparent); } .al-over[hidden] { display:none; }
  .al-dlg { width:min(460px, 100%); background:var(--card); color:var(--ink); border:1px solid var(--line); border-radius:14px; box-shadow:var(--shadow); padding:1.1rem 1.25rem 1.2rem; } .al-dlg h4 { margin:0 0 .2rem; font-size:1.1rem; font-weight:700; }
""")
for bad in ['Alumni tab', 'roster is next opened', 'setInterval', 'GS().withSuccessHandler(function (r) { loading = false; D = r; Q = null; draw(); if (r && r.mode === \'self\') cardsAgain(); }).withFailureHandler(function (e) {\n      loading = false; el(\'al_root\')'] [:3]:
    assert bad not in s, bad
for ch in ['—', '–', '‘', '’', '“', '”']:
    assert ch not in s, repr(ch)
io.open('src/views/alumni.html', 'w', encoding='utf-8').write(s)
print('alumni.html', len(s))
