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
  user_settings: { about: 'Each person\'s own settings: what they have chosen to hide, their planner categories and so on.' }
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
  return {
    raw: d,
    st: st,
    all: async (sql, ...args) => (await st(sql, args).all()).results || [],
    one: async (sql, ...args) => (await st(sql, args).first()) || null,
    run: async (sql, ...args) => { const r = await st(sql, args).run(); return { changes: (r.meta && r.meta.changes) || 0, id: (r.meta && r.meta.last_row_id) || 0 }; },
    batch: async (list) => (list.length ? d.batch(list) : [])
  };
}

/** A name that may be written into SQL text: letters, digits and underscores only. */
export const safeName = (s) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(s || ''));
