#!/usr/bin/env python3
"""Builds worker/seed/help.mjs: the guide a brand-new portal starts with.
It starts from the guide of the old portal (tools/data/help_old.json, read from its Help tab on 10 Dec 2026), drops what
spoke of sheets, emails and waiting for updates, rewrites what works differently now, and adds what is new.
After the first start the guide lives in the help_entries table and is changed there (Database page), not here."""
import io, json, re
old = json.load(open('tools/data/help_old.json'))
E = [dict(g=r['Group'], q=r['Question'], a=r['Answer'], tab=r['Tab'], who=r['Who'], keys=r['Search Words'], edit=str(r['Edit Only']).strip().lower() in ('yes', 'true', 'y', 'x')) for r in old]
DROP = {0, 1, 41, 110, 131, 134, 141, 145, 149, 161}
def a(i, text, q=None, **kw):
    E[i]['a'] = text.strip('\n')
    if q: E[i]['q'] = q
    E[i].update(kw)
def sub(i, x, y):
    assert x in E[i]['a'], (i, x); E[i]['a'] = E[i]['a'].replace(x, y)

sub(7, 'and attendance when you submit the form.', 'and the order of your Campus Status cards. Attendance, scores and evaluations are saved when you press the dark Save button under them.')
a(9, "That page is planned but not built yet. Nothing is wrong with your account.", q='A page says Under Maintenance. What does that mean?')
sub(10, '* Open **Islamic Studies**, then **Attendance**, and check that your periods are listed.', '* Open **Islamic Studies**, then **Attendance**, and check that your periods are listed under **Today**.')
sub(11, '* Open **Attendance**, then **My Attendance**, to see your record.', '* Open **Attendance** to see your own record.')
a(23, """* Reload the page.
What you see is read from the portal's own records each time a page opens, so a change made a moment ago is there as soon as the page is opened again.
A mark shows to students as soon as it is saved, unless its column is **Hidden**.""")
sub(29, 'It goes to the portal team by email, and the reply appears under **My Reports**.', 'It goes to the portal team, and the reply appears under **My Reports**.')
sub(30, 'It reaches the portal team by email.', 'It reaches the portal team.')
a(35, """* Open **Islamic Studies**, then **Attendance**.
* Choose your period. It opens on **Take Attendance** for today.
* Press **Mark All Present**, then change the students who are absent, tardy or excused.
* Press **Save Attendance**.
**Today**, at the top, shows which periods have been taken and which are still waiting.""")
a(37, """Class periods run on the class days of the portal (Monday to Friday unless that was changed) and not on holidays.
If today should be a class day, ask your Principal. They will escalate it and get it taken care of.""", q='Attendance says No classes today.', keys='weekend holiday no classes closed')
a(38, """Open the same period and the same day again, change the marks and press **Save Attendance**. The new marks take the place of the old ones.
Each mark that was changed is listed under **Changes**, with who changed it and when.""")
a(39, """* Open **Islamic Studies**, **Attendance**, and choose the period.
* **Month** shows every day of a month, student by student. Choose an earlier month from the list.
* **Changes** lists the marks that were corrected.""")
a(40, """* Open **Islamic Studies**, then **Attendance**.
You see your own record, period by period.
If a day is marked wrongly, tell the teacher of that period.""")
a(69, """As soon as the mark is saved, when its column is **Published**. Nothing has to be sent and there is no waiting.
A **Hidden** column and its marks are kept from students until you publish it.""")
a(71, """* Check the column says **Published**.
* Check the mark is saved: open the class and look at the student's box.
* Ask the student to reload the page.""")
a(80, """* Open **Islamic Studies**, then **Gradebook**.
You see your result so far, then each subject with its marks.
A graded assignment's card under **Assignments** also shows your mark and your teacher's comment.""")
a(81, """Marks appear as soon as your teacher has entered them and published the column.
If one is still missing, ask the teacher of that subject.""")
a(86, """Under **Gradebook**, open the subject: a comment shows beside the mark it belongs to.
It also shows on that assignment's card under **Assignments**.""")
sub(88, 'set their password under **Roles & Users**..', 'set their password under **Roles & Users**.')
a(114, """It shows, for each campus, whether each duty has been done today: class attendance, Academic Coursework attendance, the Personal Development sittings and Behavior & Conduct.
**Submitted** means it was done. **Pending** means it is due today and its deadline has not passed. **Missing** means the deadline passed with nothing entered. **Not due** means today is not one of its days, or it is a holiday.
The status is read from the portal's own records each time the page is opened. Drag the campus cards into the order you like.""")
a(115, """* Press **Refresh**.
* Check that it was saved for today's date and for the right campus.
A duty shows Submitted the moment its attendance or scores are saved in the portal.
If it still shows Missing, report it with the campus and the name of the duty.""")
a(116, """When a duty passes its deadline with nothing entered, a reminder appears in the **Action Center** of the people responsible: the Principal for Personal Development, the teachers of the period for class attendance, the Staff for Behavior & Conduct and the Tutors for Academic Coursework.
The reminder stays until the entry is made. Reminders older than a month leave the Action Center and are kept as a log.
The Developer switches these reminders on or off under **Settings**, **Automatic Notifications**. The portal sends no emails.""", q='Who is reminded when something is missing?', who='Principals and above', keys='alert reminder notification missing')
a(122, """* Open **Progress Reports**. It opens on **Generate Reports**.
* Choose the dates at the top, then pick the student under **A Student**.
The report is built from what has been entered in the portal: attendance, marks, evaluations, conduct and exam scores. Nothing is typed into a form.
**Download PDF** saves it. **Save To Archive** keeps it in the portal as it stands today.""", q="How do I make a student's progress report?", who='Teachers and above')
a(123, """* Open **Progress Reports**, then **Archive**.
It lists every report saved with **Save To Archive**, newest first, exactly as it stood on the day it was saved. Search by name, or narrow the list by kind.
Principals and above see the saved reports of their campus. A teacher sees the ones they saved.
**Past Years**, for Principals and above, shows each student's final points and tier for every academic year that has been closed.""", who='Teachers and above')
a(124, """* Open **Resource Center**.
* Open a folder, or type in **Search every folder**.
* Press **View** to read a PDF, a picture or a text file in the portal, or **Download** to keep a copy.
Other kinds of file are downloaded. A link opens the website it points to.""")
a(125, """* Open the folder it belongs in.
* Press **Add Files** and choose them, or drag them onto the list. Several can be added at once.
* For something too large, or kept on another website, press **Add A Link**.
One file can be 20 MB at most. Whoever added a file can rename it, move it or remove it with **Edit**; so can a Principal and above. Folders are made by a Principal and above with **New Folder**.
The files are kept by the portal itself, so everyone who can open the page can read them and nobody needs a shared folder.""", who='Staff who may change the Resource Center', edit=True, tab='Resource Center')
a(126, """* Open the page from the menu, and choose the campus if you look after more than one.
* **Academic Coursework** and **Personal Development**: choose the day (and the sitting), press **Mark All Present**, change who was absent, and press **Save Attendance**.
* **Behavior & Conduct**: type each student's score from 1 to 10 in each area, or press **Set All**, and save.
* **Academic Coursework**, **Evaluations**: choose the student and the month and fill in the tutor's evaluation.
**Month** shows a whole month, **Summary** the totals, and **Changes** what was corrected.""", q='How do I enter attendance, scores or evaluations on these pages?')
a(127, "Your role may look at that page but not enter anything on it. If entering is part of your work, ask your Principal. They will escalate it and get it taken care of.", q='It says I can only view this page.')
a(128, """Days off are kept in one list for the whole portal.
* Open **Settings**, then the **Holidays** card.
* Choose the dates, the campus (or All campuses) and the name, and press **Add Holiday**.
A holiday is never counted as missing, on any page or in any report.
If you cannot open Settings, ask your Principal. They will escalate it and get it taken care of.""")
a(133, """To the **Reports Inbox** in the Help Center, which shows for the Developer. Nothing is emailed.
The status and the reply typed there show to the sender under **My Reports**.""", who='The Developer')
sub(135, 'It goes to the portal team by email. Follow it', 'It goes to the portal team. Follow it')
sub(136, 'It goes to the portal team by email and will be taken care of.', 'It goes to the portal team and will be taken care of.')
a(139, """Every entry of this guide is one line of the **help_entries** table.
* Open **Database** and choose **help_entries**. Change a line to change an entry, add a line to add one, or put 1 in **hide** to hide one without deleting it.
* In **answer**, each line is a paragraph. A line starting with * becomes a step: numbered in the guide, a bullet under What's New. **Two stars** around words make them bold.
* **grp** is the heading it sits under. **tab** is the page it is about: only people who have that page see it, and with 1 in **edit_only** only those who may change it. **who** is the label under the answer; a student sees an entry only when it says Everyone or Students.
* Group **What's New**: the question is the date. Group **Who to Ask**: the question is the campus, the answer the person.
* **sort** decides the order: lower numbers first.""", q='How does the Developer add or change guide entries?', who='The Developer', tab='', edit=False)
a(140, """* Open **Help Center**, then **Reports Inbox**.
* Open the report, choose a status, type a reply and press **Save Reply**.
The sender sees both under **My Reports**, and the Help Center shows them a mark in the menu.""", q='How does the Developer answer a report?', who='The Developer', tab='', edit=False)
a(142, """Each student has their own line and their own Student ID, so two students never get mixed up: attendance, marks and reports follow the line, not the name.
Two students on the same roster cannot have exactly the same name. Add a father's name or an initial to one of them.""", q='Two students of a campus have the same name. What do I do?')
a(143, """Yes, under **Roles & Users**. It stays the same account with a new address: the sign-in, settings, requests, reports and marks stay with it.""")
a(144, """* Open **Settings**, then the **Holidays** card.
* Choose the start date, an end date if it lasts more than one day, the campus (or All campuses) and the holiday's name.
* Press **Add Holiday**.
Every page and every report skips it from then on. Remove it on the same card.""")
sub(147, 'It is removed from your list and from the reports list. The email already sent is not recalled.', 'It is removed from your list and from the Reports Inbox.')
a(150, """In the portal's own records. Marks are entered in the Gradebook and nowhere else.
**Change History**, inside a class, lists every mark that was changed or cleared and every column that was removed, with who and when.""")
sub(152, 'times its weight in the conduct sheet.', 'times its weight, which the Developer sets on the Behavior & Conduct page.')
sub(154, 'Each student shows what the sheets work out and, when it has been adjusted', 'Each student shows what the portal works out and, when it has been adjusted')
sub(154, 'Leave a box empty to keep what the sheets work out.', 'Leave a box empty to keep what the portal works out.')
sub(154, ' **Update Tiers Now** reads the campus sheets again at once, without waiting for the weekly update.', ' Tiers are worked out each time the page is opened, so nothing has to be updated.')
sub(155, 'It is updated once a week, and at once when your exam scores are entered or the administration adjusts something.', 'It is worked out each time you open it, from what has been entered up to that moment.')
sub(156, 'reports, the Exam Scores columns and the gradebook workbook.', 'reports and the Exam Scores columns.')
a(160, """Open the page (**Academic Coursework**, **Personal Development** or **Behavior & Conduct**), open **Month**, and choose the month from the list.
Every month of the year is kept, so nothing has to be looked up anywhere else.""")
sub(132, '**Save settings**', '**Save Settings**') if '**Save settings**' in E[132]['a'] else None

