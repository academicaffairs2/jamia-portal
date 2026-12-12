# Jamia tul Madinah Portal (Cloudflare)

A copy of the Jamia tul Madinah Portal that runs on Cloudflare: one Worker for the server side, one D1 database for
the records, plain HTML, CSS and JavaScript for the pages. The Apps Script portal is not touched by anything here.

`PLAN.md` is the record of the build: the decisions, the reasons, and the log. Read it before changing anything.

## What is where

| Folder | What it holds |
|---|---|
| `src/` | The pages. `index.html` is the frame; each page is a file in `src/views/`, fetched the first time it is opened |
| `src/js/` | `core.js` (calls, files, dialogs), `shell.js` (menu, page registry), `login.js`, `theme.js`, `waves.js` |
| `src/vendor/` | Libraries kept inside the site (calendar, PDF maker). Nothing loads from another website |
| `worker/index.mjs` | The server's front door. It imports every module in `worker/mod/` |
| `worker/core/` | Database and migrations (`db.mjs`), sign-in (`auth.mjs`), sessions, roles, the call gateway (`api.mjs`) |
| `worker/mod/` | One file per area: rosters, attendance, gradebook, programs, conduct, reports, year end, alumni, resources, help, importer, database page |
| `worker/seed/` | What a brand-new site starts with (the Help Center guide) |
| `tools/` | One-time scripts that carried each page over from the old portal, and `check_views.py` |
| `test/` | Server checks (`api*.mjs`) and browser walks (`ui_*.py`) |

## Run it on your own computer

Needs Node 20 or newer. The browser walks also need Python 3 with Playwright (`pip install playwright && playwright install chromium`).

```
npm install
sh test/serve.sh          # a clean copy with an empty database on http://localhost:8788
```

The first visit shows the set-up screen. The secret phrase for the local copy is in `.dev.vars` (made by `serve.sh`).

## Check it

```
sh test/all.sh            # every server check, each on a clean copy (about 3 minutes)
sh test/all.sh ui         # the same, then every browser walk (about 20 minutes)
python3 test/ui_sweep.py  # one walk by itself: run sh test/serve.sh first
```

A check that stops before its last line is reported as STOPPED, so a crash cannot look like a pass.
`near the limit:` lines name any call that used more than 40 database statements (the free plan allows 50).
Tests use made-up people at `@example.test` only. Never put a real person in a test.

## Put it on Cloudflare (once)

1. Make an empty private GitHub repository named `jamia-portal` and push this folder to it.
2. In the Cloudflare dashboard: Workers & Pages, Create, Import a repository, choose `jamia-portal`, name the Worker `portal`.
   The build command stays empty; the deploy command is `npx wrangler deploy`.
3. Make the database: Storage & Databases, D1, Create, name `portal-db`. Copy its id into `wrangler.jsonc`
   in place of the row of zeros, and push. (If the id in `wrangler.jsonc` is already a real one, this step is done.)
4. On the Worker: Settings, Variables and Secrets, add a **Secret** named `PORTAL_SECRET`. Use a long phrase of your own,
   keep a copy somewhere safe, and never change it afterwards: it seals every password, so changing it locks everyone out.
5. Open the site's address. The set-up screen asks for that phrase once and makes the first account, the Developer.
   The tables are made by themselves on that first visit (the page may say "wait" for a few seconds while it does).

After that, every push to the repository's main branch publishes by itself.

## Bring the old portal's set-up across

Sign in as the Developer, open **Database**, choose **Bring In The Old Portal**. Copy rows out of the old settings
workbook and rosters with their row of headings, paste, press **Check** (changes nothing), then **Bring In**.
Keep to this order, because each step looks up what the one before it made:

1. Roles, 2. Role Access, 3. Role Features, 4. People (Staff), 5. each Roster (keeps every Student ID),
6. Alumni, 7. Holidays, 8. Periods And Teachers, 9. Gradebook Classes.

