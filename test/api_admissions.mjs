// Admissions: the public form (no sign-in) and the Admissions tab that reviews it.
// Needs a clean local copy (sh test/serve.sh).
import { ok, done, setupSite, person, client, ROLE, BASE } from './lib.mjs';
const dev = await setupSite();
const ph = await person(dev, 'Principal H', 'ph', ROLE.P('Houston'), { campus: 'Houston' });
const th = await person(dev, 'Teacher H', 'th', ROLE.T('Houston'), { campus: 'Houston' });

/* ---------------- the form itself */
const pub = client();
let r = await pub.open('admForm');
const F = r.body.v;
ok('the form opens without signing in', r.status === 200 && F.open === true && F.sections.length >= 9 && F.campuses.indexOf('Houston') > -1, r.body);
ok('it carries the requirements page', F.requirements.documents.length === 8 && F.requirements.guidelines.length > 15 && F.requirements.uniform.length && F.requirements.removal.length);
ok('only listed names are open calls', (await pub.post('/api/open/toString', { args: [] })).status === 404 && (await pub.post('/api/open/admList', { args: [] })).status === 404);

const base = { campus: 'Houston', s_first: 'Yusuf', s_last: 'Rahman', s_address: '12 Elm St, Houston TX', s_phone: '(713) 555-0101', s_email: 'Yusuf.R@Example.test', s_dob: '2010-04-02',
  p_first: 'Abdul', p_last: 'Rahman', p_relation: 'Father', i_nazra: 'Yes', i_hifz: 'No', i_part: 'Yes', i_part_much: '5 juz', c_true: 'Yes', c_terms: 'Yes', m_allergy: 'Yes', m_allergy_d: 'Peanuts' };
const send = (cl, a, files, hp) => cl.open('admApply', a, files || [], hp || '');
const err = (x) => (x.body && x.body.error) || '';

r = await send(pub, Object.assign({}, base, { c_terms: '' }));
ok('the terms must be accepted', r.status === 400 && /terms and conditions/.test(err(r)), r.body);
r = await send(pub, Object.assign({}, base, { s_first: '', s_phone: '' }));
ok('missing answers are named', /First name/.test(err(r)) && /Phone/.test(err(r)), r.body);
r = await send(pub, Object.assign({}, base, { campus: 'Atlantis' }));
ok('a campus that is not on the list is refused', /choices/.test(err(r)), r.body);
r = await send(pub, Object.assign({}, base, { s_dob: '2099-01-01' }));
ok('a birth date in the future is refused', /future/.test(err(r)), r.body);
r = await send(pub, Object.assign({}, base, { s_email: 'not-an-email' }));
ok('an email that is not one is refused', /email address/.test(err(r)), r.body);
r = await send(pub, Object.assign({}, base, { d_school: 'Yes' }));
ok('a Yes under Discipline needs the details', /Full details/.test(err(r)), r.body);
r = await send(pub, base, [{ slot: 'birth', name: 'x.exe', mime: 'application/x-msdownload', size: 100 }]);
ok('only PDF, JPG and PNG', /not a PDF/.test(err(r)), r.body);
r = await send(pub, base, [{ slot: 'birth', name: 'big.pdf', mime: 'application/pdf', size: 6000000 }]);
ok('5 MB a file', /5 MB at most/.test(err(r)), r.body);

/* ---------------- a whole application with documents */
const pdf = Buffer.alloc(1500000, 65); Buffer.from('%PDF-1.4\n').copy(pdf);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3000, 7)]);
const a1 = Object.assign({}, base, { i_nazra_much: 'should be dropped', i_books: 'dropped too' });
r = await send(pub, a1, [{ slot: 'birth', name: 'birth certificate.pdf', mime: 'application/pdf', size: pdf.length }, { slot: 'photos', name: 'photo', mime: 'image/png', size: png.length }]);
const A = r.body.v;
ok('the answers are taken: a reference and an upload key', r.status === 200 && /^JTM-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(A.ref) && /^[0-9a-f]{64}$/.test(A.token) && A.files.length === 2 && A.files[0].parts === 3, r.body);
let L = await dev.call('admList');
ok('not shown until the documents are in', !L.apps.some((x) => x.ref === A.ref));
const P = A.part, chunk = (buf, n) => buf.subarray(n * P, Math.min(buf.length, (n + 1) * P)).toString('base64');
r = await pub.open('admPart', A.token, A.files[0].id, 0, Buffer.from('GIF89a' + 'x'.repeat(P - 6)).toString('base64'));
ok('a file that is not what it says is refused', /not really a PDF/.test(err(r)), r.body);
r = await pub.open('admPart', 'f'.repeat(64), A.files[0].id, 0, chunk(pdf, 0));
ok('a wrong upload key is refused', /run out/.test(err(r)), r.body);
for (let n = 0; n < 3; n++) await pub.open('admPart', A.token, A.files[0].id, n, chunk(pdf, n));
await pub.open('admPart', A.token, A.files[1].id, 0, png.toString('base64'));
r = await pub.open('admDone', A.token);
ok('done: both documents arrived', r.body.ok && r.body.v.received.length === 2 && !r.body.v.missing.length && r.body.v.ref === A.ref, r.body);
r = await pub.open('admPart', A.token, A.files[0].id, 0, chunk(pdf, 0));
ok('the key stops working once it is done', /run out/.test(err(r)));

