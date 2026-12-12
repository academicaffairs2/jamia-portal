/* The server. Pages are plain files in ./src and never come through here: only addresses that start with /api/ do. */
import { handleApi, runJobs } from './core/api.mjs';
import { json } from './core/util.mjs';
import './mod/session.mjs';
import './mod/dbadmin.mjs';
import './mod/people.mjs';
import './mod/codes.mjs';
import './mod/admissions.mjs';
import './mod/students.mjs';
import './mod/classes.mjs';
import './mod/rolesadmin.mjs';
import './mod/settings.mjs';
import './mod/gradebook.mjs';
import './mod/islamic.mjs';
import './mod/attendance.mjs';
import './mod/programs.mjs';
import './mod/conduct.mjs';
import './mod/evals.mjs';
import './mod/planner.mjs';
import './mod/announcements.mjs';
import './mod/status.mjs';
import './mod/action.mjs';
import './mod/reports.mjs';
import './mod/reportdocs.mjs';
import './mod/alumni.mjs';
import './mod/yearend.mjs';
import './mod/resources.mjs';
import './mod/help.mjs';
import './mod/parents.mjs';
import './mod/campuses.mjs';
import './mod/importer.mjs';

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path.indexOf('/api/') === 0) return handleApi(env, req);
    return json({ ok: false, error: 'Not found.' }, 404);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runJobs(env, event.cron === '*/5 * * * *' ? 'five' : 'hourly'));
  }
};