- Passwords are not brought over. Set one for each person under Roles & Users; students get theirs from Rosters.
- History (attendance, marks, evaluations, conduct scores, exam scores) is not part of this. Start the new portal at the
  start of a term or year, or load history later as its own piece of work.
- Do not copy the Credentials tab, the Access tab's tokens or the Bridge Token. The new portal has no use for them.
- Real records should move only after the data-protection check is done and the Director has said so.

## The free plan's limits, and how the code stays inside them

| Limit | What the code does |
|---|---|
| 10 ms of processor time per request | Passwords are hashed slowly in the browser, not on the server. Sums are done in SQL. Files travel as text so the server never handles bytes |
| 50 database statements per request | Bulk saves are one statement fed by `json_each(?1)`, never a loop. Largest call measured: 26 |
| 100,000 requests a day | Pages are static files (free, not counted). One call per screen where possible |
| D1: 5 million rows read, 100,000 written a day; 500 MB | Every list uses an index. Resource Center files: 20 MB each, 250 MB in all; bigger things go in as links |
| 5 timed jobs | Two are used: every 5 minutes, and once an hour |

If the school outgrows these, the Workers Paid plan (5 US dollars a month at the time of writing; check the current price)
lifts the processor and statement limits, and R2 storage is the place for a larger file library. Nothing has to be rebuilt.

## Seeing how fast it is

