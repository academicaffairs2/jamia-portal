# One-time: carries the old Announcements page into src/views/announcements.html.
import io, re
s = io.open('/mnt/user-data/outputs/AnnouncementsView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
rep("  function deletePost(", "  async function deletePost(")
rep("    if (!confirm('Delete this announcement? It is also removed from the Planner.')) return;", "    if (!(await JTM.confirm('It is also removed from the Planner of everyone it reached.', { title: 'Delete this announcement?', ok: 'Delete', danger: true }))) return;")
# The cursor goes to the first box only if the person has not already put it somewhere (a slow phone could pull it away mid-word).
rep("setTimeout(function () { g('title').focus(); }, 250);", "JTM.focusSoon(g('title'), 250);")
# Timed refreshes rest while nobody is using the portal (JTM.every in core.js), so an open, untouched page asks the server nothing.
rep("  setInterval(function () { var pg = document.getElementById('pg10');", "  JTM.every(function () { var pg = document.getElementById('pg10');")
s = "<!-- ANNOUNCEMENTS. Carried over from the old portal by tools/port_announcements.py. -->\n" + s.rstrip() + "\n<script>JTM.page(JTM.NUM['Announcements'], { open: ANN.open, warm: ANN.warm });</script>\n"
io.open('src/views/announcements.html', 'w', encoding='utf-8').write(s)
