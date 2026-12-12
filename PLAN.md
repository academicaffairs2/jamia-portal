# Jamia tul Madinah Portal on Cloudflare: the plan and the record

This file is the working memory of the build. It says what is being built, the decisions already made and why,
what is finished, and what comes next. Read it first when picking the work up again.

## The brief (Zishan, 10 Dec 2026)

- Leave the Apps Script portal exactly as it is. Build a copy on Cloudflare, reworked where needed, with scale in mind.
- The Developer account must be able to open and edit the database directly from the portal.
- Stay on the free plan as far as possible.
- A finished product, checked so that there are no bugs in the final run. No hand-overs of half-finished pieces.

Source being copied: `/mnt/user-data/outputs/*.gs` and `*.html` (the Apps Script portal, 18,000 lines, 102 callable functions).
Sister project with the same stack, proven on his free plan: `/home/claude/jamia-courses` (the courses site).

## Standing rules carried over from the Apps Script portal

- Spelling: "Jamia tul Madinah". Islamic Studies classes are "1st Year", "2nd Year" (never "Grade") in the portal's own words.
- Buttons in Title Case. No em dashes or curly quotes in code. Grey helper text must be easy to read.
- Escalation wording: "Ask your Principal. They will escalate it and get it taken care of."
- Tests use `@example.test` accounts only. Never real people.
- Only a higher role may edit or delete another person's entries. A preview of another person never allows changes.
- Student data is handled with FERPA-level care: least access, every admin change recorded.

## Architecture

| Piece | Choice | Why |
|---|---|---|
| Pages | Plain HTML, CSS, JavaScript in `src/`, no framework | Same as the old portal and the courses site; static files are free and unlimited |
| Views | One file per page in `src/views/`, fetched the first time a page is opened | The old portal sent all 7,700 lines up front; this makes the first paint small |
| Server | One Worker, `worker/index.mjs`, split into `worker/core/*` and `worker/mod/*` | One deploy, one set of rules |
| Data | One D1 database, `portal-db` | 87 students today: well inside one 500 MB database for many years |
| Calls | `POST /api/call` with `{fn, args}`; the page side is `GS()` exactly as before | Old page code keeps working with few edits |
| Secrets | One Worker secret, `PORTAL_SECRET` | First-time setup code and the key that seals password hashes |
| Sign-in | Username and password. The browser does the slow hash (PBKDF2, 600,000 rounds); the server seals it with the secret | Fits the free plan's 10 ms of computing per request |
| Sessions | Random id in an HttpOnly cookie; only its hash is stored | Nothing readable by page scripts, nothing in the address |
| Jobs | Cron Triggers (at most 5 on the free plan) | Status checks, notices, housekeeping |

### Free-plan budget (per day, shared with the courses site)

- 100,000 requests to the Worker. Target for the portal: under 30,000 with 120 people.
- 10 ms computing per request. Rule: no request builds a report for a whole school in one go; heavy work is cut into steps or precomputed by a job.
- D1: 5 million rows read, 100,000 rows written. Rule: every list query uses an index and a LIMIT; counts come from small summary tables where a scan would be large.
- 50 database queries per request on the free plan. Rule: batch.

## Rework decisions (where the copy deliberately differs)

1. **No Google Sheets behind it.** Rosters, attendance, gradebook and settings are tables. Sheets can be produced as exports.
2. **Class period attendance is native.** One table replaces 108 spreadsheets and the separate Period Attendance app.
3. **The three program pages are native forms and tables** instead of embedded Apps Script forms and live sheet viewers.
4. **The Developer's Database page** replaces "open the settings workbook": browse, search, edit, add, delete, run a query, export, import, undo.
5. **No Google sign-in.** Everyone signs in with a username and password. The Developer role is the owner.
6. **Links fixed in code** stay fixed (decision of 6 Dec). Files move to the Resource Center's own store, or stay as Drive links.
7. **Email** is optional: off on the free plan (Cloudflare only mails verified addresses for free). Notices live in the Action Center.

## Stages

1. Foundations: project, schema and migrations, setup, sign-in, sessions, roles engine, API gateway, audit, Database page, shell, sign-in screen.
2. People and set-up: Roles & Users, teaching grid, Rosters, Add A Batch, Settings, holidays and excused days, classes.
3. Islamic Studies: class attendance, subjects and books, assignments, gradebook.
4. Academic Coursework, Personal Development, Behavior & Conduct.
5. Campus Status, automatic notices (30-day rule, log), Action Center, Planner, Announcements.
6. Reports, tiers, exam scores, adjustments, year-end close, Alumni.
7. Resource Center, Progress Reports, Help Center, and the import from the old portal.
8. Whole-product check as every role, phone and laptop, limits measured, publish.

