/* THE PUBLIC ADMISSION FORM. Everything it asks comes from the server (admForm), so the form, the server's checks and the
   Admissions tab always agree. Sending: the answers first (admApply), then each document in parts (admPart), then admDone.
   Answers are kept in this tab's sessionStorage while the applicant works (not files, and not after the tab is closed). */
(function () {
  'use strict';
  var KEEP = 'jtm_apply_v1', F = null, A = {}, FILES = [], tried = false, saveT = 0;
  var MB = 1000000, IMG_MAX = 1800;
  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function size(n) { return n >= MB ? (n / MB).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB'; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  /* ---- talking to the server: open calls, no sign-in */
  function call(name) {
    var args = Array.prototype.slice.call(arguments, 1);
    return fetch('/api/open/' + name, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-jtm': '1' }, body: JSON.stringify({ args: args }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'The server did not answer properly (' + r.status + '). Please try again.' }; }); },
        function () { throw new Error('This page could not reach the server. Check your internet connection and try again.'); })
      .then(function (b) { if (!b || !b.ok) { var e = new Error((b && b.error) || 'Something went wrong. Please try again.'); throw e; } return b.v; });
  }

  /* ---- which questions are in play */
  var BY = {};
  function shown(f) {
    var s = f.show; if (!s) return true;
    var eq = [].concat(s.eq), val = function (k) { return String(A[k] || ''); };
    if (s.any) return s.any.some(function (k) { return eq.indexOf(val(k)) > -1; });
    if (BY[s.k] && !shown(BY[s.k])) return false;
    return eq.indexOf(val(s.k)) > -1;
  }

  /* ---- drawing */
  function step(s) {
    ['req', 'form', 'done', 'closed'].forEach(function (k) { el('ap_' + k).hidden = k !== s; });
    var order = ['req', 'form', 'done'], at = order.indexOf(s);
    Array.prototype.forEach.call(document.querySelectorAll('#ap_steps li'), function (li) { var i = order.indexOf(li.getAttribute('data-s')); li.className = i === at ? 'on' : i < at ? 'past' : ''; });
    window.scrollTo(0, 0);
  }
  function fieldHtml(f) {
    var id = 'f_' + f.k, v = A[f.k] || '', lab = h(f.label) + (f.req ? '<span class="req" aria-hidden="true">*</span>' : ''), w = f.w === 3 ? ' w3' : f.w === 2 ? ' w2' : '', inner = '';
    var common = ' id="' + id + '" data-k="' + f.k + '"' + (f.req ? ' aria-required="true"' : '');
    if (f.type === 'yesno') {
      inner = '<div class="lab" id="' + id + '_l">' + lab + '</div><div class="ap-yn" role="radiogroup" aria-labelledby="' + id + '_l">' + ['Yes', 'No'].map(function (o) {
        return '<label><input type="radio" name="' + f.k + '" value="' + o + '" data-k="' + f.k + '"' + (v === o ? ' checked' : '') + '><span>' + o + '</span></label>'; }).join('') + '</div>';
    } else if (f.type === 'check') {
      inner = '<label class="ap-check"><input type="checkbox" class="form-check-input"' + common + (v === 'Yes' ? ' checked' : '') + '><span>' + lab + '</span></label>';
    } else if (f.type === 'select') {
      var opts = f.opts === 'campuses' ? F.campuses : f.opts;
      inner = '<label for="' + id + '">' + lab + '</label><select class="form-select"' + common + '><option value="">Choose</option>' + opts.map(function (o) { return '<option' + (o === v ? ' selected' : '') + '>' + h(o) + '</option>'; }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      inner = '<label for="' + id + '">' + lab + '</label><textarea class="form-control" rows="3" maxlength="3000"' + common + '>' + h(v) + '</textarea>';
    } else {
      var t = f.type === 'sign' ? 'text' : f.type, ac = { s_first: 'given-name', s_last: 'family-name', s_middle: 'additional-name', s_email: 'email', s_phone: 'tel', s_address: 'street-address' }[f.k];
      inner = '<label for="' + id + '">' + lab + '</label><input type="' + t + '" class="form-control' + (f.type === 'sign' ? ' ap-sign' : '') + '"' + common + ' value="' + h(v) + '" maxlength="' + (f.type === 'sign' ? 120 : 200) + '"' +
        (f.ph ? ' placeholder="' + h(f.ph) + '"' : '') + (f.type === 'tel' ? ' inputmode="tel"' : '') + (f.past ? ' max="' + today() + '"' : '') + (ac ? ' autocomplete="' + ac + '"' : '') + '>';
    }
    return '<div class="ap-f' + w + '" data-f="' + f.k + '"' + (shown(f) ? '' : ' hidden') + '>' + inner + (f.note && f.note !== 'ADDED' ? '<div class="hint">' + h(f.note) + '</div>' : '') + '<div class="msg" id="' + id + '_m" aria-live="polite"></div></div>';
  }
  function docsHtml() {
    return F.docs.map(function (d) {
      return '<div class="ap-doc" data-slot="' + d.k + '"><div class="t">' + h(d.label) + '</div><button type="button" class="btn btn-outline-dark btn-sm" data-add="' + d.k + '">Add File</button><ul id="docs_' + d.k + '"></ul></div>';
    }).join('') + '<div class="ap-docsum" id="ap_docsum"></div><input type="file" id="ap_file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png" multiple hidden>';
  }
  function draw() {
    var html = '', toc = '';
    F.sections.forEach(function (s, i) {
      html += '<section class="ap-card ap-sec" id="sec_' + s.id + '" aria-labelledby="sec_' + s.id + '_t"><header><span class="n">' + (i + 1) + '</span><h2 id="sec_' + s.id + '_t">' + h(s.title) + '</h2></header>' +
        (s.note ? '<p class="note">' + h(s.note) + '</p>' : '') + (s.docs ? docsHtml() : '<div class="ap-grid">' + s.fields.map(fieldHtml).join('') + '</div>') + '</section>';
      toc += '<li id="toc_' + s.id + '"><a href="#sec_' + s.id + '"><i>' + (i + 1) + '</i>' + h(s.title) + '</a></li>';
    });
    el('ap_sections').innerHTML = html; el('ap_toc').innerHTML = toc;
    drawFiles(); marks();
  }
  function refreshShown() {
    F.sections.forEach(function (s) { (s.fields || []).forEach(function (f) { var box = document.querySelector('[data-f="' + f.k + '"]'); if (box) box.hidden = !shown(f); }); });
  }

  /* ---- checking */
  function problem(f) {
    var v = String(A[f.k] || '').trim();
    if (!shown(f)) return '';
    if (!v) return f.req ? (f.type === 'check' ? 'Please tick this box.' : f.type === 'yesno' || f.type === 'select' ? 'Please choose one.' : 'Please fill this in.') : '';
    if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'This is not an email address.';
    if (f.type === 'tel') { var d = v.replace(/\D/g, '').length; if (d < 7 || d > 15) return 'This is not a phone number.'; }
    if (f.type === 'date' && f.past && v > today()) return 'This cannot be in the future.';
    return '';
  }
  function marks() {
    var first = null;
    F.sections.forEach(function (s) {
      var bad = 0, need = 0, have = 0;
      (s.fields || []).forEach(function (f) {
        var p = problem(f), box = document.querySelector('[data-f="' + f.k + '"]'), m = el('f_' + f.k + '_m');
        if (shown(f)) { if (f.req) need++; if (A[f.k]) have++; }
        if (p) bad++;
        if (box) { box.classList.toggle('err', !!(p && tried)); if (m) m.textContent = p && tried ? p : ''; }
        if (p && tried && !first) first = box;
      });
      if (s.docs) have = FILES.length;
      var li = el('toc_' + s.id); if (li) li.className = bad && tried ? 'bad' : !bad && have && (need || have) ? 'full' : '';
    });
    return first;
  }

  /* ---- keeping the answers in this tab */
  function keep(now) {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      try { sessionStorage.setItem(KEEP, JSON.stringify({ a: A, read: el('ap_read').checked, at: Date.now() })); var d = new Date(); el('ap_saved').textContent = 'Saved in this tab at ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'; } catch (e) {}
    }, now ? 0 : 400);
  }
  function restore() { try { var k = JSON.parse(sessionStorage.getItem(KEEP) || 'null'); if (k && k.a) { A = k.a; return k; } } catch (e) {} return null; }

  /* ---- answers come in */
  function onInput(e) {
    var t = e.target, k = t.getAttribute && t.getAttribute('data-k'); if (!k) return;
    A[k] = t.type === 'checkbox' ? (t.checked ? 'Yes' : '') : t.type === 'radio' ? (t.checked ? t.value : A[k]) : t.value;
    refreshShown(); marks(); keep();
  }

  /* ---- documents: photos made smaller here, before they are sent */
  var pickSlot = '';
  function shrink(file) {
    var type = file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
    if (type === 'application/pdf') return Promise.resolve({ blob: file, mime: 'application/pdf', name: file.name });
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return Promise.reject(new Error(file.name + ' cannot be sent. Send a PDF, or a photo as JPG or PNG.'));
    if (!window.createImageBitmap) return type === 'image/webp' ? Promise.reject(new Error(file.name + ' cannot be sent. Save it as JPG or PNG.')) : Promise.resolve({ blob: file, mime: type, name: file.name });
    return createImageBitmap(file).then(function (bmp) {
      var sc = Math.min(1, IMG_MAX / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * sc)), hh = Math.max(1, Math.round(bmp.height * sc));
      var cv = document.createElement('canvas'); cv.width = w; cv.height = hh; var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.drawImage(bmp, 0, 0, w, hh);
      return new Promise(function (ok) { cv.toBlob(function (b) { ok(b); }, 'image/jpeg', 0.82); }).then(function (b) {
        if (!b) throw new Error(file.name + ' could not be read. Try another photo.');
        if (type !== 'image/webp' && b.size >= file.size) return { blob: file, mime: type, name: file.name };
        return { blob: b, mime: 'image/jpeg', name: file.name.replace(/\.[a-z0-9]{1,5}$/i, '') + '.jpg' };
      });
    }, function () { throw new Error(file.name + ' could not be read. Send a PDF, or a photo as JPG or PNG.'); });
  }
  function addFiles(list, slot) {
    Array.prototype.forEach.call(list, function (file) {
      var item = { slot: slot, name: file.name, size: file.size, wait: true }; FILES.push(item); drawFiles();
      shrink(file).then(function (r) {
        item.blob = r.blob; item.mime = r.mime; item.name = r.name; item.size = r.blob.size; item.wait = false;
        var why = limits(item); if (why) { FILES.splice(FILES.indexOf(item), 1); docMsg(why); }
        drawFiles(); marks();
      }, function (e) { FILES.splice(FILES.indexOf(item), 1); drawFiles(); docMsg(e.message); });
    });
  }
  function limits(item) {
    var L = F.limits, same = FILES.filter(function (f) { return f.slot === item.slot; }).length, total = FILES.reduce(function (t, f) { return t + (f.wait ? 0 : f.size); }, 0);
    if (item.size > L.fileMax) return item.name + ' is ' + size(item.size) + '. A file can be ' + size(L.fileMax) + ' at most. Scan it again at a lower quality, or send a photo.';
    if (same > L.perDoc) return 'Each document can be ' + L.perDoc + ' files at most.';
    if (FILES.length > L.files) return 'An application can carry ' + L.files + ' files at most.';
    if (total > L.appMax) return 'The documents come to more than ' + size(L.appMax) + '. Send smaller files.';
    return '';
  }
  var docMsgT = 0;
  function docMsg(t) { var s = el('ap_docsum'); if (!s) return; s.innerHTML = '<b style="color:var(--bad)">' + h(t) + '</b>'; clearTimeout(docMsgT); docMsgT = setTimeout(drawFiles, 9000); }
  function drawFiles() {
    if (!F) return;
    F.docs.forEach(function (d) {
      var ul = el('docs_' + d.k); if (!ul) return;
      ul.innerHTML = FILES.map(function (f, i) { return f.slot !== d.k ? '' : '<li class="' + (f.wait ? 'wait' : '') + '"><b>' + h(f.name) + '</b><small>' + (f.wait ? 'Getting it ready' : size(f.size)) + '</small>' +
        (f.wait ? '' : '<button type="button" data-rm="' + i + '" aria-label="Remove ' + h(f.name) + '">Remove</button>') + '</li>'; }).join('');
    });
    var s = el('ap_docsum'), total = FILES.reduce(function (t, f) { return t + (f.wait ? 0 : f.size); }, 0);
    if (s) s.textContent = FILES.length ? FILES.length + (FILES.length === 1 ? ' file, ' : ' files, ') + size(total) + ' of ' + size(F.limits.appMax) + '.' : 'No documents added yet. You can also bring them to your campus office.';
  }

  /* ---- sending */
  function b64(blob) { return new Promise(function (ok, bad) { var r = new FileReader(); r.onload = function () { var t = String(r.result); ok(t.slice(t.indexOf(',') + 1)); }; r.onerror = function () { bad(new Error('A document could not be read.')); }; r.readAsDataURL(blob); }); }
  function busy(on, msg, pct) { el('ap_busy').hidden = !on; if (msg) el('ap_busy_m').textContent = msg; if (pct !== undefined) el('ap_busy_b').style.width = Math.max(3, Math.round(pct * 100)) + '%'; }
  function submit(e) {
    e.preventDefault(); tried = true;
    var first = marks(), err = el('ap_err');
    if (FILES.some(function (f) { return f.wait; })) { err.hidden = false; err.textContent = 'A document is still being got ready. Wait a moment, then press Submit again.'; return; }
    if (first) { err.hidden = false; err.textContent = 'Some answers need attention. They are marked in red.'; first.scrollIntoView({ block: 'center', behavior: 'smooth' }); var inp = first.querySelector('input,select,textarea'); if (inp) setTimeout(function () { inp.focus({ preventScroll: true }); }, 350); return; }
    err.hidden = true;
    var answers = {}; Object.keys(A).forEach(function (k) { if (BY[k] && shown(BY[k]) && String(A[k]).trim()) answers[k] = A[k]; });
    var meta = FILES.map(function (f) { return { slot: f.slot, name: f.name, mime: f.mime, size: f.size }; });
    el('ap_submit').disabled = true; busy(true, 'Sending your answers.', 0.03);
    call('admApply', answers, meta, el('ap_hp').value).then(function (r) {
      if (!r.token || !r.files.length) return { ref: r.ref, received: [], missing: [], noRoom: r.noRoom };
      var total = FILES.reduce(function (t, f) { return t + f.size; }, 0), bytes = 0, chain = Promise.resolve();
      r.files.forEach(function (rf) {
        var f = FILES[rf.i];
        for (var n = 0; n < rf.parts; n++) (function (n) {
          chain = chain.then(function () {
            var piece = f.blob.slice(n * r.part, Math.min(f.size, (n + 1) * r.part));
            busy(true, 'Sending ' + f.name + '.');
            return b64(piece).then(function (t) {
              var once = function () { return call('admPart', r.token, rf.id, n, t); };
              return once().catch(function () { return new Promise(function (ok) { setTimeout(ok, 1200); }).then(once); }).catch(function () { return null; });   // a part that will not go: the rest still go, and the office is told
            }).then(function () { bytes += piece.size; busy(true, null, 0.05 + 0.9 * bytes / total); });
          });
        })(n);
      });
      return chain.then(function () { busy(true, 'Finishing.', 0.97); return call('admDone', r.token); }).then(function (d) { d.noRoom = r.noRoom; return d; });
    }).then(function (d) { busy(false); sent(d); }, function (e) { busy(false); el('ap_submit').disabled = false; err.hidden = false; err.textContent = e.message; err.scrollIntoView({ block: 'center' }); });
  }
  function sent(d) {
    el('ap_ref').textContent = d.ref;
    var note = '';
    if (d.noRoom) note = 'Your documents could not be sent with the application. Please bring them to your campus office.';
    else if (d.missing && d.missing.length) note = 'These documents did not arrive: ' + d.missing.join(', ') + '. Please bring them to your campus office.';
    else if (d.received && d.received.length) note = d.received.length + (d.received.length === 1 ? ' document was' : ' documents were') + ' received.';
    el('ap_done_files').innerHTML = note ? '<p class="' + (d.noRoom || (d.missing && d.missing.length) ? 'ap-err' : 'mute') + '">' + h(note) + '</p>' : '';
    copyFor(d.ref);
    try { sessionStorage.removeItem(KEEP); } catch (e) {}
    step('done');
  }
  /* A printed copy of what was sent. */
  function copyFor(ref) {
    var out = '<h1>Admission Application, Jamia tul Madinah USA</h1><div>Reference ' + h(ref || 'not sent yet') + '. Printed ' + h(new Date().toLocaleDateString()) + '.</div>';
    F.sections.forEach(function (s) {
      if (s.docs) { out += '<h2>' + h(s.title) + '</h2><table>' + (FILES.length ? FILES.map(function (f) { return '<tr><td>' + h((F.docs.filter(function (d) { return d.k === f.slot; })[0] || {}).label) + '</td><td>' + h(f.name) + '</td></tr>'; }).join('') : '<tr><td>None sent with the form</td><td></td></tr>') + '</table>'; return; }
      var rows = s.fields.filter(function (f) { return shown(f) && A[f.k]; }).map(function (f) { return '<tr><td>' + h(f.label) + '</td><td>' + h(f.type === 'check' ? 'Yes' : A[f.k]) + '</td></tr>'; }).join('');
      if (rows) out += '<h2>' + h(s.title) + '</h2><table>' + rows + '</table>';
    });
    el('ap_copy').innerHTML = out;
  }
  function printCopy() { document.body.classList.add('ap-printing'); window.print(); setTimeout(function () { document.body.classList.remove('ap-printing'); }, 400); }

  /* ---- the start */
  function list(id, items) { el(id).innerHTML = items.map(function (t) { return '<li>' + h(t) + '</li>'; }).join(''); }
  call('admForm').then(function (f) {
    F = f; el('ap_loading').hidden = true;
    if (!f.open) { el('ap_closed_m').textContent = f.note || 'Applications are not being taken right now. Please check again later.'; step('closed'); return; }
    f.sections.forEach(function (s) { (s.fields || []).forEach(function (x) { BY[x.k] = x; }); });
    list('ap_req_docs', f.requirements.documents); list('ap_req_guide', f.requirements.guidelines); list('ap_req_uniform', f.requirements.uniform); list('ap_req_removal', f.requirements.removal);
    var k = restore();
    f.sections.forEach(function (s) { (s.fields || []).forEach(function (x) { if (x.today && !A[x.k]) A[x.k] = today(); }); });
    el('ap_read').checked = !!(k && k.read); el('ap_start').disabled = !el('ap_read').checked;
    draw();
    step(k && k.read && Object.keys(k.a || {}).length > 2 ? 'form' : 'req');
  }, function (e) { el('ap_loading').innerHTML = '<div class="ap-card"><h2>The form did not load</h2><p class="mute">' + h(e.message) + '</p><button type="button" class="btn btn-dark" onclick="location.reload()">Try Again</button></div>'; });

  el('ap_read').addEventListener('change', function () { el('ap_start').disabled = !this.checked; keep(true); });
  el('ap_start').addEventListener('click', function () { step('form'); var first = document.querySelector('#ap_sections input, #ap_sections select'); if (first) first.focus({ preventScroll: true }); });
  el('ap_back').addEventListener('click', function () { step('req'); });
  el('ap_f').addEventListener('input', onInput); el('ap_f').addEventListener('change', onInput);
  el('ap_f').addEventListener('submit', submit);
  el('ap_f').addEventListener('click', function (e) {
    var add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]');
    if (add) { pickSlot = add.getAttribute('data-add'); el('ap_file').value = ''; el('ap_file').click(); }
    if (rm) { FILES.splice(+rm.getAttribute('data-rm'), 1); drawFiles(); marks(); }
  });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'ap_file' && e.target.files.length) addFiles(e.target.files, pickSlot); });
  el('ap_print').addEventListener('click', printCopy);
  el('ap_toc').addEventListener('click', function (e) { var a = e.target.closest('a'); if (!a) return; e.preventDefault(); var t = document.querySelector(a.getAttribute('href')); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'start' }); var i = t.querySelector('input,select,textarea,button'); if (i) setTimeout(function () { i.focus({ preventScroll: true }); }, 400); } });
})();
