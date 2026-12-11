#!/usr/bin/env python3
"""Every script inside every page file must at least be readable by a JavaScript engine: python3 tools/check_views.py
A page whose script has a slip in it would otherwise only show when someone opens that page."""
import io, re, glob, subprocess, tempfile, os, sys
bad = 0; n = 0
for f in sorted(glob.glob('src/views/*.html') + glob.glob('src/*.html')):
    s = io.open(f, encoding='utf-8').read()
    for i, m in enumerate(re.finditer(r'<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>', s, re.S)):
        n += 1
        with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as t: t.write(m.group(1)); name = t.name
        r = subprocess.run(['node', '--check', name], capture_output=True, text=True); os.unlink(name)
        if r.returncode: bad += 1; print('FAIL', f, 'script', i + 1, r.stderr.strip().split('\n')[-1][:200])
# Every page file's styles are live at once, once that file has been opened. Two files anchoring rules on the same class name
# would restyle each other's pages (the report card once did that to Behavior & Conduct), so each name belongs to one file.
import itertools
SHARED = {frozenset(['help.html', 'islamic.html']): {'is-sub', 'is-subs'}, frozenset(['planner.html', 'settings.html']): {'catrow'}}   # the same rule on purpose
defs = {}
for f in sorted(glob.glob('src/views/*.html')):
    css = re.sub(r'/\*.*?\*/', '', ' '.join(re.findall(r'<style>(.*?)</style>', io.open(f, encoding='utf-8').read(), re.S)), flags=re.S)
    defs[os.path.basename(f)] = set(m.group(1) for sel in re.findall(r'([^{}]+)\{', css) for part in sel.split(',') for m in [re.match(r'\s*\.([A-Za-z][\w-]*)', part)] if m)
for a, b in itertools.combinations(sorted(defs), 2):
    n += 1; clash = (defs[a] & defs[b]) - SHARED.get(frozenset([a, b]), set())
    if clash: bad += 1; print('FAIL', a, 'and', b, 'both style', ', '.join(sorted(clash)[:8]))
print('page scripts: %d passed, %d failed' % (n - bad, bad))
sys.exit(1 if bad else 0)
