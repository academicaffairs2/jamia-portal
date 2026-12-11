# Students who take attendance, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def person(pg, name, username, role, campus, password='Test-Pass-1'):
    u = await call(pg, 'dbAddRow', 'users', {'email': username + '@example.test', 'username': username, 'name': name, 'campus': campus, 'created_at': '2026-12-10T00:00:00Z'})
    rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = '" + role + "'"))['rows'][0]['id']
    await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid}); await set_password(pg, username + '@example.test', password)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed\nUmar Farooq'})
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston'); await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        # ---- the Principal
        pg = await new_page(b, 1400, 900); await sign_in(pg, 'ph', 'Test-Pass-1'); await portal_open(pg)
        await pg.click('#b7'); await pg.wait_for_selector('#pg7 [data-pg-tab="helpers"]'); await pg.click('#pg7 [data-pg-tab="helpers"]'); await pg.wait_for_selector('#pg7 [data-hp]')
        ok('Personal Development has a Student Helpers tab listing every student', await pg.locator('#pg7 [data-hp]').count() == 3 and '0 students take attendance here' in await pg.inner_text('#pg7'))
        row = '#pg7 [data-hp]:has-text("Ali Khan")'
        await pg.check(row + ' [data-hp-on]'); await wait(pg, "/Ali Khan can take attendance/.test(document.getElementById('toast').textContent)")
        await pg.wait_for_selector(row + ' [data-hp-kind]')
        ok('ticking him gives every kind, each of which can be unticked', await pg.locator(row + ' [data-hp-kind]').count() == 6 and await pg.locator(row + ' [data-hp-kind]:checked').count() == 6)
        for k in ['dars_schedule', 'dars_attendance', 'risala', 'qafila']:
            await pg.uncheck(row + ' [data-hp-kind="' + k + '"]'); await pg.wait_for_selector(row + ' [data-hp-kind="' + k + '"]:not(:checked):not(:disabled)')
        ok('the Principal leaves him only Madani Muzakara and the Weekly Ijtima', await pg.locator(row + ' [data-hp-kind]:checked').count() == 2 and '1 student takes' in await pg.inner_text('#pg7'))
        await shot(pg, 'h1-helpers'); ok('nothing went wrong for the Principal', not pg.errs, pg.errs[:4])
        # ---- the student, on a phone
        st = await new_page(b, 390, 800); await sign_in(st, 'ali.khan', 'Student-Pass-1'); await portal_open(st)
        await st.click('#b7'); await st.wait_for_selector('#pg7 [data-pg-tab="take"]')
        t = await st.inner_text('#pg7'); ok('Ali finds Take Attendance and My Records, and is told what he may do', 'Take Attendance' in t and 'My Records' in t and 'today' in t and 'Student Helpers' not in t, t[:400])
        await st.wait_for_selector('#pg7 [data-pg-slot]')
        ok('only his two kinds are there, for today', await st.locator('#pg7 .pg-slot').count() == 2 and 'Madani Muzakara' in await st.inner_text('#pg7 .pg-slots') and await st.locator('#pg7 [data-pg-date]').count() == 0)
        await st.click('#pg7 [data-pg-slot^="muzakara"]'); await st.wait_for_selector('#pg7 [data-pg="allp"]'); await st.click('#pg7 [data-pg="allp"]'); await st.click('#pg7 [data-pg="save"]')
        await wait(st, "/Saved|saved/.test(document.getElementById('toast').textContent) || /Saved/.test(document.querySelector('#pg7 [data-pg-body]').textContent)")
        await st.wait_for_selector('#pg7 [data-pg-slot^="muzakara"].pr-done'); await st.click('#pg7 [data-pg-slot^="muzakara"]')
        await wait(st, "/Taken by Ali Khan \\(student\\)/.test(document.querySelector('#pg7 [data-pg-body]').textContent)"); ok('he takes it, and it is signed as his, as a student', True); await shot(st, 'h2-student-takes')
        await st.click('#pg7 [data-pg-tab="mine"]'); await st.wait_for_selector('#pg7 .stu-wrap'); ok('his own records are one tab away', 'Ali Khan' in await st.inner_text('#pg7 .stu-wrap'))
        ok('the page fits a phone', await st.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth") <= 1)
        ok('nothing went wrong for the student', not st.errs, st.errs[:4])
        await b.close()
    done('browser helpers')
asyncio.run(main())
