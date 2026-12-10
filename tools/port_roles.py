# One-time: carries the old Roles & Users page (with the teaching grid inside it) into src/views/roles.html.
import io
O = '/mnt/user-data/outputs/'
s = io.open(O + 'RolesView.html', encoding='utf-8').read()
t = io.open(O + 'TeachingView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)

# ---- passwords: made into a number in the browser, never sent as typed
rep("""    if (!pw) return err('p', 'Type a password for them.');
    if (pw.length < 8) return err('p', 'Use at least 8 characters.');
    g('pgo').disabled = true;
    GS().withSuccessHandler(function () {
      close('p'); window.toast('Saved. Tell them the password now: it cannot be read back.');
      loadCreds(function () { draw(); });
    }).withFailureHandler(function (e) { g('pgo').disabled = false; err('p', e.message); })
      .setUserPassword(S.pwUser.email, pw, un, g('pmust').checked);""",
"""    if (!pw) return err('p', 'Type a password for them.');
    var why = JTM.pw.check(pw, un, S.pwUser.name); if (why) return err('p', why);
    g('pgo').disabled = true;
    var must = g('pmust').checked, email = S.pwUser.email;
    JTM.pw.seal(pw).then(function (sealed) { return api('setUserPassword', email, sealed, un, must); }).then(function () {
      close('p'); window.toast('Saved. Tell them the password now: it cannot be read back.');
      loadCreds(function () { draw(); });
    }).catch(function (e) { g('pgo').disabled = false; err('p', e.message); });""")
rep("if (!confirm('Remove the password for ' + S.pwUser.email + '? ' + (S.loginsOn && !S.googleOn ? 'Google sign-in is off, so they will not be able to get in at all until a new password is set.' : 'They will only be able to get in with a Google account on your domain.'))) return;",
    "if (!confirm('Remove the password for ' + (S.pwUser.name || S.pwUser.email) + '? They will not be able to sign in until a new password is set.')) return;")
rep("if (!c.hasPassword) return S.loginsOn && !S.googleOn ? '<span class=\"text-danger small\">no password - cannot sign in</span>' : '<span class=\"mute\">Google only</span>';",
    "if (!c.hasPassword) return '<span class=\"text-danger small\">no password yet</span>';")
rep("g('puser').value = c.username || String(u.email).split('@')[0];", "g('puser').value = c.username || u.username || String(u.email).split('@')[0];")
rep('<div class="small mute mt-1">At least 8 characters. Tell it to them once: it cannot be read back from here afterwards.</div>',
    '<div class="small mute mt-1">At least 8 characters, not only numbers. Tell it to them once: it cannot be read back from here afterwards. <a href="#" onclick="document.getElementById(\'rl_ppass\').value = JTM.pw.make(); return false">Make one for me</a></div>')

# ---- accounts for students
rep("if (!confirm('Add every Jamia student on the rosters to the people list?\\n\\nOne person is created per student, in the Student role of their campus, with their grade from the roster. Students already on the list are updated, not duplicated. Nobody gets a password yet - that is the next button.')) return;\n    window.toast('Reading the rosters...');",
    "window.toast('Checking the rosters...');")
rep("'<div class=\"small mute mt-2\">Each student signs in with the part of their address before the @ as the username, once a password is set. Use <b>Student passwords</b> to set temporary passwords for a whole campus at once.</div>';",
    "'<div class=\"small mute mt-2\">A student is given his account the moment he is added to a roster, so this only finds students who were added before their campus had a Student role. Each signs in with the username shown beside his name, once a password is set. Use <b>Student Passwords</b> to set temporary passwords for a whole campus at once.</div>';")
rep("title=\"Reads every Jamia roster and adds one person per student. Safe to run again: it only updates.\">Students from rosters</button>",
    "title=\"Makes an account for any student on a roster who has none, and puts right any account that has drifted from its roster line. Safe to run again.\">Check Student Accounts</button>")
rep("g('st').textContent = 'Students From the Rosters';", "g('st').textContent = 'Student Accounts';")
i = s.index("  function studentPwGo() {"); j = s.index("  function pwText() {")
s = s[:i] + """  /* The passwords are made here, in the browser, and only their sealed form is sent, 25 students at a time. */
  var STU_WORDS = ['Noor', 'Sabr', 'Adab', 'Shukr', 'Hikmah', 'Iman', 'Ilm', 'Amal', 'Husn', 'Barakah', 'Taqwa', 'Ihsan'];
  function stuTemp() { var r = new Uint32Array(2); crypto.getRandomValues(r); return STU_WORDS[r[0] % STU_WORDS.length] + '-' + (1000 + r[1] % 9000); }
  function studentPwGo() {
    var campus = g('spc').value, all = g('spall').checked;
    if (all && !confirm('Reset the password of EVERY student' + (campus ? ' at ' + campus : '') + '? They will all be signed out and need the new one.')) return;
    var btn = g('spgo'), stop = function (m) { btn.disabled = false; btn.textContent = 'Set Passwords'; g('sperr').textContent = m; g('sperr').hidden = false; };
    btn.disabled = true; btn.textContent = 'Working...'; g('sperr').hidden = true;
    api('getStudentsForPasswords', campus, all).then(function (r) {
      var list = (r.rows || []).map(function (x) { return Object.assign({ password: stuTemp() }, x); });
      if (!list.length) return stop(r.note || 'Nothing to do.');
      var done = [], at = 0;
      var step = function () {
        if (at >= list.length) return finish();
        var part = list.slice(at, at + 25);
        btn.textContent = 'Setting ' + (at + 1) + ' to ' + (at + part.length) + ' of ' + list.length + '...';
        Promise.all(part.map(function (x) { return JTM.pw.seal(x.password).then(function (sl) { return { email: x.email, clientSalt: sl.clientSalt, clientHash: sl.clientHash }; }); }))
          .then(function (sealed) { return api('setStudentPasswords', sealed); })
          .then(function () { done = done.concat(part); at += part.length; step(); })
          .catch(function (e) { if (done.length) { list = done; finish(' It stopped after ' + done.length + ' of them: ' + e.message); } else stop(e.message); });
      };
      var finish = function (extra) {
        S.pwList = done;
        g('sbody').innerHTML = '<div class="mb-2"><b>' + done.length + ' temporary password' + (done.length === 1 ? '' : 's') + ' set.</b> <span class="small mute">Hand these out now. Once this window closes they cannot be shown again. Each student is asked to choose his own password at the first sign-in.' + e2(extra || '') + '</span></div>' +
          '<table class="rl-t"><tr><th>Student</th><th>Grade</th><th>Username</th><th>Temporary password</th></tr>' + done.map(function (x) { return '<tr><td><b>' + e2(x.name) + '</b><div class="small mute">' + e2(x.campus || '') + '</div></td><td class="small">' + e2(yr(x.grade || '')) + '</td><td><code>' + e2(x.username) + '</code></td><td><code>' + e2(x.password) + '</code></td></tr>'; }).join('') + '</table>';
        g('sfoot').innerHTML = '<button type="button" class="btn btn-outline-dark me-auto" onclick="RLS.copyPw()">Copy List</button><button type="button" class="btn btn-outline-dark" onclick="RLS.printPw()">Print</button><button type="button" class="btn btn-dark" onclick="RLS.closePw()">Done</button>';
        loadCreds(function () { draw(); });
      };
      step();
    }).catch(function (e) { stop(e.message); });
  }
""" + s[j:]
rep("g('sfoot').innerHTML = '<button type=\"button\" class=\"btn btn-outline-dark\" onclick=\"RLS.close(\\'s\\')\">Cancel</button><button type=\"button\" id=\"rl_spgo\" class=\"btn btn-dark\" onclick=\"RLS.studentPwGo()\">Set passwords</button>';",
    "g('sfoot').innerHTML = '<button type=\"button\" class=\"btn btn-outline-dark\" onclick=\"RLS.close(\\'s\\')\">Cancel</button><button type=\"button\" id=\"rl_spgo\" class=\"btn btn-dark\" onclick=\"RLS.studentPwGo()\">Set Passwords</button>';")
rep("'The list appears once, here, for handing out - it cannot be read back afterwards. Students who already have a password are left alone unless you tick the box.</div>' +",
    "'The list appears once, here, for handing out. It cannot be read back afterwards. Students who already have a password are left alone unless you tick the box.</div>' +")
rep("function copyPw() { try { navigator.clipboard.writeText(pwText()); window.toast('Copied'); } catch (e) { window.prompt('Copy this list', pwText()); } }",
    "function copyPw() { var done = function () { window.toast('Copied'); }, old = function () { var ta = document.createElement('textarea'); ta.value = pwText(); ta.style.position = 'fixed'; ta.style.opacity = '0'; g('sbody').appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { window.toast('Select the list and copy it by hand.', true); } ta.remove(); };\n    try { navigator.clipboard.writeText(pwText()).then(done, old); } catch (e) { old(); } }")

# ---- people
rep("S.linked = !!(u && u.notes === D.stuNote);                                     // already a roster student: the roster leads",
    "S.linked = !!(u && u.onRoster);                                               // already a roster student: the roster line and the account move together")
rep("g('ustunote').textContent = S.linked ? 'On the ' + r.campus + ' ' + p + ' roster. A new name or year is changed on the roster too, and from there in the attendance sheets, announcements, assignments and the Gradebook.'\n      : on ? 'They join the roster like any other student: the attendance sheets, announcements, assignments and the Gradebook all pick them up from there.'",
    "g('ustunote').textContent = S.linked ? 'On the ' + r.campus + ' ' + p + ' roster. A new name or year is changed on the roster too, and with it in attendance, announcements, assignments and the Gradebook.'\n      : on ? 'They join the roster like any other student: attendance, announcements, assignments and the Gradebook all pick them up from there.'")
rep("!confirm('Change ' + S.user.email + ' to ' + q.email + '?\\n\\nTheir password and username, settings, planner, to-dos, requests, teaching-grid squares, Gradebook marks and Help reports all move to the new address. They stay signed in.')) return;",
    "!confirm('Change ' + S.user.email + ' to ' + q.email + '?\\n\\nEverything that is theirs stays theirs: password and username, settings, planner, to-dos, requests, teaching-grid squares and Gradebook marks. They stay signed in.')) return;")
rep("if (r && r.email && !S.user && !g('ustu').hidden) bits.push('username ' + r.email.split('@')[0]);", "if (r && r.username && !S.user) bits.push('username ' + r.username);")
rep("if (!confirm('Remove ' + email + '?\\n\\nEverything that is theirs goes with them: their sign-in, planner entries, to-dos, announcements and Action Center requests.\\n\\nA copy of what is removed is kept in the \"Removed Users Archive\" tab of the settings sheet.')) return;",
    "if (!confirm('Remove ' + email + '?\\n\\nEverything that is theirs goes with them: their sign-in, planner entries, to-dos, announcements and Action Center requests. A student stays on his roster; only the account goes.\\n\\nWho they were is kept in the record of changes.')) return;")
rep("      if (r && r.alerts) setTimeout(function () { window.toast('They are still the alert address in ' + r.alerts + ' place' + (r.alerts === 1 ? '' : 's') + ' (Monitors or Periods tab). Point those at someone else.', true); }, 600);\n", "")
rep("'<td class=\"small mute\">' + e2(u.email) + '</td>", "'<td class=\"small mute\">' + e2(/\\.student$/.test(u.email) ? u.username : u.email) + '</td>")

# ---- previews: the server remembers them, the page starts again
i = s.index("  /* ---- the two switches ---- */"); j = s.index("  /* THE LIST UNDER THE BOX.")
s = s[:i] + """  /* Opening the portal as a role: the server remembers the preview and the page starts again inside it. */
  function preview(role) { JTM.preview(role ? { role: role } : null); }
""" + s[j:]
i = s.index("  function previewUser(email) {"); j = s.index("  /* ---- LOOKING AT SOMEONE")
s = s[:i] + """  function previewUser(email) {
    var hit = email ? { email: email } : matchPerson(); if (!hit) return;
    var u = (S.pvUsers || []).filter(function (x) { return x.email === hit.email; })[0];
    JTM.preview({ user: hit.email }, (u && u.name) || hit.email);
  }
""" + s[j:]

# ---- the hierarchy is the Developer's to change
rep("'<button class=\"btn btn-sm btn-outline-dark ms-auto\" onclick=\"RLS.seed(false)\">Add the standard roles</button>' +\n      '<button class=\"btn btn-sm btn-dark\" onclick=\"RLS.newRole()\">+ New role</button></div>' +",
    "(D.canHierarchy ? '<button class=\"btn btn-sm btn-outline-dark ms-auto\" onclick=\"RLS.seed(false)\">Add The Standard Roles</button>' +\n      '<button class=\"btn btn-sm btn-dark\" onclick=\"RLS.newRole()\">+ New Role</button>' : '<span class=\"small mute ms-auto\">Only the Developer can change the hierarchy.</span>') + '</div>' +")
rep("'<td class=\"rl-drag\" title=\"Drag to reorder\">&#8942;&#8942;</td>' +", "'<td class=\"rl-drag\" title=\"Drag to reorder\">' + (D.canHierarchy ? '&#8942;&#8942;' : '') + '</td>' +")
rep("""'<td class="text-end text-nowrap"><button class="btn btn-sm btn-outline-dark" data-r="' + e2(r.role) + '" onclick="RLS.access(this.dataset.r)">Tabs</button> ' +""",
    """'<td class="text-end text-nowrap">' + (!D.canHierarchy ? '' : '<button class="btn btn-sm btn-outline-dark" data-r="' + e2(r.role) + '" onclick="RLS.access(this.dataset.r)">Tabs</button> ' +""")
rep("""'<button class="btn btn-sm btn-outline-danger" data-r="' + e2(r.role) + '" onclick="RLS.delRole(this.dataset.r)">Delete</button></td></tr>';""",
    """'<button class="btn btn-sm btn-outline-danger" data-r="' + e2(r.role) + '" onclick="RLS.delRole(this.dataset.r)">Delete</button>') + '</td></tr>';""")
rep("    if (window.Sortable && g('rows')) {", "    if (window.Sortable && g('rows') && D.canHierarchy) {")
rep("'<button class=\"btn btn-sm btn-outline-dark\" onclick=\"RLS.seed(true)\">Add test people</button>' +", "(D.canHierarchy ? '<button class=\"btn btn-sm btn-outline-dark\" onclick=\"RLS.seed(true)\">Add Test People</button>' : '') +")
rep("'<button class=\"btn btn-sm btn-dark\" onclick=\"RLS.newUser()\">+ New person</button></div>' +", "'<button class=\"btn btn-sm btn-dark\" onclick=\"RLS.newUser()\">+ New Person</button></div>' +")
rep("(students.length ? '<button class=\"btn btn-sm btn-outline-dark\" onclick=\"RLS.studentPw()\">Student passwords</button>' : '') +", "(students.length ? '<button class=\"btn btn-sm btn-outline-dark\" onclick=\"RLS.studentPw()\">Student Passwords</button>' : '') +")
rep("window.toast(withUsers ? (r.testUsers || 0) + ' test people added' : (r.rolesAdded || 0) + ' roles added, ' + (r.accessRows || 0) + ' access rows written');",
    "window.toast(withUsers ? (r.testUsers || 0) + ' test people added' : (r.rolesAdded || 0) + (r.rolesAdded === 1 ? ' role added' : ' roles added'));")
rep("// The sign-in switches (Logins, Roles Enforcement, Google Sign-In) are set on the Settings tab only, never here.\n", "")

# ---- the teaching grid sits inside this page; then tell the frame what to call
k = s.index("<!-- YEAR-END CLOSE")
s = s[:k] + '<div id="rl_teach" hidden>\n' + t.strip() + '\n</div>\n\n' + s[k:]
s = "<!-- ROLES & USERS: the hierarchy, what each role may open and do, the people and their sign-ins, looking at the portal\n     as someone else, the teaching grid, the close of the academic year and the alumni controls. -->\n" + s.rstrip() + "\n<script>JTM.page(JTM.NUM['Roles & Users'], { open: function () { RLS.open(); } });</script>\n"
io.open('src/views/roles.html', 'w', encoding='utf-8').write(s)