L = await dev.call('admList');
const c1 = L.apps.filter((x) => x.ref === A.ref)[0];
ok('it is in the Admissions tab, as New', c1 && c1.status === 'new' && c1.first === 'Yusuf' && c1.campus === 'Houston' && c1.docs === 2 && c1.email === 'yusuf.r@example.test' && c1.flags.indexOf('medical') > -1, c1);
let G = await dev.call('admGet', c1.id);
ok('opened: every answer, follow-ups only where they apply', G.answers.i_part_much === '5 juz' && !G.answers.i_nazra_much && !G.answers.i_books && G.answers.m_allergy_d === 'Peanuts' && G.files.length === 2, G.answers);
const devCookie = dev.cookie;
let got = ''; for (let n = 0; n < 3; n++) got += (await (await fetch(BASE + '/api/file/adm/' + G.files[0].id + '?n=' + n, { headers: { cookie: devCookie } })).text());
const back = Buffer.concat([0, 1, 2].map((n) => Buffer.from(got.slice(n * Math.ceil(P / 3) * 4, (n + 1) * Math.ceil(P / 3) * 4), 'base64')));
ok('a document comes back whole, byte for byte', got === [0, 1, 2].map((n) => chunk(pdf, n)).join('') && back.equals(pdf));
const nope = await fetch(BASE + '/api/file/adm/' + G.files[0].id + '?n=0');
ok('documents need a sign-in', nope.status === 401);

/* ---------------- who sees what */
const a2 = Object.assign({}, base, { campus: 'Baltimore', s_first: 'Hamza', s_last: 'Ali', m_allergy: 'No', d_convict: 'Yes', d_details: 'A fight in 2024, sorted out with the school.' });
const r2 = await send(client(), a2);
ok('an application without documents is New at once, the discipline flag set', r2.body.ok && !r2.body.v.token);
L = await ph.call('admList');
ok('a Principal sees only their campus', L.apps.length === 1 && L.apps[0].campus === 'Houston' && L.canEdit && !L.senior, L.apps.map((x) => x.campus));
const balt = (await dev.call('admList')).apps.filter((x) => x.first === 'Hamza')[0];
ok('the discipline flag shows on the card', balt.flags.indexOf('discipline') > -1);
ok('and cannot open another campus\'s application', /campus you do not look after/.test(await ph.why('admGet', balt.id)));
ok('but opens the documents of their own campus', (await (await fetch(BASE + '/api/file/adm/' + G.files[0].id + '?n=0', { headers: { cookie: ph.cookie } })).status) === 200);
ok('a Teacher cannot open Admissions', /access to Admissions/.test(await th.why('admList')));

/* ---------------- reviewing */
await ph.call('admStatus', c1.id, 'review', '');
await ph.call('admNote', c1.id, 'Called the father; documents look fine.');
await ph.call('admStatus', c1.id, 'approved', 'Interview went well.');
G = await dev.call('admGet', c1.id);
ok('approved, with who and when', G.app.status === 'approved' && G.app.decidedBy === 'Principal H' && G.app.decidedAt);
ok('every step is kept, newest first', G.notes.length === 3 && /Under Review to Approved\. Interview went well/.test(G.notes[0].text) && G.notes[1].kind === 'note' && G.notes[0].by === 'Principal H', G.notes);
ok('a status that does not exist is refused', /not a status/.test(await ph.why('admStatus', c1.id, 'maybe')));
await dev.call('admStatus', c1.id, 'rejected', '');
await dev.call('admStatus', c1.id, 'approved', 'Changed back.');
ok('a decision can be changed', (await dev.call('admGet', c1.id)).app.status === 'approved');
L = await dev.call('admList');
ok('the card counts its notes', L.apps.filter((x) => x.id === c1.id)[0].notes === 1);

/* ---------------- documents, deleting, closing */
const used = L.used;
await dev.call('admRemoveDocs', c1.id);
L = await dev.call('admList');
ok('documents can be removed to free room', L.used < used && L.apps.filter((x) => x.id === c1.id)[0].docs === 0);
ok('a Principal cannot delete an application', /Only the Developer/.test(await ph.why('admDelete', c1.id)));
ok('nor close the form', /Only the Developer/.test(await ph.why('admSettings', { open: false })));
await dev.call('admDelete', balt.id);
ok('the Developer can delete one', !(await dev.call('admList')).apps.some((x) => x.id === balt.id));
await dev.call('admSettings', { open: false, note: 'Applications open again on 1 March.' });
F.open = (await pub.open('admForm')).body.v;
r = await send(client(), base);
ok('a closed form says what it was told to', F.open.open === false && /1 March/.test(err(r)), r.body);
await dev.call('admSettings', { open: true });

/* ---------------- robots and floods */
const bot = client();
r = await send(bot, base, [], 'http://spam.example');
ok('a robot that fills the hidden field is thanked, and nothing is kept', r.body.ok && !(await dev.call('admList')).apps.some((x) => x.ref === r.body.v.ref));
const flood = client();
const sent = []; for (let i = 0; i < 6; i++) sent.push((await send(flood, base)).status);
ok('5 applications an hour from one connection', sent.slice(0, 5).every((s) => s === 200) && sent[5] === 429, sent);
done('admissions');
