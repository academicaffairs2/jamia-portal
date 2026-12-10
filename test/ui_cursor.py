# Forms on a slow device: the cursor is never pulled out of a box the person has started in, and a form asked to close or
# open while it is fading does so. Needs a clean local copy: sh test/serve.sh
# (Found on 10 Dec: on a slow device the sign-in card and the New forms moved the cursor to their first box late,
#  so a password could land in the username box.)
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def active(pg):
    return await pg.evaluate("(document.activeElement || {}).id || ''")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1280, 820)
        # the set-up card: start in the name box at once, and stay there
        await pg.goto(BASE); await pg.wait_for_selector('#lg_wrap.on #lg_su:not([hidden])')
        await pg.focus('#lg_su_name'); await pg.wait_for_timeout(500)
        ok('the set-up card leaves the cursor where the person put it', await active(pg) == 'lg_su_name', await active(pg))
        await pg.reload(); await pg.wait_for_selector('#lg_wrap.on #lg_su:not([hidden])'); await pg.wait_for_timeout(500)
        ok('and puts it in the first box when they have not started', await active(pg) == 'lg_su_code', await active(pg))
        await fresh_site(pg)
        # the sign-in card, on a second browser
        q = await new_page(b, 390, 800, is_mobile=True, has_touch=True)
        await q.goto(BASE); await q.wait_for_selector('#lg_wrap.on #lg_in:not([hidden])')
        await q.focus('#lg_pass'); await q.wait_for_timeout(500)
        ok('the sign-in card leaves the cursor in the password box', await active(q) == 'lg_pass', await active(q))
        await q.reload(); await q.wait_for_selector('#lg_wrap.on #lg_in:not([hidden])'); await q.wait_for_timeout(500)
        ok('and starts in the username box otherwise', await active(q) == 'lg_user', await active(q))
        # a new announcement
        await pg.click('#b10'); await pg.wait_for_selector('#an_root'); await wait(pg, "!document.querySelector('#an_body .skel')")
        await pg.click('#an_root button:has-text("New")'); await pg.wait_for_selector('#an_m.show')
        await pg.focus('#an_msg'); await pg.wait_for_timeout(600)
        ok('a new announcement leaves the cursor in the message', await active(pg) == 'an_msg', await active(pg))
        await pg.evaluate("ANN.cancel()"); await wait(pg, "!document.getElementById('an_m').classList.contains('show')")
        await pg.click('#an_root button:has-text("New")'); await pg.wait_for_selector('#an_m.show'); await pg.wait_for_timeout(600)
        ok('and starts in the title otherwise', await active(pg) == 'an_title', await active(pg))
        await pg.evaluate("ANN.cancel()"); await wait(pg, "!document.getElementById('an_m').classList.contains('show')")
        # a form asked to close while it is still fading in (Save pressed at once): it used to stay open, and a second press saved twice
        await pg.click('#b2'); await pg.wait_for_selector('#pg2 .fc-daygrid-day')
        await pg.evaluate("openEv(null, { start: new Date(), end: null, allDay: true }); document.getElementById('eTitle').value = 'Quick save'; document.getElementById('eSave').click()")
        await wait(pg, "!document.getElementById('evModal').classList.contains('show')", 6000); await pg.wait_for_timeout(900)
        ok('a form saved the instant it opens still closes, and saves once', len([e for e in (await call(pg, 'getPlanner'))['events'] if e['Title'] == 'Quick save']) == 1)
        # and one asked to open while it is still fading out
        await pg.evaluate("openEv(null, { start: new Date(), end: null, allDay: true })"); await pg.wait_for_selector('#evModal.show'); await pg.wait_for_timeout(900)
        await pg.evaluate("(function () { var m = bootstrap.Modal.getInstance(document.getElementById('evModal')); m.hide(); m.show(); })()"); await pg.wait_for_timeout(1500)
        ok('a form asked to open while it is fading out opens', await pg.evaluate("document.getElementById('evModal').classList.contains('show')"))
        await pg.evaluate("(function () { var m = bootstrap.Modal.getInstance(document.getElementById('evModal')); m.show(); m.hide(); m.show(); m.hide(); })()"); await pg.wait_for_timeout(1500)
        ok('and the last request wins', not await pg.evaluate("document.getElementById('evModal').classList.contains('show')"))
        ok('no script errors', not pg.errs and not q.errs, (pg.errs + q.errs)[:4])
        await b.close()
    done('browser cursor')
asyncio.run(main())
