# Admissions in the browser: the public form at /apply (no sign-in) and the Admissions tab that reviews it.
# Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, io
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
from PIL import Image

def big_photo():
    im = Image.new('RGB', (3000, 2000), (200, 180, 150)); b = io.BytesIO(); im.save(b, 'JPEG', quality=95); return b.getvalue()
PDF = b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'

async def add_file(pg, slot, name, mime, data):
    async with pg.expect_file_chooser() as fc:
        await pg.click('[data-add="%s"]' % slot)
    ch = await fc.value
    await ch.set_files([{'name': name, 'mimeType': mime, 'buffer': data}])

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        dev = await new_page(br); await fresh_site(dev)
        await dev.evaluate("api('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan' })")

        # ---------------- the public form
        ap = await new_page(br)
        await ap.goto(BASE + '/apply')
        await wait(ap, "!document.getElementById('ap_req').hidden")
        ok('the requirements come first, with every document listed', await ap.evaluate("document.querySelectorAll('#ap_req_docs li').length") == 8)
        ok('the form cannot start until they are read', await ap.evaluate("document.getElementById('ap_start').disabled"))
        await shot(ap, 'adm_req')
        await ap.check('#ap_read'); await ap.click('#ap_start')
        await wait(ap, "!document.getElementById('ap_form').hidden")
        ok('nine sections, numbered, with a progress list', await ap.evaluate("document.querySelectorAll('.ap-sec').length") == 9 and await ap.evaluate("document.querySelectorAll('#ap_toc li').length") == 9)
        await ap.click('#ap_submit')
        await wait(ap, "!document.getElementById('ap_err').hidden")
        bad = await ap.evaluate("[].map.call(document.querySelectorAll('.ap-f.err'), function (x) { return x.getAttribute('data-f'); })")
        ok('an empty form marks what is missing', set(['campus', 's_first', 's_last', 's_address', 's_phone', 'c_terms']) <= set(bad), bad)
        ok('and the progress list shows where', await ap.evaluate("document.getElementById('toc_student').className") == 'bad')
        ok('a follow-up question waits for its answer', await ap.evaluate("document.querySelector('[data-f=i_nazra_much]').hidden"))
        await ap.click('input[name=i_nazra][value=No] + span')
        ok('and appears when it applies', not await ap.evaluate("document.querySelector('[data-f=i_nazra_much]').hidden"))
        await ap.fill('#f_i_nazra_much', '20 juz')
        await ap.select_option('#f_campus', 'Houston')
        for k, v in [('s_first', 'Musa'), ('s_last', 'Siddiqui'), ('s_address', '4 Oak Lane, Houston TX'), ('s_phone', '713 555 0199'), ('s_email', 'musa@example.test'), ('s_dob', '2011-05-20'), ('p_first', 'Imran'), ('p_last', 'Siddiqui'), ('sig_app', 'Musa Siddiqui')]:
            await ap.fill('#f_' + k, v)
        await ap.click('input[name=d_school][value=Yes] + span')
        ok('a Yes under Discipline asks for the details', not await ap.evaluate("document.querySelector('[data-f=d_details]').hidden"))
        await ap.fill('#f_d_details', 'Suspended for two days in 2023.')
        await ap.check('#f_c_terms')
        await add_file(ap, 'birth', 'birth.pdf', 'application/pdf', PDF)
        photo = big_photo()
        await add_file(ap, 'photos', 'photo.jpg', 'image/jpeg', photo)
        await wait(ap, "document.querySelectorAll('.ap-doc li').length === 2 && !document.querySelector('.ap-doc li.wait')")
        small = await ap.evaluate("document.querySelector('#docs_photos li small').textContent")
        ok('a large photo is made smaller before it is sent', 'KB' in small, small)
        await add_file(ap, 'other', 'virus.exe', 'application/octet-stream', b'MZ' + b'0' * 100)
        await wait(ap, "/cannot be sent/.test(document.getElementById('ap_docsum').textContent)")
        ok('a file that is not a PDF or photo is turned away', await ap.evaluate("document.querySelectorAll('.ap-doc li').length") == 2)
        await ap.reload(); await wait(ap, "!document.getElementById('ap_form').hidden")
        ok('a reload keeps the answers (not the files)', await ap.evaluate("document.getElementById('f_s_first').value") == 'Musa' and await ap.evaluate("document.querySelectorAll('.ap-doc li').length") == 0)
        await add_file(ap, 'birth', 'birth.pdf', 'application/pdf', PDF)
        await wait(ap, "document.querySelectorAll('.ap-doc li').length === 1 && !document.querySelector('.ap-doc li.wait')")
        await shot(ap, 'adm_form')
        await ap.click('#ap_submit')
        await wait(ap, "!document.getElementById('ap_done').hidden", 30000)
        ref = await ap.evaluate("document.getElementById('ap_ref').textContent")
        ok('sent: a reference number', ref.startswith('JTM-'), ref)
        ok('one document received', '1 document was received' in await ap.evaluate("document.getElementById('ap_done_files').innerText"))
        ok('the answers kept in the tab are cleared', await ap.evaluate("sessionStorage.getItem('jtm_apply_v1')") is None)
        await shot(ap, 'adm_done')
        ok('no errors on the form', not ap.errs, ap.errs)

        # a phone: nothing runs off the side
        ph = await new_page(br, 390, 820)
        await ph.goto(BASE + '/apply'); await wait(ph, "!document.getElementById('ap_req').hidden")
        await ph.check('#ap_read'); await ph.click('#ap_start'); await wait(ph, "!document.getElementById('ap_form').hidden")
        ok('on a phone, nothing needs a sideways scroll', await ph.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"))
        await shot(ph, 'adm_phone')

        # ---------------- the Admissions tab
        await dev.evaluate("go(17)")
        await wait(dev, "!!document.querySelector('#pg17 .ad-card')")
        card = await dev.evaluate("document.querySelector('#pg17 .ad-card').innerText")
        ok('the application is a card under New', 'Musa Siddiqui' in card and ref in card and 'Discipline: Yes' in card and '1 document' in card, card)
        ok('the form link is shown, open', '/apply' in await dev.evaluate("document.getElementById('ad_bar').innerText") and 'Open' in await dev.evaluate("document.querySelector('.ad-pill').textContent"))
        await shot(dev, 'adm_tab')
        await dev.click('#pg17 .ad-card')
        await wait(dev, "!!document.querySelector('.ad-qa')")
        text = await dev.evaluate("document.getElementById('ad_sheet').innerText")
        ok('opened: the answers, follow-ups included', '20 juz' in text and 'Suspended for two days' in text and 'Imran' in text, text[:400])
        ok('the document checklist shows what came', await dev.evaluate("document.querySelectorAll('.ad-check li.y').length") == 1)
        await shot(dev, 'adm_open')
        await dev.click('.ad-file button')
        await wait(dev, "!!document.querySelector('#ad_vb iframe')")
        ok('a document opens in the portal', True)
        await dev.click('#ad_vx')
        await dev.click("text=Move To Under Review"); await wait(dev, "!document.getElementById('ad_dlg').hidden")
        await dev.click('#ad_dgo'); await wait(dev, "/Under Review/.test(document.querySelector('.ad-head .sub').innerText)")
        await dev.fill('#ad_note', 'Spoke to the father.'); await dev.click("text=Add Note")
        await wait(dev, "/Spoke to the father/.test(document.getElementById('ad_sheet').innerText)")
        await dev.click(".ad-head >> text=Approve"); await wait(dev, "!document.getElementById('ad_dlg').hidden")
        await dev.fill('#ad_dnote', 'Interview passed.'); await dev.click('#ad_dgo')
        await wait(dev, "/Approved by Dev One/.test(document.querySelector('.ad-head .sub').innerText)")
        ok('approved, and the reason is kept', 'Interview passed.' in await dev.evaluate("document.getElementById('ad_sheet').innerText"))
        await dev.click(".ad-head >> text=Close")
        await wait(dev, "document.getElementById('ad_over').hidden")
        await dev.click("#ad_tabs [data-tab=approved]")
        await wait(dev, "/Musa Siddiqui/.test(document.getElementById('ad_list').innerText)")
        ok('it is in the Approved section', '1' in await dev.evaluate("document.querySelector('#ad_tabs [data-tab=approved] b').textContent"))
        await dev.fill('#ad_q', 'nobody-like-this'); await wait(dev, "/matches the search/.test(document.getElementById('ad_list').innerText)")
        await dev.fill('#ad_q', '0199'); await wait(dev, "/Musa/.test(document.getElementById('ad_list').innerText)")
        ok('search finds by phone digits', True)

        # closing the form
        await dev.click("text=Close The Form"); await wait(dev, "!document.getElementById('ad_dlg').hidden")
        await dev.fill('#ad_dnote', 'Applications for 2027 open on 1 March.'); await dev.click('#ad_dgo')
        await wait(dev, "/Closed/.test(document.getElementById('ad_bar').innerText)")
        cl = await new_page(br); await cl.goto(BASE + '/apply'); await wait(cl, "!document.getElementById('ap_closed').hidden")
        ok('a closed form says so, in the words given', '1 March' in await cl.evaluate("document.getElementById('ap_closed_m').textContent"))
        errs = [e for e in dev.errs if not e.startswith('requestfailed: blob:')]   # the test browser has no PDF viewer, so the PDF frame gives up; a person's browser shows it
        ok('no errors in the tab', not errs, errs)
        await br.close()
    done('admissions')
asyncio.run(main())
