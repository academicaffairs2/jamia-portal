# Bringing a whole workbook of history in from the Database page, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, datetime, tempfile
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
import warnings; warnings.simplefilter('ignore')
from openpyxl import Workbook
CATS = ['Respect and Kindness toward Staff and Peers', 'Collaborative Leadership and Proactive Student Support', 'Punctuality & Preparedness', 'Cooperation in Communal Responsibility', 'Personal Hygiene, Appearance & Space Upkeep', 'Adherence to Institutional Rules & Boundaries']
def book(path, tabs):
    wb = Workbook(); wb.remove(wb.active)
    for name, rows in tabs:
        ws = wb.create_sheet(name)
        for r in rows: ws.append(r)
    wb.save(path)
async def main():
    d = tempfile.mkdtemp()
    ac = os.path.join(d, 'Houston Academic Coursework Attendance.xlsx'); pd = os.path.join(d, 'Houston PD Attendance.xlsx'); cd = os.path.join(d, 'Houston Behavior Conduct.xlsx'); ev = os.path.join(d, 'Evaluation Results.xlsx'); per = os.path.join(d, 'H jtm 1st P-001.xlsx')
    book(ac, [('Nov 2026', [['Student Name', 'Grade', 'Mon, Nov 2, 2026\nSubmitted 11/2/26 2:52 PM', 'Tue, Nov 3, 2026\nSubmitted 11/3/26 9:05 AM'], ['Ali Khan', 'Grade 1', 'Present', 'Absent'], ['Bilal Ahmed', 'Grade 2', 'Tardy', 'Excused'], ['Ghost Student', 'Grade 1', 'Present', 'Present']]),
              ('Non-Class Days', [['Date'], ['2026-11-26']]), ('Summary', [['Houston Academic Coursework Attendance: Summary for November 2026'], ['Period', 'November 2026']]), ('Dec 2026', [['Student Name', 'Grade'], ['Ali Khan', 'Grade 1']])])
    book(pd, [('Dars-Tilawat Attendance Nov 2026', [['Grade', 'Student Name', '2026-11-03 Zuhr | 15:07:48', '2026-11-03 Maghrib | 17:54:56'], ['1st Grade', 'Ali Khan', 'Absent', 'Excused'], ['2nd Grade', 'Bilal Ahmed', 'Present', 'Present']]),
              ('Dars-Tilawat Schedule Nov 2026', [['Date/Time', 'Grade', 'Name', 'Attendance', 'Timestamp'], ['2026-11-02 Zuhr', '2nd Grade', 'Bilal Ahmed', 'Present', datetime.datetime(2026, 11, 3, 17, 59, 11)]]),
              ('Weekly Ijtima Nov 2026', [['Grade', 'Student Name']]), ('Stats & Days Off', [['Days off'], ['2026-08-27']]), ('Change Log', [['Timestamp', 'Who'], ['2026-11-03', 'x']])])
    book(cd, [('Weekly Log Nov 2026', [['Timestamp', 'Entry Date', 'Student Name', 'Grade'] + CATS + ['Weekly Raw Total (/60)', 'Submitted By'], [datetime.datetime(2026, 11, 6, 4, 57, 50), datetime.date(2026, 11, 5), 'Ali Khan', '1st Grade', 8, 5, 10, 8, 9, 9, 49, 'Wasi Haqani'], [datetime.datetime(2026, 11, 6, 4, 57, 50), datetime.date(2026, 11, 5), 'Bilal Ahmed', '2nd Grade', 8, 5, 10, 8, 9, 9, 50, 'Wasi Haqani']]), ('Weight Config', [['Category', 'Weight'], ['x', 1]])])
    book(ev, [('Houston', [['Student Name', 'Grade', 'August', 'September', 'October', 'November'], ['Ali Khan', '1st Grade', None, None, 26, 33.6]]), ('Chicago', [['Student Name', 'Grade', 'August']]), ('Summary', [['Monthly Evaluation Summary']])])
    book(per, [('November 2026', [['Student Name', 'Grade', 'Mon, Nov 2, 2026'], ['Submission timestamp'], ['Ali Khan', '1st Grade', 'Present']])])
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await call(pg, 'importOld', 'roster', [['Grade', 'Student Name', 'Active'], ['1st Grade', 'Ali Khan', 'TRUE'], ['2nd Grade', 'Bilal Ahmed', 'TRUE']], {'campus': 'Houston', 'program': 'Jamia'})
        await pg.click('#b18'); await pg.wait_for_selector('#db_list .db-t'); await pg.click('[data-db-mode="import"]'); await pg.wait_for_selector('#db_book')
        ok('the import screen offers a whole workbook of history', 'A Whole Workbook Of History' in await pg.inner_text('#db_book summary'))
        await pg.click('#db_book summary'); await pg.set_input_files('#db_bf', [ac, pd]); await pg.wait_for_selector('.db-bfile table')
        t = await pg.inner_text('#db_book')
        ok('each tab is matched to the record it holds, and the tabs that hold none are left out with the reason', t.count('Left out:') == 6 and 'not a tab of records' in t and 'no row of headings the portal knows' in t and 'no days were taken in this month' in t and 'no rows under the headings' in t and await pg.locator('[data-bk^="k:"]').count() == 3, t)
        vals = [await pg.locator('[data-bk^="k:"]').nth(i).input_value() for i in range(3)]
        ok('an attendance month, a grid of sittings and a duty list are each told what they are', vals == ['ac_month', 'pd_month', 'pd_month'] and [await pg.locator('[data-bk^="p:"]').nth(i).input_value() for i in range(2)] == ['Dars/Tilawat Attendance', 'Dars/Tilawat Schedule'], vals)
        ok('the campus is read from the file name', [await pg.locator('[data-bk^="c:"]').nth(i).input_value() for i in range(2)] == ['Houston', 'Houston'])
        await pg.click('[data-db="book-check"]'); await wait(pg, "/Checked 3 tabs, nothing changed/.test(document.getElementById('db_bn').textContent)")
        t = await pg.inner_text('#db_book'); n = (await call(pg, 'dbQuery', 'SELECT COUNT(*) AS n FROM pg_days'))['rows'][0]['n']
        ok('Check All says what each tab would bring and changes nothing', 'Would bring in 2 sittings, 4 marks' in t and 'Would bring in 1 sitting, 1 marks' in t and '1 left out' in t and n == 0, t)
        await shot(pg, 'h0-history-check')
        await pg.click('[data-db="book-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/Brought in 3 tabs/.test(document.getElementById('db_bn').textContent)")
        rows = (await call(pg, 'dbQuery', "SELECT prog, kind, session, day, taken_at, total FROM pg_days ORDER BY prog, kind, day, session DESC"))['rows']
        ok('Bring In All files every sitting, with a date cell read as its day and time', [(r['prog'], r['kind'], r['session'], r['day'], r['total']) for r in rows] == [('ac', '', '', '2026-11-02', 2), ('ac', '', '', '2026-11-03', 2), ('pd', 'dars_attendance', 'Zuhr', '2026-11-03', 2), ('pd', 'dars_attendance', 'Maghrib', '2026-11-03', 2), ('pd', 'dars_schedule', 'Zuhr', '2026-11-02', 1)] and rows[4]['taken_at'] == '2026-11-02T17:59:11Z' and rows[0]['taken_at'] == '2026-11-02T14:52:00Z', rows)
        await pg.click('[data-db="book-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/already here, put back as the tab has them/.test(document.getElementById('db_book').textContent)")
        ok('a second time adds nothing', (await call(pg, 'dbQuery', 'SELECT COUNT(*) AS n FROM pg_marks'))['rows'][0]['n'] == 9)
        await pg.set_input_files('#db_bf', [cd, ev, per]); await wait(pg, "document.querySelectorAll('.db-bfile').length === 5")
        t = await pg.inner_text('#db_book'); ok('a class period sheet is not mistaken for coursework attendance', 'a class period sheet' in t, t[-600:])
        for i in range(2): await pg.locator('[data-db="book-drop"]').first.click()
        await wait(pg, "document.querySelectorAll('.db-bfile').length === 3")
        ok('an evaluations tab named after a campus knows its own campus, whatever the file is called', await pg.locator('[data-bk^="e:"]').first.input_value() == 'Houston')
        await pg.fill('#db_by', '2026-27'); await pg.dispatch_event('#db_by', 'change')
        await pg.click('[data-db="book-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/Brought in 2 tabs/.test(document.getElementById('db_bn').textContent)")
        con = (await call(pg, 'dbQuery', 'SELECT s.name, c.period, c.day, c.total, c.at FROM conduct c JOIN students s ON s.id = c.student_id'))['rows']; evs = (await call(pg, 'dbQuery', 'SELECT month, overall FROM evaluations ORDER BY month'))['rows']
        t = await pg.text_content('#db_book')
        ok('the conduct log comes in with its date cells, the line that does not add up left out', len(con) == 1 and con[0]['name'] == 'Ali Khan' and con[0]['period'] == '2026-11a' and con[0]['day'] == '2026-11-05' and con[0]['total'] == 49 and con[0]['at'] == '2026-11-06T04:57:50Z' and 'add up to 49 and the sheet says 50' in t, con)
        ok('and the evaluation scores under their months', [(e['month'], e['overall']) for e in evs] == [('2026-10', 26), ('2026-11', 33.6)], evs)
        await pg.select_option('#db_ik', 'pd_month'); await pg.wait_for_selector('#db_ipk')
        await pg.fill('#db_it', 'Grade\tStudent Name\t2026-11-06\n1st Grade\tAli Khan\tPresent\n'); await pg.select_option('#db_ic', 'Houston'); await pg.click('[data-db="imp-check"]'); await wait(pg, "/Choose which Personal Development record/.test(document.getElementById('toast').textContent)")
        await pg.select_option('#db_ipk', 'Weekly Ijtima'); await pg.click('[data-db="imp-go"]'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]'); await wait(pg, "/Done\\. 1 line added/.test(document.getElementById('db_ir').textContent)")
        ok('one tab can also be pasted, with its campus and record chosen', (await call(pg, 'dbQuery', "SELECT COUNT(*) AS n FROM pg_days WHERE kind = 'ijtima' AND day = '2026-11-06'"))['rows'][0]['n'] == 1)
        await shot(pg, 'h1-history-done')
        ok('nothing went wrong on the page', not pg.errs, pg.errs[:4])
        await b.close()
    done('browser history')
asyncio.run(main())
