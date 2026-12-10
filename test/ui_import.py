# Bringing the old portal in, from the Database page, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
def luhn(d):
    t = 0
    for i, ch in enumerate(reversed(d)):
        n = int(ch) * (2 if i % 2 == 0 else 1); t += n - 9 if n > 9 else n
    return str((10 - t % 10) % 10)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg); await pg.click('#b18'); await pg.wait_for_selector('#db_list .db-t')
        await pg.click('[data-db-mode="import"]'); await pg.wait_for_selector('#db_it')
        ok('the Database page has Bring In The Old Portal, starting with the roles', await pg.input_value('#db_ik') == 'roles' and 'headings' in await pg.inner_text('#db_body'))
        await pg.click('[data-db="imp-check"]'); await wait(pg, "/Paste the rows first/.test(document.getElementById('toast').textContent)"); ok('nothing pasted, nothing checked', True)
        await pg.select_option('#db_ik', 'roster'); await pg.wait_for_selector('#db_ic')
        ids = ['JTM-101-0042-' + luhn('1010042'), 'JTM-101-0007-' + luhn('1010007'), 'JTM-101-0043-' + str((int(luhn('1010043')) + 1) % 10)]
        text = 'Name\tGrade\tActive\tStudent ID\nAli Khan\t1st Grade\tTRUE\t%s\n"Bilal ""Abu Bakr"" Ahmed"\t2nd Grade\tFALSE\t%s\nBad Digit\t1st Grade\tTRUE\t%s\n\n' % tuple(ids)
        await pg.fill('#db_it', text); ok('it counts the rows under the headings', '3 rows under the headings' in await pg.inner_text('#db_in'), await pg.inner_text('#db_in'))
        await pg.click('[data-db="imp-check"]'); await wait(pg, "/Choose the campus/.test(document.getElementById('toast').textContent)"); await pg.select_option('#db_ic', 'Houston')
        await pg.click('[data-db="imp-check"]'); await pg.wait_for_selector('#db_ir b')
        t = await pg.inner_text('#db_ir'); ok('Check says what would happen, line by line, and changes nothing', 'Checked, nothing changed. 2 lines would be added, 1 left out.' in t and 'Line 4' in t and 'check digit' in t and (await call(pg, 'dbQuery', 'SELECT COUNT(*) AS n FROM students'))['rows'][0]['n'] == 0, t)
        await shot(pg, 'e0-import-check')
        await pg.click('[data-db="imp-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/Done\\. 2 lines added/.test(document.getElementById('db_ir').textContent)")
        rows = (await call(pg, 'dbQuery', 'SELECT name, student_no, active FROM students ORDER BY name'))['rows']
        ok('Bring In adds them with their Student IDs, quotes and all, and makes their accounts', [r['name'] for r in rows] == ['Ali Khan', 'Bilal "Abu Bakr" Ahmed'] and rows[0]['student_no'] == ids[0] and rows[1]['active'] == 0 and '2 accounts were made' in await pg.inner_text('#db_ir'), rows)
        await pg.click('[data-db="imp-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/Done\\. 0 lines added, 3 left out/.test(document.getElementById('db_ir').textContent)"); ok('doing it twice adds nobody twice', True)
        await pg.select_option('#db_ik', 'holidays'); await pg.fill('#db_it', 'Date\tCampus (or ALL)\tNote\tEnd Date\n2026-12-25\tALL\tWinter Break\t2027-01-02\n'); await pg.click('[data-db="imp-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]')
        await wait(pg, "/Done\\. 1 line added/.test(document.getElementById('db_ir').textContent)"); ok('another kind is brought in from the same screen', True)
        await pg.click('[data-db-mode="tables"]'); await pg.wait_for_selector('#db_body table'); ok('the tables are still a click away', True)
        ok('nothing went wrong on the page', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser import')
asyncio.run(main())
