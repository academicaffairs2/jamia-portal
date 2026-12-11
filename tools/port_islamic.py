# One-time: carries the old Islamic Studies page into src/views/islamic.html. Attendance is the portal's own now (PER, below it).
import io, re
s = io.open('/mnt/user-data/outputs/IslamicView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
rep("<div class=\"mute\">Re-paste PeriodsView.html and Index.html, then deploy a new version.</div>", "<div class=\"mute\">Reload the page. If it keeps happening, ask your Principal. They will escalate it and get it taken care of.</div>")
# The cursor goes to the first box only if the person has not already put it somewhere (a slow phone could pull it away mid-word).
rep("setTimeout(() => $i('a_title').focus(), 250);", "JTM.focusSoon($i('a_title'), 250);")
# Timed refreshes rest while nobody is using the portal (JTM.every in core.js), so an open, untouched page asks the server nothing.
rep("  setInterval(() => { const pg = $i('subs').closest('div[id^=\"pg\"]');", "  JTM.every(() => { const pg = $i('subs').closest('div[id^=\"pg\"]');")
s = "<!-- ISLAMIC STUDIES: subjects and books, class attendance, assignments, and the Gradebook beside them. -->\n" + s.rstrip() + \
    "\n<script>JTM.page(JTM.NUM['Islamic Studies'], { open: function () { ISV.open(); }, warm: function () { ISV.warm(); } });</script>\n"
io.open('src/views/islamic.html', 'w', encoding='utf-8').write(s)
left = [l for l in s.split('\n') if re.search(r'sheet|Sheet|settings sheet|Periods tab|deploy|Apps Script|google', l) and not l.strip().startswith(('/*', '//', '*'))]
print(len(left)); [print('  ', l.strip()[:220]) for l in left[:12]]
