# One-time: carries the old Action Center page into src/views/action.html.
import io, re
s = io.open('/mnt/user-data/outputs/ActionView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
rep("Your email is not on the Users list, so there is nothing addressed to you yet. Ask your Principal: they will escalate it and get you added.", "You are not on the people list yet, so there is nothing addressed to you. Ask your Principal. They will escalate it and get it taken care of.")
rep("return window.toast('Add your email in Roles and Users first', true);", "return window.toast('You are not on the people list yet. Ask your Principal. They will escalate it and get it taken care of.', true);")
s = "<!-- THE ACTION CENTER. Carried over from the old portal by tools/port_action.py. -->\n" + s.rstrip() + "\n<script>JTM.page(JTM.NUM['Action Center'], { open: ACT.open, warm: ACT.warm });</script>\n"
io.open('src/views/action.html', 'w', encoding='utf-8').write(s)
