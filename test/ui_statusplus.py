# Campus Status in a real browser: seven-day strips, rates, Principal, absences, Remind, a day off. Needs: sh test/serve.sh
import asyncio, sys, os, datetime, zoneinfo
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 1000)
        await fresh_site(pg)
        today = datetime.datetime.now(zoneinfo.ZoneInfo('America/Chicago')).date(); D = lambda n: (today + datetime.timedelta(days=n)).isoformat()
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await call(pg, 'addBatch', {'campus': 'Baltimore', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Zaid Omar'})
        ids = {r['name']: r['id'] for r in (await call(pg, 'dbQuery', 'SELECT id, name FROM students'))['rows']}
        u = await call(pg, 'dbAddRow', 'users', {'email': 'ph@example.test', 'username': 'ph', 'name': 'Principal H', 'campus': 'Houston', 'created_at': '2026-12-10T00:00:00Z'})
        rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = 'Principal (Jamia tul Madinah Houston)'"))['rows'][0]['id']
        await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid})
        A = [dict(a, on=False) for a in (await call(pg, 'pdAreasGet'))['areas']]; A[0]['on'] = True; A[0]['points'] = 180
        A.append({'label': 'Evening Halqa', 'points': 0, 'days': 'Sun-Sat'}); await call(pg, 'pdAreasSave', A)
        K = {a['label']: a['key'] for a in (await call(pg, 'pdAreasGet'))['areas']}
        await call(pg, 'saveSchedule', {'due': {'Houston|pd:' + K['Evening Halqa']: '0:00', 'Baltimore|pd:' + K['Evening Halqa']: '23:59'}})
        for n, at in [(-5, D(-5) + 'T16:00:00Z'), (-2, D(-1) + 'T16:00:00Z'), (-1, D(-1) + 'T16:00:00Z')]:
            await call(pg, 'dbAddRow', 'pg_days', {'prog': 'pd', 'campus': 'Houston', 'kind': K['Evening Halqa'], 'session': '', 'day': D(n), 'taken_by': 'Principal H', 'taken_at': at, 'present': 2, 'total': 2})
        d = await call(pg, 'dbAddRow', 'pg_days', {'prog': 'pd', 'campus': 'Baltimore', 'kind': K['Evening Halqa'], 'session': '', 'day': D(0), 'taken_by': 'Dev One', 'taken_at': D(0) + 'T03:00:00Z', 'present': 0, 'absent': 1, 'total': 1})
        await call(pg, 'dbAddRow', 'pg_marks', {'day_id': d['row']['id'], 'student_id': ids['Zaid Omar'], 'status': 'A'})
        await pg.click('#b1'); await pg.wait_for_selector('#grid .wk')
        H = '#grid .campus:has(.cname:text-is("Houston"))'; B = '#grid .campus:has(.cname:text-is("Baltimore"))'
        ok('every line has a seven-day strip', await pg.locator(H + ' .mrow:has-text("Evening Halqa") .wk i').count() == 7)
        ok('the strip shows late days (due at midnight here) and missed days', await pg.locator(H + ' .mrow:has-text("Evening Halqa") .wk-late').count() == 3 and await pg.locator(H + ' .mrow:has-text("Evening Halqa") .wk-miss').count() >= 1)
        t = await pg.inner_text(H); ok('the card shows its week and month rates and its Principal', 'This week' in t and 'This month' in t and 'Principal: Principal H' in t, t[:400])
        ok('the KPIs count late lines and absences', 'Absent Today' in await pg.inner_text('#kpis') and 'Taken Late Today' in await pg.inner_text('#kpis'))
        await pg.click(B + ' [data-abs]'); await pg.wait_for_selector(B + ' .c-abslist')
        ok('the absences open into names, without leaving the page', 'Zaid Omar' in await pg.inner_text(B + ' .c-abslist') and not await pg.is_hidden('#pg1'))
        await shot(pg, 's1-status')
        await pg.click(H + ' .mrow:has-text("Evening Halqa") [data-remind]'); await wait(pg, "/Sent to Principal H/.test(document.getElementById('toast').textContent)")
        ok('Remind sends to the Principal and stays on the page', not await pg.is_hidden('#pg1') and 'Reminded' in await pg.inner_text(H + ' .mrow:has-text("Evening Halqa") [data-remind]'))
        await pg.click(H + ' .mrow:has-text("Evening Halqa") .mname'); await wait(pg, "!document.getElementById('pg7').hidden")
        ok('clicking the line itself still opens its page', True)
        await call(pg, 'addHoliday', {'start': D(0), 'end': D(0), 'campus': 'Houston', 'note': 'Snow day', 'kind': 'holiday'})
        await pg.click('#b1'); await pg.click('button:has-text("Refresh")'); await wait(pg, "/Snow day/.test(document.getElementById('grid').textContent)")
        ok('a day off is said once on the card, and nothing is missing there', 'No attendance is expected today' in await pg.inner_text(H) and await pg.locator(H + ' .mrow.MISSING').count() == 0)
        await shot(pg, 's2-dayoff')
        await pg.set_viewport_size({'width': 390, 'height': 900}); await pg.wait_for_timeout(300); await shot(pg, 's3-phone')
        ok('nothing went wrong', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser campus status plus')
asyncio.run(main())