NEW = [
 ("What's New", '2026-12-10', """* The portal has moved to its own home and keeps its own records. Pages open faster, and nothing waits for a daily or weekly update: marks, tiers and Campus Status are current the moment they are saved.
* Attendance, scores and evaluations are entered on the portal's own screens, with **Mark All Present** and **Set All**.
* Progress Reports: any report can be kept with **Save To Archive**, and **Past Years** keeps each closed year's final figures.
* The Resource Center keeps its own files: add them with **Add Files** or by dragging them in.
* ID cards are made from the **Rosters** page.
* The portal sends no emails. Reminders and replies appear in the Action Center and the Help Center.""", '', '', '', False),
 ('Rosters', 'How do I add a whole new batch of students?', """* Open **Rosters** and press **Add A Batch** on the campus's roster.
* Choose the year, and type or paste the names, one on each line.
* Press **Check Names** to see who will be added and who is already there, then add them.
Each student gets a Student ID and a portal account at once. From 1 July until the year is closed, the portal asks whether the batch starts in the year that is ending or the one that is coming.""", 'Rosters', 'Staff who may change Rosters', 'new intake batch first year add many students', True),
 ('Rosters', "How do I make a student's ID card?", """* Open **Rosters** and press **ID Cards** on the campus's Jamia roster.
* **Cards To Make** lists the students who have no card yet, and the Dora Tul Hadith students who need a black one. Press **Make Card**.
* Check the name, **Started** and **Graduating**, choose the white or the black blank, then press **Download Front** and **Download Back**.
The files are black on white at the card's true size (86 x 54 mm), ready for the engraver. The card is counted when its front file is downloaded.""", 'Rosters', 'Staff who may change Rosters', 'id card engrave laser qr black white', True),
 ('Roles & Users', 'How is the academic year closed?', """* Open **Roles & Users** and press **Close The Academic Year**. It can be done from 1 July.
* Read the six steps in order: exam scores and marks still missing, the reports to save, who has left, and the graduating list.
* Tick the three boxes, type the year being opened, and press **Close The Year Now**. Keep the page open until it says it has finished.
Every active student moves up one year and the Dora Tul Hadith students become alumni. The rosters as they stood, and each student's final points and tier, are kept. Before 1 July the page is a rehearsal that changes nothing.""", 'Roles & Users', 'The owner and those given this', 'year end move up graduate new year close', True),
 ('Roles & Users', 'How do I make someone an alumnus?', """* A student who graduates outside the close of the year: open **Roles & Users**, find the student and press **Move To Alumni**.
* Someone on staff who graduated from the Jamia: press **Also Alumni** on their row. They keep their one account and gain the Alumni role beside their own.
* Someone who is not on the portal yet: press **+ New Alumni**.
The close of the year does this by itself for every graduating student.""", 'Roles & Users', 'The owner and those given this', 'alumni graduate move', True),
 ('Alumni', 'What is the Alumni page?', """A graduate sees their own record there, with their Student ID and class year, and keeps it up to date: how to reach them, what they are doing now, and the certifications and degrees they have completed. Press **Save And Confirm** once a year, even when nothing has changed.
Principals and above see the graduates of their campus with what each one has shared, and can correct a name or a class year with **Edit**.""", 'Alumni', 'Alumni, and Principals and above', 'graduate directory details', False),
 ('Settings', 'What is an excused day?', """A day, or a run of days, that is not a holiday but should not count: a campus closed for an event, for example. Marks on an excused day are left out of every figure and every report, for the programs chosen.
The Developer keeps the list under **Settings**, **Excused Days**.""", 'Settings', 'The Developer', 'excused day off not counted', False),
 ('Settings', 'Where do I see or correct the records behind a page?', """The **Database** page, for the Developer only, shows every table of the portal with a note on what it is for. A line can be changed, added or removed there, each change is recorded and can be undone, and a whole table can be exported.
Use the pages themselves for everyday work. The Database page is for putting right what no page can.""", '', 'The Developer', 'database table export undo records', False),
]
out = []
for i, e in enumerate(E):
    if i in DROP: continue
    out.append([e['g'], e['q'], e['a'], e['tab'], e['who'], e['keys'], 1 if e['edit'] else 0])