## How each module is built

1. Read the old `.gs` and its view. List every callable function and its answer's shape.
2. Design the tables. Write the migration.
3. Write the handlers under the same function names where the shape can be kept.
4. Port the view into `src/views/`.
5. API tests in `test/api.mjs` (run against a clean local copy), then a browser walk in `test/walk_*.py`.
6. Record it in the log below.

## What only Zishan can do (asked once, not blocking the build)

- Create an empty private GitHub repository named `jamia-portal` and connect a new Cloudflare Worker named `portal` to it
  (the same steps as the courses site). Until then the work lives in `/home/claude/jamia-portal`.
- Add the Worker secret `PORTAL_SECRET` in the Cloudflare dashboard (any long phrase; never change it afterwards).
- Say when real records may be moved across (after the data-protection check).

## Log

- 10 Dec 2026: project created; plan written; stage 1 started.

- 10 Dec (later): Stage 1 is working end to end on the local copy. Server: 120 checks pass (test/api.mjs). Browser: 53 checks
  pass (test/ui_stage1.py) on laptop and phone sizes: set-up, the frame and menu, the Database page (change a cell, undo,
  add, remove, find, sort, narrow, copy out, lines in, SQL question and change, history), password change, sign-out, sign-in.
  Page side: src/index.html, src/js/{theme,core,waves,login,shell}.js, src/css/{app,login,extra}.css, src/views/database.html,
  src/_headers (nothing loads from other websites; eval is forbidden, so the browser tests ask from outside with wait()).
  How pages work: each page is a file in src/views, registered in VIEW in shell.js by its number (the old pgN numbers are
  kept; Admissions is 17, Database is 18) and calls JTM.page(n, { open, warm }). A page with no file shows Under Maintenance.
  Server calls keep the old names and answer shapes wherever a page is carried over, so the old page scripts need few edits.
  Still to wire as their stages arrive: peekWork (the Quick Look card), badge counters (session.mjs: badgeCounters).
  Backup of the whole project: /mnt/user-data/outputs/jamia-portal-cloudflare.bundle (git bundle, refreshed at each milestone).

- 10 Dec (evening): Stage 2 is mostly done. Rosters (students, Student IDs JTM-<campus no>-<n>-<Luhn>, batches, accounts
  that follow), Roles & Users (hierarchy, people, passwords, student passwords, what-someone-sees, previews), the teaching
  grid, the classes (108 seeded, off) and the server side of Settings, holidays and excused days are built and tested.
  Checks: sh test/all.sh (api 120, rosters 54, roles 70) and the browser walks test/ui_stage1.py (53), ui_rosters.py (15),
  ui_roles.py (24). Run one walk at a time: sh test/serve.sh && python3 test/ui_x.py.

  HOW THE WORK IS DONE (keep to this):
  * A page is carried over with a one-time script, tools/port_<page>.py: it reads the old file from /mnt/user-data/outputs,
    replaces exact strings (each replacement asserts it matched) and writes src/views/<page>.html. Then the page's number is
    added to VIEW in src/js/shell.js. Server calls keep the old names and answer shapes. tools/calls.py lists a page's calls.
  * Server modules live in worker/mod and are imported in worker/index.mjs. Each registers its calls with a rule.
    Hooks instead of cross-imports: auth.setupHooks (new site), rolesadmin.purgeHooks / saveHooks (person removed / saved),
    session.badgeCounters (menu circles), settings.settingsExtras / extraShared / daysOffChanged.
  * THE FREE PLAN'S LIMITS SHAPE THE CODE: at most 50 statements a request (so bulk writes are ONE statement fed by
    json_each(?1), never a loop), 100 bound values a statement, LIKE patterns under 50 bytes, 10 ms of processor time
    (so sums and averages are done in SQL, not in JavaScript). Migrations run one per request (code 'wait').
  * Wording: no sheets, tabs of a workbook, Google sign-in or deploys are mentioned anywhere a person can read.
    "1st Year" for Islamic Studies classes; rosters keep "1st Grade" ... "Dora Tul Hadith".
  * Old pages use confirm(); browser walks accept dialogs with pg.on('dialog', ...).

  DONE SINCE (10 Dec, later): Stage 3 page side (islamic.html, attendance.html with window.PER, gradebook.html inside Islamic
    Studies: shell.js VIEW/NEEDS/JTM.gbInside/JTM.reroute). Stage 4: programs.mjs (Academic Coursework + Personal Development
    attendance: pg_days/pg_marks/pg_changes), conduct.mjs, evals.mjs, one page file programs.html drawing pages 5, 6, 7
    (VIEW { lib }). Stage 5 so far: planner.mjs + planner.html (FullCalendar and rrule vendored, shell.js SCRIPTS),
    announcements.mjs + announcements.html, status.mjs + status.html (Campus Status worked out live; missed days 30-day
    rule; missed_log by the hourly job; automatic notices), action.mjs + action.html (requests, reminders, peekWork, badges).
  DECISIONS MADE ON THE WAY (to tell the user at the end):
    - Expected days follow the old portal's Monitors tab (read 10 Dec): Academic Coursework Mon-Thu; Dars/Tilawat (schedule and
      attendance) Mon-Thu; Madani Muzakara Mon-Thu; Weekly Ijtima Fri; Weekly Risala Thu; Neik Amaal and Qafila last day of the
      month; deadline 10:00 PM; Conduct on the 3rd and 17th by 9:00 PM. The campus scripts' own statistics said Muzakara
      Mon-Wed and Risala Wed. Settings key "Attendance Days" (JSON) changes any of them; "Status Deadline", "Conduct
      Deadline", "Class Days" (Mon-Fri) likewise. A Settings card for these is still to build.
    - Conduct: one line per student per half-month (scoring the same half again replaces it, whatever the date).
    - Evaluations: staff only; year August to July; kept as lines, not .txt files.
    - No email: notices live in the Action Center. "Check and send alerts now" and "Send test email" are gone.
    - Planner: no monthly archive (every month stays); announcements keep the wording Grades.
    - Old "Morning Attendance" monitors were switched off in the old portal, so they are not carried over.
  (The "still to do" list that stood here is finished: see the entries below.)

