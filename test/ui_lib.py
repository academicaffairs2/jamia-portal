# What the browser walks share: a page that records every error, and the pass/fail count.
import asyncio, json, sys
from playwright.async_api import async_playwright
BASE = 'http://localhost:8788'
SECRET = 'local-test-secret-phrase'
passed = failed = 0
def ok(name, cond, extra=''):
    global passed, failed
    if cond: passed += 1
    else:
        failed += 1; print('FAIL', name, str(extra)[:700])
def done(label):
    print('%s: %d passed, %d failed' % (label, passed, failed))
    if failed: sys.exit(1)
async def new_page(browser, width=1280, height=820, **kw):
    ctx = await browser.new_context(viewport={'width': width, 'height': height}, **kw)
    pg = await ctx.new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: pg.errs.append('console: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)   # a refusal from the server is logged by the browser; files that fail are caught below
    pg.on('requestfailed', lambda r: pg.errs.append('requestfailed: ' + r.url))
    pg.on('response', lambda r: pg.errs.append('http %d: %s' % (r.status, r.url)) if r.status >= 400 and '/api/' not in r.url else None)
    pg.calls = []                                                           # the last server calls, for the report when a wait runs out
    def asked(r):
        if '/api/' in r.url: pg.calls.append('> ' + (r.post_data or '')[:60]); del pg.calls[:-14]
    def answered(r):
        if '/api/' in r.url: pg.calls.append('< %d %s' % (r.status, (r.request.post_data or '')[:40])); del pg.calls[:-14]
    pg.on('request', asked); pg.on('response', answered)
    return pg
async def sign_in(pg, user, password):
    await pg.goto(BASE); await pg.wait_for_selector('#lg_wrap.on #lg_in:not([hidden])')
    await pg.fill('#lg_user', user); await pg.fill('#lg_pass', password); await pg.click('#lg_go')
async def wait(pg, expr, timeout=15000):
    # The page's security policy forbids eval, which Playwright's own wait_for_function relies on. This asks from outside instead.
    t = 0; last = ''
    while t < timeout:
        try:
            if await pg.evaluate(expr): return True
        except Exception as e:
            last = str(e)                                               # the page is between two drawings: ask again
        await pg.wait_for_timeout(60); t += 60
    seen = ''
    try: seen = await pg.evaluate("JSON.stringify({ toast: (document.getElementById('toast') || {}).innerText, open: [].map.call(document.querySelectorAll('.modal.show, #jtmAsk'), function (m) { return m.id; }), busy: [].map.call(document.querySelectorAll('button:disabled'), function (b) { return b.id || b.textContent; }).slice(0, 6) })")
    except Exception: pass
    raise Exception('waited too long for: ' + expr[:200] + ' ' + last[:200] + ' | screen: ' + seen[:500] + ' | calls: ' + str(getattr(pg, 'calls', [])) + ' | errors: ' + str(getattr(pg, 'errs', [])[:5]))
async def portal_open(pg):
    try:
        await wait(pg, "!document.body.classList.contains('booting') && !!window.ME", 20000)
    except Exception as e:
        # say what the screen was showing, so a stall can be told from a slow machine
        st = await pg.evaluate("JSON.stringify({ body: document.body.className, me: !!window.ME, wrap: (document.getElementById('lg_wrap') || {}).className, text: (document.getElementById('lg_wrap') || {}).innerText, go: (document.getElementById('lg_go') || {}).disabled })")
        raise Exception(str(e) + ' | screen: ' + st[:900] + ' | errors: ' + str(pg.errs[:5]))
async def toast_text(pg):
    return await pg.evaluate("(function(){var t=document.getElementById('toast');return t&&t.classList.contains('show')?t.firstChild.textContent:''})()")

async def fresh_site(pg, password='Developer-Pass-1'):
    """Sets a clean local copy up through the set-up card and waits for the portal."""
    await pg.goto(BASE); await pg.wait_for_selector('#lg_wrap.on #lg_su:not([hidden])')
    await pg.fill('#lg_su_code', SECRET); await pg.fill('#lg_su_name', 'Dev One'); await pg.fill('#lg_su_user', 'dev'); await pg.fill('#lg_su_mail', 'dev@example.test')
    await pg.fill('#lg_su_new', password); await pg.fill('#lg_su_new2', password); await pg.click('#lg_sugo')
    await portal_open(pg)
async def call(pg, fn, *args):
    """Asks the server as the signed-in person, from inside the page."""
    return await pg.evaluate("([fn, args]) => api.apply(null, [fn].concat(args))", [fn, list(args)])
async def set_password(pg, email, password):
    """As the signed-in administrator: gives someone a password they need not change."""
    return await pg.evaluate("([e, p]) => JTM.pw.seal(p).then(s => api('setUserPassword', e, s, '', false))", [email, password])
async def shot(pg, name):
    await pg.wait_for_timeout(350); await pg.screenshot(path='/tmp/shots/' + name + '.png')
