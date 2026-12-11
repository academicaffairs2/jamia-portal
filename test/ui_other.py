# Other Attendance: the Developer adds a kind, staff take it. In a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await call(pg, 'addStudent', {'campus': 'Houston', 'program': 'Hifz', 'name': 'Hafiz One'})
        await pg.reload(); await pg.wait_for_selector('#b19')
        await pg.click('#b19'); await pg.wait_for_selector('#pg19 .pr-empty')
        ok('the Developer finds Other Attendance on the menu, empty, with Set Up', 'No attendance has been added here yet' in await pg.inner_text('#pg19') and 'Set Up' in await pg.inner_text('#pg19 .pg-subs'))
        await pg.click('#pg19 .pr-empty [data-pg-tab="setup"]'); await pg.wait_for_selector('#pg19 [data-pg="xa-add"]')
        await pg.click('#pg19 [data-pg="xa-add"]'); await pg.wait_for_selector('#pg19 [data-xa-row]')
        await pg.fill('#pg19 [data-xa="label"]', 'Morning Attendance'); await pg.fill('#pg19 [data-xa="days"]', 'every day')
        await pg.click('#pg19 [data-pg="xa-save"]'); await wait(pg, "/not a way to write its days/.test(document.getElementById('toast').textContent)"); ok('days that cannot be read are refused in plain words', True)
        await pg.fill('#pg19 [data-xa="days"]', 'Mon-Sun'); await shot(pg, 'x0-other-setup')
        await pg.click('#pg19 [data-pg="xa-save"]'); await wait(pg, "/Saved/.test(document.getElementById('toast').textContent)")
        await pg.click('#pg19 [data-pg-tab="take"]'); await pg.wait_for_selector('#pg19 .pr-row')
        ok('once saved, the day opens on its form with every student of the campus', await pg.locator('#pg19 .pr-row').count() == 3, await pg.inner_text('#pg19'))
        row = lambda n: pg.locator('#pg19 .pr-row', has_text=n)
        await row('Ali Khan').locator('[data-pg-st="Present"]').click(); await row('Bilal Ahmed').locator('[data-pg-st="Absent"]').click(); await row('Hafiz One').locator('[data-pg-st="Present"]').click()
        await pg.click('#pg19 [data-pg="save"]'); await wait(pg, "/Saved\\./.test(document.getElementById('pg19').textContent)")
        d = (await call(pg, 'dbQuery', "SELECT kind, present, absent, total FROM pg_days WHERE prog = 'xa'"))['rows']
        ok('attendance is taken and saved like any other', len(d) == 1 and d[0]['kind'] == 'morning_attendance' and d[0]['present'] == 2 and d[0]['absent'] == 1, d)
        await pg.click('#pg19 [data-pg-tab="month"]'); await wait(pg, "/Ali Khan/.test(document.getElementById('pg19').textContent)"); ok('the month view shows it', True)
        await shot(pg, 'x1-other-month')
        ok('nothing went wrong on the page', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser other attendance')
asyncio.run(main())