- 10 Dec (night): Stages 6 and 7 done.
  Stage 6: reports.mjs + reportdocs.mjs (live tiers, exam scores, adjustments, the report document in three modes, the archive
  kept inside the portal, Past Years), yearend.mjs (the close as an ordered list of steps: backup, records, rosters, switch,
  accounts), alumni.mjs (own role, own page, card, one account per person), ID cards from the Rosters page (idcard.html).
  Stage 7: resources.mjs (the portal's own file store: files travel as base64 text in parts of 720,000 bytes so the server
  never handles bytes; 20 MB a file, 250 MB in all; links for anything larger), help.mjs (the guide kept as data, 160 entries
  seeded from the old Help tab; reports with a status and a reply; a Developer inbox), importer.mjs (Bring In The Old Portal on
  the Database page: roles, access, features, staff, rosters with their Student IDs, alumni, holidays, periods, gradebook classes).
  Settings page, the Classes card, the excused-days card and the Developer's attendance-days card were finished with them.

- 10 Dec (late night): Stage 8, the whole-product check.
  * db.mjs counts the statements of each request; api.mjs writes "MANY QUERIES" to the log above 40 (the free limit is 50) and
    test/all.sh prints any such line. Largest measured: 26 (rpReport), 25 (rpArchiveSave).
  * test/ui_sweep.py signs in as each of the eight kinds of person at 1366 and 390 pixels and opens every page on their menu:
    it fails on a page that does not finish loading, a maintenance card (Admissions aside), wording from the old portal,
    sideways overflow, an empty page or any script error.
  * FOUND BY RUNNING THE WALKS MANY TIMES, AND FIXED: a card that opens moved the cursor to its first box a moment later, even
    if the person had already started typing in another box. On a slow device that sent a password into the username box, or
    an announcement's message into its title. One helper now does this everywhere, JTM.focusSoon (core.js), and it leaves the
    cursor alone once it is in a box. test/ui_lib.py now reports the screen and the last server calls when a wait runs out.
  * FOUND THE SAME WAY, AND FIXED: a form asked to close while it was still fading in (Save pressed quickly, or a slow phone
    where the fade takes a second) did nothing, so it stayed open after a save and a second press saved the same thing twice.
    The form library ignores a close or an open during a fade. core.js now makes both wait for the fade and then run, for
    every form in the portal. Measured before: 10 of 40 quick saves left the form open. After: 0 of 40.
    test/ui_cursor.py holds both findings so they cannot come back.
  * Pages are asked for at /views/<name> (no .html): the address with .html answers with a redirect, which cost a second trip.
  * The database exists on Cloudflare: portal-db, id in wrangler.jsonc, empty. The Worker is not published: that needs the
    GitHub repository and the secret (see "What only Zishan can do").
  * Final count on clean copies (sh test/all.sh ui): 14 server suites, 4,621 checks; 16 browser walks, 396 checks; all pass.
    The Planner walk, which caught both findings, then passed ten times in a row.

