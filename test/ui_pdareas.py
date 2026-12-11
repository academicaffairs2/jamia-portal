# Personal Development areas, Campus Status lines that open their page, the account menu, the alumni badge. Needs: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await call(pg, 'addBatch', {'campus': 'Baltimore', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Zaid Omar'})
        # ---- Set Up on Personal Development
        await pg.click('#b7'); await pg.wait_for_selector('#pg7 [data-pg-tab="setup"]'); await pg.click('#pg7 [data-pg-tab="setup"]'); await pg.wait_for_selector('#pg7 [data-pda-row]')
        ok('Personal Development has a Set Up tab with the six areas, 180 points', await pg.locator('#pg7 [data-pda-row]').count() == 6 and '180' in await pg.inner_text('#pg7 [data-pda-total]'))
        await pg.click('#pg7 [data-pg="pda-add"]'); await pg.fill('#pg7 [data-pda-row="6"] [data-pda="label"]', 'Community Service'); await pg.fill('#pg7 [data-pda-row="6"] [data-pda="points"]', '20')
        await wait(pg, "/200/.test(document.querySelector('#pg7 [data-pda-total]').textContent)"); ok('the total follows as points are typed, and says when it is wrong', 'add up to 180' in await pg.inner_text('#pg7 [data-pda-total]'))
        await pg.click('#pg7 [data-pg="pda-save"]'); await wait(pg, "/must add up to 180/.test(document.getElementById('toast').textContent)"); ok('it will not save until they add up', True)
        await pg.fill('#pg7 [data-pda-row="0"] [data-pda="points"]', '10'); await wait(pg, "/180/.test(document.querySelector('#pg7 [data-pda-total].ok') && document.querySelector('#pg7 [data-pda-total]').textContent)")
        await pg.fill('#pg7 [data-pda-row="6"] [data-pda="days"]', 'Sat'); await shot(pg, 'p1-pd-setup')
        await pg.click('#pg7 [data-pg="pda-save"]'); await wait(pg, "/Saved/.test(document.getElementById('toast').textContent)")
        await pg.wait_for_selector('#pg7 [data-pda-row="6"]'); ok('saved, the new area stays on the list', await pg.input_value('#pg7 [data-pda-row="6"] [data-pda="label"]') == 'Community Service')
        # ---- Campus Status lines open their page
        await pg.click('#b1'); await pg.wait_for_selector('#grid .mrow.go')
        ok('Campus Status lists the new area', 'Community Service' in await pg.inner_text('#grid'))
        await pg.click('#grid .campus:has-text("Baltimore") .mrow.go:has-text("Madani Muzakara")')
        await wait(pg, "!document.getElementById('pg7').hidden && /Baltimore/.test((document.querySelector('#pg7 [data-pg-campus].on, #pg7 [data-pg-campus].active, #pg7 .on[data-pg-campus]')||{}).textContent||'')")
        ok('clicking a line opens Personal Development at that campus, on today\'s attendance', await pg.locator('#pg7 [data-pg-tab="take"].on, #pg7 [data-pg-tab="take"].active').count() >= 1)
        await pg.click('#b1'); await pg.wait_for_selector('#grid .mrow.go')
        await pg.click('#grid .campus:has-text("Houston") .mrow.go:has-text("Behavior")'); await wait(pg, "!document.getElementById('pg6').hidden")
        ok('and Behavior & Conduct opens its page', True)
        # ---- the account menu
        await pg.click('.whoami .pbtn'); t = await pg.inner_text('#peopleList')
        ok('the account menu no longer repeats the roles', 'Work as' not in t and 'Change my password' in t, t)
        ok('nothing went wrong', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser pd areas')
asyncio.run(main())
