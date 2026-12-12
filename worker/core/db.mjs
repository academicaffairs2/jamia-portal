/* The database: its tables, how they are brought up to date, and the few ways the rest of the server talks to it.
 *
 * HOW THE TABLES CHANGE. MIGRATIONS below is a list that only ever grows. Each entry has a number and the statements that
 * take the database from the number before it. The number reached is kept in the "meta" table. A new copy of the site
 * runs every entry; an existing one runs only the new ones. Never edit an entry that has been published: add another.
 *
 * WHAT EVERY TABLE IS FOR is written in TABLE_NOTES, which the Developer's Database page shows beside each table.
 */

import { UserError } from './util.mjs';

export const MIGRATIONS = [
  { v: 1, sql: [
    `CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
    `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE campuses (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, tz TEXT NOT NULL DEFAULT 'America/Chicago', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,

    `CREATE TABLE roles (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, level INTEGER NOT NULL, campus TEXT NOT NULL DEFAULT '', scope TEXT NOT NULL DEFAULT 'campus',
       programs TEXT NOT NULL DEFAULT '', read_only INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE role_access (role_id INTEGER NOT NULL, tab TEXT NOT NULL, access TEXT NOT NULL, PRIMARY KEY (role_id, tab))`,
    `CREATE TABLE role_features (role_id INTEGER NOT NULL, feature TEXT NOT NULL, allowed INTEGER NOT NULL, PRIMARY KEY (role_id, feature))`,

    `CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
       active INTEGER NOT NULL DEFAULT 1, is_owner INTEGER NOT NULL DEFAULT 0, campus TEXT NOT NULL DEFAULT '', program TEXT NOT NULL DEFAULT '', grade TEXT NOT NULL DEFAULT '',
       tab_override TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', theme TEXT NOT NULL DEFAULT '', active_role TEXT NOT NULL DEFAULT '',
       preview_role TEXT NOT NULL DEFAULT '', preview_user TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, last_seen TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE user_roles (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id))`,
    `CREATE INDEX user_roles_role ON user_roles(role_id)`,

    `CREATE TABLE creds (user_id INTEGER PRIMARY KEY, client_salt TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0,
       failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL)`,
    `CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, active_at INTEGER NOT NULL)`,
    `CREATE INDEX sessions_user ON sessions(user_id)`,
    `CREATE INDEX sessions_expires ON sessions(expires)`,
    `CREATE TABLE throttle (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)`,
    `CREATE TABLE auth_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, result TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX auth_log_at ON auth_log(at)`,

    `CREATE TABLE audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_email TEXT NOT NULL DEFAULT '', user_name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '',
       action TEXT NOT NULL, tbl TEXT NOT NULL DEFAULT '', row_id TEXT NOT NULL DEFAULT '', before TEXT, after TEXT, note TEXT NOT NULL DEFAULT '', undone INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX audit_at ON audit(at)`,
    `CREATE INDEX audit_tbl ON audit(tbl, row_id)`
  ] },
  /* v2: the students, the rosters they are on, their IDs, the classes and who teaches them, days off, personal settings. */
  { v: 2, sql: [
    `ALTER TABLE campuses ADD COLUMN number INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE campuses ADD COLUMN id_next INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE roles ADD COLUMN notes TEXT NOT NULL DEFAULT ''`,
    `CREATE TABLE rosters (id INTEGER PRIMARY KEY, campus TEXT NOT NULL COLLATE NOCASE, program TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, UNIQUE (campus, program))`,
    `CREATE TABLE students (id INTEGER PRIMARY KEY, student_no TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, program TEXT NOT NULL DEFAULT 'Jamia',
       grade TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'enrolled', starts INTEGER NOT NULL DEFAULT 0, id_year INTEGER NOT NULL DEFAULT 0,
       user_id INTEGER, batch_id INTEGER, graduated TEXT NOT NULL DEFAULT '', moved_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '')`,
    `CREATE UNIQUE INDEX students_name ON students(campus, program, name COLLATE NOCASE) WHERE status = 'enrolled'`,
    `CREATE UNIQUE INDEX students_no ON students(student_no) WHERE student_no <> ''`,
    `CREATE INDEX students_user ON students(user_id)`,
    `CREATE INDEX students_where ON students(campus, program, status)`,
    `CREATE TABLE student_ids (student_no TEXT PRIMARY KEY, campus_no INTEGER NOT NULL, n INTEGER NOT NULL, student_id INTEGER, issued_to TEXT NOT NULL, issued_on TEXT NOT NULL,
       year INTEGER NOT NULL DEFAULT 0, grade_at_issue TEXT NOT NULL DEFAULT '', cards_made INTEGER NOT NULL DEFAULT 0, last_card_on TEXT NOT NULL DEFAULT '', last_card TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE batches (id INTEGER PRIMARY KEY, added_at TEXT NOT NULL, campus TEXT NOT NULL, program TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '', starts TEXT NOT NULL DEFAULT '',
       added_by TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE classes (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, campus TEXT NOT NULL COLLATE NOCASE, year TEXT NOT NULL, period TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '',
       name TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, UNIQUE (campus, year, period))`,
    `CREATE TABLE class_teachers (class_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (class_id, user_id))`,
    `CREATE INDEX class_teachers_user ON class_teachers(user_id)`,
    `CREATE TABLE days_off (id INTEGER PRIMARY KEY, day TEXT NOT NULL, last_day TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'holiday',
       campuses TEXT NOT NULL DEFAULT '', programs TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX days_off_day ON days_off(day)`,
    `CREATE TABLE user_settings (user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, key))`
  ] },
  /* v3: Islamic Studies. Subjects and books, assignments, class attendance, and the gradebook. */
  { v: 3, sql: [
    `CREATE TABLE subjects (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE curriculum (id INTEGER PRIMARY KEY, campus TEXT NOT NULL COLLATE NOCASE, grade TEXT NOT NULL, subject TEXT NOT NULL, book TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX curriculum_where ON curriculum(campus, grade)`,
    `CREATE TABLE assignments (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', deadline TEXT NOT NULL, campus TEXT NOT NULL DEFAULT '', grade TEXT NOT NULL DEFAULT '',
       subject TEXT NOT NULL DEFAULT '', posted TEXT NOT NULL, updated TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', points REAL NOT NULL DEFAULT 0, periods TEXT NOT NULL DEFAULT '',
       by_email TEXT NOT NULL DEFAULT '', year TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX assignments_year ON assignments(year)`,
    `CREATE TABLE att_days (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL, day TEXT NOT NULL, taken_by TEXT NOT NULL DEFAULT '', taken_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '',
       updated_at TEXT NOT NULL DEFAULT '', present INTEGER NOT NULL DEFAULT 0, tardy INTEGER NOT NULL DEFAULT 0, absent INTEGER NOT NULL DEFAULT 0, excused INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
       UNIQUE (class_id, day))`,
    `CREATE INDEX att_days_day ON att_days(day)`,
    `CREATE TABLE att_marks (class_id INTEGER NOT NULL, day TEXT NOT NULL, student_id INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (class_id, day, student_id))`,
    `CREATE INDEX att_marks_student ON att_marks(student_id, day)`,
    `CREATE TABLE att_changes (id INTEGER PRIMARY KEY, at TEXT NOT NULL, class_id INTEGER NOT NULL, day TEXT NOT NULL, student_id INTEGER NOT NULL, was TEXT NOT NULL, now TEXT NOT NULL, by_name TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX att_changes_class ON att_changes(class_id, day)`,
    `CREATE TABLE gb_terms (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, start TEXT NOT NULL DEFAULT '', end TEXT NOT NULL DEFAULT '', current INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE gb_types (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, weight REAL NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, points REAL NOT NULL DEFAULT 10)`,
    `CREATE TABLE gb_weights (subject TEXT NOT NULL, type TEXT NOT NULL, weight REAL NOT NULL DEFAULT 0, PRIMARY KEY (subject, type))`,
    `CREATE TABLE gb_classes (id TEXT PRIMARY KEY, class_key TEXT NOT NULL, term TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created TEXT NOT NULL DEFAULT '', closed TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX gb_classes_key ON gb_classes(class_key, term)`,
    `CREATE TABLE gb_items (id TEXT PRIMARY KEY, cls TEXT NOT NULL, year TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, type TEXT NOT NULL, max REAL NOT NULL, day TEXT NOT NULL DEFAULT '', assignment TEXT NOT NULL DEFAULT '',
       published INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX gb_items_cls ON gb_items(cls, year)`,
    `CREATE INDEX gb_items_asg ON gb_items(assignment)`,
    `CREATE TABLE gb_marks (item_id TEXT NOT NULL, student_id INTEGER NOT NULL, v TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', PRIMARY KEY (item_id, student_id))`,
    `CREATE INDEX gb_marks_student ON gb_marks(student_id)`,
    `CREATE TABLE gb_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, by_name TEXT NOT NULL DEFAULT '', cls TEXT NOT NULL, item TEXT NOT NULL DEFAULT '', item_title TEXT NOT NULL DEFAULT '', student TEXT NOT NULL DEFAULT '',
       old TEXT NOT NULL DEFAULT '', now TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX gb_log_cls ON gb_log(cls)`,
    `CREATE TABLE gb_history (student_id INTEGER NOT NULL, week TEXT NOT NULL, pct REAL NOT NULL, PRIMARY KEY (student_id, week))`,
    `ALTER TABLE classes ADD COLUMN alert_email TEXT NOT NULL DEFAULT ''`
  ] },
  { v: 4, sql: [
    // Academic Coursework and Personal Development attendance: one line per sitting (pg_days), one per student in it (pg_marks)
    `CREATE TABLE pg_days (id INTEGER PRIMARY KEY, prog TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, kind TEXT NOT NULL DEFAULT '', session TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
       taken_by TEXT NOT NULL DEFAULT '', taken_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', present INTEGER NOT NULL DEFAULT 0, tardy INTEGER NOT NULL DEFAULT 0,
       absent INTEGER NOT NULL DEFAULT 0, excused INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, UNIQUE (prog, campus, kind, session, day))`,
    `CREATE INDEX pg_days_day ON pg_days(prog, day)`,
    `CREATE TABLE pg_marks (day_id INTEGER NOT NULL, student_id INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (day_id, student_id))`,
    `CREATE INDEX pg_marks_student ON pg_marks(student_id)`,
    `CREATE TABLE pg_changes (id INTEGER PRIMARY KEY, at TEXT NOT NULL, day_id INTEGER NOT NULL, student_id INTEGER NOT NULL, was TEXT NOT NULL, now TEXT NOT NULL, by_name TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX pg_changes_day ON pg_changes(day_id)`,
    // Behavior & Conduct: one line per student per half of a month, six scores out of 10
    `CREATE TABLE conduct (id INTEGER PRIMARY KEY, campus TEXT NOT NULL COLLATE NOCASE, period TEXT NOT NULL, day TEXT NOT NULL, student_id INTEGER NOT NULL, s1 INTEGER NOT NULL, s2 INTEGER NOT NULL,
       s3 INTEGER NOT NULL, s4 INTEGER NOT NULL, s5 INTEGER NOT NULL, s6 INTEGER NOT NULL, total INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL,
       updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', UNIQUE (student_id, period))`,
    `CREATE INDEX conduct_where ON conduct(campus, period)`,
    `CREATE TABLE conduct_changes (id INTEGER PRIMARY KEY, at TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, period TEXT NOT NULL, student_id INTEGER NOT NULL, category TEXT NOT NULL, was TEXT NOT NULL, now TEXT NOT NULL,
       by_name TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX conduct_changes_where ON conduct_changes(campus, period)`,
    // Academic Coursework: a tutor's monthly evaluation of each student
    `CREATE TABLE evaluations (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, month TEXT NOT NULL, form TEXT NOT NULL DEFAULT 'standard', ratings TEXT NOT NULL DEFAULT '[]',
       checkpoints INTEGER NOT NULL DEFAULT 0, overall REAL NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT '', school TEXT NOT NULL DEFAULT '', level TEXT NOT NULL DEFAULT '', comments TEXT NOT NULL DEFAULT '',
       goals TEXT NOT NULL DEFAULT '', tutor TEXT NOT NULL DEFAULT '', signed TEXT NOT NULL DEFAULT '', by_email TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '',
       expected INTEGER NOT NULL DEFAULT 0, UNIQUE (student_id, month))`,
    `CREATE INDEX evaluations_where ON evaluations(campus, month)`
  ] },
  { v: 5, sql: [
    // the Planner: everyone's own entries and to-dos, shared entries (owner_id 0) with who they are for, and the announcements that make some of them
    `CREATE TABLE categories (name TEXT PRIMARY KEY COLLATE NOCASE, color TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0)`,
    `INSERT INTO categories (name, color, sort) VALUES ('Urgent', '#dc3545', 1), ('Meeting', '#0d6efd', 2), ('Deadline', '#fd7e14', 3), ('Personal Development', '#198754', 4), ('Academic', '#6f42c1', 5), ('Admin', '#6c757d', 6)`,
    `CREATE TABLE events (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', start TEXT NOT NULL DEFAULT '', end TEXT NOT NULL DEFAULT '', all_day INTEGER NOT NULL DEFAULT 1,
       rrule TEXT NOT NULL DEFAULT '', exceptions TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', owner_id INTEGER NOT NULL DEFAULT 0, audience TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL DEFAULT 0,
       created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX events_owner ON events(owner_id)`,
    `CREATE TABLE todos (user_id INTEGER NOT NULL, id TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '',
       PRIMARY KEY (user_id, id))`,
    `CREATE TABLE todo_archive (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, text TEXT NOT NULL, date TEXT NOT NULL DEFAULT '', archived_at TEXT NOT NULL)`,
    `CREATE INDEX todo_archive_user ON todo_archive(user_id)`,
    `CREATE TABLE announcements (id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL DEFAULT '', campuses TEXT NOT NULL DEFAULT 'ALL', grades TEXT NOT NULL DEFAULT 'ALL', deadline TEXT NOT NULL DEFAULT '',
       dates TEXT NOT NULL DEFAULT '', posted TEXT NOT NULL, updated TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL DEFAULT 0, also TEXT NOT NULL DEFAULT '', audience TEXT NOT NULL DEFAULT '')`
  ] },
  { v: 6, sql: [
    // the Action Center: requests between people, what each person dismissed, and attendance that was never entered
    `CREATE TABLE requests (id TEXT PRIMARY KEY, created TEXT NOT NULL, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL DEFAULT 0, to_role TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
       due TEXT NOT NULL DEFAULT '', priority TEXT NOT NULL DEFAULT 'Normal', status TEXT NOT NULL DEFAULT 'Open', updated TEXT NOT NULL DEFAULT '', closed_by INTEGER NOT NULL DEFAULT 0, response TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX requests_to ON requests(to_id)`,
    `CREATE INDEX requests_from ON requests(from_id)`,
    `CREATE TABLE notice_read (user_id INTEGER NOT NULL, key TEXT NOT NULL, read_at TEXT NOT NULL, PRIMARY KEY (user_id, key))`,
    `CREATE TABLE missed_log (id INTEGER PRIMARY KEY, logged_at TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, monitor TEXT NOT NULL, day TEXT NOT NULL, UNIQUE (campus, monitor, day))`
  ] },
  { v: 7, sql: [
    // reports and tiers: attendance counted per student per month (kept in step as attendance is saved), exam scores, and adjustments
    `CREATE TABLE att_roll (kind TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, ref TEXT NOT NULL DEFAULT '', student_id INTEGER NOT NULL, month TEXT NOT NULL, p INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0,
       a INTEGER NOT NULL DEFAULT 0, e INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, ref, student_id, month))`,
    `CREATE INDEX att_roll_campus ON att_roll(campus, month)`,
    `CREATE INDEX att_roll_student ON att_roll(student_id)`,
    `CREATE TABLE exam_scores (year TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, student_id INTEGER NOT NULL, sem TEXT NOT NULL, cls TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', score REAL NOT NULL, out_of REAL NOT NULL DEFAULT 100,
       by_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '', PRIMARY KEY (year, student_id, sem, cls))`,
    `CREATE INDEX exam_scores_campus ON exam_scores(campus, year)`,
    `CREATE TABLE tier_adjust (year TEXT NOT NULL, student_id INTEGER NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, tier INTEGER, ic REAL, ac REAL, pd REAL, bc REAL, note TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '',
       at TEXT NOT NULL DEFAULT '', PRIMARY KEY (year, student_id))`,
    `CREATE INDEX tier_adjust_campus ON tier_adjust(campus, year)`
  ] },
  { v: 8, sql: [
    // the report archive: a report kept exactly as it stood on the day it was saved
    `CREATE TABLE report_archive (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, ref TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, range_label TEXT NOT NULL DEFAULT '',
       d_from TEXT NOT NULL DEFAULT '', d_to TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'full', year TEXT NOT NULL DEFAULT '', doc TEXT NOT NULL, saved_by TEXT NOT NULL DEFAULT '' COLLATE NOCASE, saved_name TEXT NOT NULL DEFAULT '', saved_at TEXT NOT NULL)`,
    `CREATE INDEX report_archive_campus ON report_archive(campus, saved_at)`
  ] },
  { v: 9, sql: [
    // alumni: what a graduate keeps up to date about himself, kept with his line on the students table
    `CREATE TABLE alumni_details (student_id INTEGER PRIMARY KEY, phone TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', doing TEXT NOT NULL DEFAULT '[]',
       place TEXT NOT NULL DEFAULT '', quals TEXT NOT NULL DEFAULT '[]', confirmed TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX students_alumni ON students(status, campus)`,
    // the close of the year: where each close has got to, each student's final figures for the year, and the roster as it stood before it moved
    `CREATE TABLE year_close (into_year INTEGER PRIMARY KEY, year TEXT NOT NULL, next TEXT NOT NULL, by_name TEXT NOT NULL DEFAULT '', started TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}', finished TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE year_records (year TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, student_id INTEGER NOT NULL, student_no TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '', ic REAL, ac REAL, pd REAL, bc REAL,
       tcs REAL, tier INTEGER, tier_name TEXT NOT NULL DEFAULT '', adjusted INTEGER NOT NULL DEFAULT 0, outcome TEXT NOT NULL DEFAULT '', saved_at TEXT NOT NULL, PRIMARY KEY (year, student_id))`,
    `CREATE INDEX year_records_campus ON year_records(campus, year)`,
    `CREATE TABLE year_roster_before (into_year INTEGER NOT NULL, student_id INTEGER NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, active INTEGER NOT NULL,
       act TEXT NOT NULL DEFAULT '', to_grade TEXT NOT NULL DEFAULT '', PRIMARY KEY (into_year, student_id))`
  ] },
  { v: 10, sql: [
    // the Resource Center: folders, the files and links in them, and each file's bytes in parts, kept as base64 text
    `CREATE TABLE res_folders (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
    `CREATE INDEX res_folders_parent ON res_folders(parent_id)`,
    `CREATE TABLE res_items (id INTEGER PRIMARY KEY, folder_id INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'file', name TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, parts INTEGER NOT NULL DEFAULT 0,
       link TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', ready INTEGER NOT NULL DEFAULT 0, added_by TEXT NOT NULL DEFAULT '' COLLATE NOCASE, added_name TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX res_items_folder ON res_items(folder_id)`,
    `CREATE TABLE res_parts (item_id INTEGER NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (item_id, n))`
  ] },
  { v: 11, sql: [
    // the Help Center: the guide, one line per entry, and the reports people send
    `CREATE TABLE help_entries (id INTEGER PRIMARY KEY, grp TEXT NOT NULL DEFAULT 'More', question TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', tab TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '', keys TEXT NOT NULL DEFAULT '',
       edit_only INTEGER NOT NULL DEFAULT 0, hide INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE help_reports (id TEXT PRIMARY KEY, at TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE, name TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', campus TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'Other', tab TEXT NOT NULL DEFAULT '',
       what TEXT NOT NULL, expected TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT '', last_error TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'New', reply TEXT NOT NULL DEFAULT '', replied_by TEXT NOT NULL DEFAULT '', replied_at TEXT NOT NULL DEFAULT '',
       seen INTEGER NOT NULL DEFAULT 1)`,
    `CREATE INDEX help_reports_email ON help_reports(email)`,
    `CREATE INDEX help_reports_status ON help_reports(status)`
  ] },
  { v: 12, name: 'imports that wait their turn', sql: [
    // Rows from the old portal put here are brought in by the portal itself, a few at a time, with nobody signed in
    // (importer.mjs). rows: the lines as a JSON list of lists, headings first, exactly as the old sheet has them.
    `CREATE TABLE import_queue (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, opt TEXT NOT NULL DEFAULT '{}', rows TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', result TEXT NOT NULL DEFAULT '',
       queued_at TEXT NOT NULL DEFAULT '', done_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX import_queue_status ON import_queue(status, id)`
  ] },
  /* A student who moves campus keeps the marks taken at the old one. The month-by-month count is kept per campus of the
     sitting, so one student can now have a line at each campus for the same kind and month. */
  { v: 13, name: 'monthly counts for a student at more than one campus', sql: [
    `CREATE TABLE att_roll_new (kind TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, ref TEXT NOT NULL DEFAULT '', student_id INTEGER NOT NULL, month TEXT NOT NULL, p INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL DEFAULT 0,
       a INTEGER NOT NULL DEFAULT 0, e INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, campus, ref, student_id, month))`,
    `INSERT INTO att_roll_new (kind, campus, ref, student_id, month, p, t, a, e) SELECT kind, campus, ref, student_id, month, p, t, a, e FROM att_roll`,
    `DROP TABLE att_roll`,
    `ALTER TABLE att_roll_new RENAME TO att_roll`,
    `CREATE INDEX att_roll_campus ON att_roll(campus, month)`,
    `CREATE INDEX att_roll_student ON att_roll(student_id, month)`
  ] },
  { v: 14, name: 'comments on a report card', sql: [
    `CREATE TABLE report_comments (year TEXT NOT NULL, student_id INTEGER NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, text TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '', PRIMARY KEY (year, student_id))`
  ] },
  { v: 15, name: 'parent accounts and released report cards', sql: [
    `CREATE TABLE guardians (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, student_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', UNIQUE (user_id, student_id))`,
    `CREATE INDEX guardians_student ON guardians(student_id)`,
    `CREATE TABLE report_releases (id INTEGER PRIMARY KEY, year TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, student_id INTEGER NOT NULL, label TEXT NOT NULL, card TEXT NOT NULL,
       released_by TEXT NOT NULL DEFAULT '', released_at TEXT NOT NULL DEFAULT '', UNIQUE (year, student_id, label))`,
    `CREATE INDEX report_releases_student ON report_releases(student_id)`,
    `INSERT INTO roles (name, level, campus, scope, programs, read_only, active, sort) SELECT 'Parent', 10, '', 'own', '', 1, 1, 9000 WHERE NOT EXISTS (SELECT 1 FROM roles WHERE name = 'Parent') AND EXISTS (SELECT 1 FROM roles)`,   // a site already in use; a new site gets it with the standard roles
    `INSERT INTO meta (k, v) VALUES ('role_ver', 'v15') ON CONFLICT(k) DO UPDATE SET v = 'v15'`
  ] },
  { v: 16, name: 'announcements for parents', sql: [
    `CREATE TABLE parent_news (id INTEGER PRIMARY KEY, campus TEXT NOT NULL DEFAULT 'ALL', grades TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', until TEXT NOT NULL DEFAULT '',
       posted TEXT NOT NULL, updated TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL DEFAULT 0, by_name TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX parent_news_campus ON parent_news(campus)`
  ] },
  { v: 17, name: 'students who take attendance', sql: [
    `CREATE TABLE att_helpers (student_id INTEGER NOT NULL, prog TEXT NOT NULL, campus TEXT NOT NULL COLLATE NOCASE, kinds TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '', PRIMARY KEY (student_id, prog))`,
    `ALTER TABLE pg_days ADD COLUMN by_helper INTEGER NOT NULL DEFAULT 0`
  ] },
  { v: 18, name: 'sign-up codes', sql: [
    /* one code at a time per person. lookup: the code sealed one way (to find it); sealed: the code locked with the portal's
       secret (so an unused code can be printed again). Neither can be read back without the secret kept in Cloudflare. */
    `CREATE TABLE signup_codes (user_id INTEGER PRIMARY KEY, lookup TEXT NOT NULL UNIQUE, sealed TEXT NOT NULL, made_at TEXT NOT NULL, made_by TEXT NOT NULL DEFAULT '', expires INTEGER NOT NULL)`,
    /* the Help Center guide: signing up with a code. An entry is changed only if it still says what the portal first wrote. */
    "UPDATE help_entries SET answer = '* On the sign-in card, click **New User? Use Your Code**, type the sign-up code you were given, and choose your own username and password.\n* Open **Islamic Studies**, then **Attendance**, and check that your periods are listed under **Today**.\n* Open **Gradebook**, then **My Classes**, and check that your subjects are there.\n* Post your first assignment under **Assignments**.\n* Enter its marks under **Gradebook**, **Marks to Enter**.\nIf a period or a subject is missing, tell your Principal. They will escalate it and get you placed on the right period.' WHERE question = 'First day as a teacher: what should I do?' AND answer = '* Sign in and change your password when the portal asks.\n* Open **Islamic Studies**, then **Attendance**, and check that your periods are listed under **Today**.\n* Open **Gradebook**, then **My Classes**, and check that your subjects are there.\n* Post your first assignment under **Assignments**.\n* Enter its marks under **Gradebook**, **Marks to Enter**.\nIf a period or a subject is missing, tell your Principal. They will escalate it and get you placed on the right period.'",
    "UPDATE help_entries SET answer = '* On the sign-in card, click **New User? Use Your Code**, type the code your campus gave you, and choose your own username and password.\n* Open **Islamic Studies**, then **Assignments**, to see what is due.\n* Open **Gradebook** to see your marks.\n* Open **Attendance** to see your own record.\n* Read **Announcements** for news from your campus.' WHERE question = 'First day as a student: what should I do?' AND answer = '* Sign in with the username and password your campus gave you.\n* Open **Islamic Studies**, then **Assignments**, to see what is due.\n* Open **Gradebook** to see your marks.\n* Open **Attendance** to see your own record.\n* Read **Announcements** for news from your campus.'",
    "UPDATE help_entries SET answer = '* Open the portal link.\n* Type your **Username** and **Password**.\n* Click **Sign in**.\nClick **SHOW** beside the password to check what you typed. The first time, use your sign-up code instead: click **New User? Use Your Code**.' WHERE question = 'How do I sign in?' AND answer = '* Open the portal link.\n* Type your **Username** and **Password**.\n* Click **Sign in**.\nClick **SHOW** beside the password to check what you typed.'",
    "UPDATE help_entries SET answer = 'The portal cannot email you a password. Ask your campus office or your Principal for a new **sign-up code**.\n* On the sign-in card, click **New User? Use Your Code**.\n* Type the code, then choose a username and a new password.\nThe code replaces your old password. It works once.' WHERE question = 'I forgot my password. What do I do?' AND answer = 'The portal cannot email you a password. Ask your campus office or your Principal. They will escalate it, and a new password will be set for you.\nChange it to one only you know the next time you sign in.'",
    "UPDATE help_entries SET answer = '* Open **Roles & Users** and click **+ New person**.\n* Type their email and name, tick their role, and click **Save user**.\n* Click **Password** beside them, then **Make A Sign-Up Code**, and download the slip. Give it to them: they choose their own username and password with it.\nThen place a teacher on their periods under **Teaching Grid**.' WHERE question = 'How do I add a new teacher or staff member?' AND answer = '* Open **Roles & Users** and click **+ New person**.\n* Type their email and name, tick their role, and click **Save user**.\n* Click **Password** beside them, set a **Username** and a **New password**, and click **Save**.\nThen place a teacher on their periods under **Teaching Grid**.'",
    "UPDATE help_entries SET answer = '* Open **Roles & Users** and click **Sign-Up Codes**.\n* Choose the campus and **Students**. Everyone who has not signed in yet is ticked.\n* Click **Make Codes**, then **Download Slips (PDF)**. Print, cut along the dashed lines and hand each student his slip.\n* **Download List (PDF)** gives one page per year with every code, for your records.\nA student who is not on a roster yet: click **+ New person**, tick their campus''s Student role, choose the programme and the year, leave **Add them to the roster** ticked, and click **Save user**. Then make his code.' WHERE question = 'How do I give a student a sign-in?' AND answer = '* Open **Roles & Users** and choose **Students**.\n* Click **Password** beside the student, set a **Username** and a **New password**, and click **Save**.\n* To check their year, click **Edit**: it is under **Student Details**.\nA student who is not on a roster yet: click **+ New person**, tick their campus''s Student role, choose the programme and the year, leave **Add them to the roster** ticked, and click **Save user**. Leave the username blank to make one from the name.'",
    "UPDATE help_entries SET answer = 'The simplest way: give them a new sign-up code.\n* Open **Roles & Users** and click **Password** beside the person.\n* Click **Make A Sign-Up Code** and download the slip. With it they choose a new password (and may keep their username).\nOr type a **New password** in the same window and click **Save**, and tell them in person.' WHERE question = 'How do I reset someone''s password?' AND answer = '* Open **Roles & Users** and click **Password** beside the person.\n* Type a **New password** and click **Save**.\nTell them in person, and ask them to change it when they sign in.'",
    "INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT 'Signing In', 'How do I sign up with my code?', '* Open the portal link and click **New User? Use Your Code**.\n* Type the code from your paper (capital or small letters, with or without the dashes) and click **Continue**.\n* Choose your **username** and your **password**, and click **Create My Sign-In**.\nYou are signed in. From now on, sign in with the username and password you chose. A code works once, and runs out after 60 days: if yours has, ask your Principal for a new one.', '', 'Everyone', 'sign up code new user first time register account', 0, 135 WHERE EXISTS (SELECT 1 FROM help_entries) AND NOT EXISTS (SELECT 1 FROM help_entries WHERE question = 'How do I sign up with my code?')",
    "INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT 'Signing In', 'How do I change my username?', '* Open the account menu (the gear button beside your name, top left) and choose **Change my username**.\n* Type the new username and your password, and click **Change My Username**.\nYour password stays the same. Sign in with the new username from now on.', '', 'Everyone', 'change username rename sign in name', 0, 155 WHERE EXISTS (SELECT 1 FROM help_entries) AND NOT EXISTS (SELECT 1 FROM help_entries WHERE question = 'How do I change my username?')",
    "INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT 'Roles & Users', 'How do I print sign-up codes again?', '* Open **Roles & Users** and click **Sign-Up Codes**.\n* Choose the campus and the group. Untick **Only people who have not signed in yet** if needed.\n* Click **Print Codes Not Used Yet**, then download the list or the slips.\nOnly codes not used yet and not run out can be printed again. For anyone else, make a new code: the old one stops working.', 'Roles & Users', 'The owner and those given this', 'print codes again lost page reprint sign-up', 1, 925 WHERE EXISTS (SELECT 1 FROM help_entries) AND NOT EXISTS (SELECT 1 FROM help_entries WHERE question = 'How do I print sign-up codes again?')"
  ] },
  { v: 19, name: 'admissions', sql: [
    /* the public admission form. status: upload (documents still coming, not shown), new, review, approved, rejected.
       data holds every answer as JSON; the columns beside it are copies for the cards. token_hash: the one-time upload key, until the documents are in. */
    `CREATE TABLE adm_apps (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, status TEXT NOT NULL, campus TEXT NOT NULL DEFAULT '' COLLATE NOCASE, first TEXT NOT NULL DEFAULT '', last TEXT NOT NULL DEFAULT '',
      dob TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', guardian TEXT NOT NULL DEFAULT '', flags TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
      at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '', decided_at TEXT NOT NULL DEFAULT '', decided_by TEXT NOT NULL DEFAULT '', token_hash TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX adm_apps_status ON adm_apps (status, at)`,
    `CREATE INDEX adm_apps_token ON adm_apps (token_hash)`,
    `CREATE TABLE adm_files (id INTEGER PRIMARY KEY AUTOINCREMENT, app_id INTEGER NOT NULL, slot TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, parts INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL)`,
    `CREATE INDEX adm_files_app ON adm_files (app_id)`,
    `CREATE TABLE adm_parts (file_id INTEGER NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (file_id, n))`,
    `CREATE TABLE adm_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, app_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'note', text TEXT NOT NULL, at TEXT NOT NULL, by_email TEXT NOT NULL DEFAULT '', by_name TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX adm_notes_app ON adm_notes (app_id)`,
    "INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT 'Admissions', 'How do I review applications?', '* Open **Admissions**. New applications are under **New**.\n* Click a card to open the application, its documents and its notes.\n* Click **Move To Under Review** while you check it, then **Approve** or **Reject**. You can write why; it is kept on the application.\nA decision can be changed later. Every change is kept, newest first, under **History And Notes**.', 'Admissions', 'Those who can open Admissions', 'admission application applicant approve reject review new student', 0, 940 WHERE EXISTS (SELECT 1 FROM help_entries) AND NOT EXISTS (SELECT 1 FROM help_entries WHERE question = 'How do I review applications?')",
    "INSERT INTO help_entries (grp, question, answer, tab, who, keys, edit_only, sort) SELECT 'Admissions', 'Where is the admission form, and how do families get it?', '* Open **Admissions** and click **Copy Form Link**, or **Open The Form** to see it.\n* Send that link to families, or put it on the website. Nobody needs to sign in to fill it in.\n* The first page shows the admission requirements and guidelines. The applicant must accept them before the form opens.\nThe Developer and the USA Supervisor can close the form with **Close The Form**, and write what applicants see while it is closed.', 'Admissions', 'Those who can open Admissions', 'admission form link share website families apply closed open', 0, 941 WHERE EXISTS (SELECT 1 FROM help_entries) AND NOT EXISTS (SELECT 1 FROM help_entries WHERE question = 'Where is the admission form, and how do families get it?')"
  ] }
];

/** What each table holds, in plain words, and how the Database page must treat it.
 *  guard: 'secret'  rows may be removed but never read in full or changed (password hashes, session ids)
 *         'log'     may only be read
 *         'system'  may only be read: the server keeps it */
export const TABLE_NOTES = {
  meta: { about: 'The database\'s own bookkeeping: which version of the tables it has reached.', guard: 'system' },
  settings: { about: 'One line per setting of the portal.' },
  campuses: { about: 'The campuses, each with its time zone, in the order they are shown.' },
  roles: { about: 'One line per role, in rank order. Level 1 outranks level 2.' },
  role_access: { about: 'For each role and each page: none, view or edit.' },
  role_features: { about: 'For each role: what it may do inside the pages it can open.' },
  users: { about: 'One line per person who can sign in.' },
  user_roles: { about: 'Which roles each person holds.' },
  creds: { about: 'Sign-in secrets. Sealed: a line can be removed (that person then has no password) but not read or edited.', guard: 'secret' },
  sessions: { about: 'Who is signed in right now. Removing a line signs that browser out.', guard: 'secret' },
  signup_codes: { about: 'Sign-up codes not used yet, one per person. Sealed: a line can be removed (that code then stops working) but not read.', guard: 'secret' },
  throttle: { about: 'Short-lived counters that slow down repeated wrong sign-ins.', guard: 'system' },
  auth_log: { about: 'Every sign-in, sign-out and password change.', guard: 'log' },
  audit: { about: 'Every change made by an administrator, with what the line was before and after.', guard: 'log' },
  rosters: { about: 'Which rosters exist: one line per campus and programme (Jamia, Hifz).' },
  students: { about: 'Every student, past and present. status is enrolled, alumni or left. A line is never deleted, so a Student ID is never used twice.' },
  student_ids: { about: 'Every Student ID ever issued, and the cards made for it. Kept even if a student line is removed.', guard: 'log' },
  batches: { about: 'Each group of students added at once with Add A Batch, and the academic year they start in.' },
  classes: { about: 'One line per campus, year and class period. A period that is switched on has its attendance taken.' },
  class_teachers: { about: 'Who teaches which class period (the teaching grid).' },
  days_off: { about: 'Holidays and excused days. An empty campuses or programs cell means all of them.' },
  user_settings: { about: 'Each person\'s own settings: what they have chosen to hide, their planner categories and so on.' },
  subjects: { about: 'The master list of Islamic Studies subjects.' },
  curriculum: { about: 'Subjects and books: for each campus and year, the subjects studied and their books.' },
  assignments: { about: 'Every assignment posted under Islamic Studies. year is the academic year it was posted in.' },
  att_days: { about: 'Class attendance: one line each time a class period\'s attendance is taken for a day, with the counts.' },
  att_marks: { about: 'Class attendance: each student\'s mark for a class period and day. P present, T tardy, A absent, E excused.' },
  att_changes: { about: 'Class attendance: every mark that was changed after it was first saved.', guard: 'log' },
  gb_terms: { about: 'Gradebook: the semesters, with their dates.' },
  gb_types: { about: 'Gradebook: the grade types (Homework, Quizzes ...) and what percentage each is worth.' },
  gb_weights: { about: 'Gradebook: a subject\'s own percentages, where they differ from the standard ones.' },
  gb_classes: { about: 'Gradebook: one line per subject taught in a class period in a semester.' },
  gb_items: { about: 'Gradebook: every graded column of every class. year is the academic year it belongs to.' },
  gb_marks: { about: 'Gradebook: each student\'s mark in a column. A number, or E excused, A absent, M missing.' },
  pg_days: { about: 'Academic Coursework (ac) and Personal Development (pd) attendance: one line each time attendance is taken, with the counts.' },
  pg_marks: { about: 'Academic Coursework and Personal Development attendance: each student\'s mark in one sitting. P present, T tardy, A absent, E excused.' },
  pg_changes: { about: 'Academic Coursework and Personal Development attendance: every mark that was changed after it was first saved.', guard: 'log' },
  conduct: { about: 'Behavior & Conduct: each student\'s six scores out of 10 for one half of a month (period 2026-12a is the 1st to the 14th, 2026-12b the 15th on).' },
  conduct_changes: { about: 'Behavior & Conduct: every score that was changed after it was first saved.', guard: 'log' },
  evaluations: { about: 'Academic Coursework: a tutor\'s monthly evaluation of a student, with the overall score out of 36.' },
  categories: { about: 'Planner: the shared list of categories and their colours. A person\'s own colours and extra categories are in user_settings.' },
  events: { about: 'Planner: every entry. owner_id is whose planner it is on; 0 means shared, and audience says who sees it. An id starting an_ belongs to an announcement.' },
  todos: { about: 'Planner: each person\'s to-do list.' },
  todo_archive: { about: 'Planner: to-dos a person cleared away after finishing them.', guard: 'log' },
  announcements: { about: 'Announcements. Each one also has its own Planner entries (events whose id starts an_ and then its id).' },
  requests: { about: 'Action Center: requests sent from one person to another, or to everyone holding a role. to_id 0 means it went to a role.' },
  notice_read: { about: 'Action Center: the reminders and closed requests each person dismissed.', guard: 'system' },
  missed_log: { about: 'Campus Status: attendance that was due, was never entered, and is now more than a month old.', guard: 'log' },
  att_roll: { about: 'Reports: each student\'s attendance counted month by month (kind isl a class period, ac Academic Coursework, pd a Personal Development kind). Worked out again by the portal whenever attendance is saved, so changing it by hand does not last.', guard: 'system', guard: 'system' },
  exam_scores: { about: 'Reports: final examination scores, one line per student, semester and class.' },
  alumni_details: { about: 'Alumni: how to reach a graduate, what he is doing now and what he has completed since, as he last confirmed it. One line per graduate.' },
  year_close: { about: 'The close of each academic year: who started it, which steps are finished, when it ended.', guard: 'system' },
  year_records: { about: 'Each Jamia student\'s final points and tier for a closed academic year, kept for good.' },
  year_roster_before: { about: 'The roster as it stood just before a close moved it: each student\'s year and what the close did with him.' },
  help_entries: { about: 'Help Center: the guide. One line per entry. answer: a line starting with * is a step, **words** are bold. tab: the page it is about. edit_only 1: only those who may change that page. hide 1: not shown. Groups "What\'s New" (question = date) and "Who to Ask" (question = campus) are special.' },
  help_reports: { about: 'Help Center: the problems and requests people send, with the status and reply the Developer gives.' },
  res_folders: { about: 'Resource Center: the folders. parent_id 0 is the top.' },
  res_items: { about: 'Resource Center: each file or link, and who added it. The bytes of a file are in res_parts.' },
  res_parts: { about: 'Resource Center: the bytes of each file, in parts. Sealed: it is read only through the Resource Center.', guard: 'secret' },
  att_helpers: { about: 'Programs: students a Principal has allowed to take attendance for a program at their own campus (kinds: the kinds allowed, empty for all).' },
  parent_news: { about: 'Parent Portal: announcements the Principal and above post for parents, for a campus (or all) and, if chosen, some years only.' },
  guardians: { about: 'Parent Portal: which parent account is linked to which student. A student has one, or two when the family needs it.' },
  report_releases: { about: 'Reports: report cards released to students and parents, kept as they stood on the day of release.' },
  report_comments: { about: 'Reports: the comments a Principal wrote on a student\'s report card, one for each academic year.' },
  adm_apps: { about: 'Admissions: each application sent through the admission form. data holds every answer; status is new, review (Under Review), approved or rejected (upload while its documents are still arriving).' },
  adm_files: { about: 'Admissions: the documents an applicant sent with an application. The bytes are in adm_parts.' },
  adm_parts: { about: 'Admissions: the bytes of each document, in parts. Sealed: it is read only through the Admissions tab.', guard: 'secret' },
  adm_notes: { about: 'Admissions: the notes written on each application and every change of its status.' },
  report_archive: { about: 'Reports: a report saved to the archive, kept exactly as it stood on the day it was saved. doc holds the whole report.' },
  tier_adjust: { about: 'Reports: a tier or a score set by the administration for one student for one academic year, with the note saying why.' },
  gb_log: { about: 'Gradebook: every mark that was changed after it was first entered, and every column removed.', guard: 'log' },
  gb_history: { about: 'Gradebook: each student\'s overall result week by week, for the trend line.', guard: 'system' },
  import_queue: { about: 'Rows from the old portal waiting to be brought in, and what happened to each lot. The portal works through them itself, every five minutes. status: waiting, done or failed.' }
};

/** WHERE EACH TABLE SITS ON THE DATABASE PAGE: its area, and the plain name it is listed under. The areas are shown in this
 *  order, and a table in its own area in the order written here, the ones people change most first. */
export const AREAS = ['People', 'Students', 'Campuses And Classes', 'Class Attendance', 'Gradebook', 'Programs', 'Reports And Year End', 'Planner And Notices', 'Help And Resources', 'Settings And Sign-In'];
export const TABLE_PLACE = {
  users: ['People', 'People'], user_roles: ['People', 'Roles Each Person Holds'], roles: ['People', 'Roles'], role_access: ['People', 'Pages Each Role Can Open'],
  role_features: ['People', 'What Each Role May Do'], user_settings: ['People', 'Each Person\'s Own Settings'],
  students: ['Students', 'Students'], alumni_details: ['Students', 'Alumni Details'], rosters: ['Students', 'Rosters'], batches: ['Students', 'Batches Added'], student_ids: ['Students', 'Student IDs Issued'],
  campuses: ['Campuses And Classes', 'Campuses'], classes: ['Campuses And Classes', 'Class Periods'], class_teachers: ['Campuses And Classes', 'Who Teaches Each Period'],
  days_off: ['Campuses And Classes', 'Holidays And Excused Days'], subjects: ['Campuses And Classes', 'Subjects'], curriculum: ['Campuses And Classes', 'Subjects And Books'],
  att_marks: ['Class Attendance', 'Marks'], att_days: ['Class Attendance', 'Days Taken'], att_changes: ['Class Attendance', 'Changes Made'],
  gb_marks: ['Gradebook', 'Marks'], gb_items: ['Gradebook', 'Graded Columns'], gb_classes: ['Gradebook', 'Gradebook Classes'], assignments: ['Gradebook', 'Assignments'], exam_scores: ['Gradebook', 'Final Exam Scores'],
  gb_terms: ['Gradebook', 'Semesters'], gb_types: ['Gradebook', 'Grade Types'], gb_weights: ['Gradebook', 'A Subject\'s Own Percentages'], gb_log: ['Gradebook', 'Changes Made'], gb_history: ['Gradebook', 'Week By Week Trend'],
  pg_marks: ['Programs', 'Attendance Marks'], pg_days: ['Programs', 'Attendance Sittings'], evaluations: ['Programs', 'Monthly Evaluations'], conduct: ['Programs', 'Conduct Scores'],
  pg_changes: ['Programs', 'Attendance Changes Made'], conduct_changes: ['Programs', 'Conduct Changes Made'],
  tier_adjust: ['Reports And Year End', 'Tier Adjustments'], year_records: ['Reports And Year End', 'Results Of Past Years'], report_archive: ['Reports And Year End', 'Saved Reports'], report_releases: ['Reports And Year End', 'Released Report Cards'], guardians: ['People', 'Parent Accounts'], parent_news: ['Planner And Notices', 'Announcements For Parents'], att_helpers: ['Programs', 'Students Who Take Attendance'], report_comments: ['Reports And Year End', 'Report Card Comments'],
  year_roster_before: ['Reports And Year End', 'Rosters Before Each Close'], year_close: ['Reports And Year End', 'Year Closes'], att_roll: ['Reports And Year End', 'Attendance Counted By Month'],
  events: ['Planner And Notices', 'Planner Entries'], todos: ['Planner And Notices', 'To-Do Lists'], categories: ['Planner And Notices', 'Planner Categories'], announcements: ['Planner And Notices', 'Announcements'],
  requests: ['Planner And Notices', 'Action Center Requests'], todo_archive: ['Planner And Notices', 'Cleared To-Dos'], notice_read: ['Planner And Notices', 'Dismissed Notices'], missed_log: ['Planner And Notices', 'Old Missed Attendance'],
  help_entries: ['Help And Resources', 'Help Guide'], help_reports: ['Help And Resources', 'Help Reports'], res_folders: ['Help And Resources', 'Resource Folders'], res_items: ['Help And Resources', 'Resource Files And Links'],
  res_parts: ['Help And Resources', 'File Contents'],
  settings: ['Settings And Sign-In', 'Settings'], import_queue: ['Settings And Sign-In', 'Imports Waiting'], sessions: ['Settings And Sign-In', 'Who Is Signed In'], creds: ['Settings And Sign-In', 'Passwords'], signup_codes: ['Settings And Sign-In', 'Sign-Up Codes'],
  auth_log: ['Settings And Sign-In', 'Sign-In Log'], audit: ['Settings And Sign-In', 'Change Log'], throttle: ['Settings And Sign-In', 'Sign-In Slow-Downs'], meta: ['Settings And Sign-In', 'Database Version']
};

let ready = null;   // one check per running copy of the server, not one per request

/** Brings the database up to the newest version. Cheap after the first call: one small read. */
export async function ensureSchema(env) {
  if (ready) return ready;
  ready = (async () => {
    let at = 0;
    try { const r = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'schema'`).first(); at = r ? Number(r.v) || 0 : 0; }
    catch (e) { at = 0; }                                               // no meta table yet: a brand-new database
    let ran = 0;
    for (const m of MIGRATIONS) {
      if (m.v <= at) continue;
      /* The free plan allows 50 statements for one request. A new site therefore brings its tables up over a few requests:
         one step now, and whoever asks next carries on. The page tries again by itself (code 'wait'). */
      if (ran && ran + m.sql.length > 36) { const e = new UserError('The portal is finishing its set-up. One moment.', 503); e.code = 'wait'; throw e; }
      ran += m.sql.length + 1;
      const list = m.sql.map((s) => env.DB.prepare(s));
      list.push(env.DB.prepare(`INSERT INTO meta (k, v) VALUES ('schema', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(String(m.v)));
      await env.DB.batch(list);                                         // a batch is all or nothing
      at = m.v;
    }
    return at;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
export const schemaVersion = () => MIGRATIONS[MIGRATIONS.length - 1].v;

/** The few verbs the rest of the server uses. Every value goes in as a bound parameter, never into the SQL text. */
export function dbOf(env) {
  const d = env.DB;
  const st = (sql, args) => (args && args.length ? d.prepare(sql).bind(...args) : d.prepare(sql));
  /* n counts the statements this request has run. The free plan allows 50 for one request, so the server writes a line in its
     log when a request comes near that (api.mjs), and the checks fail if any request does. */
  /* rr and rw add up the rows this request read and wrote, as the database itself reports them: they are what the plan's daily
     allowance counts. trips counts journeys to the database (a batch is one journey however many statements it carries).
     The Developer's Speed screen shows all three. */
  const tally = (r) => { if (r && r.meta) { db.rr += r.meta.rows_read || 0; db.rw += r.meta.rows_written || 0; } return r; };
  const db = {
    raw: d,
    st: st,
    n: 0, trips: 0, rr: 0, rw: 0,
    tally: tally,
    all: async (sql, ...args) => { db.n++; db.trips++; return tally(await st(sql, args).all()).results || []; },
    one: async (sql, ...args) => { db.n++; db.trips++; return (tally(await st(sql, args).all()).results || [])[0] || null; },
    run: async (sql, ...args) => { db.n++; db.trips++; const r = tally(await st(sql, args).run()); return { changes: (r.meta && r.meta.changes) || 0, id: (r.meta && r.meta.last_row_id) || 0 }; },
    batch: async (list) => { if (!list.length) return []; db.n += list.length; db.trips++; const rs = await d.batch(list); rs.forEach(tally); return rs; }
  };
  return db;
}

/** A name that may be written into SQL text: letters, digits and underscores only. */
export const safeName = (s) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(s || ''));
