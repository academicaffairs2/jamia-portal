# Which server calls does an old page make? python3 tools/calls.py RolesView [more views]
# Reads the names the old portal registered (API_RULES_ in Auth.gs) and looks for each one in the page.
import io, re, sys
O = '/mnt/user-data/outputs/'
auth = io.open(O + 'Auth.gs', encoding='utf-8').read()
i = auth.index('const API_RULES_'); j = auth.index('return r;', i)
names = sorted(set(re.findall(r"'([A-Za-z_][A-Za-z0-9_]*)'", auth[i:j])) - {'session', 'owner', 'view', 'edit'})
names += ['login', 'logout', 'changePassword', 'boot', 'warm', 'getLoginState']
for v in sys.argv[1:]:
    s = io.open(O + v + '.html', encoding='utf-8').read()
    used = [n for n in names if re.search(r'\.' + n + r'\(', s)]
    print(v + ': ' + ', '.join(used))
