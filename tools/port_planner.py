# One-time: carries the old Planner page into src/views/planner.html. The calendar libraries are loaded by the frame first (shell.js: SCRIPTS).
import io, re
s = io.open('/mnt/user-data/outputs/PlannerView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
def cut(start, end):
    """Removes from the line that starts with `start` up to (not including) the line that starts with `end`."""
    global s
    i = s.index(start); j = s.index(end, i); s = s[:i] + s[j:]
# the libraries come from /vendor, loaded by the frame
s = re.sub(r'<script src="https://cdn\.jsdelivr\.net[^"]*"></script>\n', '', s)
assert 'cdn.jsdelivr' not in s
# moving between pages is the frame's work
cut("  function go(n) {", "  /* The planner can start from data the page already has")
cut("  /* The planner can start from data the page already has", "  function initPlanner(preloaded) {")
rep("let PRIO = [], HBAD = 0, cal,", "let started = false, PRIO = [], HBAD = 0, cal,") if 'started' not in s[s.index('let PRIO'):s.index('let PRIO') + 400] else None
rep("if (!d) return $('planErr').textContent = 'Could not load planner data. Check the Events and Todos tabs.';", "if (!d) return $('planErr').textContent = 'The planner could not be loaded. Reload the page.';")
rep("function refreshPlanner(force) {   // re-reads the spreadsheet so edits made there show up here", "function refreshPlanner(force) {   // reads the planner again, so changes made elsewhere show up here")
rep("  function saveHistory() { GS().withSuccessHandler(alert).withFailureHandler(e => alert(e.message)).archiveNow(); }\n", "")
rep("Holidays come from the Holidays tab of your settings sheet. Events and tasks on these days still show as normal.", "Holidays are kept in Settings, Holidays. Entries and tasks on these days still show as normal.")
# the line about campus status is only for people who have that page
rep("$('tAlerts').innerHTML = !today ? '<span class=\"mute\">Campus status is live for today only.</span>' : !st.length ? '<span class=\"mute\">Campus status loading...</span>' : miss.length",
    "const noStatus = !$('b1') || $('b1').hidden; $('tAlerts').hidden = noStatus;\n    $('tAlerts').innerHTML = noStatus ? '' : !today ? '<span class=\"mute\">Campus status is live for today only.</span>' : !window.STAT ? '<span class=\"mute\">Campus status loading...</span>' : !st.length ? '<span class=\"mute\">Nothing is watched for your campuses yet.</span>' : miss.length")
rep("function drawHolidays() {   // from the Holidays tab; shown", "function drawHolidays() {   // from the holidays list (Settings); shown")
rep("managed in the Settings sheet", "managed in Settings") if "managed in the Settings sheet" in s else None
rep('<button class="btn btn-link btn-sm p-0" onclick="tdClear()">Clear completed (saved to Todo Archive)</button>', '<button class="btn btn-link btn-sm p-0" onclick="tdClear()">Clear Completed</button>')
rep("return alert('Add a title and a start date.');", "return toast('Add a title and a start date.', true);")
# the two questions the page asks before removing or moving use the portal's own card
rep("""    if (!confirm(scope === 'this' ? 'Delete only this occurrence?' : o.RRULE ? 'Delete the whole series?' : 'Delete this event?')) return;""",
    """    if (!(await JTM.confirm(scope === 'this' ? 'Only this one day is removed. The rest of the series stays.' : o.RRULE ? 'Every day of this repeating entry is removed.' : 'This entry is removed from the planner.', { title: scope === 'this' ? 'Delete only this occurrence?' : o.RRULE ? 'Delete the whole series?' : 'Delete this entry?', ok: 'Delete', danger: true }))) return;""")
rep("    if (!confirm('Move only this occurrence?')) return i.revert();", "    if (!(await JTM.confirm('Only this one day moves. The rest of the series stays where it is.', { title: 'Move only this occurrence?', ok: 'Move' }))) return i.revert();")
for fn in ['delEv', 'moved']:
    a = '  function ' + fn + '('; assert s.count(a) == 1, fn; s = s.replace(a, '  async function ' + fn + '(')
# Timed refreshes rest while nobody is using the portal (JTM.every in core.js), so an open, untouched page asks the server nothing.
rep("clearInterval(tickT); tickT = setInterval(() => { if (!document.hidden) refreshPlanner(); }, ms2); }", "if (tickT) tickT.stop(); tickT = JTM.every(() => { if (!$('pg2').hidden) refreshPlanner(); }, ms2); }   // only while the Planner is the page on screen; opening it reads it again anyway")
s = "<!-- THE PLANNER: the calendar, the day beside it and the to-do list. Carried over from the old portal by tools/port_planner.py. -->\n" + s.rstrip() + """
<script>
/* The frame opens the planner: the first time it builds the calendar, after that it reads it again. */
JTM.page(JTM.NUM['Planner'], {
  open: function () { if (!started) { started = true; initPlanner(); } else if (cal) { cal.updateSize(); refreshPlanner(true); } },
  warm: function () {}
});
</script>
"""
io.open('src/views/planner.html', 'w', encoding='utf-8').write(s)
left = [l for l in s.split('\n') if re.search(r'<\?|sheet|Sheet|Archive tab|deploy|Apps Script|google|alert\(|[^.]confirm\(|Events tab|Todos tab|Holidays tab|Settings tab', l) and not l.strip().startswith(('/*', '//', '*'))]
print(len(left)); [print('  ', l.strip()[:230]) for l in left[:20]]
