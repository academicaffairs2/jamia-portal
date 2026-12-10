# One-time: carries the old Gradebook page into src/views/gradebook.html. Students now see a published column at once,
# so everything about the daily update, sending marks now, workbooks, the Drive folder and backups is taken out.
import io, re
s = io.open('/mnt/user-data/outputs/GradebookView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
def cut(a, b, new=''):
    global s
    i = s.index(a); j = s.index(b, i)
    s = s[:i] + new + s[j:]
rep("'<div><b>3. Students see them</b>After the daily update, or at once with Send to Students Now.</div></div>' +", "'<div><b>3. Students see them</b>At once, for every column that is published.</div></div>' +")
cut("  function sendBar() {", "  function sendNow(btn) {", "  function sendBar() { return ''; }                                       // students see a published column at once: there is nothing to send\n")
rep("for=\"gb_ip\">Published: students see this column and their mark at the next update</label>", "for=\"gb_ip\">Published: students see this column and their mark</label>")
rep("say(it.published ? 'Published: students see it at the next update, or use Send to Students Now' : 'Hidden from students');", "say(it.published ? 'Published: students see it now' : 'Hidden from students');")
rep("'<button class=\"btn btn-outline-dark btn-sm\" onclick=\"GBK.fresh()\">Work Out Now</button>';", "'';")
rep("(own ? 'Your marks appear here after your teachers publish them. The page updates once a day.' : 'Marks appear after an item is published and the daily update has run.')", "(own ? 'Your marks appear here as soon as your teachers publish them.' : 'Marks appear here once a column is published.')")
rep("'<span class=\"small mute\">' + (p.live ? 'Worked out just now' : 'Updated ' + h(when(p.as))) + '</span></div>' +", "'<span class=\"small mute\">As it stands now</span></div>' +")
rep("    if (S.D.canSetup) el('top').innerHTML = '<button class=\"btn btn-outline-dark btn-sm\" onclick=\"GBK.rebuild(this)\">Update Now</button>';\n", "")
rep("h(d.term) + '. Figures from the daily update' + (d.last ? ' of ' + h(when(d.last)) : ' (it has not run yet)') + '.</div>';", "h(d.term) + '. Figures as they stand now.</div>';")
# the set-up card: no update hour, the year is held by the close of the year, no workbooks, folder or backups
cut("        '<div class=\"frow\"><label>Student pages update at (hour, 0 to 23)</label>", "        '<div class=\"frow\"><label>Letter grades (optional)</label>'",
    "        '<div class=\"frow\"><label>Academic year</label><div class=\"form-control form-control-sm\" style=\"background:var(--soft)\">' + h(d.year) + '</div><div class=\"help\">The year changes only when the academic year is closed (Roles &amp; Users, Close The Academic Year). Each year starts with empty columns; last year\\'s marks are kept.</div></div>' +\n")
cut("      '<div><div class=\"fw-bold mb-1\">Workbooks</div>'", "        '<div class=\"small mute mt-2\">Subjects are placed on the teaching grid:",
    "      '<div><div class=\"fw-bold mb-1\">Saving</div><div class=\"small mute\">Marks are kept in the portal\\'s own database. Students see a column the moment it is published, and every change to a mark is kept in the class\\'s history.</div>' +\n        '<div class=\"d-flex flex-wrap gap-2 mt-2\"><button class=\"btn btn-dark btn-sm\" onclick=\"GBK.setSave(this)\">Save Gradebook Set-up</button></div>' +\n")
rep("/* Runs f once every mark typed so far has reached the sheet: sending marks to students, or removing a column, must not overtake a save. */", "/* Runs f once every mark typed so far has been saved: removing a column must not overtake a save. */")
rep("the same sums as gbCalc_ in Gradebook.gs (t37.js holds the two to the same answers)", "the same sums as calc in worker/mod/gradebook.mjs (test/calc.mjs holds the two to the same answers)")
rep("reports, exam scores and the gradebook workbook.", "reports, exam scores and the gradebook.")
rep("// refused: the cells go back to what the sheet holds", "// refused: the cells go back to what was saved")
# The cursor goes to the first box only if the person has not already put it somewhere (a slow phone could pull it away mid-word).
rep("setTimeout(function () { var i = el('gname'); if (i) i.focus(); }, 60);", "JTM.focusSoon(el('gname'), 60);")
s = "<!-- THE GRADEBOOK: classes, the marks grid, marks to enter, a student's page, the campus overview and the set-up card.\n     It usually sits inside Islamic Studies (beside Assignments); on its own page only for someone without that page. -->\n" + s.rstrip() + \
    "\n<script>JTM.page(JTM.NUM['Gradebook'], { open: function () { GBK.open(); }, warm: function () { GBK.warm(); } });</script>\n"
io.open('src/views/gradebook.html', 'w', encoding='utf-8').write(s)
left = [l for l in s.split('\n') if re.search(r'daily update|Send to Students|workbook|Drive folder|Apps Script|\bsheet\b', l) and not l.strip().startswith(('/*', '//', '*'))]
print(len(left)); [print('  ', l.strip()[:200]) for l in left[:12]]
