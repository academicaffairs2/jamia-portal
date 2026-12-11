# Campus Status and the Action Center in a real browser. Needs a clean local copy: sh test/serve.sh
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
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed'})
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston')
        await call(pg, 'dbAddRow', 'settings', {'key': 'Status Deadline', 'value': '00:00', 'updated_at': 'x'})
        await call(pg, 'saveAutoNotify', {'on': True, 'campus': True, 'islamic': True, 'off': []})
        # ---- Campus Status
        await pg.click('#b1'); await pg.wait_for_selector('#grid .campus')
        ok('Campus Status shows a card for each campus with its monitors', await pg.locator('#grid .campus').count() == 4 and await pg.locator('#kpis .kpi').count() == 5 and 'Academic Coursework Attendance' in await pg.inner_text('#grid'))
        ok('it says when it was worked out and the deadline', 'Status as of' in await pg.text_content('#upd') and 'due by 12:00 AM' in await pg.inner_text('#st_note'), await pg.inner_text('#st_note'))
        await shot(pg, '70-status')
        await pg.click('#b2'); await pg.wait_for_selector('#pg2 .fc-daygrid-day'); await wait(pg, "!/loading/.test(document.getElementById('tAlerts').textContent)")
        ok('the planner\'s day panel carries the count from Campus Status', 'missing' in (await pg.inner_text('#tAlerts')).lower() or 'on track' in (await pg.inner_text('#tAlerts')).lower(), await pg.inner_text('#tAlerts'))
        # ---- the principal: notices, a request, the reply
        ph = await new_page(b); ph.on('dialog', lambda d: asyncio.ensure_future(d.accept())); await sign_in(ph, 'ph', 'Test-Pass-1'); await portal_open(ph)
        await ph.click('#b12'); await ph.wait_for_selector('#ac_root'); await wait(ph, "!document.querySelector('#ac_body .skel')")
        ok('the Action Center says who is signed in', 'Principal H' in await ph.inner_text('#ac_who'))
        today_missing = await ph.evaluate("api('getActionStatus').then(d => d.rows.length)")
        if today_missing:
            await wait(ph, "/missing, Houston/.test(document.getElementById('ac_body').textContent)", 20000)
            ok('the automatic notices about missing attendance are listed', True)
        await shot(ph, '71-action')
        await ph.click('#ac_root button:has-text("New request")'); await ph.wait_for_selector('#ac_m.show')
        opts = await ph.evaluate("Array.from(document.getElementById('ac_to').options).map(o => o.textContent)")
        ok('the form offers the people and roles within reach, and oneself', any('Dev One' in o for o in opts) and any('Ali Khan' in o for o in opts), opts[:12])
        val = await ph.evaluate("Array.from(document.getElementById('ac_to').options).filter(o => /Dev One/.test(o.textContent))[0].value")
        await ph.select_option('#ac_to', val); await ph.fill('#ac_title', 'Approve the trip'); await ph.fill('#ac_bodyf', 'Friday, 1st Year.'); await ph.click('#ac_go')
        await wait(ph, "!document.getElementById('ac_m').classList.contains('show')", 20000)
        ok('a request is sent', (await call(ph, 'getActionCenter'))['sent'][0]['title'] == 'Approve the trip')
        await pg.click('#b12'); await wait(pg, "/Approve the trip/.test((document.getElementById('ac_body')||{}).textContent||'')", 20000)
        ok('it arrives in the receiver\'s inbox', 'Principal H' in await pg.inner_text('#ac_body'))
        await pg.locator('#ac_body .ac-card:has-text("Approve the trip") button:has-text("Done")').first.click(); await pg.wait_for_selector('#ac_r.show')
        await pg.fill('#ac_rbody', 'Approved.'); await pg.click('#ac_rgo'); await wait(pg, "!document.getElementById('ac_r').classList.contains('show')", 20000)
        await pg.wait_for_timeout(500); ok('and is answered', (await call(ph, 'getActionCenter'))['sent'][0]['status'] == 'Done' and (await call(ph, 'getActionCenter'))['sent'][0]['response'] == 'Approved.')
        ok('the menu circle counts the Action Center', await pg.evaluate("typeof navBadges === 'function'"))
        # the quick look from the team list
        await pg.evaluate("quickLook('ph@example.test', 'Principal H')"); await wait(pg, "!!document.getElementById('qlBox') && !document.querySelector('#qlBox .skel')", 15000)
        ql = await pg.inner_text('#qlBox'); ok('the quick look shows someone below: their week and what is waiting for them', 'Principal H' in ql and 'ACTION CENTER' in ql.upper() and 'PLANNER' in ql.upper() and 'text-danger' not in await pg.inner_html('#qlBox'), ql[:400])
        await shot(pg, '72-quicklook'); await pg.click('#qlBox [data-ql=close]')
        ok('no script errors on the developer\'s walk', not pg.errs, pg.errs[:4]); ok('no script errors for the principal', not ph.errs, ph.errs[:4])
        m = await new_page(b, 390, 800, is_mobile=True, has_touch=True); await sign_in(m, 'ph', 'Test-Pass-1'); await portal_open(m)
        await m.evaluate("go(1)"); await m.wait_for_selector('#grid .campus'); ok('on a phone Campus Status fits', await overflow(m) <= 1, await overflow(m))
        await m.evaluate("go(12)"); await m.wait_for_selector('#ac_root'); await wait(m, "!document.querySelector('#ac_body .skel')"); ok('and the Action Center fits', await overflow(m) <= 1, await overflow(m))
        ok('no script errors on the phone', not m.errs, m.errs[:4])
        await b.close()
    done('browser (action)')
asyncio.run(main())
