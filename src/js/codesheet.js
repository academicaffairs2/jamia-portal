/* SIGN-UP CODE SHEETS: the PDFs the administration hands out. Drawn as text (sharp, small files) with the jsPDF already
   shipped for the report cards, loaded only when a sheet is made.
     CODESHEET.list(codes, opt)   one page or more per group (campus and year for students, campus and group for the rest):
                                  name, year or role, and the code, under the steps to sign up. For the Principal's records.
     CODESHEET.slips(codes, opt)  ten slips to a page, cut along the dashed lines: one per person, with their name, their code
                                  and the steps. To hand to each person.
   codes: [{ name, campus, grade, group, groupName, role, code, expires? }]; opt: { expires, file } */
(function () {
  var GREEN = [31, 122, 92], INK = [16, 36, 28], MUTE = [92, 112, 104], LINE = [190, 210, 200];
  function lib(cb) {
    if (window.jspdf && window.jspdf.jsPDF) return cb();
    var s = document.createElement('script'); s.src = '/vendor/jspdf.umd.min.js';
    s.onload = function () { cb(); }; s.onerror = function () { cb(new Error('The PDF tools could not be loaded. Check the internet connection and try again.')); };
    document.head.appendChild(s);
  }
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function day(iso) { var d = new Date(iso); return isNaN(d) ? '' : MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(); }
  var yr = function (g) { return String(g || '').replace(/^(\d+(?:st|nd|rd|th))\s+Grade$/i, '$1 Year'); };   /* the roster says 1st Grade; the portal says 1st Year */
  var gradeOrd = function (g) { var m = /(\d+)/.exec(String(g || '')); return m ? Number(m[1]) : /dora/i.test(g) ? 50 : /hifz/i.test(g) ? 60 : 99; };
  /* Groups in the order a school thinks of them: each campus, its students year by year, then staff, parents, alumni. */
  function groups(codes) {
    var by = {}, keys = [], gOrd = { students: 0, staff: 1, parents: 2, alumni: 3 };
    codes.forEach(function (x) {
      var k = (x.campus || 'No campus') + '|' + x.group + '|' + (x.group === 'students' ? x.grade || '' : '');
      if (!by[k]) { by[k] = { campus: x.campus || 'No campus', group: x.group, groupName: x.groupName, grade: x.group === 'students' ? x.grade || '' : '', rows: [] }; keys.push(k); }
      by[k].rows.push(x);
    });
    return keys.map(function (k) { by[k].rows.sort(function (a, b) { return a.name.localeCompare(b.name); }); return by[k]; })
      .sort(function (a, b) { return a.campus.localeCompare(b.campus) || gOrd[a.group] - gOrd[b.group] || gradeOrd(a.grade) - gradeOrd(b.grade); });
  }
  var title = function (g) { return g.campus + ', ' + (g.group === 'students' ? (g.grade ? yr(g.grade) + ' Students' : 'Students') : g.groupName); };
  var steps = function (url) { return ['1. Open ' + url, '2. Press "New User? Use Your Code".', '3. Type your code, then choose your own username and password.']; };
  var expiresOf = function (codes, opt) { var e = (opt && opt.expires) || (codes.filter(function (x) { return x.expires; })[0] || {}).expires; return e ? day(e) : ''; };

  function list(codes, opt) {
    opt = opt || {};
    return new Promise(function (ok, no) {
      lib(function (err) {
        if (err) return no(err);
        var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' }), W = 612, H = 792, M = 46, url = location.host, until = expiresOf(codes, opt), first = true, pages = 0;
        groups(codes).forEach(function (g) {
          var y = 0, n = 0;
          var head = function (more) {
            if (!first) doc.addPage(); first = false; pages++;
            doc.setFillColor.apply(doc, GREEN); doc.roundedRect(M, M, W - 2 * M, 34, 6, 6, 'F');
            doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text('Jamia tul Madinah Portal: Sign-Up Codes', M + 14, M + 22);
            doc.setTextColor.apply(doc, INK); doc.setFontSize(17); doc.text(title(g) + (more ? ' (continued)' : ''), M, M + 64);
            doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor.apply(doc, MUTE);
            doc.text(g.rows.length + (g.rows.length === 1 ? ' person' : ' people') + (until ? '. Each code works once, until ' + until + '.' : '. Each code works once.'), M, M + 80);
            y = M + 96;
            if (!more) {
              doc.setDrawColor.apply(doc, LINE); doc.setFillColor(238, 247, 241); doc.roundedRect(M, y, W - 2 * M, 58, 6, 6, 'FD');
              doc.setTextColor.apply(doc, INK); doc.setFontSize(10.5); steps(url).forEach(function (t, i) { doc.text(t, M + 12, y + 17 + i * 15); }); y += 74;
            }
            doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.setTextColor.apply(doc, MUTE);
            doc.text('NAME', M + 4, y); doc.text(g.group === 'students' ? 'YEAR' : 'ROLE', M + 250, y); doc.text('CODE', W - M - 150, y);
            doc.setDrawColor.apply(doc, LINE); doc.line(M, y + 6, W - M, y + 6); y += 24;
          };
          head(false);
          g.rows.forEach(function (x) {
            if (y > H - M - 40) head(true);
            doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5); doc.setTextColor.apply(doc, INK);
            doc.text(doc.splitTextToSize(x.name, 236)[0], M + 4, y);
            doc.setFontSize(10); doc.setTextColor.apply(doc, MUTE); doc.text(doc.splitTextToSize(g.group === 'students' ? yr(x.grade) : x.role || g.groupName, 160)[0] || '', M + 250, y);
            doc.setFont('courier', 'bold'); doc.setFontSize(13.5); doc.setTextColor.apply(doc, INK); doc.text(x.code, W - M - 150, y);
            doc.setDrawColor(226, 236, 231); doc.line(M, y + 9, W - M, y + 9); y += 26; n++;
          });
        });
        var total = doc.getNumberOfPages();
        for (var i = 1; i <= total; i++) {
          doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor.apply(doc, MUTE);
          doc.text('Keep this page private: until it is used, a code opens that person\'s account. Page ' + i + ' of ' + total, M, H - 24);
        }
        doc.save(opt.file || 'Sign-up codes.pdf'); ok(total);
      });
    });
  }

  function slips(codes, opt) {
    opt = opt || {};
    return new Promise(function (ok, no) {
      lib(function (err) {
        if (err) return no(err);
        var doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'letter' }), W = 612, H = 792, M = 22, COLS = 2, ROWS = 5, url = location.host, until = expiresOf(codes, opt);
        var sw = (W - 2 * M) / COLS, sh = (H - 2 * M) / ROWS, all = [];
        groups(codes).forEach(function (g) { g.rows.forEach(function (x) { all.push({ x: x, g: g }); }); });
        all.forEach(function (it, i) {
          var k = i % (COLS * ROWS); if (i && !k) doc.addPage();
          var cx = M + (k % COLS) * sw, cy = M + Math.floor(k / COLS) * sh, p = 14, x = it.x;
          if (!k) {                                                         // the cut lines, once a page
            doc.setLineDashPattern([4, 3], 0); doc.setDrawColor(150, 160, 155);
            for (var c = 0; c <= COLS; c++) doc.line(M + c * sw, M, M + c * sw, H - M);
            for (var r = 0; r <= ROWS; r++) doc.line(M, M + r * sh, W - M, M + r * sh);
            doc.setLineDashPattern([], 0);
          }
          doc.setFillColor.apply(doc, GREEN); doc.rect(cx + 1, cy + 1, sw - 2, 20, 'F');
          doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5); doc.text('Jamia tul Madinah Portal', cx + p, cy + 14.5);
          doc.setFont('helvetica', 'normal'); doc.text('Sign-up code', cx + sw - p, cy + 14.5, { align: 'right' });
          doc.setTextColor.apply(doc, INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.text(doc.splitTextToSize(x.name, sw - 2 * p)[0], cx + p, cy + 40);
          doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor.apply(doc, MUTE);
          doc.text(doc.splitTextToSize([x.campus, x.group === 'students' ? yr(x.grade) : (x.role || x.groupName)].filter(Boolean).join(', '), sw - 2 * p)[0] || '', cx + p, cy + 53);
          doc.setFillColor(238, 247, 241); doc.setDrawColor.apply(doc, LINE); doc.roundedRect(cx + p, cy + 60, sw - 2 * p, 26, 4, 4, 'FD');
          doc.setFont('courier', 'bold'); doc.setFontSize(16); doc.setTextColor.apply(doc, INK); doc.text(x.code, cx + sw / 2, cy + 78, { align: 'center' });
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.2); doc.setTextColor.apply(doc, INK);
          steps(url).forEach(function (t, j) { doc.text(doc.splitTextToSize(t, sw - 2 * p)[0], cx + p, cy + 100 + j * 10.5); });
          doc.setTextColor.apply(doc, MUTE); doc.setFontSize(7.6);
          doc.text((until ? 'Works once, until ' + until + '. ' : 'Works once. ') + 'Keep it private.', cx + p, cy + sh - 8);
        });
        doc.save(opt.file || 'Sign-up code slips.pdf'); ok(doc.getNumberOfPages());
      });
    });
  }
  window.CODESHEET = { list: list, slips: slips, groups: groups, yr: yr };
})();
