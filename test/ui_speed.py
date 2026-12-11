# Speed: the Developer's Speed screen, timed refreshes that rest when nobody is using the portal, and a student's tier
# asked for once at sign-in. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
def watch(pg):
    pg.asked = []
    def got(r):
        if '/api/' not in r.url: return
        try: fn = r.url.split('/api/open/')[1] if '/api/open/' in r.url else json.loads(r.request.post_data or '{}').get('fn', '?')
        except Exception: fn = '?'
        pg.asked.append((fn, r.headers.get('x-jtm-cost') or ''))
    pg.on('response', got)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1366, 820); watch(pg)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        costs = [c for f, c in pg.asked if c]
        ok('every answer says what it cost', len(costs) >= 5 and all(len(c.split(';')) == 5 and all(x.isdigit() for x in c.split(';')) for c in costs), costs[:3])
        await call(pg, 'featureList'); one = [c for f, c in pg.asked if f == 'featureList' and c]
        ok('a request that needs nothing of its own makes one journey to the database', bool(one) and int(one[-1].split(';')[1]) == 1, one)
        # the Speed screen
        await pg.click('#b18'); await pg.wait_for_selector('#db_body'); await pg.click('[data-db-mode="speed"]'); await pg.wait_for_selector('#db_body .db-grid')
        text = await pg.inner_text('#db_body')
        ok('the Speed screen lists the requests this tab made', 'boot' in text and 'Whole wait, typical' in text and 'Journeys to the database' in text, text[:200])
        ok('and says where they ran, in plain words', 'The server code ran:' in text and 'undefined' not in text and 'NaN' not in text, text[:400])
        await pg.click('[data-db="sp-clear"]'); await pg.wait_for_selector('#db_body .db-empty')
        ok('Start Again empties it', 'Nothing measured yet' in await pg.inner_text('#db_body'))
        await pg.evaluate("go(2)"); await pg.wait_for_timeout(1200); await pg.click('#b18'); await pg.click('[data-db-mode="speed"]'); await pg.click('[data-db="sp-refresh"]'); await pg.wait_for_selector('#db_body .db-grid')
        ok('and Refresh shows what was asked since', 'getPlanner' in await pg.inner_text('#db_body'))
        over = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth"); ok('nothing spills off the side', over <= 0, over)
        # timed refreshes rest when the person is away, and catch up when they come back
        await pg.evaluate("window.__n = 0; window.__t = JTM.every(function () { window.__n++; }, 5000)")
        await pg.mouse.move(200, 200); await pg.wait_for_timeout(11500)
        n1 = await pg.evaluate("__n"); ok('a timed refresh runs while the portal is in use', n1 >= 1, n1)
        await pg.evaluate("window.__real = window.idleMs; window.idleMs = function () { return 600000; }")      # ten untouched minutes
        for _ in range(12):                                                 # let the quiet loading of the other pages finish first
            k = len(pg.asked); await pg.wait_for_timeout(5000)
            if len(pg.asked) == k: break
        n1 = await pg.evaluate("__n"); seen = len(pg.asked); await pg.wait_for_timeout(11500)
        n2 = await pg.evaluate("__n"); ok('and rests once the person has been away', n2 == n1, (n1, n2))
        ok('an untouched portal asks the server nothing', len(pg.asked) == seen, pg.asked[seen:])
        ok('a page meant to be watched keeps going for twenty minutes', await pg.evaluate("JTM.awake(20 * 60000) && !JTM.awake()"))
        await pg.evaluate("window.idleMs = window.__real"); await pg.mouse.move(300, 300); await pg.wait_for_timeout(6500)
        n3 = await pg.evaluate("__n"); ok('and catches up within seconds of them coming back', n3 > n2, (n2, n3))
        await pg.evaluate("__t.stop()"); await pg.wait_for_timeout(6000); ok('a stopped refresh stays stopped', await pg.evaluate("__n") == n3)
        # a student's tier is asked for once when the portal opens
        st = await new_page(b, 390, 800, is_mobile=True, has_touch=True); watch(st)
        await sign_in(st, 'ali.khan', 'Student-Pass-1'); await portal_open(st); await st.wait_for_selector('#whoami .tierbtn', timeout=15000); await st.wait_for_timeout(3000)
        asked = [f for f, c in st.asked if f == 'rpMine']
        ok('a student sees his tier card, from one question to the server', len(asked) == 1, asked)
        ok('no script errors', not pg.errs and not st.errs, (pg.errs + st.errs)[:4])
        await b.close()
    done('browser speed')
asyncio.run(main())
