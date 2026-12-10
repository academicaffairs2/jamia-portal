# The ID card maker on the Rosters page, in a real browser. Needs a clean local copy: sh test/serve.sh
import asyncio, sys, os, struct, zlib
sys.path.insert(0, os.path.dirname(__file__))
from ui_lib import *
def png_info(path):
    b = open(path, 'rb').read(); assert b[:8] == b'\x89PNG\r\n\x1a\n'
    w, h = struct.unpack('>II', b[16:24]); i = 8; phys = None
    while i < len(b):
        n, kind = struct.unpack('>I4s', b[i:i + 8])
        if kind == b'pHYs': phys = struct.unpack('>IIB', b[i + 8:i + 17])
        i += 12 + n
    return w, h, phys
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await new_page(b, 1400, 900, accept_downloads=True)
        await fresh_site(pg)
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': '2nd Grade', 'names': 'Ali Khan\nMuhammad Abdur Rahman Siddiqui Qadri'})
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Jamia', 'grade': 'Dora Tul Hadith', 'names': 'Hamza Qadri'})
        await call(pg, 'addBatch', {'campus': 'Houston', 'program': 'Hifz', 'names': 'Hafiz One'})
        d = await call(pg, 'idCards', 'Houston')
        ok('the list has every active Jamia student, those who need a card first, the final year first', [x['name'] for x in d['list']] == ['Hamza Qadri', 'Ali Khan', 'Muhammad Abdur Rahman Siddiqui Qadri'] and d['toMake'] == 3 and d['list'][0]['need'] == 'First card (black)' and d['list'][1]['need'] == 'First card (white)', d['list'])
        one = await call(pg, 'idCardData', d['list'][1]['sid'])
        ok('a 2nd Year student of 2026-27 started in 2025 and graduates in 2031', one['started'] == 2025 and one['graduating'] == 2031 and one['black'] is False and one['level'] == 2 and one['campus'] == 'Houston', one)
        await pg.click('#b4'); await pg.wait_for_selector('#rBody .rcard')
        ok('only the Jamia roster has the ID Cards button', await pg.locator('#rBody button:has-text("ID Cards")').count() == 3)   # Houston, Baltimore, Sacramento
        await pg.locator('#rBody .rcard:has-text("Houston") button:has-text("ID Cards")').click(); await pg.wait_for_selector('#idc_listbox table')
        t = await pg.inner_text('#idc_listbox'); ok('the box lists the cards to make', 'Cards To Make (3)' in t and 'First card (black)' in t and 'Hamza Qadri' in t and 'Hafiz One' not in t, t[:300])
        await shot(pg, 'b0-idcards-list')
        await pg.locator('#idc_listbox tr:has-text("Hamza Qadri") button').click(); await pg.wait_for_selector('#idc_card:not([hidden])'); await wait(pg, "document.getElementById('idc_hname').textContent === 'Hamza Qadri'")
        await wait(pg, "/black on white/.test(document.getElementById('idc_fileinfo').textContent)")
        ok('a Dora Tul Hadith student opens on the black card, with the band choice', await pg.evaluate("document.getElementById('idc_bblack').className") == 'on' and await pg.locator('#idc_bandbox').is_visible() and await pg.input_value('#idc_fgrad') == '2027', await pg.input_value('#idc_fgrad'))
        drawn = await pg.evaluate("(function(){var c=document.getElementById('idc_pf'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,dark=0,light=0;for(var i=0;i<d.length;i+=4){if(d[i]<60)dark++;else if(d[i]>200)light++;}return [c.width,c.height,dark,light];})()")
        ok('the front is drawn at 20 pixels to the millimetre, dark with silver marks', drawn[0] == 1720 and drawn[1] == 1080 and drawn[2] > drawn[3] > 20000, drawn)
        await shot(pg, 'b1-idcard-black')
        async with pg.expect_download() as dl:
            await pg.click('#idc_dfront')
        f = await dl.value; path = '/tmp/dl/front.png'; await f.save_as(path); w, h, phys = png_info(path)
        ok('the front file is named for the ID, the student and the blank, at true size', f.suggested_filename.endswith('Hamza Qadri Front Black.png') and f.suggested_filename.startswith('JTM-101-') and (w, h) == (1720, 1080) and phys == (20000, 20000, 1), (f.suggested_filename, w, h, phys))
        await wait(pg, "/Cards made for this ID so far: 1 \\(last one Black/.test(document.getElementById('idc_made').textContent)"); ok('downloading the front counts the card', True)
        async with pg.expect_download() as dl:
            await pg.click('#idc_dback')
        f = await dl.value; ok('the back file downloads too', f.suggested_filename.endswith('Back Black.png'))
        await pg.click('#idc_back'); await pg.wait_for_selector('#idc_listbox table'); t = await pg.inner_text('#idc_listbox')
        ok('back on the list he has his card', 'Cards To Make (2)' in t and 'Students Who Have Their Card (1)' in t and '1 made, last one black' in t, t[:400])
        # a long name is fitted on the white card
        await pg.locator('#idc_listbox tr:has-text("Muhammad Abdur Rahman") button').click(); await wait(pg, "/Siddiqui/.test(document.getElementById('idc_hname').textContent)")
        await wait(pg, "document.getElementById('idc_bwhite').className === 'on'"); await shot(pg, 'b2-idcard-white')
        await pg.fill('#idc_fname', 'M. Abdur Rahman Qadri'); await pg.fill('#idc_fstart', '2024'); ok('changing Started moves Graduating six years on', await pg.input_value('#idc_fgrad') == '2030')
        await pg.keyboard.press('Escape'); ok('Escape closes the box', await pg.locator('#idc_over').is_hidden())
        ok('the card maker leaves the portal\'s own look alone', await pg.evaluate("getComputedStyle(document.querySelector('#rBody .btn')).borderRadius") != '4px')
        ok('nothing went wrong on the page', not pg.errs, pg.errs[:4])
        # a phone
        ph = await new_page(b, 390, 800); await sign_in(ph, 'dev', 'Developer-Pass-1'); await portal_open(ph); await ph.evaluate("go(4)"); await ph.wait_for_selector('#rBody .rcard')
        await ph.locator('#rBody .rcard:has-text("Houston") button:has-text("ID Cards")').click(); await ph.wait_for_selector('#idc_listbox table'); await ph.locator('#idc_listbox tr:has-text("Ali Khan") button').click()
        await wait(ph, "document.getElementById('idc_hname').textContent === 'Ali Khan'"); await wait(ph, "/black on white/.test(document.getElementById('idc_fileinfo').textContent)")
        ok('on a phone the card maker fits the screen', await ph.evaluate("document.querySelector('.idc-box').scrollWidth <= window.innerWidth"), await ph.evaluate("document.querySelector('.idc-box').scrollWidth")); await shot(ph, 'b3-idcard-phone')
        ok('nothing went wrong on the phone', not ph.errs, ph.errs[:4])
        await b.close()
    done('browser id cards')
asyncio.run(main())