Sign in as the Developer, open **Database**, choose **Speed**. It lists every kind of request this tab has made: how long the
person waited, how much of that was the server, how many journeys the server made to the database, and the rows read and
written (the figures the plan's daily allowance counts). It also says where the request reached Cloudflare and where the
code ran. Use the portal for a few minutes first, then press Refresh. Look here before changing anything for speed.

## Rules that must be kept when changing the code

- A new server call is registered with a rule: `'session'`, `'dev'`, or `[page, 'view' | 'edit']`. A call that changes
  anything is marked `write`, so it is refused while someone is being previewed.
- No loop of database statements. No reading of file bytes on the server.
- Anything that asks the server on a timer uses `JTM.every(fn, ms)`, never `setInterval`, so it rests when nobody is using the portal.
- A list remembered on the request (`c.something`) is built first and kept second. Never keep an empty one and fill it while
  waiting: work that runs side by side would read it half-filled.
- Migrations are only ever added to the end of `MIGRATIONS` in `worker/core/db.mjs`. Never edit one that has run.
- Wording: "Jamia tul Madinah"; "1st Year" for Islamic Studies classes; buttons in Title Case; no mention of sheets,
  workbooks or deploys anywhere a person can read.
- Student records are handled with the same care a school gives them under FERPA: least access, every Developer
  change on the Database page is recorded and can be undone, password hashes and file contents are sealed from that page.

## The Database page, and bringing the old portal in (11 December)

**Database page.** The tables are listed under ten areas (People, Students, Campuses And Classes, Class Attendance, Gradebook,
Programs, Reports And Year End, Planner And Notices, Help And Resources, Settings And Sign-In), each with a plain title above
its raw name, and a Find A Table box. A cell that points at another table shows the name beside the number; a cell with a
fixed list of values is changed from a pick-list; **Lines** on a student, person, class, role, sitting or folder opens the
other table showing only that one's lines. A mark or a day changed straight in the table recounts the day and the month, so
the pages and reports agree with the table.

**Bringing things in** (Database, Bring In The Old Portal). Three ways, one importer behind all of them:

1. Paste the rows of one tab, headings first, and choose what they are.
2. Choose a whole workbook downloaded from the old sheets as an Excel file. It is read in the browser (no library, nothing
   sent anywhere but the portal), every tab is matched to the record it holds, Check All changes nothing, Bring In All files it.
3. Leave lots in the `import_queue` table (kind, opt, rows as a JSON list of lists). The five-minute job works through them
   as the owner, a few each run, and writes what happened beside each.

The order: roles, access, features, people, rosters, alumni (an Account column joins a graduate to a staff account), people
again (adds staff roles to students who tutor), holidays, periods, classes, categories, planner. Then history, which needs the
rosters: `ac_month`, `pd_month`, `conduct_log`, `eval_scores` (see `worker/mod/history.mjs`). A history tab is taken whole and
can be brought in again without doubling anything. Not built: class-period attendance sheets, gradebook workbooks, exam
scores and tier adjustments from the old workbook.

**No archiving.** The old sheets were emptied into archive files each month. Here every month stays in the same tables and
every page reads any month from them, so there is no archive step and nothing to restore.

## Other Attendance, moved students, semesters (11 December, later)

**Other Attendance.** A page of its own for attendance the Developer adds himself (a morning roll call, a weekend class). Its
**Set Up** tab, for the Developer only, keeps the list: name, the days it is expected (`Mon-Fri`, `Mon, Wed`, `Fri`, `LAST`),
the sittings in a day if more than one, who is on the list (everyone, Jamia, Hifz), the campuses, and whether it is a rota.
The kinds are kept in the Settings key `Other Attendance` and are taken, looked back at and logged exactly like the built-in
kinds (`prog` `xa` in `pg_days`). They carry no points, are not in a tier, and are not watched by Campus Status. The page is on
the menu once one kind is in use. Staff take it, Teachers and Tutors look, a student sees his own marks.

**A student who moves campus.** His marks stay with him: the month-by-month count (`att_roll`) is keyed by the campus of the
sitting as well, and a report gathers a student's lines from every campus. History taken at the old campus is brought in by
naming him in "At another campus now" on the import screen.

**Semesters.** The year's points are the average of its semesters: each semester that has begun is scored on the full scale
of each programme (600, 360, 180, 60) from what was entered in it, and the semesters with something entered are averaged,
programme by programme. Until the second semester begins the year is the first semester. A report for one semester (the
semester's own button among the dates) scores that semester alone, and adjustments are for the year only. Semesters are the
Gradebook's two semesters when both carry dates, otherwise August to December and January to July.
The Supervisor and above switch the Islamic Curriculum between the final examinations and the Gradebook on the Progress Reports page.

## Report card and help email (11 December, evening)

**Report card.** Progress Reports has a fifth tile, Report Card, for the Principal and above: one student, or everyone in a
year. It follows the school's own "Student Progress Report" sheet and is made to be handed to the student, so a card is half
a letter sheet (two to a sheet with a line to cut along; a single card sits on the top half). On it: the student, the year's
subjects with each semester's score out of its possible points, total points and the final percentage, the points of the four
parts, the Tier Composite Score and tier, comments and a signature line. No attendance detail is printed. Every figure comes
from the same scoring as the tier list (`rpScore`), so the card and the tier list cannot disagree. Places with nothing
entered say "pending" on the card; what is missing is listed for the person making it, beside the card and never on it.
Comments are typed on the card itself and kept per student and academic year (`report_comments`, schema v14); they are held
to 280 characters, which is what fits the box. Code: `cardBlock`, `cardDoc`, `rpCommentSave` in `worker/mod/reportdocs.mjs`;
`card`, `cardPages` in `src/views/reports.html`.

What opens is a preview. A whole class is made at once ("Everyone in 1st Year"), and before printing: a score is changed by
clicking it (`rpExamOne`, one score, the same rules as the Exam Scores grid; only while the scores come from the examinations,
and not for a student whose tier was adjusted), the comments by clicking their box, and the bar above lists whose cards
still have something missing. A card with a part still pending says "Your score so far". A saved (archived) card cannot be changed.

**Help email.** A Help Center report is always kept in the portal. It is also emailed when the Worker has the secret
`RESEND_API_KEY` (a free Resend account's key; no domain is needed). Without the key nothing is sent and nothing breaks.
- Where it goes: the Settings key `Help Email To` if present, otherwise the variable `HELP_EMAIL_TO` in `wrangler.jsonc`.
- Resend's free test sender (`onboarding@resend.dev`) delivers only to the address the Resend account was opened with, so the
  account has to be opened with the inbox the reports should reach.
- This is the one outside request the server makes. The email carries the sender's name, email, role, campus and what they wrote.
- `test/api_mail.mjs` checks it against a stand-in on this machine; real delivery can only be checked once the key exists.

## Parent Portal and released report cards (11 December, night)

**Decisions (the Director's).** Parents see the points and the details behind them. Accounts are set up by the administration.
A student has one parent account, and a second only when asked for by name; never more than two. An account whose students
have all left the roster is closed and kept as a record. Parents and students see a report card only after it is released.

**Releasing.** In the report card preview the Principal and above press Release To Students And Parents (it asks twice, and
says how many cards still say pending). Each card is copied as it stands, with the details behind its points, into
`report_releases` under a name: the first semester's name until the second semester begins, then Full Year. Releasing again
replaces the copy of the same name; Take Back removes it. Later changes in the portal are not seen until the next release.
A student finds his released cards at the top of My Overview. (A student's live overview of his own points is as it was.)

**Accounts.** Page 20, Parent Portal (`worker/mod/parents.mjs`, `src/views/parents.html`). Staff face, for the Principal and
above: every student of their campuses with the account linked to him; Add Account (name and email; the same email for a
brother adds him to the family's one account), Add A Second Account, Set Password (handed over once, changed at first
sign-in), Edit, Remove. One role for every parent, `Parent` (level 10, read only): its pages are Parent Portal, Settings and
Help Center, and what it sees is decided by `guardians`, never by a campus. A member of staff who is also a parent keeps
his one account and gains the Parent role; his password stays with Roles & Users.

**Closing.** Every five minutes `closeParents` switches off parent accounts with no enrolled student left (the line and its
links stay), signs them out, and takes the Parent role off staff in the same position. Linking a student again reopens it.

**What a parent sees.** Each child on the roster; for each released card the score, tier and four parts, then the details:
subjects by semester, the monthly evaluations, the Personal Development areas with how many were attended, the six
lines of conduct, the three tier rules, and the Principal's comments; and the card itself, which can be saved as a PDF.
Nothing live, no other student, no rosters, reports or programs. Schema v15. Checks: `test/api_parents.mjs`, `test/ui_parents.py`.

**Added the same night: the child's progress, requests and announcements for parents (schema v16).**
- *Progress So Far*: for each child the parent sees the overview the student has of himself (tier, score, four programs,
  live), and View The Full Report opens the student's own full report (attendance class by class, every subject, each
  program) for This Month, Last 3 Months, This Semester or Full Year. `ppChild`, `ppChildReport`, built on `overviewOf` and
  `overviewDoc`; both refuse any student not linked to the account. Looking only.
- *Requests And Messages*: a parent writes to the Principal of the child's campus (the USA Supervisor where there is none);
  it is an ordinary request in the Principal's Action Center, titled "Parent of <student>". The Principal's answer shows on
  the parent's page and puts a circle on their menu until seen. The Principal can also write first (Message, beside the
  account); the parent answers on their page and the answer reaches his Action Center under Sent. At most five requests
  waiting and ten a day per parent. Parents have no Action Center.
- *Announcements For Parents* (`parent_news`): posted by the Principal and above on the Parent Portal page, for their
  campus (every campus only for a role over all of them), all years or some, optionally until a date. Parents see those
  that reach one of their children; new ones carry a circle until opened; a changed one is new again. A Principal also sees,
  to read only, what was posted to every campus. Separate from the school's Announcements page (staff and students).

## Students who take attendance (11 December, evening)

The Principal and above tick students on a program's **Student Helpers** tab (Academic Coursework, Personal Development,
Other Attendance), for every kind of it or only some. Such a student signs in with his own account and finds **Take
Attendance** and **My Records** on that page. He takes attendance at his own campus, for today only, for the kinds ticked;
he cannot change a sitting staff took (staff can change his); his saves are signed "<name> (student)" and every change is
kept. He gets no month, summary, list of changes or helper list. Behavior & Conduct scores and class-period attendance stay
with staff. The permission ends when he is unticked or leaves the roster (moving campus also ends it). Table `att_helpers`,
column `pg_days.by_helper`, schema v17; `helperOf`, `takerOf`, `atHelpers`, `atHelperSave` in `worker/mod/programs.mjs`.
`prgSave` is registered with the view rule and checks staff's edit right itself. Checks: `test/api_helpers.mjs`, `test/ui_helpers.py`.

## Adding a campus (11 December, evening)

Settings, Campuses card (Developer only; `worker/mod/campuses.mjs`). Add Campus takes a name (it cannot be changed later),
a time zone, a three-digit Student ID number (the next free one is offered) and Jamia, Hifz or both. In one go it adds the
campus, its rosters, its six roles (copied from the campus with the most roles, with that campus's pages and switches, so
changes made to roles over time carry over), and for Jamia its classes (each year, six periods, switched off). Nothing in
the code names a campus, so the new one appears everywhere campuses do; Jamia students added to its roster get Student IDs
(JTM-<number>-...) and accounts with its Student role at once. Per campus the card can also change the time zone, add a
missing roster (Jamia brings its classes) and Add The Missing Roles (Chicago had none). No schema change.
Not done on purpose: renaming or removing a campus. Checks: `test/api_campuses.mjs`, `test/ui_campuses.py`.

## Absence notices, a new campus's notifications, adjusting on the report card (11 December, night)

**Absence notices** (`worker/mod/absences.mjs`). A student marked Absent (stored as A; never a sitting nobody took, never
Tardy or Excused) in a class period, Academic Coursework, Personal Development or Other Attendance is told in his Action
Center, and his parent on the Parent Portal (a box at the top of the child, a count on the menu until seen). One notice per
student per day listing what was missed, shown from 8 PM at the campus (`NOTICE_AT`) and kept for 7 days. Nothing is
stored: a mark corrected later takes its line away. Switches on the Developer's notifications card: the master switch,
Absences (`Auto Notify Absences`, on unless switched off) and one `abs:<campus>` per campus. Email to parents is not sent.

**A new campus's notifications.** The notifications card always listed every campus from its rosters; now adding a campus,
or a roster to a campus, puts that campus's notifications on the list switched off (`notifyOffFor` in status.mjs), so a
campus that has not begun taking attendance does not tell its Principal every day that it is missing.

**Adjusting on the report card.** The card preview has Adjust A Student: the same adjustment as the Tiers list (tier and the
four parts, a note required, worked-out figures kept beside it), and the card is worked out again at once. A released card
carries the adjusted points, never the note or the worked-out figures.
Checks: `test/api_absences.mjs`, `test/ui_absences.py`.

## Editing campuses, due times per campus, resolving help reports (11 December, late)

**Campuses card** (Settings, Developer): Rename (every record of the campus follows in one batch: 24 tables with a campus
column, its role names, holiday and announcement campus lists, Campus Order, and the settings that name it: notifications
switched off, due times, Other Attendance campuses; Student IDs and student sign-in names stay as they are), take away a
Jamia or Hifz roster (only with no enrolled student in it, never the last one), Remove (only with no enrolled student:
campus, rosters and roles switched off, records kept) and Bring Back.

**Due times at each campus** (Settings, Days & Deadlines): a grid of every attendance (each Academic Coursework and
Personal Development kind, Behavior & Conduct, class periods) by every campus, on that campus's own clock. An empty box
uses the standard time. Setting `Due Times` = { 'Campus|key': 'HH:MM' }, keys 'ac:<kind>', 'pd:<kind>', 'bc', 'isl';
`dueAt` in status.mjs, `alertTime(c, campus)` in attendance.mjs. Campus Status, Action Center notices and the class period
list follow it. Other Attendance is not watched by Campus Status, so it has no due time.

**Help reports**: the Developer can delete any report from the Reports Inbox (it leaves the sender's My Reports too), and
the email carries a link (`/#report=<id>`) that opens the inbox at that report, where it can be answered, closed or deleted.

## Personal Development areas

The Developer changes the areas on Personal Development's **Set Up** tab: rename them, change their points, add new ones
(with their days, sittings, and whether only picked students are marked), or switch one off. The areas that count must add
up to 180; an area may be worth 0. The six standard areas cannot be deleted, only switched off, so their history stays.
Every place that uses the areas follows: the attendance form, Student Helpers, Campus Status, Days & Deadlines, absence
notices, the monthly summary, the full report, the report card, and the parent's page.

## Campus Status

Campus Status watches every kind of attendance, including the kinds added under Other Attendance (only at the campuses
and students each is for). Every line opens the page where that attendance is taken, at that campus, on today.

Each line also shows its last seven days as small squares (on time, late, missed, nothing due), and a line handed in after
its due time says by how much. Each campus card shows how much of what was due came in this week and this month, its
Principal, a Remind button on lines not in yet (it sends the Principal a request in the Action Center, once a day), today's
absences (click to see the names and in what), and a day off in one line instead of a column of "Not due". Days before a
campus first took any attendance are never counted as missed.

## Sign-up codes

People are given a sign-up code instead of a password. On the sign-in card they click **New User? Use Your Code**, type
the code and choose their own username and password, which signs them in. A code works once and runs out after 60 days;
using it replaces any old password, so a new code also helps someone who forgot everything. Anyone signed in can change
their username (and password) from the account menu; a username lives only on the account, so every page shows the new one.

- **Roles & Users, Sign-Up Codes**: choose a campus and a group (Students, Staff, Parents, Alumni, Everyone), tick the people,
  and make their codes. Download **the list** (one page per group, for the Principal) or **the slips** (ten to a page, to cut
  out and hand to each person). Codes not used yet can be printed again; they are kept locked with `PORTAL_SECRET`.
- **One person**: their **Password** window has **Make A Sign-Up Code**; setting a password by hand still works.
- **Parents**: the Parent Portal has a **Sign-Up Code** button on each parent account (Principals use it without Roles & Users).
- Wrong codes count against the connection like wrong passwords (30 in ten minutes locks it for ten). The owner never gets one.

## Admissions
* **The form** is at `/apply` (for example `https://portal.academic-affairs2.workers.dev/apply`). Nobody signs in. It asks
  exactly what the website form asks (worker/mod/admform.mjs, written once and used by the form, the server's checks and
  the tab), plus the campus applied to. Its first page is the website's requirements page; the applicant ticks that it
  was read before the form opens. Answers are kept in the browser tab while the applicant works.
* **Documents** go to the portal's own database, in parts, like the Resource Center: PDF, JPG or PNG only (photos are made
  smaller in the browser first), 5 MB a file, 16 files and 25 MB an application, and all documents together at most
  120 MB. Past that the application is still taken and the office is told to ask for the documents in person.
  **Remove The Documents** on a decided application frees room.
* **Guards** (anyone on the internet can send it): a hidden field robots fill, 5 applications an hour from one
  connection, 300 a day in all, every answer checked against the form, first bytes of every file checked.
* **The tab**: cards under New, Under Review, Approved, Rejected and All; search by name, phone or reference; open a card
  for the answers, the document checklist, the documents themselves, notes and history; Approve or Reject with a reason;
  Print. A Principal sees only their campus. Close The Form and Delete are for the Developer and the USA Supervisor.
* Tables: adm_apps, adm_files, adm_parts (sealed on the Database page), adm_notes. Tests: test/api_admissions.mjs,
  test/ui_admissions.py.
