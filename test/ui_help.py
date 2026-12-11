# The Help Center in a real browser: the guide and its search, a report, the Developer's inbox, the reply coming back.
# Needs a clean local copy: sh test/serve.sh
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
        await fresh_site(pg); await person(pg, 'Teacher H', 'th', 'Teacher (Jamia tul Madinah Houston)', 'Houston')
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan'}); await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        # ---- the teacher: guide, search, report
        t = await new_page(b, 1280, 820); await sign_in(t, 'th', 'Test-Pass-1'); await portal_open(t); await t.click('#b8'); await t.wait_for_timeout(300); await t.click('#b15'); await t.wait_for_selector('#hp_list .hp-q')
        ok('the guide opens with its groups, and the parts along the top', [x.strip() for x in await t.locator('#hp_subs .is-sub').all_inner_texts()] == ['Guide', 'Report A Problem', 'My Reports', "What's New"] and await t.locator('#hp_list .hp-q').count() > 80, await t.locator('#hp_list .hp-q').count())
        ok('a teacher is not shown what is only for those who change Roles & Users', 'How is the academic year closed?' not in await t.inner_text('#hp_list') and 'How do I take attendance for my period?' in await t.inner_text('#hp_list'))
        await t.fill('#hp_q', 'forgot password'); await wait(t, "/answer/.test(document.getElementById('hp_list').textContent)")
        ok('search finds the answer and opens the best one', 'I forgot my password' in await t.inner_text('#hp_list .hp-q[open] summary'), await t.inner_text('#hp_list')); await shot(t, 'd0-help-guide')
        await t.fill('#hp_q', 'take attendance'); await wait(t, "/take attendance for my period/i.test(document.getElementById('hp_list').textContent)"); await t.locator('#hp_list .hp-q[open] button:has-text("Open Islamic Studies")').click()
        ok('an answer can open the page it is about', await t.evaluate("JTM.current()") == 8); await t.click('#b15')
        await t.click('#hp_subs .is-sub:has-text("Report A Problem")'); await t.wait_for_selector('#hp_fw')
        ok('the report form starts on the page the person came from', await t.input_value('#hp_fp') == 'Islamic Studies', await t.input_value('#hp_fp'))
        await t.click('#hp_send'); await wait(t, "/sentence or two/.test(document.getElementById('toast').textContent)"); ok('an empty report is not sent', True)
        await t.fill('#hp_fw', 'How do I take attendance for my period when a student is tardy?'); await t.wait_for_selector('#hp_sug .hp-q', timeout=5000); ok('typing a report suggests guide entries that may answer it', await t.locator('#hp_sug .hp-q').count() >= 1)
        await t.fill('#hp_fw', 'The marks grid stays empty when I open my class.'); await t.click('#hp_send'); await t.wait_for_selector('.hp-rep')
        txt = await t.inner_text('#hp_body'); ok('after sending, My Reports shows it as New', 'The marks grid stays empty' in txt and 'New' in txt and 'My Reports (1)' in await t.inner_text('#hp_subs'), txt)
        ok('the form no longer speaks of email', 'email' not in (await t.inner_text('#hp_root')).lower())
        await t.locator('#hp_subs .is-sub').nth(3).click(); await t.wait_for_selector('.hp-rep'); ok("What's New tells of the move", 'keeps its own records' in await t.inner_text('#hp_body'))
        # ---- the Developer answers
        await pg.reload(); await portal_open(pg); await wait(pg, "!!document.querySelector('#b15 .nbadge') && document.querySelector('#b15 .nbadge').textContent.trim() === '1'", 20000); ok('the Developer sees a mark on the Help Center for the new report', True)
        await pg.click('#b15'); await pg.wait_for_selector('#hp_subs .is-sub:has-text("Reports Inbox (1 new)")'); await pg.click('#hp_subs .is-sub:has-text("Reports Inbox")'); await pg.wait_for_selector('#hp_body .hp-rep')
        txt = await pg.inner_text('#hp_body'); ok('the inbox shows who sent it, their role and campus, and what they wrote', 'Teacher H' in txt and 'Teacher (Jamia tul Madinah Houston)' in txt and 'The marks grid stays empty' in txt and 'Islamic Studies' in txt, txt[:300]); await shot(pg, 'd1-help-inbox')
        await pg.select_option('#hp_is0', 'Done'); await pg.fill('#hp_ir0', 'The class had no students in that year. They are on the roster now.'); await pg.click('#hp_body button:has-text("Save Reply")')
        await wait(pg, "/No report is waiting/.test(document.getElementById('hp_body').textContent)"); ok('after the reply it leaves the open list', True)
        await pg.click('#hp_body .hp-chip:has-text("Done (1)")'); await pg.wait_for_selector('#hp_body .hp-rep'); ok('and is found under Done', 'Last answered' in await pg.inner_text('#hp_body'))
        rid = (await call(pg, 'helpInbox', {}))['rows'][0]['id']
        await pg.goto(pg.url.split('#')[0] + '#report=' + rid); await pg.reload(); await portal_open(pg)
        await pg.wait_for_selector('#hp_body .hp-rep.hp-linked', timeout=20000)
        ok('the link in the email opens the inbox at that report', await pg.get_attribute('#hp_body .hp-rep.hp-linked', 'data-rep') == rid and '#report' not in pg.url)
        ok('which has a Delete button', await pg.locator('#hp_body .hp-rep.hp-linked button:has-text("Delete")').count() == 1)
        ok('nothing went wrong on the page for the Developer', not pg.errs, pg.errs[:4])
        # ---- the reply comes back
        await t.reload(); await portal_open(t); await wait(t, "!!document.querySelector('#b15 .nbadge') && document.querySelector('#b15 .nbadge').textContent.trim() === '1'", 20000); ok('the sender sees a mark on the Help Center', True)
        await t.click('#b15'); await t.wait_for_selector('#hp_subs .is-sub'); await t.click('#hp_subs .is-sub:has-text("My Reports")'); await t.wait_for_selector('.hp-reply')
        ok('and reads the reply and the status under My Reports', 'They are on the roster now.' in await t.inner_text('.hp-reply') and 'Done' in await t.inner_text('.hp-rep'))
        await wait(t, "!document.querySelector('#b15 .nbadge') || document.querySelector('#b15 .nbadge').hidden || document.querySelector('#b15 .nbadge').textContent.trim() === ''", 20000); ok('looking clears the mark', True)
        await t.click('.hp-rep button:has-text("Delete")'); await t.wait_for_selector('#jtmAsk'); await t.click('#jtmAsk [data-a=yes]'); await wait(t, "/have not sent a report yet/.test(document.getElementById('hp_body').textContent)"); ok('a report is deleted after asking', True)
        ok('nothing went wrong on the page for the teacher', not t.errs, t.errs[:4])
        # ---- a student on a phone
        s = await new_page(b, 390, 800); await sign_in(s, 'ali.khan', 'Student-Pass-1'); await portal_open(s); await s.evaluate("go(15)"); await s.wait_for_selector('#hp_list .hp-q')
        txt = await s.inner_text('#hp_list'); ok('a student sees the entries written for students and for everyone, not the staff ones', 'Where do I see my marks?' in txt and 'How do I post an assignment?' not in txt and await s.locator('#hp_subs .is-sub').count() == 4)
        ok('on a phone the page fits', await overflow(s) <= 0, await overflow(s)); await shot(s, 'd2-help-phone'); ok('nothing went wrong on the phone', not s.errs, s.errs[:4])
        await b.close()
    done('browser help')
asyncio.run(main())
