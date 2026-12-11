# Progress Reports in a real browser: generate, the sheets, the PDF, exam scores, tiers and adjustments, the archive, a student's overview.
# Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, datetime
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
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900, accept_downloads=True)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed\nUmar Farooq'})
        await person(pg, 'Principal H', 'ph', 'Principal (Jamia tul Madinah Houston)', 'Houston'); await person(pg, 'Teacher H', 'th', 'Teacher (Jamia tul Madinah Houston)', 'Houston')
        await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        grid = await call(pg, 'getTeachingGrid'); cells = [c for c in grid['cells'].values() if c['campus'] == 'Houston' and c['year'] == '1st Year']
        k1 = [c for c in cells if c['period'] == '1st Period'][0]['key']; k2 = [c for c in cells if c['period'] == '2nd Period'][0]['key']
        await call(pg, 'setClassOn', [k1, k2], True); await call(pg, 'assignTeacher', k1, 'th@example.test', True)
        n1 = (await call(pg, 'gbAddLine', k1, 'Semester 1', 'Nahw'))['id']; await call(pg, 'gbAddLine', k2, 'Semester 1', 'Sarf')
        sts = {s['name']: int(s['id']) for s in (await call(pg, 'rpOptions'))['campuses'][0]['students']}
        today = (await call(pg, 'prgHome', 'ac'))['today']['Houston']; d = datetime.date.fromisoformat(today); mon = d - datetime.timedelta(days=d.weekday() + 7)
        for i in range(5):
            day = (mon + datetime.timedelta(days=i)).isoformat()
            await call(pg, 'attSave', k1, {'day': day, 'records': [{'id': sts['Ali Khan'], 'status': 'Present'}, {'id': sts['Bilal Ahmed'], 'status': 'Absent' if i < 2 else 'Present'}, {'id': sts['Umar Farooq'], 'status': 'Present'}]})
        ok('nothing went wrong while setting up', not pg.errs, pg.errs[:4])
        # ---- the Principal
        pg = await new_page(b, 1400, 900, accept_downloads=True); await sign_in(pg, 'ph', 'Test-Pass-1'); await portal_open(pg)
        await pg.click('#b9'); await pg.wait_for_selector('#rp_gen .rv-card')
        ok('the page opens on Generate Reports with its five tiles', [x.strip() for x in await pg.locator('#rp_gen .rv-tile b').all_inner_texts()] == ['Whole Campus', 'A Year', 'A Class', 'A Student', 'Report Card'], await pg.inner_text('#rp_gen'))
        txt = await pg.inner_text('#rp_gen'); ok('it says the figures are live, with no sheet wording', 'Live figures' in txt and 'On the roster: 1st Year 3' in txt and 'sheet' not in txt.lower() and 'Update Now' not in txt, txt)
        ok('its tools are Exam Scores and Tiers and Adjustments', [x.strip() for x in await pg.locator('#rp_gen .rv-tools button').all_inner_texts()] == ['Exam Scores', 'Tiers and Adjustments'])
        await shot(pg, '90-reports')
        # exam scores
        await pg.click('#rp_gen .rv-tools button:has-text("Exam Scores")'); await pg.wait_for_selector('#rv_scroll table.rv-grid')
        heads = await pg.locator('#rv_scroll table.rv-grid thead th').all_inner_texts(); ok('exam scores have a column for each class of the year', len(heads) == 3 and 'nahw' in heads[1].lower() and 'sarf' in heads[2].lower(), heads)
        vals = {'Ali Khan': [95, 96], 'Bilal Ahmed': [90, 88], 'Umar Farooq': [35, 70]}
        for r, name in enumerate(['Ali Khan', 'Bilal Ahmed', 'Umar Farooq']):
            for cix in range(2): await pg.fill('#rv_scroll input[data-r="%d"][data-c="%d"]' % (r, cix), str(vals[name][cix]))
        await pg.click('#rv_exsave'); await wait(pg, "/Saved 6 scores/.test(document.getElementById('toast').textContent)")
        ok('scores are saved', True); await shot(pg, '91-exam'); await pg.click('.rv-bar button:has-text("Close")')
        # tiers
        await pg.click('#rp_gen .rv-tools button:has-text("Tiers and Adjustments")'); await pg.wait_for_selector('#rv_trows tr')
        t = await pg.inner_text('#rv_trows'); ok('the tier list shows each student with the rule that holds them', 'Needs exception' in t and 'Nahw final examination is 35%' in t and 'Tier 2, Silver' in t, t)
        ok('nothing on it speaks of sheets or updating', 'sheet' not in (await pg.inner_text('#rv_scroll')).lower() and await pg.locator('#rv_tnow').count() == 0)
        await pg.locator('#rv_trows tr:has-text("Bilal Ahmed") button').click(); await pg.select_option('#rv_a_tier', '3'); await pg.click('button:has-text("Save Adjustment")')
        await wait(pg, "/short note/.test(document.getElementById('toast').textContent)"); ok('an adjustment asks for a note', True)
        await pg.fill('#rv_a_note', 'Absent for a hospital stay.'); await pg.click('button:has-text("Save Adjustment")'); await wait(pg, "/Adjusted/.test(document.getElementById('rv_trows').textContent) && /Tier 3, Gold/.test(document.getElementById('rv_trows').textContent)")
        t = await pg.inner_text('#rv_trows tr:has-text("Bilal Ahmed")'); ok('the line shows the worked-out tier struck through beside the adjusted one', 'Tier 1, Bronze' in t and 'Tier 3, Gold' in t and 'Note: Absent for a hospital stay.' in t, t)
        await shot(pg, '92-tiers'); await pg.click('.rv-bar button:has-text("Close")')
        # a student report, on sheets
        await pg.select_option('#rp_gen select[aria-label="Student report"]', str(sts['Ali Khan'])); await pg.wait_for_selector('#rv_pages .rv-page')
        ok('a student report is laid out on letter sheets', await pg.locator('#rv_pages .rv-page').count() >= 2 and 'Ali Khan' in await pg.inner_text('#rv_title'), await pg.locator('#rv_pages .rv-page').count())
        ok('no sheet runs over its edge', await pg.evaluate("[].every.call(document.querySelectorAll('#rv_pages .rv-body'), function (b) { return b.scrollHeight <= b.clientHeight + 1; })"))
        ok('the bar offers Save To Archive and Download PDF', [x.strip() for x in await pg.locator('#rv_tools button').all_inner_texts()] == ['Save To Archive', 'Download PDF'])
        await shot(pg, '93-student-report')
        async with pg.expect_download(timeout=60000) as dl:
            await pg.click('#rv_pdf')
        f = await dl.value; path = '/tmp/dl/' + f.suggested_filename; await f.save_as(path)
        ok('Download PDF saves a real PDF named for the report', f.suggested_filename == 'Ali Khan, Full Year.pdf' and open(path, 'rb').read(5) == b'%PDF-' and os.path.getsize(path) > 20000, (f.suggested_filename, os.path.getsize(path)))
        await wait(pg, "document.getElementById('rv_pdf').textContent === 'Download PDF'")
        await pg.click('#rv_keep'); await wait(pg, "document.getElementById('rv_keep').textContent === 'Saved To Archive'"); ok('Save To Archive keeps it', await pg.locator('#rv_keep').is_disabled())
        await pg.click('.rv-bar button:has-text("Close")')
        # the report card: half a letter sheet, handed to the student
        await pg.select_option('#rp_gen select[aria-label="Report card"]', str(sts['Umar Farooq'])); await pg.wait_for_selector('#rv_pages .pc')
        t = await pg.inner_text('#rv_pages .pc'); ok('a report card opens with the student, his subjects, the four parts and the tier', await pg.locator('#rv_pages .rv-page').count() == 1 and 'Student Progress Report' in t and 'Umar Farooq' in t and 'Nahw' in t and 'Sarf' in t and 'Academic Studies' in t and 'Personal Development' in t and 'Your score so far' in t, t[:900])
        ok('a failing score is marked and the totals add up', await pg.locator('#rv_pages .pc td.bad').count() == 1 and '35' in await pg.inner_text('#rv_pages .pc td.bad') and '105' in await pg.inner_text('#rv_pages .pc tfoot') and '52.50%' in await pg.inner_text('#rv_pages .pc tfoot'), await pg.inner_text('#rv_pages .pc tfoot'))
        fits = "[].every.call(document.querySelectorAll('#rv_pages .pc-half'), function (h) { var c = h.querySelector('.pc'), m = h.querySelector('.pc-main'); var bx = h.querySelector('.box'); return h.offsetHeight === 528 && h.scrollHeight <= h.clientHeight + 1 && c.scrollHeight <= c.clientHeight + 1 && bx.scrollHeight <= bx.clientHeight + 1 && [].every.call(m.children, function (x) { return x.offsetTop + x.offsetHeight <= m.offsetTop + m.clientHeight + 1; }); })"
        ok('the card keeps to half a sheet, with nothing cut off', await pg.evaluate(fits))
        ok('it carries no attendance detail', not any(x in t for x in ['Attendance', 'Muzakara', 'Ijtima', 'Present', 'Absent']), t)
        ok('what is not entered is told to the person making it, beside the card and not on it', 'Not entered yet' in await pg.inner_text('#rv_scroll .rv-gaps') and 'Not entered' not in t)
        ok('the screen says it is a preview and what can be changed on it', 'Preview.' in await pg.inner_text('#rv_cardnote') and 'Click a score to change it' in await pg.inner_text('#rv_cardnote'))
        await pg.click('#rv_pages .pc tbody tr:has-text("Nahw") td[data-card-score] >> nth=0'); await pg.keyboard.type('82'); await pg.keyboard.press('Enter'); await wait(pg, "/Score saved/.test(document.getElementById('toast').textContent) && !document.querySelector('#rv_pages .pc td.bad') && /152/.test(document.querySelector('#rv_pages .pc tfoot').textContent)")
        t2 = await pg.inner_text('#rv_pages .pc'); ok('a score changed on the preview is saved and the card is worked out again', '76.00%' in t2 and 'No tier' not in t2, t2[:700])
        await pg.click('#rv_pages .pc tbody tr:has-text("Nahw") td[data-card-score] >> nth=0'); await pg.keyboard.type('135'); await pg.keyboard.press('Enter'); await wait(pg, "/between 0 and 100/.test(document.getElementById('toast').textContent)"); ok('a score past the possible points is refused and the card is left as it was', '82' in await pg.inner_text('#rv_pages .pc tbody tr:has-text("Nahw")'))
        await pg.click('#rv_pages .pc tbody tr:has-text("Nahw") td[data-card-score] >> nth=0'); await pg.keyboard.type('35'); await pg.keyboard.press('Enter'); await wait(pg, "!!document.querySelector('#rv_pages .pc td.bad') && /52\\.50%/.test(document.querySelector('#rv_pages .pc tfoot').textContent)")
        await pg.click('#rv_pages .pc [data-card-note]'); await pg.keyboard.type('Needs to revise Nahw before the final.'); await pg.click('#rv_title'); await wait(pg, "/Comments saved/.test(document.getElementById('toast').textContent)")
        await shot(pg, '93b-report-card')
        async with pg.expect_download(timeout=60000) as dl:
            await pg.click('#rv_pdf')
        f = await dl.value; path = '/tmp/dl/' + f.suggested_filename; await f.save_as(path)
        ok('it downloads as a PDF named for the card', f.suggested_filename == 'Umar Farooq, Progress Report Card.pdf' and open(path, 'rb').read(5) == b'%PDF-', f.suggested_filename)
        await wait(pg, "document.getElementById('rv_pdf').textContent === 'Download PDF'"); await pg.click('.rv-bar button:has-text("Close")')
        await pg.select_option('#rp_gen select[aria-label="Report card"]', 'y:1st Grade'); await pg.wait_for_selector('#rv_pages .pc')
        ok('a whole year comes as one card each, two to a sheet', await pg.locator('#rv_pages .pc').count() == 3 and await pg.locator('#rv_pages .rv-page').count() == 2 and 'Houston 1st Year, Progress Report Cards' in await pg.inner_text('#rv_title'), await pg.inner_text('#rv_title'))
        ok('the preview lists whose cards still have something missing', 'on 3 of 3 cards' in await pg.inner_text('#rv_cardnote') and await pg.locator('#rv_cardnote a[data-card-go]').count() == 3, await pg.inner_text('#rv_cardnote'))
        ok('every card of the year keeps to its half', await pg.evaluate(fits))
        ok('the comments written earlier are on that student\'s card', 'Needs to revise Nahw before the final.' in await pg.inner_text('#rv_pages .pc:has-text("Umar Farooq") .box'))
        await pg.click('#rv_pages .pc:has-text("Ali Khan") [data-card-note]'); await pg.keyboard.type('x' * 400); await pg.click('#rv_title'); await wait(pg, "/shortened to fit/.test(document.getElementById('toast').textContent)")
        ok('long comments are shortened to what fits the box', len((await pg.inner_text('#rv_pages .pc:has-text("Ali Khan") .box')).strip()) == 280 and await pg.evaluate(fits))
        await shot(pg, '93c-report-cards-year'); await pg.click('.rv-bar button:has-text("Close")')
        # a campus report
        await pg.click('#rp_gen button:has-text("Campus Report")'); await pg.wait_for_selector('#rv_pages .rv-page', timeout=30000)
        t = await pg.inner_text('#rv_pages'); ok('a campus report has the tiers, what was filled in and every student', 'Students by tier' in t and 'What was filled in, by program' in t and 'By person' in t and 'Teacher H' in t and 'Bilal Ahmed' in t, t[:600])
        ok('its sheets do not run over either', await pg.evaluate("[].every.call(document.querySelectorAll('#rv_pages .rv-body'), function (b) { return b.scrollHeight <= b.clientHeight + 1; })"))
        await shot(pg, '94-campus-report'); await pg.click('#rv_keep'); await wait(pg, "document.getElementById('rv_keep').textContent === 'Saved To Archive'"); await pg.keyboard.press('Escape')
        ok('Escape closes the report', await pg.locator('#rv_over').is_hidden())
        # a class report and a year report open
        await pg.select_option('#rp_gen select[aria-label="Class report"]', k1); await pg.wait_for_selector('#rv_pages .rv-page'); ok('a class report opens', 'Every student in this class' in await pg.inner_text('#rv_pages')); await pg.keyboard.press('Escape')
        await pg.click('#rp_gen .rv-pill:has-text("Custom Dates")'); await pg.select_option('#rp_gen select[aria-label="Year report"]', '1st Grade'); await wait(pg, "/first and last date/.test(document.getElementById('toast').textContent)")
        ok('custom dates must be chosen before a report is built', await pg.locator('#rv_over').is_hidden())
        await pg.fill('#rp_gen input[aria-label="First date"]', mon.isoformat()); await pg.fill('#rp_gen input[aria-label="Last date"]', (mon + datetime.timedelta(days=1)).isoformat())
        await pg.select_option('#rp_gen select[aria-label="Year report"]', '1st Grade'); await pg.wait_for_selector('#rv_pages .rv-page'); ok('a year report for chosen dates opens', 'Custom Dates' in await pg.inner_text('#rv_pages')); await pg.keyboard.press('Escape')
        # the archive
        await pg.click('#rp_t_arch'); await pg.wait_for_selector('#rp_arch .rv-arow')
        rows = await pg.locator('#rp_arch .rv-arow').all_inner_texts(); ok('the archive lists what was saved, newest first', len(rows) == 2 and 'Campus' in rows[0] and 'Ali Khan' in rows[1] and 'by Principal H' in rows[1], rows)
        await shot(pg, '95-archive')
        await pg.fill('#rp_asearch', 'ali'); await wait(pg, "document.querySelectorAll('#rp_arch .rv-arow').length === 1"); ok('search narrows it, and the box keeps the cursor', await pg.evaluate("document.activeElement.id") == 'rp_asearch')
        await pg.locator('#rp_arch .rv-aopen').first.click(); await pg.wait_for_selector('#rv_pages .rv-page')
        ok('a saved report opens as it stood, marked as saved', 'Saved to the archive by Principal H' in await pg.inner_text('.rv-kept') and await pg.locator('#rv_keep').count() == 0 and await pg.locator('#rv_pdf').count() == 1)
        await pg.keyboard.press('Escape'); await pg.fill('#rp_asearch', ''); await wait(pg, "document.querySelectorAll('#rp_arch .rv-arow').length === 2")
        await pg.locator('#rp_arch .rv-arow:has-text("Ali Khan") button:has-text("Remove")').click(); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "document.querySelectorAll('#rp_arch .rv-arow').length === 1")
        ok('a saved report is removed after asking', True)
        ok('the page is not wider than the screen', await overflow(pg) <= 0); ok('nothing went wrong on the page for the Principal', not pg.errs, pg.errs[:4]); pg.errs.clear()

        # ---- the teacher
        pg = await new_page(b, 1400, 900); await sign_in(pg, 'th', 'Test-Pass-1'); await portal_open(pg); await pg.click('#b9'); await pg.wait_for_selector('#rp_gen .rv-card')
        ok('a teacher is offered his own classes and students only', [x.strip() for x in await pg.locator('#rp_gen .rv-tile b').all_inner_texts()] == ['One of Your Classes', 'One of Your Students'] and await pg.locator('#rp_gen button:has-text("Tiers and Adjustments")').count() == 0)
        await pg.select_option('#rp_gen select[aria-label="Student report"]', str(sts['Ali Khan'])); await pg.wait_for_selector('#rv_pages .rv-page')
        t = await pg.inner_text('#rv_pages'); ok('his student report is Islamic Studies only', 'Islamic Studies, class by class' in t and 'Personal Development' not in t and 'Tier' not in t.split('Islamic Studies, class by class')[0], t[:300])
        await pg.keyboard.press('Escape'); await pg.click('#rp_t_arch'); await pg.wait_for_selector('#rp_arch .rv-card'); ok('his archive holds only what he saved', 'No report has been saved yet' in await pg.inner_text('#rp_arch'))
        ok('nothing went wrong on the page for the teacher', not pg.errs, pg.errs[:4])

        # ---- the student, on a phone
        ph = await new_page(b, 390, 800); await sign_in(ph, 'ali.khan', 'Student-Pass-1'); await portal_open(ph)
        await ph.wait_for_selector('#whoami .tierbtn', state='attached', timeout=20000)
        ok('a student has no Progress Reports page', await ph.locator('#b9').is_hidden())
        await ph.evaluate("RPT.mine()"); await ph.wait_for_selector('#rv_scroll .rv-flow')
        t = await ph.inner_text('#rv_scroll'); ok('My Overview shows his tier, his points and the rules', 'Ali Khan' in t and 'Tier 2, Silver' in t and 'The four programs' in t and 'Tier rules checked' in t and 'Islamic Curriculum' in t, t[:500])
        await wait(ph, "/Islamic Studies, class by class/.test(document.getElementById('rv_scroll').textContent)"); ok('then fills in with his classes, subjects and the detail', 'Islamic subjects' in await ph.inner_text('#rv_scroll'))
        ok('on a phone the overview fits the screen', await ph.evaluate("document.querySelector('.rv-flow').scrollWidth <= document.getElementById('rv_scroll').clientWidth"))
        await shot(ph, '96-student-overview-phone'); ok('nothing went wrong on the page for the student', not ph.errs, ph.errs[:4])
        # ---- the Principal on a phone: a report reads as one column, and the PDF is still full sheets
        p2 = await new_page(b, 390, 800, accept_downloads=True); await sign_in(p2, 'ph', 'Test-Pass-1'); await portal_open(p2)
        await p2.evaluate("go(9)"); await p2.wait_for_selector('#rp_gen .rv-card'); ok('on a phone the page fits', await overflow(p2) <= 0, await overflow(p2))
        await p2.select_option('#rp_gen select[aria-label="Student report"]', str(sts['Bilal Ahmed'])); await p2.wait_for_selector('#rv_scroll .rv-flow')
        t = await p2.inner_text('#rv_scroll'); ok('on a phone a report is one readable column, and says when it was adjusted', 'Bilal Ahmed' in t and 'Adjusted' in t and await p2.locator('#rv_pages').count() == 0)
        await shot(p2, '97-report-phone')
        async with p2.expect_download(timeout=60000) as dl:
            await p2.click('#rv_pdf')
        f = await dl.value; path = '/tmp/dl/phone.pdf'; await f.save_as(path); ok('and the PDF from a phone is still made of full sheets', open(path, 'rb').read(5) == b'%PDF-' and os.path.getsize(path) > 20000)
        ok('nothing went wrong on the phone', not p2.errs, p2.errs[:4])
        await b.close()
    done('browser reports')
asyncio.run(main())
