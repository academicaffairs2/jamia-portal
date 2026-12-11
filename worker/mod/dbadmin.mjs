/* THE DATABASE PAGE. For the Developer alone, as themselves: never through a preview, never while working as a lower role.
 *
 * It is the portal's way of opening the data directly: look at any table, search it, change a cell, add a line, remove a
 * line, run a question against it, take a copy out, put lines in.
 *
 * WHAT KEEPS IT SAFE
 *   - Every change is written to the audit table with the line as it was before and after, and can be undone from the page.
 *   - Sealed tables (password hashes, session ids) can never be read in full or edited. A line can only be removed.
 *   - Logs and the database's own bookkeeping can only be read.
 *   - The shape of the tables is never changed from here. That is the code's job (worker/core/db.mjs).
 *   - Table and column names are checked against the database before they go anywhere near a statement, and every value
 *     travels as a bound parameter.
 */
import { fail, clean, csvCell } from '../core/util.mjs';
import { register, audit, bumpSettings } from '../core/api.mjs';
import { TABLE_NOTES, safeName } from '../core/db.mjs';
import { bumpRoles } from '../core/roles.mjs';

const PAGE = 50, MAX_QUERY_ROWS = 500, EXPORT_CHUNK = 1000, IMPORT_CHUNK = 200, BIG = 20000;
/** What may be shown of a sealed table. */
const SEALED_SHOW = { creds: ['user_id', 'must_change', 'failed', 'locked_until', 'updated_at'], sessions: ['user_id', 'created', 'expires', 'active_at'], res_parts: ['item_id', 'n'] };
/** Tables whose changes mean the people or settings caches must be read again. */
const ROLE_TABLES = { roles: 1, role_access: 1, role_features: 1, users: 1, user_roles: 1, campuses: 1 }, SET_TABLES = { settings: 1 };

/* The free plan allows 50 statements for one request, so the page never asks table by table: the names and columns of
   every table come in ONE statement, and so do the line counts. */
