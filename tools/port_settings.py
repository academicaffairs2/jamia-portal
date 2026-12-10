# One-time: carries the old Settings page into src/views/settings.html.
import io, re
s = io.open('/mnt/user-data/outputs/SettingsView.html', encoding='utf-8').read()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:90])
    s = s.replace(a, b)
left = [l for l in s.split('\n') if re.search(r'<\?|sheet|Sheet|deploy|Apps Script|google|alert\(|[^.]confirm\(|prompt\(|Archive|archLast|d\.url|Bridge|Evaluation Form|Progress Report|Drive|folder|Status Check|Digest|email|Email', l)]
print(len(left)); [print('  ', l.strip()[:260]) for l in left[:60]]
