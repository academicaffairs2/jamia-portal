# Absence notices and adjusting on the report card, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, datetime, zoneinfo
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def person(pg, name, username, role, campus, password='Test-Pass-1'):
    u = await call(pg, 'dbAddRow', 'users', {'email': username + '@example.test', 'username': username, 'name': name, 'campus': campus, 'created_at': '2026-12-10T00:00:00Z'})
    rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = '" + role + "'"))['rows'][0]['id']
    await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid}); await set_password(pg, username + '@example.test', password)
async def main():
    yday = (datetime.datetime.now(zoneinfo.ZoneInfo('America/Chicago')).date() - datetime.timedelta(days=1)).isoformat()
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston'); await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        ids = {r['name']: r['id'] for r in (await call(pg, 'dbQuery', 'SELECT id, name FROM students'))['rows']}
        await call(pg, 'prgSave', 'ac', 'Houston', {'kind': '', 'session': '', 'day': yday, 'records': [{'id': ids['Ali Khan'], 'status': 'Absent'}, {'id': ids['Bilal Ahmed'], 'status': 'Present'}]})
        g = await call(pg, 'ppGuardianSave', {'studentId': ids['Ali Khan'], 'name': 'Mr Khan', 'email': 'khan@example.test'}); await set_password(pg, 'khan@example.test', 'Parent-Pass-1')
        # ---- the Developer switches notifications on
        await pg.click('#b3'); await pg.wait_for_selector('#an_card:not([hidden]) #an_abs')
        ok('the notifications card has an Absences switch, on, with each campus', await pg.is_checked('#an_abs') and 'Houston' in await pg.inner_text('#an_abss'))
        await pg.check('#an_on'); await pg.click('#an_card button:has-text("Save Notifications")'); await wait(pg, "/Saved/.test(document.getElementById('an_msg').textContent)")
        ok('nothing went wrong for the Developer', not pg.errs, pg.errs[:4])
        # ---- the student
        st = await new_page(b, 390, 800); await sign_in(st, 'ali.khan', 'Student-Pass-1'); await portal_open(st)
        await st.click('#b12'); await wait(st, "/You were marked absent/.test((document.getElementById('ac_body')||{}).textContent||'')", 20000)
        t = await st.inner_text('#ac_body'); ok('the student finds the notice in his Action Center', 'Academic Coursework' in t and 'tell the campus office' in t, t[:500]); await shot(st, 'a1-student-notice')
        ok('nothing went wrong for the student', not st.errs, st.errs[:4])
        # ---- the parent
        pa = await new_page(b, 390, 800); await sign_in(pa, 'khan', 'Parent-Pass-1')
        await portal_open(pa)
        await pa.wait_for_selector('#pg20 .pp-abs', timeout=20000)
        t = await pa.inner_text('#pg20 .pp-abs'); ok('the parent sees the absence at the top of the child, marked new', 'Marked absent in the last week' in t and 'Academic Coursework' in t and 'New' in t, t)
        await shot(pa, 'a2-parent-absence'); await wait(pa, "!/\\\\d/.test((document.querySelector('#b20 .badge, #b20 .nb')||{}).textContent||'')", 15000)
        ok('the menu count clears once seen', True); ok('nothing went wrong for the parent', not pa.errs, pa.errs[:4])
        # ---- the Principal adjusts on the card preview
        pr = await new_page(b, 1400, 900); await sign_in(pr, 'ph', 'Test-Pass-1'); await portal_open(pr)
        await pr.click('#b9'); await pr.wait_for_selector('#rp_gen .rv-card'); await pr.select_option('#rp_gen select[aria-label="Report card"]', str(ids['Ali Khan'])); await pr.wait_for_selector('#rv_pages .pc')
        ok('the preview offers Adjust a student', await pr.locator('#rv_adjwho').count() == 1)
        await pr.select_option('#rv_adjwho', str(ids['Ali Khan'])); await pr.wait_for_selector('#rv_ca_ac')
        await pr.fill('#rv_ca_ac', '300'); await pr.click('#rv_cardnote button:has-text("Save Adjustment")'); await wait(pr, "/Add a short note/.test(document.getElementById('toast').textContent)")
        ok('a note is asked for', True)
        await pr.fill('#rv_ca_note', 'Evaluations missing for October.'); await pr.click('#rv_cardnote button:has-text("Save Adjustment")')
        await wait(pr, "/Adjusted/.test(document.getElementById('toast').textContent)"); await wait(pr, "/300/.test(document.querySelector('#rv_pages .pc-tcs').textContent)")
        ok('the card shows the adjusted points at once', True); await shot(pr, 'a3-card-adjust')
        await pr.select_option('#rv_adjwho', str(ids['Ali Khan'])); await pr.wait_for_selector('#rv_cardnote button:has-text("Remove Adjustment")')
        ok('the form shows the adjustment and can remove it', await pr.input_value('#rv_ca_ac') == '300' and 'Evaluations missing' in await pr.input_value('#rv_ca_note'))
        await pr.locator('#rv_cardnote').scroll_into_view_if_needed(); await shot(pr, 'a4-adjust-light')
        await pr.evaluate("document.documentElement.setAttribute('data-bs-theme','dark')"); await pr.wait_for_timeout(200); await shot(pr, 'a5-adjust-dark')
        await pr.evaluate("document.documentElement.setAttribute('data-bs-theme','light')")
        ok('nothing went wrong for the Principal', not pr.errs, pr.errs[:4])
        await b.close()
    done('browser absences')
asyncio.run(main())
