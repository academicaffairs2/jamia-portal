# One-time: carries the old Announcements page into src/views/announcements.html.
import io, re
s = io.open('/mnt/user-data/outputs/AnnouncementsView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
rep("  function deletePost(", "  async function deletePost(")
rep("    if (!confirm('Delete this announcement? It is also removed from the Planner.')) return;", "    if (!(await JTM.confirm('It is also removed from the Planner of everyone it reached.', { title: 'Delete this announcement?', ok: 'Delete', danger: true }))) return;")
s = "<!-- ANNOUNCEMENTS. Carried over from the old portal by tools/port_announcements.py. -->\n" + s.rstrip() + "\n<script>JTM.page(JTM.NUM['Announcements'], { open: ANN.open, warm: ANN.warm });</script>\n"
io.open('src/views/announcements.html', 'w', encoding='utf-8').write(s)
