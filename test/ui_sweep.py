# The whole portal as every kind of person, on a laptop and on a phone: every page on their menu opens, nothing breaks,
# nothing spills off the side, and nothing still speaks of the old portal's sheets. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, re, datetime
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
OLD = re.compile(r'\b(google|spreadsheet|workbook|update now|refresh data|send to students now|open sheet|apps script|settings sheet|reload form|coming soon)\b', re.I)
async def person(pg, name, username, role, campus, password='Test-Pass-1'):
    u = await call(pg, 'dbAddRow', 'users', {'email': username + '@example.test', 'username': username, 'name': name, 'campus': campus, 'created_at': '2026-12-10T00:00:00Z'})
    rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = '" + role.replace("'", "''") + "'"))['rows'][0]['id']
    await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid}); await set_password(pg, username + '@example.test', password)
async def walk(b, who, user, password, width, height):
    pg = await new_page(b, width, height); await sign_in(pg, user, password); await portal_open(pg)
    if await pg.locator('#al_hello:not([hidden]) #al_go').count(): await pg.click('#al_go')
    pages = await pg.evaluate("[].map.call(document.querySelectorAll('.nav-list .navb'), function (b) { return b.hidden ? null : [+b.id.slice(1), navName(b)]; }).filter(Boolean)")
    bad = []
    for n, name in pages:
        await pg.evaluate("go(%d)" % n)
        try: await wait(pg, "(function(){var p=document.getElementById('pg%d');return !!p&&!p.hidden&&p.children.length>0&&!p.querySelector(':scope > .skel')&&!document.body.classList.contains('loading');})()" % n, 20000)
        except Exception as e: bad.append('%s: did not finish loading' % name); continue
        await pg.wait_for_timeout(450)
        text = await pg.inner_text('#pg%d' % n)
        if 'did not load' in text or 'could not be loaded' in text: bad.append('%s: says it did not load' % name)
        if await pg.locator('#pg%d .soon-card' % n).count() and name != 'Admissions': bad.append('%s: still under maintenance' % name)
        m = OLD.search(text)
        if m: bad.append('%s: still says "%s"' % (name, m.group(0)))
        over = await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        if over > 0: bad.append('%s: %dpx wider than the screen' % (name, over))
        if len(text.strip()) < 20: bad.append('%s: opened empty' % name)
    errs = [e for e in pg.errs if not e.startswith('requestfailed: blob:')]
    ok('%s, %dpx: %d pages open cleanly' % (who, width, len(pages)), not bad and not errs and len(pages) >= 5, (bad + errs)[:5])
    await pg.context.close(); return [p[1] for p in pages]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        # a small school: students, a running class with a teacher and a subject, something entered on every page
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan\nBilal Ahmed\nUmar Farooq'})
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Hifz', 'names': 'Hafiz One'})
        H = 'Jamia tul Madinah Houston'
        for name, user, role in [('Sup One', 'sup', 'Jamia tul Madinah USA Supervisor'), ('Principal H', 'ph', 'Principal (%s)' % H), ('Teacher H', 'th', 'Teacher (%s)' % H), ('Staff H', 'sh', 'Staff (%s)' % H), ('Tutor H', 'tu', 'Tutor (%s)' % H)]:
            await person(pg, name, user, role, '' if user == 'sup' else 'Houston')
        await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        await call(pg, 'alAddPerson', {'name': 'Sohaib Khan', 'campus': 'Houston', 'graduated': '2021'}); await set_password(pg, 'sohaib.khan@houston.alumni', 'Alumni-Pass-1')
        grid = await call(pg, 'getTeachingGrid'); k1 = [c for c in grid['cells'].values() if c['campus'] == 'Houston' and c['year'] == '1st Year' and c['period'] == '1st Period'][0]['key']
        await call(pg, 'setClassOn', [k1], True); await call(pg, 'assignTeacher', k1, 'th@example.test', True); await call(pg, 'gbAddLine', k1, 'Semester 1', 'Nahw')
        sts = {s['name']: int(s['id']) for s in (await call(pg, 'rpOptions'))['campuses'][0]['students']}
        today = (await call(pg, 'prgHome', 'ac'))['today']['Houston']; d = datetime.date.fromisoformat(today); day = (d - datetime.timedelta(days=d.weekday() + 7)).isoformat()
        rec = [{'id': sts[n], 'status': 'Present'} for n in ('Ali Khan', 'Bilal Ahmed', 'Umar Farooq')]
        await call(pg, 'attSave', k1, {'day': day, 'records': rec}); await call(pg, 'prgSave', 'pd', 'Houston', {'kind': 'muzakara', 'session': '', 'day': day, 'records': rec}); hz = (await call(pg, 'dbQuery', "SELECT id FROM students WHERE name = 'Hafiz One'"))['rows'][0]['id']
        await call(pg, 'prgSave', 'ac', 'Houston', {'kind': '', 'session': '', 'day': day, 'records': rec + [{'id': hz, 'status': 'Present'}]})
        await call(pg, 'cdSave', 'Houston', {'day': today, 'scores': [{'id': sts[n], 'values': [9, 9, 9, 9, 9, 9]} for n in ('Ali Khan', 'Bilal Ahmed', 'Umar Farooq')]})
        await call(pg, 'saveAnnouncement', {'title': 'Welcome', 'message': 'Welcome to the new portal.', 'campuses': ['Houston'], 'grades': ['ALL']})
        await call(pg, 'resAddLink', 0, {'name': 'Student Handbook', 'link': 'https://example.org/handbook'})
        seen = {}
        for who, user, pw in [('Developer', 'dev', 'Developer-Pass-1'), ('Supervisor', 'sup', 'Test-Pass-1'), ('Principal', 'ph', 'Test-Pass-1'), ('Teacher', 'th', 'Test-Pass-1'), ('Staff', 'sh', 'Test-Pass-1'), ('Tutor', 'tu', 'Test-Pass-1'), ('Student', 'ali.khan', 'Student-Pass-1'), ('Alumnus', 'sohaib.khan', 'Alumni-Pass-1')]:
            seen[who] = await walk(b, who, user, pw, 1366, 820); await walk(b, who, user, pw, 390, 800)
        ok('the Developer has every page, the Database among them', len(seen['Developer']) == 19 and 'Database' in seen['Developer'], seen['Developer'])
        ok('only the Developer has the Database page', all('Database' not in seen[w] for w in seen if w != 'Developer'))
        ok('a student has no staff pages', all(x not in seen['Student'] for x in ['Roles & Users', 'Campus Status', 'Announcements', 'Progress Reports', 'Alumni', 'Database']), seen['Student'])
        ok('an alumnus has the six alumni pages', sorted(seen['Alumnus']) == sorted(['Planner', 'Action Center', 'Alumni', 'Settings', 'Resource Center', 'Help Center']), seen['Alumnus'])
        ok('a Principal has no Roles & Users', 'Roles & Users' not in seen['Principal'] and 'Progress Reports' in seen['Principal'], seen['Principal'])
        await b.close()
    done('browser sweep')
asyncio.run(main())
