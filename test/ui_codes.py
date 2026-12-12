# Sign-up codes in a real browser: changing one's own username from the account menu, a parent's code on the Parent Portal
# (shown and downloaded as a slip), and signing up with it. Needs a clean local copy: sh test/serve.sh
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
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan'})
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston')
        # ---- the Principal changes his own username from the account menu
        pr = await new_page(b, 1400, 900); await sign_in(pr, 'ph', 'Test-Pass-1'); await portal_open(pr)
        await pr.click('.whoami .pbtn'); t = await pr.inner_text('#peopleList')
        ok('the account menu offers Change my username, showing the one in use', 'Change my username' in t and 'Now: ph' in t, t)
        await pr.click('#peopleList .pr:has-text("Change my username")'); await pr.wait_for_selector('#lg_un:not([hidden])')
        await pr.fill('#lg_uname', 'principal.houston'); await pr.fill('#lg_upass', 'wrong-pass'); await pr.click('#lg_ungo'); await wait(pr, "/not right/.test(document.getElementById('lg_msg').textContent)")
        ok('a wrong password is refused', True)
        await pr.fill('#lg_upass', 'Test-Pass-1'); await pr.click('#lg_ungo'); await wait(pr, "/Your username is now principal.houston/.test(document.getElementById('toast').textContent)")
        ok('with his password the username changes, and he stays in his portal', await pr.is_hidden('#lg_wrap.on') or not await pr.locator('#lg_wrap.on').count())
        s2 = await new_page(b); await sign_in(s2, 'principal.houston', 'Test-Pass-1'); await portal_open(s2)
        ok('he signs in with the new username', await s2.evaluate("ME.name") == 'Principal H'); await s2.context.close()
        # ---- a parent's code on the Parent Portal
        await pr.click('#b20'); await pr.wait_for_selector('#pg20 .pp-st'); row = '#pg20 .pp-st:has(> b:text-is("Ali Khan"))'
        await pr.click(row + ' button:has-text("Add Account")'); await pr.fill('#pp_name', 'Mr Khan'); await pr.fill('#pp_mail', 'khan.family@example.test'); await pr.keyboard.press('Enter')
        await wait(pr, "/Make its sign-up code next/.test(document.getElementById('toast').textContent)"); await pr.wait_for_selector(row + ' .pp-acc')
        await pr.click(row + ' button:has-text("Sign-Up Code")'); await pr.wait_for_selector(row + ' .pp-code')
        code = (await pr.inner_text(row + ' .pp-code')).strip()
        ok('the code is shown at once, with how to use it', len(code) == 14 and 'New User? Use Your Code' in await pr.inner_text(row + ' .pp-form'), code)
        async with pr.expect_download() as dl: await pr.click(row + ' button:has-text("Download Slip")')
        data = open(await (await dl.value).path(), 'rb').read(); ok('the slip downloads as a PDF', data[:5] == b'%PDF-' and len(data) > 1500)
        await shot(pr, 'c1-parent-code')
        await pr.click(row + ' button:has-text("Done")'); await pr.locator(row).filter(has_text='Code waiting').wait_for(timeout=10000)
        ok('the account now says a code is waiting', True)
        par = await new_page(b, 390, 800); await par.goto(BASE); await par.wait_for_selector('#lg_newuser'); await par.click('#lg_newuser')
        await par.fill('#lg_code', 'AAAA-BBBB-CCCC'); await par.click('#lg_cdgo'); await wait(par, "/not right/.test(document.getElementById('lg_msg').textContent)")
        ok('a wrong code is refused plainly', True)
        await par.fill('#lg_code', code); await par.click('#lg_cdgo'); await par.wait_for_selector('#lg_cd2:not([hidden])')
        await shot(par, 'c2-new-user-phone')
        await par.fill('#lg_cuser', 'khan.family'); await par.fill('#lg_cpass', 'short'); await par.fill('#lg_cpass2', 'short'); await par.click('#lg_cdgo'); await wait(par, "/at least 8|8 characters/i.test(document.getElementById('lg_msg').textContent)")
        ok('a weak password is refused before anything is sent', True)
        await par.fill('#lg_cpass', 'Parent-Pass-1'); await par.fill('#lg_cpass2', 'Parent-Pass-1'); await par.click('#lg_cdgo'); await portal_open(par)
        ok('the parent signs up on a phone and his portal opens', await par.evaluate("ME.name") == 'Mr Khan')
        ok('nothing went wrong', not pr.errs and not par.errs, (pr.errs + par.errs)[:4])
        await b.close()
    done('browser sign-up codes')
asyncio.run(main())