for n in NEW: out.append([n[0], n[1], n[2].strip('\n'), n[3], n[4], n[5], 1 if n[6] else 0])
out.sort(key=lambda r: 0 if r[0] == "What's New" else 1)             # What's New first, everything else in its old order
bad = []
for r in out:
    t = ' '.join(map(str, r[:3]))
    for w in ['sheet', 'Sheet', 'workbook', ' email ', 'emailed', 'by email', 'Google', 'Drive', 'Send to Students Now', 'daily update', 'once a week', 'Reload form', 'Open in a new tab', 'Coming Soon', 'Update Now', 'Refresh Data']:
        if w in t and not (w in (' email ',) and ('cannot email' in t or 'type their email' in t.lower() or 'Type their email' in t)): bad.append((w, r[1][:60]))
    for ch in ['—', '–', '‘', '’', '“', '”']: assert ch not in t, (ch, r[1])
print('entries', len(out)); [print('CHECK', b) for b in bad]
io.open('worker/seed/help.mjs', 'w', encoding='utf-8').write("/* The guide a brand-new portal starts with: [group, question, answer, page, who, search words, edit only]. Built by tools/build_help.py.\n * It is copied into the help_entries table once, the first time the Help Center is opened. After that the table is the guide. */\nexport const HELP_SEED = " + json.dumps(out, ensure_ascii=True, indent=0).replace('\n', '') .replace('], [', '],\n[') + ";\n")
