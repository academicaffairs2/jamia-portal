# Islamic Studies in a real browser: subjects, class attendance, assignments, the Gradebook inside it. Needs a clean local copy: sh test/serve.sh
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
        # a campus with a year of students, a teacher on one square, a student who can sign in, a subject in the square
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed\nUmar Farooq\nZaid Malik'})
        await person(pg, 'Teacher One', 't1', 'Teacher (Jamia tul Madinah Houston)', 'Houston'); await person(pg, 'Tutor One', 'tu1', 'Tutor (Jamia tul Madinah Houston)', 'Houston')
        await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        grid = await call(pg, 'getTeachingGrid')
        key = lambda y, per: [c['key'] for c in grid['cells'].values() if c['campus'] == 'Houston' and c['year'] == y and c['period'] == per][0]
        H11, H12 = key('1st Year', '1st Period'), key('1st Year', '2nd Period')
        await call(pg, 'setClassOn', [H11, H12], True); await call(pg, 'assignTeacher', H11, 't1@example.test', True)
        await call(pg, 'saveCurriculum', 'Houston', '1st Grade', [{'name': 'Nahw', 'books': [{'name': 'Nahw Mir', 'link': 'https://example.test/nahw.pdf'}]}, {'name': 'Sarf', 'books': []}])
        C1 = (await call(pg, 'gbAddLine', H11, 'Semester 1', 'Nahw'))['id']
        await pg.reload(); await portal_open(pg)

        # ---- the page and its four parts
        ok('the Gradebook has no menu entry of its own for someone who has Islamic Studies', await pg.evaluate("document.getElementById('b14').hidden && !document.getElementById('b8').hidden"))
        await call(pg, 'saveSchedule', {'classDays': 'Sun-Sat'})   # classes every day, so the walk is the same on a weekend
        await pg.click('#b8'); await wait(pg, "document.querySelectorAll('#is_subs .is-sub').length >= 4")
        ok('Islamic Studies opens with its four parts', [x.strip() for x in await pg.locator('#is_subs .is-sub').all_inner_texts()] == ['Subjects & Books', 'Attendance', 'Assignments', 'Gradebook'], await pg.locator('#is_subs .is-sub').all_inner_texts())
        await wait(pg, "/Nahw/.test(document.getElementById('is_body').textContent)")
        ok('the subjects and books saved for a campus are shown', 'Nahw Mir' in await pg.inner_text('#is_body'))
        await shot(pg, '30-islamic-subjects')

        # ---- class attendance
        await pg.click('#is_subs .is-sub:has-text("Attendance")'); await pg.wait_for_selector('#per_root .pr-grid')
        txt = await pg.inner_text('#per_root')
        ok('the day grid shows the campus, its years and its periods', 'Houston' in txt and '1st Year' in txt and '6th Period' in txt and '0 of 2 class periods taken' in txt, txt[:300])
        ok('a period that is running is waiting or missing, the rest are not running', await pg.locator('#per_root .pr-inactive').count() == 34 and await pg.locator('#per_root .pr-waiting, #per_root .pr-missing').count() == 2)
        ok('a period carries its subject', 'Nahw' in await pg.locator('[data-pr-key="%s"]' % H11).inner_text())
        await shot(pg, '31-attendance-grid')
        await pg.click('[data-pr-key="%s"]' % H11); await pg.wait_for_selector('#per_root .pr-row')
        ok('opening a square lists its students, nobody marked', await pg.locator('#per_root .pr-row').count() == 4 and await pg.locator('#per_root .pr-seg .on').count() == 0)
        ok('Save waits until everyone has a mark', await pg.is_disabled('[data-pr="save"]') and '4 not marked' in await pg.inner_text('#pr_foot'))
        await pg.click('[data-pr="allp"]')
        ok('Mark All Present fills the rest', await pg.locator('#per_root .pr-seg .on.Present').count() == 4 and not await pg.is_disabled('[data-pr="save"]'))
        row = lambda n: pg.locator('#per_root .pr-row:has-text("%s")' % n)
        await row('Bilal Ahmed').locator('[data-pr-st="Tardy"]').click(); await row('Bilal Ahmed').locator('[data-pr-f="time"]').fill('8:12')
        await row('Umar Farooq').locator('[data-pr-st="Absent"]').click(); await row('Umar Farooq').locator('[data-pr-f="reason"]').fill('Sick')
        ok('a tardy asks for the time, an absence for a reason, and the count follows', '2 present' in (await pg.inner_text('#pr_foot')).replace('\n', ' ') and '1 tardy' in (await pg.inner_text('#pr_foot')).replace('\n', ' '), await pg.inner_text('#pr_foot'))
        # a half-marked class survives a look at another part
        await pg.click('#is_subs .is-sub:has-text("Subjects")'); await wait(pg, "!document.getElementById('per_root')")
        await pg.click('#is_subs .is-sub:has-text("Attendance")'); await pg.wait_for_selector('#per_root .pr-row')
        ok('marks chosen but not yet saved are still there after a look at another part', await pg.locator('#per_root .pr-seg .on.Tardy').count() == 1 and await row('Umar Farooq').locator('[data-pr-f="reason"]').input_value() == 'Sick')
        await shot(pg, '32-attendance-form')
        await pg.click('[data-pr="save"]'); await wait(pg, "/Saved\\./.test(document.getElementById('per_root').textContent)")
        txt = await pg.inner_text('#per_root')
        ok('the day is saved and says who took it', '2 present, 1 tardy, 1 absent, 0 excused' in txt and 'Taken by Dev One' in txt and 'Save Changes' in txt, txt[:400])
        await row('Umar Farooq').locator('[data-pr-st="Present"]').click(); await pg.click('[data-pr="save"]'); await wait(pg, "/1 mark was changed/.test(document.getElementById('per_root').textContent)")
        ok('saving again says what changed', 'Umar Farooq (Absent (Sick) to Present)' in await pg.inner_text('#per_root'))
        await pg.click('[data-pr-tab="log"]'); await wait(pg, "/Umar Farooq/.test(document.getElementById('pr_in').textContent) && !!document.querySelector('#pr_in .pr-t')")
        ok('the change is in the class\'s list of changes', 'Absent (Sick)' in await pg.inner_text('#pr_in') and 'Dev One' in await pg.inner_text('#pr_in'))
        await pg.click('[data-pr-tab="month"]'); await pg.wait_for_selector('#pr_in .pr-m')
        ok('the month shows each student with the day\'s mark', await pg.locator('#pr_in .pr-m td.T').count() == 1 and await pg.locator('#pr_in .pr-m td.P').count() == 3 and '1/1' in await pg.inner_text('#pr_in'))
        await shot(pg, '33-attendance-month')
        await pg.click('[data-pr="back"]'); await wait(pg, "!!document.querySelector('#per_root .pr-done')")
        ok('back on the grid the square is taken', 'Taken' in await pg.locator('[data-pr-key="%s"]' % H11).inner_text() and '4 of 4 here' in await pg.locator('[data-pr-key="%s"]' % H11).inner_text() and '1 of 2 class periods taken' in await pg.inner_text('#per_root'))
        await pg.click('[data-pr="prev"]'); await wait(pg, "!document.querySelector('#per_root .pr-done') && !!document.querySelector('#per_root .pr-grid')")
        ok('the day before shows nothing taken, and Today brings it back', await pg.locator('[data-pr="today"]').count() == 1)
        await pg.click('[data-pr="today"]'); await wait(pg, "!!document.querySelector('#per_root .pr-done')")
        await pg.click('[data-pr-key="%s"]' % key('3rd Year', '1st Period')); await wait(pg, "/not running/.test(document.getElementById('per_root').textContent) && !!document.getElementById('pr_in')")
        ok('a square that is not running opens on its month and cannot be taken', await pg.locator('[data-pr="save"]').count() == 0)
        await pg.click('[data-pr="back"]'); await pg.wait_for_selector('#per_root .pr-grid')

        # ---- assignments, and through them the Gradebook
        await pg.click('#is_subs .is-sub:has-text("Assignments")'); await wait(pg, "/New assignment/.test(document.getElementById('is_body').textContent)")
        ok('only classes that are running are offered', '1st Year, 2nd Period' in await pg.inner_text('#is_body') and '3rd Period' not in await pg.inner_text('#is_body') and '2nd Year' not in (await pg.inner_text('#is_body')).split('All classes')[1])
        await pg.click('#is_body button:has-text("New assignment")'); await pg.wait_for_selector('#is_am.show')
        await pg.fill('#is_a_title', 'Read Chapter 3'); await pg.fill('#is_a_desc', 'Pages 10 to 20')
        opts = await pg.evaluate("Array.from(document.getElementById('is_a_cls').options).map(o => [o.value, o.textContent])")
        pick = [o[0] for o in opts if 'Nahw' in o[1]]
        ok('the class list offers the square that has a subject', len(pick) == 1, opts)
        await pg.select_option('#is_a_cls', pick[0]); await pg.evaluate("(function(){var d=new Date(Date.now()+3*864e5);document.getElementById('is_a_dl').value=d.toISOString().slice(0,10)+'T17:00';})()")
        await pg.select_option('#is_a_cat', 'Homework'); await pg.fill('#is_a_pts', '20'); await pg.click('#is_a_go')
        await wait(pg, "!document.getElementById('is_am').classList.contains('show') && /Read Chapter 3/.test(document.getElementById('is_body').textContent)")
        ok('an assignment is posted and shown', 'Pages 10 to 20' in await pg.inner_text('#is_body'))
        await wait(pg, "/Enter Marks/.test(document.getElementById('is_body').textContent)")
        await shot(pg, '34-assignments')
        await pg.click('#is_body button:has-text("Enter Marks")'); await wait(pg, "/Read Chapter 3/.test(document.getElementById('is_gb').textContent) && /0 of 4 marked/.test(document.getElementById('is_gb').textContent)")
        ok('Enter Marks opens the Gradebook part on that assignment, one column at a time', not await pg.is_hidden('#is_gb') and await pg.is_hidden('#is_body') and 'Ali Khan' in await pg.inner_text('#is_gb'))
        await shot(pg, '35a-gradebook-one')
        await pg.click('#is_gb button:has-text("All Columns")'); await pg.wait_for_selector('#is_gb .gb-grid input')
        ok('All Columns shows the grid with the assignment as a column', 'Read Chapter 3' in await pg.inner_text('#is_gb .gb-grid thead') and await pg.locator('#is_gb .gb-grid tbody tr').count() == 4)
        cell = pg.locator('#is_gb .gb-grid tbody tr:has-text("Ali Khan") input').first
        await cell.fill('18'); await cell.press('Enter')
        await wait(pg, "/90/.test((document.querySelector('#is_gb .gb-grid tbody tr td.gb-res')||{}).textContent||'')")
        await wait(pg, "/saved/i.test((document.getElementById('gb_st')||{}).textContent||'')", 20000)
        ok('a typed mark saves by itself and the result follows', '90' in await pg.locator('#is_gb .gb-grid tbody tr:has-text("Ali Khan") td.gb-res').inner_text(), await pg.inner_text('#gb_st'))
        gbt = await pg.inner_text('#is_gb'); ok('the page no longer speaks of a daily update or sending', not any(w in gbt for w in ['Send to Students', 'daily update', 'Update Now', 'workbook']), gbt[:300])
        ok('an assignment\'s column is published from the start', 'Published' in await pg.locator('#is_gb .gb-pub').first.inner_text())
        await shot(pg, '35-gradebook-class')
        await pg.click('#is_subs .is-sub:has-text("Gradebook")'); await pg.click('#gb_subs button:has-text("Classes")'); await pg.wait_for_selector('#is_gb .gb-cls')
        ok('the Gradebook lists the class', 'Nahw' in await pg.inner_text('#is_gb .gb-cls'))
        ok('no script errors on the developer\'s walk', not pg.errs, pg.errs[:4])

        # ---- the teacher: his own square only
        t = await new_page(b); t.on('dialog', lambda d: asyncio.ensure_future(d.accept())); await sign_in(t, 't1', 'Test-Pass-1'); await portal_open(t)
        await t.click('#b8'); await wait(t, "document.querySelectorAll('#is_subs .is-sub').length >= 3")
        await t.click('#is_subs .is-sub:has-text("Attendance")'); await t.wait_for_selector('#per_root .pr-grid')
        ok('a teacher sees only the period he is on', await t.locator('#per_root .pr-c').count() == 1 and 'Taken' in await t.inner_text('#per_root .pr-c'))
        await t.click('#per_root .pr-c'); await t.wait_for_selector('#per_root .pr-row')
        ok('and opens it with what was saved', await t.locator('#per_root .pr-seg .on.Tardy').count() == 1 and await t.locator('#per_root .pr-row:has-text("Bilal Ahmed") [data-pr-f="time"]').input_value() == '8:12')
        ok('no script errors for the teacher', not t.errs, t.errs[:4])

        # ---- the student: his own marks and attendance, live
        s = await new_page(b); await sign_in(s, 'ali.khan', 'Student-Pass-1'); await portal_open(s)
        await s.click('#b8'); await wait(s, "document.querySelectorAll('#is_subs .is-sub').length >= 2")
        await s.click('#is_subs .is-sub:has-text("Attendance")'); await wait(s, "!!document.querySelector('#per_root .stu-tiles')")
        txt = await s.inner_text('#per_root')
        ok('a student sees his own attendance and no form', 'Ali Khan' in txt and 'Present' in txt and await s.locator('#per_root .pr-seg, #per_root .pr-grid').count() == 0 and await s.locator('#per_root .stu-day.Present').count() == 1, txt[:300])
        await shot(s, '36-student-attendance')
        subs = [x.strip() for x in await s.locator('#is_subs .is-sub').all_inner_texts()]
        if 'Gradebook' in subs:
            await s.click('#is_subs .is-sub:has-text("Gradebook")'); await wait(s, "/Read Chapter 3/.test(document.getElementById('is_gb').textContent)")
            ok('a published mark is on the student\'s page straight away', '18' in await s.inner_text('#is_gb'))
        else:
            await s.click('#b14'); await wait(s, "/Read Chapter 3/.test(document.getElementById('pg14').textContent)")
            ok('a published mark is on the student\'s page straight away', '18' in await s.inner_text('#pg14'))
        await shot(s, '37-student-gradebook')
        ok('no script errors for the student', not s.errs, s.errs[:4])

        # ---- someone with the Gradebook but not Islamic Studies keeps it as a page of its own
        tu_role = 'Tutor (Jamia tul Madinah Houston)'
        await call(pg, 'saveAccess', tu_role, {'Islamic Studies': 'none', 'Gradebook': 'view'})
        tu = await new_page(b); await sign_in(tu, 'tu1', 'Test-Pass-1'); await portal_open(tu)
        ok('the Gradebook is on the menu of someone without Islamic Studies', await tu.evaluate("!document.getElementById('b14').hidden && document.getElementById('b8').hidden"))
        await tu.click('#b14'); await wait(tu, "!!document.querySelector('#pg14 #gb_root') && !document.getElementById('pg14').hidden && /Classes|No classes|Marks/.test(document.getElementById('pg14').textContent)")
        ok('and opens as its own page', await tu.evaluate("JTM.current()") == 14)
        ok('no script errors for that person', not tu.errs, tu.errs[:4])

        # ---- a phone
        ph = await new_page(b, 390, 800, is_mobile=True, has_touch=True); await sign_in(ph, 't1', 'Test-Pass-1'); await portal_open(ph)
        await ph.evaluate("go(8)"); await wait(ph, "document.querySelectorAll('#is_subs .is-sub').length >= 3")
        await ph.click('#is_subs .is-sub:has-text("Attendance")'); await ph.wait_for_selector('#per_root .pr-c'); await ph.click('#per_root .pr-c'); await ph.wait_for_selector('#per_root .pr-row')
        ok('on a phone the attendance form fits the screen', await overflow(ph) <= 1, await overflow(ph))
        box = await ph.locator('#per_root .pr-seg button').first.bounding_box()
        ok('and the mark buttons are big enough to tap', box['height'] >= 36, box)
        await shot(ph, '38-phone-attendance')
        ok('no script errors on the phone', not ph.errs, ph.errs[:4])
        await b.close()
    done('browser (islamic)')
asyncio.run(main())
