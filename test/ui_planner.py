# The Planner and Announcements in a real browser. Needs a clean local copy: sh test/serve.sh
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
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston')
        # ---- the planner is the first page
        await pg.wait_for_selector('#pg2 .fc-daygrid-day', timeout=20000)
        ok('the portal opens on the Planner with its calendar', await pg.evaluate("JTM.current()") == 2 and await pg.locator('#pg2 .fc-daygrid-day').count() >= 28 and await pg.evaluate("typeof FullCalendar === 'object' && typeof rrule === 'object'"))
        ok('today is shown beside it, with the task box', 'TODAY' in (await pg.inner_text('#tRel')).upper() and await pg.is_visible('#tdText'))
        # a task
        await pg.fill('#tdText', 'Call the tutors'); await pg.click('button:has-text("Add task")'); await wait(pg, "/Call the tutors/.test(document.getElementById('todos').textContent)")
        await wait(pg, "window.__n === undefined && true"); await pg.wait_for_timeout(1200)
        ok('a task is added and saved', (await call(pg, 'getPlanner'))['todos'][0]['Text'] == 'Call the tutors')
        # an entry, through the form
        await pg.evaluate("openEv(null, { start: new Date(), end: null, allDay: true })"); await pg.wait_for_selector('#evModal.show')
        await pg.fill('#eTitle', 'Staff meeting'); await pg.click('#eSave'); await wait(pg, "!document.getElementById('evModal').classList.contains('show')")
        await wait(pg, "/Staff meeting/.test(document.getElementById('cal').textContent)")
        ok('an entry is added from the form and shows on the calendar and on today', 'Staff meeting' in await pg.inner_text('#today'))
        await pg.wait_for_timeout(800); pl = await call(pg, 'getPlanner')
        ok('and is saved as the person\'s own', len(pl['events']) == 1 and pl['events'][0]['Title'] == 'Staff meeting' and pl['events'][0]['Owner'] == 'dev@example.test')
        await shot(pg, '60-planner')
        # open it, delete it through the portal's own question
        await pg.locator('#cal .fc-event:has-text("Staff meeting")').first.click(); await pg.wait_for_selector('#sumModal.show')
        ok('clicking an entry shows its summary', 'Staff meeting' in await pg.inner_text('#sumBody'))
        await pg.click('#sumEdit'); await pg.wait_for_selector('#evModal.show'); await pg.click('#eDel'); await pg.wait_for_selector('#jtmAsk')
        ok('deleting asks first, in the page', 'Delete this entry?' in await pg.inner_text('#jtmAsk h4'))
        await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "!/Staff meeting/.test(document.getElementById('cal').textContent)")
        await pg.wait_for_timeout(600); ok('the entry is removed', len((await call(pg, 'getPlanner'))['events']) == 0)

        # ---- announcements
        await pg.click('#b10'); await pg.wait_for_selector('#an_root'); await wait(pg, "!document.querySelector('#an_body .skel')")
        await pg.click('#an_root button:has-text("New")'); await pg.wait_for_selector('#an_m.show')
        await pg.fill('#an_title', 'Exam week'); await pg.fill('#an_msg', 'Exams start Monday.')
        await pg.locator('#an_c label:has-text("All campuses")').click(); await pg.locator('#an_g label:has-text("All grades")').click()
        ok('the form says who will see it', 'Who sees it' in await pg.inner_text('#an_who') and 'Choose' not in await pg.inner_text('#an_who'), await pg.inner_text('#an_who'))
        await shot(pg, '61-announce-form')
        await pg.click('#an_go'); await wait(pg, "!document.getElementById('an_m').classList.contains('show') && /Exam week/.test(document.getElementById('an_body').textContent)", 20000)
        ok('an announcement is posted and listed', 'Exams start Monday.' in await pg.inner_text('#an_body'))
        await pg.click('#b2'); await wait(pg, "/Announcement: Exam week/.test(document.getElementById('cal').textContent)")
        ok('and it is on the planner', True)
        ok('no script errors on the developer\'s walk', not pg.errs, pg.errs[:4])
        ph = await new_page(b); await sign_in(ph, 'ph', 'Test-Pass-1'); await portal_open(ph)
        await wait(ph, "/Announcement: Exam week/.test((document.getElementById('cal')||{}).textContent||'')", 20000)
        ok('the principal\'s planner shows the announcement', True)
        await ph.locator('#cal .fc-event:has-text("Exam week")').first.click(); await ph.wait_for_selector('#sumModal.show')
        ok('and says who it is from, without an Edit button', 'Dev One' in await ph.inner_text('#sumBody') and await ph.is_hidden('#sumEdit'), await ph.inner_text('#sumBody'))
        ok('no script errors for the principal', not ph.errs, ph.errs[:4])
        m = await new_page(b, 390, 800, is_mobile=True, has_touch=True); await sign_in(m, 'ph', 'Test-Pass-1'); await portal_open(m)
        await m.wait_for_selector('#pg2 .fc-daygrid-day'); ok('on a phone the planner fits the screen', await overflow(m) <= 1, await overflow(m))
        await shot(m, '62-phone-planner'); ok('no script errors on the phone', not m.errs, m.errs[:4])
        await b.close()
    done('browser (planner)')
asyncio.run(main())
