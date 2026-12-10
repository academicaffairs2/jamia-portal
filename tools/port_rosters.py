# One-time: carries the old Rosters page into src/views/rosters.html with its wording changed for the new system.
import io
s = io.open('/mnt/user-data/outputs/RosterView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:80])
    s = s.replace(a, b)
LEAD_ED = "Every change is saved at once and reaches the attendance forms, the gradebook and the student's account by itself. Use Edit to change a name or grade, or to turn a student off (this hides him from the attendance forms but keeps his history)."
JS_LEAD = "'" + LEAD_ED.replace("'", "\\'") + "'"
rep('<div class="mb-3"><div class="eyebrow">ROSTERS</div><h2', '<div class="mb-3"><h2')
rep('<div class="small mute" id="rLead">Read live from your roster sheets. Every change is written to the roster and the attendance sheets immediately. Use Edit to change a name or grade, or to turn a student off (this hides them from the attendance forms but keeps their history).</div>',
    '<div class="small mute" id="rLead">' + LEAD_ED.replace("'", "&#39;") + '</div>')
rep("ed ? 'Read live from your roster sheets. Every change is written to the roster and the attendance sheets immediately. Use Edit to change a name or grade, or to turn a student off (this hides them from the attendance forms but keeps their history).'\n      : 'Read live from the roster sheets. Your role can look at the rosters but not change them.';",
    "ed ? " + JS_LEAD + "\n      : 'Your role can look at the rosters but not change them.';")
rep("|| '<p class=\"mute\">No rosters are listed. Add rows in the Rosters tab of the settings sheet.</p>';", "|| '<p class=\"mute\">There are no rosters for your campus yet. Ask your Principal. They will escalate it and get it taken care of.</p>';")
rep("<td class=\"nm\">' + esc(x.s.name) + '</td><td class=\"mute small\">' + esc(x.s.grade) + '</td>'",
    "<td class=\"nm\">' + esc(x.s.name) + '</td><td class=\"mute small sid\">' + esc(x.s.id || '') + '</td>'")
rep("<div><span>Programme</span><span>' + esc(hit.program) + '</span></div>", "<div><span>Programme</span><span>' + esc(hit.program) + '</span></div>' + (hit.s.id ? '<div><span>Student ID</span><span>' + esc(hit.s.id) + '</span></div>' : '') + '")
rep("Each one goes on the roster, shows on the attendance forms and gets a portal account.", "Each one goes on the roster, shows on the attendance forms and gets a portal account" + "' + (/^jamia$/i.test(p.program) ? ' and a Student ID' : '') + '.")
rep("(/^jamia$/i.test(r.program) ? '<li>Each gets his Student ID the next time the roster sheet is opened.</li>' : '') +", "(r.ids ? '<li>Each has his Student ID already. It shows beside his name on the roster.</li>' : '') +")
rep("(r.accounts === null ? '<li>' + esc(r.note || 'Their accounts follow within the hour.') + '</li>'", "(r.accounts === null ? '<li>' + esc(r.note || 'No student accounts are made for this roster.') + '</li>'")
rep("if (!name) return alert('Enter a name.');", "if (!name) return toast('Enter a name.', true);")
rep("fail = e => { busy(false); alert(e.message); };", "fail = e => { busy(false); toast(e.message, true); };")
rep("""      const n = r && r.moved && r.moved.total, sk = (r && r.moved && r.moved.skipped) || [];
      rosterChanged((n ? 'Saved. ' + n + ' attendance cell' + (n === 1 ? '' : 's') + ' updated too.' : 'Saved.') + (sk.length ? ' Another student of this campus has the same name, so these were not changed - check them by hand: ' + sk.join('; ') : ''), !!sk.length);
""", "      rosterChanged('Saved.');\n")
rep("    const q = { campus: RE.c, program: RE.p, row: s.row, oldName: s.name, name, grade, oldGrade: s.grade, active: $('rActive').checked, propagate: changed };   // a new name or grade always follows into the attendance sheets",
    "    const q = { campus: RE.c, program: RE.p, row: s.row, oldName: s.name, name, grade, active: $('rActive').checked };")
rep("    const s = RE.s, changed = name !== s.name || grade !== s.grade;\n", "    const s = RE.s;\n")
rep("(p.url ? '<a class=\"small\" href=\"' + esc(p.url) + '\" target=\"_blank\" rel=\"noopener\">Open sheet</a>' : '') +\n", "\n")
rep("  .rt .act { width:3.2rem; } .rt .ed { width:4.5rem; text-align:right; }", "  .rt .act { width:3.2rem; } .rt .ed { width:4.5rem; text-align:right; } .rt .sid { white-space:nowrap; font-variant-numeric:tabular-nums; }")
# ID cards for the engraver, from the Jamia roster of a campus
rep("""(ed ? '<span class="ms-auto d-flex gap-1"><button class="btn btn-outline-dark btn-sm" onclick="rbOpen(' + ci + ',' + pi + ')"' + (p.error ? ' disabled' : '') + '>Add A Batch</button>""",
    """(ed ? '<span class="ms-auto d-flex flex-wrap gap-1 justify-content-end">' + (p.program === 'Jamia' ? '<button class="btn btn-outline-dark btn-sm" onclick="rCards(' + ci + ', this)" title="Makes the engraving files for a student\\'s ID card, and lists who still needs one.">ID Cards</button>' : '') + '<button class="btn btn-outline-dark btn-sm" onclick="rbOpen(' + ci + ',' + pi + ')"' + (p.error ? ' disabled' : '') + '>Add A Batch</button>""")
rep("  function rGrades(p, cur) {", """  function rCards(ci, btn) {
    const campus = RD.campuses[ci].campus; btn.disabled = true;
    JTM.lib('idcard').then(function () { btn.disabled = false; IDC.open(campus); }, function (e) { btn.disabled = false; toast((e && e.message) || 'The card maker could not be loaded.', true); });
  }
  function rGrades(p, cur) {""")
rep("</script>", "  JTM.page(JTM.NUM['Rosters'], { open: function () { loadRosters(); }, warm: function () { loadRosters(false, true); } });\n</script>")
s = "<!-- THE ROSTERS PAGE: every campus's students by programme and year. Edit one, add one, or add a whole batch. -->\n" + s
io.open('src/views/rosters.html', 'w', encoding='utf-8').write(s)
