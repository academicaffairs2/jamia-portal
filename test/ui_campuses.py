# Adding a campus from Settings, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await pg.click('#b3'); await pg.wait_for_selector('#cp_card:not([hidden]) #cp_go')
        t = await pg.inner_text('#cp_card'); ok('Settings has a Campuses card listing the four campuses', all(x in t for x in ['Houston', 'Baltimore', 'Sacramento', 'Chicago', 'JTM-101']) and await pg.input_value('#cp_no') == '105', t[:400])
        ok('Chicago offers its missing roles', await pg.locator('#cp_card [data-cp="Chicago"] [data-cp-roles]').count() == 1)
        await pg.fill('#cp_name', 'Dallas'); await pg.check('#cp_h'); await pg.click('#cp_go')
        ok('the first click asks to be sure', 'Click Again' in await pg.inner_text('#cp_go'))
        await pg.click('#cp_go'); await wait(pg, "/Dallas added/.test(document.getElementById('toast').textContent)")
        await pg.wait_for_selector('#cp_card [data-cp="Dallas"]')
        t = await pg.inner_text('#cp_card [data-cp="Dallas"]'); ok('Dallas is listed with its ID number, both rosters and six roles', 'JTM-105' in t and 'Jamia' in t and 'Hifz' in t and '6' in t, t)
        await pg.click('#cp_card [data-cp="Chicago"] [data-cp-roles]'); await wait(pg, "/6 roles added for Chicago/.test(document.getElementById('toast').textContent)")
        ok('Chicago gets its roles', await pg.locator('#cp_card [data-cp="Chicago"] [data-cp-roles]').count() == 0)
        await shot(pg, 'c1-campuses')
        await pg.reload(); await portal_open(pg); await pg.click('#b4'); await wait(pg, "/Dallas/.test(document.getElementById('pg4').textContent)")
        ok('after a reload Dallas is on the Rosters page', True); await shot(pg, 'c2-rosters')
        ok('nothing went wrong', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser campuses')
asyncio.run(main())