async function schema(c) {
  if (c.dbSchema) return c.dbSchema;
  const out = {}, order = [];
  let rows;
  try {
    rows = await c.db.all(`SELECT m.name AS t, p.name AS name, p.type AS type, p."notnull" AS nn, p.dflt_value AS dflt, p.pk AS pk FROM sqlite_master m JOIN pragma_table_info(m.name) p
      WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' AND m.name NOT LIKE '_cf_%' AND m.name NOT LIKE 'd1_%' ORDER BY m.name, p.cid`);
  } catch (e) {                                                         // a database that will not join against its own description: ask table by table instead
    const names = (await c.db.all(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name`)).map((r) => r.name).filter(safeName);
    rows = [];
    for (const n of names.slice(0, 30)) (await c.db.all('PRAGMA table_info("' + n + '")')).forEach((r) => rows.push({ t: n, name: r.name, type: r.type, nn: r.notnull, dflt: r.dflt_value, pk: r.pk }));
  }
  rows.forEach((r) => {
    if (!safeName(r.t) || !safeName(r.name)) return;
    if (!out[r.t]) { out[r.t] = []; order.push(r.t); }
    out[r.t].push({ name: r.name, type: String(r.type || '').toUpperCase(), notNull: !!r.nn, dflt: r.dflt, pk: r.pk });
  });
  return (c.dbSchema = { cols: out, names: order });
}
async function tableNames(c) { return (await schema(c)).names; }
async function columnsOf(c, table) { return (await schema(c)).cols[table] || []; }
const guardOf = (table) => (TABLE_NOTES[table] || {}).guard || '';
async function need(c, table) {
  const t = String(table || '');
  if (!safeName(t) || (await tableNames(c)).indexOf(t) < 0) fail('There is no table called "' + clean(t, 40) + '".');
  return { name: t, cols: await columnsOf(c, t), guard: guardOf(t) };
}
function shown(t) { return t.guard === 'secret' ? t.cols.filter((x) => (SEALED_SHOW[t.name] || []).indexOf(x.name) > -1) : t.cols; }
const q = (n) => '"' + n + '"';
/** Turns what was typed into what the column holds. '' in a column that allows it becomes "nothing". */
function coerce(col, v) {
  if (v === null || v === undefined) return null;
  if (v === '' && !/TEXT|CHAR|CLOB/.test(col.type)) { if (col.notNull) fail('"' + col.name + '" cannot be left empty.'); return null; }
  if (/INT/.test(col.type)) {
    if (v === true) return 1; if (v === false) return 0;
    const s = String(v).trim(); if (!/^-?\d{1,15}$/.test(s)) fail('"' + col.name + '" holds whole numbers. "' + clean(s, 30) + '" is not one.');
    return Number(s);
  }
  if (/REAL|FLOA|DOUB|NUM/.test(col.type)) { const n = Number(String(v).trim()); if (!isFinite(n) || String(v).trim() === '') fail('"' + col.name + '" holds numbers. "' + clean(v, 30) + '" is not one.'); return n; }
  const s = String(v); if (s.length > 100000) fail('That is too long for one cell.');
  return s;
}
async function afterChange(c, table) { if (ROLE_TABLES[table]) await bumpRoles(c); if (SET_TABLES[table]) await bumpSettings(c); }
function writable(t, what) {
  if (t.guard === 'log' || t.guard === 'system') fail('The "' + t.name + '" table is kept by the portal and can only be read.');
  if (t.guard === 'secret' && what !== 'delete') fail('The "' + t.name + '" table is sealed. A line can be removed, but not added or changed.');
}

/** Every table: what it is for, how many lines, its columns. A table past 20,000 lines is not counted line by line
 *  (that would read every one of them): its highest line number is shown instead, marked as about. */
async function dbTables(c) {
  const names = await tableNames(c), counts = {}, approx = {};
  if (names.length) {
    const top = (await c.db.one('SELECT ' + names.map((n, i) => '(SELECT MAX(rowid) FROM ' + q(n) + ') AS c' + i).join(', '))) || {};
    const small = names.filter((n, i) => (top['c' + i] || 0) <= BIG);
    names.forEach((n, i) => { if ((top['c' + i] || 0) > BIG) { counts[n] = top['c' + i]; approx[n] = true; } });
    if (small.length) { const r = (await c.db.one('SELECT ' + small.map((n, i) => '(SELECT COUNT(*) FROM ' + q(n) + ') AS c' + i).join(', '))) || {}; small.forEach((n, i) => { counts[n] = r['c' + i] || 0; }); }
  }
  const out = [];
  for (const n of names) {
    const t = { name: n, cols: await columnsOf(c, n), guard: guardOf(n) };
    out.push({ name: n, about: (TABLE_NOTES[n] || {}).about || '', guard: t.guard, rows: counts[n] || 0, approx: !!approx[n], cols: shown(t).map((x) => ({ name: x.name, type: x.type, pk: x.pk, notNull: x.notNull })) });
  }
  return { tables: out, page: PAGE };
}
/** One page of a table. o: { page, find, sort, dir, col, is } - find looks in every text column; col + is narrows to one value. */
async function dbRows(c, table, o) {
  const t = await need(c, table), cols = shown(t), names = cols.map((x) => x.name); o = o || {};
  const where = [], args = [];
  const find = clean(o.find, 80);
  if (find) {
    const like = '%' + find.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
    where.push('(' + cols.map((x) => 'CAST(' + q(x.name) + " AS TEXT) LIKE ?" + (args.push(like)) + " ESCAPE '\\'").join(' OR ') + ')');
  }
  if (o.col && names.indexOf(String(o.col)) > -1) {
    if (o.is === null || o.is === '') where.push('(' + q(o.col) + ' IS NULL OR ' + q(o.col) + " = '')");
    else where.push('CAST(' + q(o.col) + ' AS TEXT) = ?' + (args.push(String(o.is))));
  }
  const w = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const sort = names.indexOf(String(o.sort)) > -1 ? q(o.sort) : 'rowid', dir = o.dir === 'desc' ? 'DESC' : 'ASC';
  const page = Math.max(1, Math.floor(Number(o.page) || 1));
  const [rows, top] = await c.db.batch([
    c.db.st('SELECT rowid AS _id, ' + names.map(q).join(', ') + ' FROM ' + q(t.name) + w + ' ORDER BY ' + sort + ' ' + dir + ', rowid ASC LIMIT ' + PAGE + ' OFFSET ' + (page - 1) * PAGE, args),
    c.db.st('SELECT MAX(rowid) AS n FROM ' + q(t.name))
  ]);
  /* Counting reads every line, so a very large table is counted only when it has been narrowed; otherwise its highest line number stands in. */
  const high = ((top.results || [])[0] || {}).n || 0, approx = high > BIG && !where.length;
  const total = approx ? high : ((await c.db.one('SELECT COUNT(*) AS n FROM ' + q(t.name) + w, ...args)) || {}).n || 0;
  return { table: t.name, guard: t.guard, about: (TABLE_NOTES[t.name] || {}).about || '', cols: cols.map((x) => ({ name: x.name, type: x.type, pk: x.pk, notNull: x.notNull })),
    rows: rows.results || [], total: total, approx: approx, page: page, size: PAGE };
}
async function rowAt(c, t, id) {
  const r = await c.db.one('SELECT rowid AS _id, * FROM ' + q(t.name) + ' WHERE rowid = ?1', Number(id));
  if (!r) fail('That line is no longer there. Reload the table.');
  return r;
}
/** Changes cells of one line. changes: { column: value }. */
async function dbSaveRow(c, table, id, changes) {
  const t = await need(c, table); writable(t, 'update');
  const keys = Object.keys(changes || {}); if (!keys.length) fail('Nothing was changed.');
  const before = await rowAt(c, t, id), sets = [], args = [], after = {};
  keys.forEach((k) => {
    const col = t.cols.filter((x) => x.name === k)[0]; if (!col) fail('There is no column called "' + clean(k, 40) + '" in ' + t.name + '.');
    const v = coerce(col, changes[k]); if (v === null && col.notNull) fail('"' + k + '" cannot be left empty.');
    sets.push(q(k) + ' = ?' + (args.push(v))); after[k] = v;
  });
  args.push(Number(id));
  try { await c.db.run('UPDATE ' + q(t.name) + ' SET ' + sets.join(', ') + ' WHERE rowid = ?' + args.length, ...args); }
  catch (e) { fail(sqlWhy(e)); }
  const old = {}; keys.forEach((k) => { old[k] = before[k]; });
  const aid = await audit(c, 'db.update', t.name, String(id), old, after, '');
  await afterChange(c, t.name);
  return { ok: true, row: await rowAt(c, t, id), undo: aid };
}
/** Adds a line. values: { column: value }; a column left out takes its default. */
async function dbAddRow(c, table, values) {
  const t = await need(c, table); writable(t, 'insert');
  const keys = Object.keys(values || {}).filter((k) => values[k] !== '' && values[k] !== null && values[k] !== undefined), args = [];
  keys.forEach((k) => { const col = t.cols.filter((x) => x.name === k)[0]; if (!col) fail('There is no column called "' + clean(k, 40) + '" in ' + t.name + '.'); args.push(coerce(col, values[k])); });
  let made;
  try { made = keys.length ? await c.db.run('INSERT INTO ' + q(t.name) + ' (' + keys.map(q).join(', ') + ') VALUES (' + keys.map((k, i) => '?' + (i + 1)).join(', ') + ')', ...args) : await c.db.run('INSERT INTO ' + q(t.name) + ' DEFAULT VALUES'); }
  catch (e) { fail(sqlWhy(e)); }
  const row = await rowAt(c, t, made.id), copy = Object.assign({}, row); delete copy._id;
  const aid = await audit(c, 'db.insert', t.name, String(made.id), null, copy, '');
  await afterChange(c, t.name);
  return { ok: true, row: row, undo: aid };
}
async function dbDeleteRow(c, table, id) {
  const t = await need(c, table); writable(t, 'delete');
  const before = await rowAt(c, t, id), copy = {};
  (t.guard === 'secret' ? shown(t) : t.cols).forEach((x) => { copy[x.name] = before[x.name]; });   // a sealed line is recorded without its secret
  await c.db.run('DELETE FROM ' + q(t.name) + ' WHERE rowid = ?1', Number(id));
  const aid = await audit(c, 'db.delete', t.name, String(id), copy, null, t.guard === 'secret' ? 'sealed line: cannot be undone' : '');
  await afterChange(c, t.name);
  return { ok: true, undo: t.guard === 'secret' ? 0 : aid };
}
/** Puts back what one change did. Only changes made on this page, only once, and only on tables that may be written. */
async function dbUndo(c, auditId) {
  const a = await c.db.one('SELECT * FROM audit WHERE id = ?1', Number(auditId));
  if (!a || !/^db\.(update|insert|delete)$/.test(a.action)) fail('That change cannot be undone from here.');
  if (a.undone) fail('That change has already been undone.');
  const t = await need(c, a.tbl); if (t.guard) fail('Changes to the "' + t.name + '" table cannot be undone.');
  const before = a.before ? JSON.parse(a.before) : null, id = Number(a.row_id), have = {}; t.cols.forEach((x) => { have[x.name] = 1; });
  try {
    if (a.action === 'db.update') {
      const keys = Object.keys(before).filter((k) => have[k]); await rowAt(c, t, id);
      await c.db.run('UPDATE ' + q(t.name) + ' SET ' + keys.map((k, i) => q(k) + ' = ?' + (i + 1)).join(', ') + ' WHERE rowid = ?' + (keys.length + 1), ...keys.map((k) => before[k]), id);
    } else if (a.action === 'db.insert') {
      await c.db.run('DELETE FROM ' + q(t.name) + ' WHERE rowid = ?1', id);
    } else {
      const keys = Object.keys(before).filter((k) => have[k]);
      await c.db.run('INSERT INTO ' + q(t.name) + ' (rowid, ' + keys.map(q).join(', ') + ') VALUES (?1, ' + keys.map((k, i) => '?' + (i + 2)).join(', ') + ')', id, ...keys.map((k) => before[k]));
    }
  } catch (e) { if (e && e.name === 'UserError') throw e; fail('It could not be undone: ' + sqlWhy(e)); }
  await c.db.run('UPDATE audit SET undone = 1 WHERE id = ?1', a.id);
  await audit(c, 'db.undo', t.name, String(id), null, null, 'undid change ' + a.id);
  await afterChange(c, t.name);
  return { ok: true, table: t.name };
}
/** The changes made on this page, newest first. */
async function dbHistory(c, page) {
  const p = Math.max(1, Math.floor(Number(page) || 1));
  const rows = await c.db.all(`SELECT id, at, user_name, action, tbl, row_id, before, after, note, undone FROM audit WHERE action LIKE 'db.%' ORDER BY id DESC LIMIT ${PAGE} OFFSET ${(p - 1) * PAGE}`);
  return { rows: rows.map((r) => ({ id: r.id, at: r.at, by: r.user_name, action: r.action.slice(3), table: r.tbl, row: r.row_id, before: r.before ? JSON.parse(r.before) : null, after: r.after ? JSON.parse(r.after) : null,
    note: r.note, undone: !!r.undone, canUndo: !r.undone && /^db\.(update|insert|delete)$/.test(r.action) && !guardOf(r.tbl) })), page: p };
}

/* ---- questions and changes written as SQL ---- */
function sqlWhy(e) {
  const m = String((e && e.message) || e).replace(/^D1_ERROR:\s*/, ''); let x;
  if ((x = m.match(/UNIQUE constraint failed: ([\w., ]+)/))) return 'That value is already used by another line (' + x[1] + ' must be different on every line).';
  if ((x = m.match(/NOT NULL constraint failed: ([\w.]+)/))) return x[1] + ' cannot be left empty.';
  if ((x = m.match(/no such (table|column): ?([\w.]*)/))) return 'There is no ' + x[1] + ' called "' + x[2] + '".';
  if (/syntax error|incomplete input/i.test(m)) return 'The statement is not written correctly: ' + clean(m, 160);
  return clean(m, 200);
}
/** One statement, with comments and a closing semicolon taken off. Refuses anything that is really several statements. */
function oneStatement(sql) {
  const s = String(sql || '').replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').trim().replace(/;+\s*$/, '');
  if (!s) fail('Type a statement first.');
  if (s.length > 20000) fail('That statement is too long.');
  if (s.replace(/'(?:[^']|'')*'/g, "''").indexOf(';') > -1) fail('One statement at a time.');
  return s;
}
const names = (sql) => sql.replace(/'(?:[^']|'')*'/g, "''").toLowerCase().match(/[a-z_][a-z0-9_]*/g) || [];
/** A question: SELECT only. The sealed tables cannot be asked about. At most 500 lines come back. */
async function dbQuery(c, sql) {
  const s = oneStatement(sql), words = names(s);
  if (!/^(select|with)\b/i.test(s)) fail('A question starts with SELECT. To change lines, use "Run A Change".');
  if (words.some((w) => /^(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex)$/.test(w))) fail('A question may only read. To change lines, use "Run A Change".');
  if (words.some((w) => guardOf(w) === 'secret')) fail('The sealed tables (creds, sessions, res_parts) cannot be read with a question.');
  let res;
  try { res = await c.db.raw.prepare('SELECT * FROM (' + s + ') LIMIT ' + (MAX_QUERY_ROWS + 1)).all(); } catch (e) { fail(sqlWhy(e)); }
  c.db.n++; c.db.trips++; c.db.tally(res);
  const rows = res.results || [], more = rows.length > MAX_QUERY_ROWS;
  return { cols: rows.length ? Object.keys(rows[0]) : [], rows: rows.slice(0, MAX_QUERY_ROWS), more: more, read: (res.meta && res.meta.rows_read) || 0 };
}
/** A change written as SQL: INSERT, UPDATE or DELETE on an ordinary table. confirm must be the word CHANGE; an UPDATE or
 *  DELETE with no WHERE needs CHANGE EVERY LINE. It is recorded, but it cannot be undone from the page. */
async function dbExec(c, sql, confirm) {
  const s = oneStatement(sql), words = names(s), verb = (s.match(/^(insert|update|delete)\b/i) || [''])[0].toLowerCase();
  if (!verb) fail('A change starts with INSERT, UPDATE or DELETE. The shape of the tables is never changed from here.');
  if (words.some((w) => /^(drop|alter|create|attach|detach|pragma|vacuum|reindex|replace)$/.test(w))) fail('The shape of the tables is never changed from here.');
  const all = await tableNames(c), touched = words.filter((w) => all.indexOf(w) > -1);
  if (touched.some((w) => guardOf(w))) fail('That statement touches a table the portal keeps for itself (' + touched.filter((w) => guardOf(w)).join(', ') + ').');
  const everyLine = verb !== 'insert' && words.indexOf('where') < 0;
  if (String(confirm || '') !== (everyLine ? 'CHANGE EVERY LINE' : 'CHANGE')) fail(everyLine ? 'This statement has no WHERE, so it changes every line of the table. Type CHANGE EVERY LINE to run it.' : 'Type CHANGE to run it.');
  let res;
  try { res = await c.db.raw.prepare(s).run(); } catch (e) { fail(sqlWhy(e)); }
  c.db.n++; c.db.trips++; c.db.tally(res);
  const n = (res.meta && res.meta.changes) || 0;
  await audit(c, 'db.sql', touched[0] || '', '', null, null, clean(s, 280) + ' [' + n + ' line(s)]');
  for (const tname of touched) await afterChange(c, tname);
  return { ok: true, changed: n };
}

/* ---- copies out and lines in ---- */
/** A piece of a table as CSV text. The page asks for piece after piece (from: the last rowid it has) and joins them. */
async function dbExport(c, table, from) {
  const t = await need(c, table); if (t.guard === 'secret') fail('A sealed table cannot be copied out.');
  const cols = t.cols.map((x) => x.name);
  const rows = await c.db.all('SELECT rowid AS _id, ' + cols.map(q).join(', ') + ' FROM ' + q(t.name) + ' WHERE rowid > ?1 ORDER BY rowid LIMIT ' + EXPORT_CHUNK, Number(from) || 0);
  const lines = rows.map((r) => cols.map((k) => csvCell(r[k])).join(','));
  return { head: Number(from) ? '' : cols.map(csvCell).join(','), text: lines.join('\n'), last: rows.length ? rows[rows.length - 1]._id : 0, done: rows.length < EXPORT_CHUNK };
}
/** Adds lines to a table, up to 200 a call. rows: [{ column: value }]. All of a call's lines go in, or none. */
async function dbImport(c, table, rows) {
  const t = await need(c, table); writable(t, 'insert');
  if (!Array.isArray(rows) || !rows.length) fail('There are no lines to add.');
  if (rows.length > IMPORT_CHUNK) fail('At most ' + IMPORT_CHUNK + ' lines at a time.');
  /* One statement for all the lines: they travel as one JSON text and SQLite unpacks them. A cell left out takes the
     column's own starting value, exactly as it would in Add A Line. */
  const used = {}, clean2 = rows.map((r, n) => {
    const keys = Object.keys(r || {}).filter((k) => r[k] !== '' && r[k] !== null && r[k] !== undefined);
    if (!keys.length) fail('Line ' + (n + 1) + ' is empty.');
    const o = {};
    keys.forEach((k) => { const col = t.cols.filter((x) => x.name === k)[0]; if (!col) fail('Line ' + (n + 1) + ': there is no column called "' + clean(k, 40) + '" in ' + t.name + '.'); o[k] = coerce(col, r[k]); used[k] = col; });
    return o;
  });
  const cols = Object.keys(used);
  const pick = cols.map((k) => { const d = used[k].dflt; return d === null || d === undefined ? `json_extract(value, '$.${k}')` : `COALESCE(json_extract(value, '$.${k}'), ${d})`; });
  try { await c.db.run('INSERT INTO ' + q(t.name) + ' (' + cols.map(q).join(', ') + ') SELECT ' + pick.join(', ') + ' FROM json_each(?1)', JSON.stringify(clean2)); }
  catch (e) { fail('Nothing was added. ' + sqlWhy(e)); }
  await audit(c, 'db.import', t.name, '', null, null, rows.length + ' line(s) added');
  await afterChange(c, t.name);
  return { ok: true, added: rows.length };
}

register({
  dbTables: { rule: 'dev', run: dbTables },
  dbRows: { rule: 'dev', run: dbRows },
  dbHistory: { rule: 'dev', run: dbHistory },
  dbQuery: { rule: 'dev', run: dbQuery },
  dbExport: { rule: 'dev', run: dbExport },
  dbSaveRow: { rule: 'dev', write: true, run: dbSaveRow },
  dbAddRow: { rule: 'dev', write: true, run: dbAddRow },
  dbDeleteRow: { rule: 'dev', write: true, run: dbDeleteRow },
  dbUndo: { rule: 'dev', write: true, run: dbUndo },
  dbExec: { rule: 'dev', write: true, run: dbExec },
  dbImport: { rule: 'dev', write: true, run: dbImport }
});
