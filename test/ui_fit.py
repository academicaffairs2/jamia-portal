# Nothing needs a sideways scroll and nothing sticks out of its card: every page and every tab on a page, for the Developer,
# on a wide screen, a laptop and a phone. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, datetime
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
FIND = r"""(function (n) {
  var page = document.getElementById('pg' + n), out = [], seen = {}, vw = document.documentElement.clientWidth;
  var desc = function (el) { var s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
    var t = (el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 30); return s + (t ? ' "' + t + '"' : ''); };
  var add = function (k) { if (!seen[k]) { seen[k] = 1; out.push(k); } };
  var shown = function (el) { for (var e = el; e && e !== document.body; e = e.parentElement) { var cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.hidden) return false; } return true; };
  [].forEach.call(page.querySelectorAll('*'), function (el) {
    if (el.closest('.pc, .rv-paper, .pc-half, svg, [data-fit-ok]') || !shown(el)) return;   // the printed report sheet is scaled as a whole
    var cs = getComputedStyle(el), r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
    if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2 && el.tagName !== 'TEXTAREA' && el.tagName !== 'SELECT' && el.tagName !== 'INPUT') add('scrolls sideways ' + (el.scrollWidth - el.clientWidth) + 'px: ' + desc(el));
    if (r.right > vw + 1) add('runs off the screen ' + Math.round(r.right - vw) + 'px: ' + desc(el));
    var card = el.parentElement && el.parentElement.closest('[class*="card"], .scard, .campus, .sbox');
    if (card && card !== el) { var c = card.getBoundingClientRect(), cc = getComputedStyle(card); if (cc.overflowX === 'visible' && r.right > c.right + 2 && r.width < 2000) add('sticks out of its card ' + Math.round(r.right - c.right) + 'px: ' + desc(el) + ' in ' + desc(card)); }
  });
  return out.slice(0, 12);
})(%d)"""
TABS = "[].map.call(document.querySelectorAll('#pg%d [role=tab], #pg%d [data-pg-tab], #pg%d [data-pr-tab], #pg%d .nav-pills button, #pg%d .seg button'), function (b, i) { b.setAttribute('data-fit-tab', i); return i; }).filter(function (i) { var b = document.querySelector('[data-fit-tab=\"' + i + '\"]'); return b && b.offsetParent; })"
async def walk(b, width, height, report):
    pg = await new_page(b, width, height); await sign_in(pg, 'dev', 'Developer-Pass-1'); await portal_open(pg)
    pages = await pg.evaluate("[].map.call(document.querySelectorAll('.nav-list .navb'), function (b) { return b.hidden ? null : [+b.id.slice(1), navName(b)]; }).filter(Boolean)")
    for n, name in pages:
        await pg.evaluate("go(%d)" % n)
        try: await wait(pg, "(function(){var p=document.getElementById('pg%d');return !!p&&!p.hidden&&p.children.length>0&&!p.querySelector(':scope > .skel');})()" % n, 20000)
        except Exception: report.append('%dpx %s: did not load' % (width, name)); continue
        await pg.wait_for_timeout(500)
        for x in await pg.evaluate(FIND % n): report.append('%dpx %s: %s' % (width, name, x))
        tabs = await pg.evaluate(TABS % (n, n, n, n, n))
        for i in tabs[:10]:
            el = pg.locator('[data-fit-tab="%d"]' % i)
            if not await el.count() or not await el.is_visible(): continue
            label = (await el.inner_text()).strip()[:24]
            try: await el.click(timeout=3000)
            except Exception: continue
            await pg.wait_for_timeout(700)
            for x in await pg.evaluate(FIND % n): report.append('%dpx %s / %s: %s' % (width, name, label, x))
    await pg.context.close()
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Abdul Rehman Chechi Long Name\nBilal Ahmed\nUmar Farooq'})
        await call(pg, 'addBatch', {'campus': 'Baltimore', 'program': 'Jamia', 'grade': '3rd Grade', 'names': 'Muhammad Abdullah Attari\nKanwar Mohammed Qasim'})
        await call(pg, 'alAddPerson', {'name': 'Sohaib Khan', 'campus': 'Houston', 'graduated': '2021'})
        await call(pg, 'saveAnnouncement', {'title': 'Welcome', 'message': 'Welcome to the new portal.', 'campuses': ['Houston'], 'grades': ['ALL']})
        await pg.context.close()
        report = []
        for w, h in [(1366, 820), (1100, 800), (390, 800)]: await walk(b, w, h, report)
        for r in report: print('  ' + r)
        ok('nothing needs a sideways scroll or sticks out of its card', not report, '%d places' % len(report))
        await b.close()
    done('browser fit')
asyncio.run(main())
