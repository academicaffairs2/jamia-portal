# The close of the year and the alumni in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def person(pg, name, username, role, campus, password='Test-Pass-1'):
    u = await call(pg, 'dbAddRow', 'users', {'email': username + '@example.test', 'username': username, 'name': name, 'campus': campus, 'created_at': '2026-12-10T00:00:00Z'})
    rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = '" + role + "'"))['rows'][0]['id']
    await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid}); await set_password(pg, username + '@example.test', password)
async def overflow(pg):
    return await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await fresh_site(pg)
        await call(pg, 'dbAddRow', 'settings', {'key': 'Academic Year', 'value': '2025-26', 'updated_at': 'x'})     # a year that is over, so the close is open today
        for campus, grade, names in [('Houston', '1st Grade', 'Ali Khan\nBilal Ahmed'), ('Houston', 'Dora Tul Hadith', 'Hamza Qadri\nIdris Attari'), ('Baltimore', '3rd Grade', 'Zaid Malik')]:
            await call(pg, 'addBatch', {'campus': campus, 'program': 'Jamia', 'grade': grade, 'starts': 'this', 'names': names})
        await call(pg, 'dbExec', "UPDATE students SET id_year = 2025 WHERE id > 0", 'CHANGE')
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston')
        await set_password(pg, 'hamza.qadri@houston.student', 'Student-Pass-1')
        # ---- a graduate added by hand
        await pg.click('#b13'); await pg.wait_for_selector('#rl_rows tr'); await pg.click('button:has-text("+ New Alumni")'); await pg.wait_for_selector('#alu_wrap:not([hidden])')
        ok('the New Alumni form speaks of the alumni list, not of sheets', 'alumni list' in await pg.inner_text('#alu_form') and 'sheet' not in (await pg.inner_text('#alu_form')).lower() and 'tab' not in (await pg.inner_text('#alu_form')).lower(), await pg.inner_text('#alu_form'))
        await pg.fill('#alu_name', 'Sohaib Khan'); await pg.select_option('#alu_campus', 'Houston'); await pg.fill('#alu_year', '2020'); await pg.click('#alu_go')
        await wait(pg, "/Sohaib Khan is on the Houston alumni list and has an account/.test(document.getElementById('toast').textContent)"); ok('a graduate is added by hand from Roles & Users', True)
        # ---- the checklist and the close
        await pg.click('button:has-text("Close The Academic Year")'); await pg.wait_for_selector('#ye_body .ye-step')
        t = await pg.inner_text('#ye_wrap'); ok('the checklist says which year is closing and what will happen', 'Closing 2025-26 and opening 2026-27' in t and '2 move up' in t and '2 graduate' in t and 'Graduating List' in t, t[:400])
        ok('it speaks of the portal, not of sheets, tabs or workbooks', all(w not in t for w in ['Alumni tab', 'workbook', 'Year Records tab', 'hidden copy', 'Update the tiers']) and 'Save To Archive' in t and 'The rosters as they stand are kept first' in t)
        await shot(pg, 'a0-yearend')
        ok('the button waits for the three ticks and the year', await pg.locator('#ye_go').is_disabled())
        await pg.locator('#ye_body label.ye-tick:has-text("Idris Attari") input').uncheck()        # he is not graduating this year
        await wait(pg, "/1 stay in Dora Tul Hadith/.test(document.getElementById('ye_body').textContent)"); ok('unticking a final-year student keeps him in Dora Tul Hadith', '1 graduate' in await pg.inner_text('#ye_body'))
        for txt in ['I have saved the reports I need', 'Everyone who has left is marked inactive', 'The graduating list is right']: await pg.locator('#ye_body label.ye-tick:has-text("%s") input' % txt).check()
        await pg.fill('#ye_type', '2026-27'); await wait(pg, "!document.getElementById('ye_go').disabled"); await pg.click('#ye_go')
        await wait(pg, "/The year is closed/.test(document.getElementById('ye_final').textContent)", 60000)
        runs = await pg.locator('#ye_final .ye-run').all_inner_texts(); ok('every step ran, campus by campus', len(runs) == 12 and 'Houston: 2 moved up, 1 graduated, 1 stayed in the final year' in ' '.join(runs) and 'now in 2026-27' in ' '.join(runs) and all('Waiting' not in r for r in runs), runs)
        ok('what to do next is listed', 'Set the semester dates for 2026-27' in await pg.inner_text('#ye_final') and 'press ID Cards' in await pg.inner_text('#ye_final'))
        await shot(pg, 'a1-yearend-done'); await pg.click('#ye_final button:has-text("Done")')
        ok('nothing went wrong on the page during the close', not pg.errs, pg.errs[:4]); pg.errs.clear()
        await pg.click('#b9'); await pg.wait_for_selector('#rp_gen .rv-pills'); await pg.click('#rp_t_past'); await pg.wait_for_selector('#rp_past table.rv-grid')
        t = await pg.inner_text('#rp_past'); ok('Progress Reports keeps the final figures of the closed year', 'Hamza Qadri' in t and 'Graduated' in t and 'Moved up to 2nd Year' in t and 'Stayed in Dora Tul Hadith' in t and '2025-26' in t, t[:400])
        await shot(pg, 'a6-past-years')
        # ---- the Developer's Alumni page
        await pg.click('#b16'); await pg.wait_for_selector('#al_list table')
        t = await pg.inner_text('#al_root'); ok('the Alumni page lists the graduates with the counts', '2 graduates' in t and 'Hamza Qadri' in t and 'Sohaib Khan' in t and 'Class of 2026: 1' in t and 'Alumni tab' not in t, t[:300])
        await pg.locator('#al_list tr:has-text("Sohaib Khan") button:has-text("Edit")').click(); await pg.wait_for_selector('#al_edit:not([hidden])'); await pg.fill('#al_e_year', '21'); await pg.click('#al_e_go')
        ok('a wrong year is refused in the box', 'four digits' in await pg.inner_text('#al_e_err')); await pg.fill('#al_e_year', '2021'); await pg.click('#al_e_go'); await wait(pg, "/Class of 2021: 1/.test(document.getElementById('al_root').textContent)")
        ok('a class year can be put right', True); await shot(pg, 'a2-alumni-staff')
        # ---- the graduate signs in
        g = await new_page(b, 1280, 820); await sign_in(g, 'hamza.qadri', 'Student-Pass-1'); await portal_open(g)
        await g.wait_for_selector('#al_hello:not([hidden]) .al-card'); t = await g.inner_text('#al_hello')
        ok('a graduate is welcomed once with the graduation card', 'By the grace of Allah you have graduated' in t and "Jamia tul Madinah's Dars-e-Nizami Program" in t and 'Congratulations!' in t, t); await shot(g, 'a3-welcome')
        await g.click('#al_go'); await g.wait_for_selector('#al_root .al-facts')
        ok('he opens on the Alumni page', await g.evaluate("JTM.current()") == 16 and await g.locator('#b16').is_visible())
        t = await g.inner_text('#al_root'); ok('with his record: campus, class year and the Student ID he always had', 'Jamia tul Madinah Houston' in t and '2026' in t and 'JTM-101-' in t, t[:300])
        ok('his menu is the alumni one', [x.strip() for x in await g.locator('.nav-list .navb:visible').all_inner_texts()] == ['Planner', 'Action Center', 'Alumni', 'Settings', 'Resource Center', 'Help Center'], [x.strip() for x in await g.locator('.nav-list .navb:visible').all_inner_texts()])
        await g.fill('#al_phone', '555-0100'); await g.fill('#al_city', 'Houston'); await g.locator('.al-do').nth(0).check(); await g.click('#al_qadd'); await g.fill('#al_qt0', 'BA Education'); await g.fill('#al_qy0', '2030')
        await g.click('#al_save'); await wait(g, "/Saved\\. Last confirmed on/.test(document.getElementById('al_conf').textContent)"); ok('he saves how to reach him and what he has completed', True); await shot(g, 'a4-alumni-self')
        await g.click('#b2'); await g.wait_for_selector('#al_plan .al-card'); ok('the graduation card stays at the top of his Planner', 'Class of 2026' in await g.inner_text('#al_plan'))
        await g.reload(); await portal_open(g); await g.wait_for_selector('#al_plan .al-card', state='attached'); ok('the welcome does not play twice on the same device', await g.locator('#al_hello').is_hidden())
        ok('nothing went wrong on the page for the graduate', not g.errs, g.errs[:4])
        # ---- the Principal, on a phone
        ph = await new_page(b, 390, 800); await sign_in(ph, 'ph', 'Test-Pass-1'); await portal_open(ph); await ph.evaluate("go(16)"); await ph.wait_for_selector('#al_list table')
        t = await ph.inner_text('#al_list'); ok('a Principal sees what the graduate told us', '555-0100' in t and 'BA Education' in t and 'Teaching' in t, t[:300])
        ok('on a phone the page fits', await overflow(ph) <= 0, await overflow(ph)); await shot(ph, 'a5-alumni-phone'); ok('nothing went wrong on the phone', not ph.errs, ph.errs[:4])
        await b.close()
    done('browser year end')
asyncio.run(main())
