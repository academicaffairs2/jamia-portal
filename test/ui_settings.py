# The Settings page in a real browser. Needs a clean local copy: sh test/serve.sh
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
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan'})
        await person(pg, 'Teacher H', 'th', 'Teacher (Jamia tul Madinah Houston)', 'Houston')
        await pg.click('#b3'); await pg.wait_for_selector('#sGrid .scard'); await wait(pg, "!!document.getElementById('cls_body') && !document.getElementById('cls_card').hidden && !document.getElementById('sch_card').hidden && !document.getElementById('an_card').hidden && !!document.getElementById('hol_add')")
        heads = [x.strip() for x in await pg.locator('#sGrid .scard:visible h3').all_inner_texts()]
        ok('the Developer sees every card', heads == ['Appearance', 'Name & Time', 'Priority Order', 'Categories & Colours', 'Holidays', 'Excused Days', 'Gradebook', 'Campuses', 'Classes', 'Expected Days & Deadlines', 'Automatic Notifications'], heads)
        await wait(pg, "!!document.querySelector('#gb_setup input, #gb_setup table, #gb_setup button')", 20000)
        ok('the Gradebook set-up is on its card', True)
        await shot(pg, '80-settings')
        # the boxes
        await pg.select_option('#s_Default_View', 'Week'); await pg.fill('#s_Dashboard_Title', 'JTM Portal'); await pg.click('button:has-text("Save Settings")'); await wait(pg, "/Saved\\./.test(document.getElementById('sMsg').textContent)")
        s = (await call(pg, 'getSettings'))['s']; ok('the boxes are saved, personal and shared alike', s['Default View'] == 'Week' and s['Dashboard Title'] == 'JTM Portal')
        # categories
        await pg.fill('#sNewName', 'Exams'); await pg.click('#sGrid button:has-text("Add")'); await pg.click('button:has-text("Save Categories")'); await wait(pg, "/Categories saved/.test(document.getElementById('cat_msg').textContent)")
        ok('a category is added to the shared list', 'Exams' in (await call(pg, 'getSettings'))['sharedCats'])
        await wait(pg, "/Exams/.test(document.getElementById('sPrio').textContent)"); ok('and joins the priority cards', await pg.locator('#sPrio .pcard').count() == 8)
        # a holiday
        await pg.fill('#hol_s', '2026-12-25'); await pg.fill('#hol_n', 'Winter Break'); await pg.click('#hol_add'); await wait(pg, "/Winter Break/.test(document.getElementById('hol_body').textContent)")
        ok('a holiday is added', 'All campuses' in await pg.inner_text('#hol_body'))
        await pg.locator('#hol_body [data-hdel]').first.click(); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "!/Winter Break/.test(document.getElementById('hol_body').textContent)")
        ok('and removed, after asking', True)
        await pg.fill('#exc_s', '2026-12-08'); await pg.fill('#exc_n', 'Staff Training'); await pg.locator('.exc-p').nth(0).uncheck(); await pg.click('#exc_add'); await wait(pg, "/Staff Training/.test(document.getElementById('exc_body').textContent)")
        ok('an excused day is added for the programs ticked', 'Academic Coursework' in await pg.inner_text('#exc_body tbody') and 'Islamic Studies' not in await pg.inner_text('#exc_body tbody'), await pg.inner_text('#exc_body tbody'))
        # classes
        ok('the classes card lists each campus and year', '0 of 36 running' in await pg.inner_text('#cls_body') and await pg.locator('#cls_body [data-ckey]').count() == 108)
        await pg.locator('#cls_body [data-cyear="Houston|1st Year"]').click(); await wait(pg, "/Houston 1st Year is on/.test(document.getElementById('cls_msg').textContent)", 20000)
        ok('a year is switched on in one go', '6 of 36 running' in await pg.inner_text('#cls_body'))
        await pg.locator('#cls_body [data-ckey]:checked').first.uncheck(); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/5 of 36 running/.test(document.getElementById('cls_body').textContent)", 20000)
        ok('switching one off asks first', True)
        # expected days and deadlines
        ok('the expected days are listed, and the due times only once, in the grid', await pg.input_value('#sch_d0') == 'Mon-Thu' and await pg.input_value('#sch_cd') == 'Mon-Fri' and await pg.locator('#sch_body .s-days input').count() == 11 and await pg.locator('#sch_sd').count() == 0 and 'Every campus' in await pg.inner_text('#sch_body .sch-due'))
        ok('the grid shows the standard time faintly', await pg.get_attribute('[data-due="*|ac:"]', 'placeholder') == '10:00 PM')
        await pg.fill('#sch_d0', 'someday'); await pg.click('button:has-text("Save Days")'); await wait(pg, "/cannot be read/.test(document.getElementById('sch_msg').textContent)")
        ok('days that cannot be read are refused', True)
        await pg.fill('#sch_d0', 'Mon, Wed'); await pg.fill('[data-due="*|ac:"]', '9:30 PM')
        ok('a campus box shows the every-campus time faintly as it is typed', await pg.get_attribute('[data-due="Houston|ac:"]', 'placeholder') == '9:30 PM')
        await pg.click('button:has-text("Save Days")'); await wait(pg, "/Saved/.test(document.getElementById('sch_msg').textContent)")
        sc = await call(pg, 'getSchedule'); ok('changed days and an every-campus time are saved', sc['rows'][0]['days'] == 'Mon, Wed' and sc['rows'][0]['standard'] == 'Mon-Thu' and sc['due'].get('*|ac:') == '9:30 PM' and 'usually Mon-Thu' in await pg.inner_text('#sch_body'))
        # notifications
        await pg.check('#an_on'); await pg.locator('.an-item').first.uncheck(); await pg.click('button:has-text("Save Notifications")'); await wait(pg, "/Saved/.test(document.getElementById('an_msg').textContent)")
        an = await call(pg, 'getAutoNotify'); ok('the notification switches are saved', an['on'] is True and len(an['off']) == 1)
        ok('no script errors on the developer\'s walk', not pg.errs, pg.errs[:4])
        # a teacher: his own cards only
        t = await new_page(b); await sign_in(t, 'th', 'Test-Pass-1'); await portal_open(t)
        if await t.is_visible('#b3'):
            await t.click('#b3'); await t.wait_for_selector('#sGrid .scard')
            th = [x.strip() for x in await t.locator('#sGrid .scard:visible h3').all_inner_texts()]
            ok('a teacher sees his own cards and none of the institution\'s', th == ['Appearance', 'Priority Order', 'Categories & Colours'], th)
            ok('a shared category\'s name is not his to change', await t.locator('#sCats input[readonly]').count() >= 6)
        else: ok('a teacher has no Settings page', True)
        ok('no script errors for the teacher', not t.errs, t.errs[:4])
        m = await new_page(b, 390, 800, is_mobile=True, has_touch=True); await sign_in(m, 'dev', 'Developer-Pass-1'); await portal_open(m)
        await m.evaluate("go(3)"); await m.wait_for_selector('#sGrid .scard'); await wait(m, "!!document.getElementById('sch_d0')"); await m.wait_for_timeout(800)
        ok('on a phone the Settings page fits', await overflow(m) <= 1, await overflow(m)); await shot(m, '81-phone-settings')
        ok('no script errors on the phone', not m.errs, m.errs[:4])
        await b.close()
    done('browser (settings)')
asyncio.run(main())
