# The Resource Center in a real browser: folders, adding files by picking and by dropping, viewing, downloading, links, editing.
# Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, hashlib
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
async def person(pg, name, username, role, campus, password='Test-Pass-1'):
    u = await call(pg, 'dbAddRow', 'users', {'email': username + '@example.test', 'username': username, 'name': name, 'campus': campus, 'created_at': '2026-12-10T00:00:00Z'})
    rid = (await call(pg, 'dbQuery', "SELECT id FROM roles WHERE name = '" + role + "'"))['rows'][0]['id']
    await call(pg, 'dbAddRow', 'user_roles', {'user_id': u['row']['id'], 'role_id': rid}); await set_password(pg, username + '@example.test', password)
async def overflow(pg):
    return await pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
import struct, zlib
def _png(w, h):
    def chunk(k, d): return struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d) & 0xffffffff)
    raw = b''.join(b'\x00' + b'\x11\x5f\x54\xff' * w for _ in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
PNG = _png(40, 30)
PDF = b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
async def main():
    os.makedirs('/tmp/up', exist_ok=True)
    big = os.urandom(1700000); open('/tmp/up/Sarf Notes.bin', 'wb').write(big); open('/tmp/up/dot.png', 'wb').write(PNG); open('/tmp/up/Syllabus.pdf', 'wb').write(PDF); open('/tmp/up/readme.txt', 'w').write('Assalamu alaikum.\nRead this first.')
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900, accept_downloads=True)
        await fresh_site(pg)
        await person(pg, 'Teacher H', 'th', 'Teacher (Jamia tul Madinah Houston)', 'Houston')
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '1st Grade', 'names': 'Ali Khan'}); await set_password(pg, 'ali.khan@houston.student', 'Student-Pass-1')
        await pg.click('#b11'); await pg.wait_for_selector('#rs_list')
        ok('the Resource Center opens empty, with the tools and how much room is used', 'This folder is empty' in await pg.inner_text('#rs_body') and [x.strip() for x in await pg.locator('#rs_tools button').all_inner_texts()] == ['Add Files', 'Add A Link', 'New Folder'] and '0 B of 250 MB used' in await pg.inner_text('#rs_tools'), await pg.inner_text('#rs_tools'))
        await pg.click('#rs_tools button:has-text("New Folder")'); await pg.fill('#rs_i_name', 'Books'); await pg.keyboard.press('Enter'); await pg.wait_for_selector('#rs_list .rs-open:has-text("Books")')
        ok('a folder is made, with Enter saving the box', True); await pg.locator('#rs_list .rs-open:has-text("Books")').click(); await wait(pg, "/Books/.test(document.getElementById('rs_crumbs').textContent)")
        # adding files by picking
        await pg.set_input_files('#rs_file', ['/tmp/up/Sarf Notes.bin', '/tmp/up/dot.png', '/tmp/up/Syllabus.pdf', '/tmp/up/readme.txt'])
        await wait(pg, "document.querySelectorAll('#rs_list .rs-row').length === 5 && document.getElementById('rs_ups').hidden", 60000)
        names = [x.split('\n')[0].strip() for x in await pg.locator('#rs_list .rs-row:not(.rs-head) .rs-open').all_inner_texts()]
        ok('four files picked at once all arrive, one after another', names == ['dot.png', 'readme.txt', 'Sarf Notes.bin', 'Syllabus.pdf'], names)
        ok('the room used goes up', '1.7 MB of 250 MB used' in await pg.inner_text('#rs_tools'), await pg.inner_text('#rs_tools')); await shot(pg, 'c0-resources')
        # a file that is too large is refused before anything is sent
        await pg.evaluate("RES.add([new File([new Uint8Array(8)], 'empty-ish.txt'), { name: 'Film.mp4', size: 30000000, slice: function () { return new Blob(); } }])")
        await wait(pg, "/Film.mp4 is 30 MB. One file can be 20 MB at most/.test(document.getElementById('rs_ups').textContent)"); ok('a file over the limit is refused with the reason, and the others still go', True)
        await pg.click('#rs_ups button:has-text("Dismiss")'); await wait(pg, "document.getElementById('rs_ups').hidden && document.querySelectorAll('#rs_list .rs-row').length === 6")
        # view a picture, a PDF and a text file
        await pg.locator('#rs_list .rs-row:has-text("dot.png") button:has-text("View")').click(); await pg.wait_for_selector('#rs_vb img')
        await wait(pg, "document.querySelector('#rs_vb img').naturalWidth === 40"); ok('a picture opens in the viewer', True); await pg.keyboard.press('Escape')
        await pg.locator('#rs_list .rs-row:has-text("Syllabus.pdf") button:has-text("View")').click(); await pg.wait_for_selector('#rs_vb iframe')
        ok('a PDF opens in the viewer, with Open In New Tab and Download', (await pg.get_attribute('#rs_vb iframe', 'src')).startswith('blob:') and await pg.locator('#rs_vtab').is_visible() and await pg.locator('#rs_vdl').is_visible()); await shot(pg, 'c1-resource-view')
        async with pg.expect_download() as dl:
            await pg.click('#rs_vdl')
        f = await dl.value; await f.save_as('/tmp/dl/Syllabus.pdf'); ok('Download in the viewer saves the file as it was', open('/tmp/dl/Syllabus.pdf', 'rb').read() == PDF and f.suggested_filename == 'Syllabus.pdf'); await pg.click('#rs_vx')
        await pg.locator('#rs_list .rs-row:has-text("readme.txt") .rs-open').click(); await pg.wait_for_selector('#rs_vb pre'); ok('a text file is shown as text', 'Read this first.' in await pg.inner_text('#rs_vb pre')); await pg.keyboard.press('Escape')
        # a file the browser cannot show is downloaded, whole
        async with pg.expect_download() as dl:
            await pg.locator('#rs_list .rs-row:has-text("Sarf Notes.bin") button:has-text("Download")').click()
        f = await dl.value; await f.save_as('/tmp/dl/sarf.bin'); ok('a file in three parts downloads exactly as it went up', hashlib.sha256(open('/tmp/dl/sarf.bin', 'rb').read()).hexdigest() == hashlib.sha256(big).hexdigest() and f.suggested_filename == 'Sarf Notes.bin')
        # a link, an edit, a removal
        await pg.click('#rs_tools button:has-text("Add A Link")'); await pg.fill('#rs_i_name', 'Recorded Lecture'); await pg.fill('#rs_i_link', 'example.org/v'); await pg.click('#rs_db button:has-text("Save")')
        ok('a link without https is refused in the box', 'starts with https' in await pg.inner_text('#rs_de')); await pg.fill('#rs_i_link', 'https://example.org/v'); await pg.click('#rs_db button:has-text("Save")'); await pg.wait_for_selector('#rs_list .rs-row:has-text("Recorded Lecture")')
        ok('a link is added', 'Open Link' in await pg.inner_text('#rs_list .rs-row:has-text("Recorded Lecture")'))
        await pg.locator('#rs_list .rs-row:has-text("readme.txt") button:has-text("Edit")').click(); await pg.fill('#rs_i_name', 'Start Here'); await pg.fill('#rs_i_note', 'For new students'); await pg.click('#rs_db button:has-text("Save")')
        await pg.wait_for_selector('#rs_list .rs-row:has-text("Start Here.txt")'); ok('a file is renamed and keeps its ending, with a note under it', 'For new students' in await pg.inner_text('#rs_list .rs-row:has-text("Start Here.txt")'))
        await pg.locator('#rs_list .rs-row:has-text("empty-ish.txt") button:has-text("Edit")').click(); await pg.click('#rs_db button:has-text("Remove")'); await pg.wait_for_selector('#jtmAsk'); await pg.click('#jtmAsk [data-a=yes]')
        await wait(pg, "!/empty-ish/.test(document.getElementById('rs_body').textContent)"); ok('a file is removed after asking', True)
        # search across folders
        await pg.fill('#rs_q', 'lecture'); await wait(pg, "/Search: lecture/.test(document.getElementById('rs_crumbs').textContent)"); t = await pg.inner_text('#rs_body')
        ok('search looks in every folder and says where each match is', 'Recorded Lecture' in t and 'In Books' in t and '1 match' in await pg.inner_text('#rs_note')); await pg.fill('#rs_q', ''); await wait(pg, "!/Search/.test(document.getElementById('rs_crumbs').textContent)")
        ok('the page is not wider than the screen', await overflow(pg) <= 0); errs = [e for e in pg.errs if not e.startswith('requestfailed: blob:')]   # the test browser has no PDF viewer of its own, so the PDF frame gives up; a person's browser shows it
        ok('nothing went wrong on the page', not errs, errs[:4])
        # ---- a teacher: adds, but changes only his own; no folders
        t1 = await new_page(b, 1280, 820); await sign_in(t1, 'th', 'Test-Pass-1'); await portal_open(t1); await t1.click('#b11'); await t1.wait_for_selector('#rs_list'); await t1.locator('#rs_list .rs-open:has-text("Books")').click(); await t1.wait_for_selector('#rs_list .rs-row:has-text("Syllabus.pdf")')
        ok('a teacher may add files and links but not make folders, and cannot edit what others added', [x.strip() for x in await t1.locator('#rs_tools button').all_inner_texts()] == ['Add Files', 'Add A Link'] and await t1.locator('#rs_list button:has-text("Edit")').count() == 0)
        ok('nothing went wrong on the page for the teacher', not t1.errs, t1.errs[:4])
        # ---- a student on a phone: reads only
        s = await new_page(b, 390, 800); await sign_in(s, 'ali.khan', 'Student-Pass-1'); await portal_open(s); await s.evaluate("go(11)"); await s.wait_for_selector('#rs_list'); await s.locator('#rs_list .rs-open:has-text("Books")').click(); await s.wait_for_selector('#rs_list .rs-row:has-text("Syllabus.pdf")')
        ok('a student sees the files with no tools to change them', await s.locator('#rs_tools').is_hidden() and await s.locator('#rs_list button:has-text("Edit")').count() == 0 and await s.locator('#rs_list button:has-text("View")').count() == 3)
        await s.locator('#rs_list .rs-row:has-text("dot.png") button:has-text("View")').click(); await s.wait_for_selector('#rs_vb img'); ok('and can open one on a phone', True); await shot(s, 'c2-resource-phone'); await s.click('#rs_vx')
        ok('on a phone the page fits', await overflow(s) <= 0, await overflow(s)); ok('nothing went wrong on the phone', not s.errs, s.errs[:4])
        await b.close()
    done('browser resources')
asyncio.run(main())
