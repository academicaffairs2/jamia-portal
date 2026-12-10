// The Help Center: the guide, reports, and the Developer's inbox. Needs a clean local copy (sh test/serve.sh).
import { ok, done, client, setupSite, person, ROLE, sealed } from './lib.mjs';
const dev = await setupSite();
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' }), t2 = await person(dev, 'Teacher Two', 't2', ROLE.T('Houston'), { campus: 'Houston' });
await dev.call('addBatch', { campus: 'Houston', program: 'Jamia', grade: '1st Grade', names: 'Ali Khan' }); await dev.call('setUserPassword', 'ali.khan@houston.student', sealed('Student-Pass-1'), '', false);
const ali = client(); await ali.signIn('ali.khan', 'Student-Pass-1');
let h = await ali.call('getHelp');
ok('a new portal starts with the guide, the same for everyone who asks', h.extra.length >= 150 && h.extra[0].g === "What's New" && h.extra.some((e) => e.q === 'How do I sign in?') && h.types.length === 5 && h.inbox === false && h.mine.length === 0, h.extra.length);
ok('the guide speaks of the portal as it is now', !h.extra.some((e) => /\bsheets?\b|workbook|Google Drive|Send to Students Now|by email/i.test(e.q + ' ' + e.a)), h.extra.filter((e) => /\bsheets?\b|workbook|Google Drive|Send to Students Now|by email/i.test(e.q + ' ' + e.a)).map((e) => e.q));
ok('it is copied once only', (await dev.call('dbQuery', 'SELECT COUNT(*) AS n FROM help_entries')).rows[0].n === h.extra.length && (await th.call('getHelp')).extra.length === h.extra.length);
// the Developer changes the guide in the Database page
const row = (await dev.call('dbRows', 'help_entries', { find: 'How do I sign in?' })).rows[0];
await dev.call('dbSaveRow', 'help_entries', row._id, { hide: 1 }); await dev.call('dbAddRow', 'help_entries', { grp: 'Who to Ask', question: 'Houston', answer: 'Principal H', sort: 5 });
h = await ali.call('getHelp');
ok('a hidden entry is gone and a new one shows, with no change to the code', !h.extra.some((e) => e.q === 'How do I sign in?') && h.extra.some((e) => e.g === 'Who to Ask' && e.a === 'Principal H'));
// reports
ok('a report needs a sentence or two', /sentence or two/.test(await th.why('sendHelpReport', { type: 'Other', what: 'broken' })));
let r = await th.call('sendHelpReport', { type: 'Something is broken', tab: 'Gradebook', what: 'The marks grid stays empty when I open my class.', expected: 'To see the students', device: 'Test device', lastError: 'none' });
await t2.call('sendHelpReport', { type: 'Not A Type', tab: 'Planner', what: 'Please add a weekly view for the term.' });
h = await th.call('getHelp');
ok('the sender sees it under My Reports as New', /^H\d{4}-/.test(r.id) && h.mine.length === 1 && h.mine[0].status === 'New' && h.mine[0].type === 'Something is broken' && h.mine[0].tab === 'Gradebook' && (await t2.call('getHelp')).mine[0].type === 'Other');
ok('only the Developer has the inbox', /Only the Developer/.test(await th.why('helpInbox', {})) && /Only the Developer/.test(await th.why('helpReply', r.id, { status: 'Done' })));
let box = await dev.call('helpInbox', { status: 'open' });
ok('the inbox lists every report with who sent it and from where', box.rows.length === 2 && box.counts.New === 2 && box.rows.some((x) => x.name === 'Teacher H' && x.role === ROLE.T('Houston') && x.campus === 'Houston' && x.device === 'Test device' && x.expected === 'To see the students'), box.rows[0]);
ok('the Developer is shown how many are waiting, and so is the menu', (await dev.call('getHelp')).waiting === 2 && (await dev.call('getNavBadges'))['Help Center'] === 2 && !(await th.call('getNavBadges'))['Help Center']);
await dev.call('helpReply', r.id, { status: 'Done', reply: 'Fixed: the class had no students in that year. They are on the roster now.' });
h = await th.call('getHelp');
ok('the reply and the status come back to the sender, with a mark on the menu', h.mine[0].status === 'Done' && /Fixed:/.test(h.mine[0].reply) && (await th.call('getNavBadges'))['Help Center'] === 1 && (await dev.call('getNavBadges'))['Help Center'] === 1);
await th.call('helpSeen');
ok('looking at My Reports clears the mark', !(await th.call('getNavBadges'))['Help Center']);
ok('the inbox can be narrowed by status', (await dev.call('helpInbox', { status: 'Done' })).rows.length === 1 && (await dev.call('helpInbox', { status: 'open' })).rows.length === 1 && (await dev.call('helpInbox', {})).rows.length === 2);
ok('a report is deleted only by its sender', /only delete your own/.test(await t2.why('deleteHelpReport', r.id)) && (await th.call('deleteHelpReport', r.id)) === true && (await dev.call('helpInbox', {})).rows.length === 1 && /no longer there/.test(await dev.why('helpReply', r.id, { status: 'Closed' })));
for (let i = 0; i < 5; i++) await ali.call('sendHelpReport', { type: 'Other', what: 'Report number ' + i + ' from a student.' });
ok('at most five reports in an hour', /sent 5 reports in the last hour/.test(await ali.why('sendHelpReport', { type: 'Other', what: 'One more report from me.' })));
await dev.call('deleteUser', 'ali.khan@houston.student');
ok('removing a person removes their reports', (await dev.call('helpInbox', {})).rows.length === 1);
done('help');