- 11 Dec: the site is live on Cloudflare (Worker `portal`, database `portal-db`, repository `jamia-portal`, published by a push).
  * Set-up fixes: a space or line break saved around PORTAL_SECRET is ignored; a secret under 12 characters says "too short"
    and not "missing"; `keep_vars` keeps dashboard-saved values across publishes.
  * MEASURED (96 students at one campus, 40 school days of attendance): a student's day is about 37 requests and 7,300 rows
    read; a teacher's 160 and 26,000; a principal's 390 and 88,000 with the portal on screen four hours. At today's size
    (about 120 people) that is roughly 2 million rows read a day of the free plan's 5 million. Rows read is the limit that
    binds: about 290 people as first built. Most of it was the portal refreshing itself on screen with nobody using it.
  * SPEED AND READS, done the same day:
    - Smart Placement: the server code runs beside the database. A request makes several journeys to the database, and each
      was crossing from wherever the person is.
    - Every request starts with one journey, not two (the person's roles ride with the session lookup). The menu circles
      and the Planner fetch their separate lists side by side. Four remembered lists (campus time zones twice, shared
      categories, user names) were filled in place while awaited; they are now built first and kept second, which is what
      makes side-by-side work safe.
    - JTM.every (core.js) replaces setInterval for anything that asks the server on a timer. It rests after three untouched
      minutes (twenty for Campus Status, which people leave up and watch) and catches up within five seconds of a touch.
    - A student's tier is asked for once at sign-in, not twice.
    - Every answer carries what it cost (x-jtm-cost: milliseconds, journeys, statements, rows read, rows written). The
      Developer's Speed screen on the Database page shows it per kind of request, with where the request reached
      Cloudflare and where the code ran. This is how to judge any later speed work: look first, change second.
  * MEASURED AFTER (same test campus): journeys to the database per sign-in 96 -> 74 (student), 92 -> 79 (teacher),
    98 -> 84 (principal); a student's sign-in reads 3,284 rows, was 4,964; a portal left untouched asks nothing after
    three minutes (was 180 to 400 rows a minute, for as long as it stayed open). All 14 server suites (4,621 checks) and
    all 17 browser walks (411 checks) pass. Time on the real site is NOT measured here: read it from the Speed screen.
  * NOT done, on purpose: keeping a copy of data on the device so pages appear at once (a privacy cost on shared campus
    computers, and the pages already load quietly in advance); showing attendance or scores as saved before the server
    says so; a stored copy of each student's tier (it would go stale against the live overview).

## Decisions made on the way, for the Director to confirm or change

1. No email, with one exception added on 11 December: a Help Center report is also emailed to the Developer once the secret RESEND_API_KEY is set (see README). Notices, help reports and replies still live inside the portal.
2. Admissions stays "Under Maintenance", as in the old portal.
3. The hierarchy (who is above whom) is the Developer's to change.
4. Expected attendance days follow the old Monitors tab; a Developer card in Settings changes them.
5. Conduct is one line per student per half-month; scoring the same half again replaces it.
6. Evaluations are rows in the database, not text files in Drive.
7. The Planner keeps every month; there is no monthly archive step.
8. The old Morning Attendance monitors were already off and are not carried over.
9. Files: 20 MB each, 250 MB in all on the free plan. Larger things are links. R2 storage is the growth path.
10. History (attendance, marks, evaluations, conduct, exam scores) is not imported. Cut over at the start of a term or year,
    or load history as a separate piece of work once moving real records has been approved.
11. Passwords are not carried over (the old ones cannot be read, by design). Everyone is given a new one.

## 11 December: Database page organized, old portal's set-up brought in, history importer

- Done: Database page in areas with names beside numbers, pick-lists, Lines, counts kept right after direct changes.
- Done: import queue (schema v12), planner / categories / alumni-account kinds, people-after-rosters rule.
- Done on the live site through the queue: roles, access, features, staff, six rosters, alumni, holidays, periods,
  gradebook classes, planner categories, the owner's planner.
- Done: history kinds (ac_month, pd_month, conduct_log, eval_scores), paste and whole-workbook upload. Checks: api_history, ui_history.
- Open: the history itself is brought in by choosing the old sheets' Excel downloads on the live site (not retyped by hand).
- Open: class-period sheets, gradebook workbooks, exam scores, tier adjustments are not imported (the ones looked at held test entries or none).

## 11 December, later: history brought in on the live site

- Done by copying each tab of the old sheets and pasting it into Database, Bring In The Old Portal (history kinds), in the owner's browser.
- In: Academic Coursework 41 sittings (1,182 marks), Personal Development 315 sittings (7,375 marks), conduct 244 lines, evaluation scores 83.
- Left out, waiting on the owner: Faizan Hussain's Houston PD marks (he is on the Baltimore roster), five evaluation names not on a roster
  (Hafiz Anas at Houston; Haroon, Zishaan, Bilal, Bilal Aslam at Sacramento), and two Houston September PD columns that do not say which sitting
  (Weekly Risala-Neik Amaal 2026-09-25, Dars-Tilawat Attendance 2026-09-23).
- Standalone check: the server makes no outside requests, the pages load nothing from outside, no setting or resource points at Google.
- Report card (half a letter sheet, one student or a whole year) and the help email were added on 11 December; schema v14. Real email delivery is untested until the key is set.
- Parent Portal and released report cards were added on 11 December (schema v15, page 20, role Parent). Later the same night: the child's live progress and full report, requests between parent and Principal, announcements for parents (schema v16). Not done: telling parents by email, a load test with parents signed in.
- Still outside the portal: morning attendance, class-period and gradebook history, evaluation answers. The whole-workbook upload is still untested on a real Google download.

## 12 December: Personal Development areas, Campus Status click-through
- Personal Development areas set by the Developer (Set Up tab); points must total 180, 0 allowed; standard six switch off, never delete. Forms, helpers, Campus Status, due times, reports, card and parent page follow.
- Campus Status now includes Other Attendance kinds; every line opens its page at that campus.
- Account (gear) menu no longer repeats the role list. Alumni "On staff" badge stays in one piece.
- Tests: test/api_pdareas.mjs (19), test/ui_pdareas.py (9).

## 12 December, later: older Academic Coursework brought in; Campus Status grows
- Academic Coursework from the tutors' sheets brought in on the live site: Houston Aug 17 to Oct 29 (41 days, 881 marks), Baltimore Sep 15 to Oct 28 (25 days, 259 marks). A day with nobody ticked was taken as no class. Names matched only when they point to one roster student; left out for the Director to place: Houston Anas, Anas Sheikh, Faizan, Soban/Subhan Hussein; Baltimore Ali, Azaan, Ibrahim, Tahseen M., Taseen, Abdullah. Personal Development archives already all in (except the two unlabeled Houston September columns).
- Campus Status: seven-day strip per line, late, week and month rates, Principal and Remind, today's absences, day off. Tests: api_statusplus (18), ui_statusplus (9).

## 12 December, afternoon: fit and finish
- Report card: the Islamic Curriculum table drawn like the Tier Composite Score box (same green header, outline, lines, footer tint).
- Nothing scrolls sideways or sticks out of its card, on any page, at 1366, 1100 and 390px: People (name over sign-in name, buttons two by two), Alumni (five columns, cards on a phone), Islamic Studies grid (campuses share the width, stacked when narrow), every page's tab bar (wraps), Gradebook semesters (a block each), Settings Campuses and due times (cards on a phone), Database Speed. The raw table browser on the Database page is the one exception. New walk: test/ui_fit.py.
- Days & Deadlines: the three loose due-by boxes are gone; the due-time grid has an Every campus column (Settings 'Due Times' key '*|kind'), which each campus falls back to before the standard.
- Campus Status late: the save time is on the portal's clock; it is now converted onto each campus's clock (was read as UTC).
- Report viewer loading bars stay light in dark mode.

## 12 December, evening: sign-up codes
- signup_codes (schema 18): one code per person, lookup = HMAC(PORTAL_SECRET), sealed = AES-GCM with a key from PORTAL_SECRET (reprintable). Sealed on the Database page.
- Open calls codeCheck / codeClaim (sign up), changeUsername; codesList / codesMake / codesPrint / codeCancel (Roles & Users edit, rank rule); ppCode (Parent Portal).
- Sheets: src/js/codesheet.js (jsPDF): list per group, slips ten to a page. Help Center: 7 entries rewritten, 3 added (by migration for the live guide, only where unchanged).
- Tests: api_codes (44), ui_codes (11), ui_roles rewritten for codes.

## 12 December, night: Admissions
* Public form at /apply copying jamiatulmadinahusa.com/forms.php field for field, with the requirements page
  (admission-req.php) as its first step. Added: campus applied to; "Guardian" as a relation; one Documents section with a
  place per required document instead of two loose upload boxes.
* Admissions tab: cards by status, review sheet, approve or reject with a reason, notes, history, documents, print.
* To decide: what Approve should do next (make the student, a Student ID, the parent account and its sign-up code);
  whether to email the applicant (needs RESEND_API_KEY); whether to put the form inside the website (needs the
  website allowed to frame /apply).
