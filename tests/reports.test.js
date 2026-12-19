// Automatic emails from start to finish, against a fake mail server, plus staff feedback and the Excel file.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { inflateRawSync } from 'node:zlib';
import { freshDbEnv, daysFromNow } from './helpers.js';

freshDbEnv();
const sent = [];
let failNext = false;
const brevo = http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => (b += d)).on('end', () => {
    if (failNext) { failNext = false; return res.writeHead(500).end('down'); }
    sent.push(JSON.parse(b)); res.writeHead(201).end('{}');
  });
});
await new Promise((r) => brevo.listen(0, '127.0.0.1', r));
const D = await import('../src/db.js');
const S = await import('../src/services.js');
const R = await import('../src/reminders.js');
const T = await import('../src/time.js');
const { quizReport } = await import('../src/reports.js');
delete process.env.PUBLIC_URL;
R.setBase('https://app.test');
// Email is switched on only while sweep() runs, so the app's own timers can't send anything mid-test.
const sweep = async (now) => {
  Object.assign(process.env, { BREVO_API_KEY: 'k', MAIL_FROM: 'from@test.dev', BREVO_API_URL: `http://127.0.0.1:${brevo.address().port}/` });
  try { return await R.sweep(now); } finally { delete process.env.BREVO_API_KEY; }
};

let mid, n = 0;
before(async () => {
  await D.initDb();
  mid = (await D.one(`insert into managers(email, name, company, password_hash, api_key) values('boss@test.dev', 'Boss', 'Acme', 'x', 'k1') returning id`)).id;
});
after(() => { brevo.close(); brevo.closeAllConnections(); });
beforeEach(async () => { await D.query('delete from quizzes'); await D.query('delete from employees'); sent.length = 0; });

const Q = [{ text: 'Where do exits lead?', options: ['Outside', 'Basement'], correct: 0, explanation: 'Section 2' }, { text: 'Who first?', options: ['Boss', 'Emergency'], correct: 1 }];
// Two people on one live quiz. submit() has Asha answer 1 of 2 right; Ben does nothing.
async function setup() {
  n++;
  const quiz = await S.createQuiz(mid, { title: `Fire safety ${n}`, publish: true, questions: Q, pass_mark: 50 });
  await S.addEmployees(mid, [{ name: 'Asha', email: `asha${n}@test.dev`, department: 'Ops' }, { name: 'Ben', email: `ben${n}@test.dev` }]);
  const due = daysFromNow(3);
  await S.assignQuiz(mid, quiz.id, { everyone: true, due_date: due });
  const asha = await D.one('select * from employees where email=$1', [`asha${n}@test.dev`]);
  const asg = await D.one('select id from assignments where employee_id=$1', [asha.id]);
  const submit = async () => {
    const t = await S.startAttempt(asha, asg.id);
    await S.submitAttempt(asha, t.attempt_id, { [quiz.questions[0].id]: 0, [quiz.questions[1].id]: 0 });
  };
  return { quiz, asha, asg, submit, end: T.deadlineOf(due) };
}
const to = (who) => sent.filter((m) => m.to[0].email.startsWith(who));
function unzip(buf) { // reads our own files: sizes are in the local headers
  const files = {};
  for (let at = 0; buf.readUInt32LE(at) === 0x04034b50;) {
    const size = buf.readUInt32LE(at + 18), s = at + 30 + buf.readUInt16LE(at + 26);
    files[buf.toString('utf8', at + 30, s)] = inflateRawSync(buf.subarray(s, s + size)).toString('utf8');
    at = s + size;
  }
  return files;
}

test('invite, 12-hour reminder, then reports: each exactly once', async () => {
  const { submit, end } = await setup();
  await sweep(end - 2 * 864e5); await sweep(end - 2 * 864e5);
  assert.deepEqual(sent.map((m) => m.subject.slice(0, 12)), ['New training', 'New training']);
  await submit(); sent.length = 0;
  await sweep(end - 13 * 3600e3);
  assert.equal(sent.length, 0);
  await sweep(end - 11 * 3600e3);
  assert.equal(sent.length, 1);
  assert.match(to('ben')[0].subject, /^Reminder/);
  sent.length = 0;
  await sweep(end - 1000);
  assert.equal(sent.length, 0, 'nothing just before the deadline');
  await sweep(end + 1000); await sweep(end + 3600e3);
  assert.equal(sent.length, 3);
  assert.match(to('asha')[0].subject, /Your result: .* \(50%\)/);
  assert.match(to('asha')[0].textContent, /Right answer: Emergency/);
  assert.equal(to('asha')[0].replyTo.email, 'boss@test.dev');
  assert.match(to('ben')[0].subject, /^Not completed/);
});

test('the manager report has marks, feedback and a readable Excel file', async () => {
  const { asha, asg, submit, end } = await setup();
  await submit();
  await S.saveFeedback(asha, asg.id, { rating: 4, difficulty: 'hard', comment: '=1+1 <b>unclear</b> & long' });
  await sweep(end + 1000);
  const [m] = to('boss');
  assert.match(m.subject, /1 of 2 completed/);
  assert.match(m.htmlContent, /&lt;b&gt;unclear/);
  assert.doesNotMatch(m.htmlContent, /<b>unclear/);
  assert.match(m.textContent, /Asha: 4 out of 5, Too hard/);
  assert.match(m.attachment[0].name, /^Fire-safety-\d+-results\.xlsx$/);
  const files = unzip(Buffer.from(m.attachment[0].content, 'base64'));
  assert.match(files['xl/workbook.xml'], /Summary.*Results.*Feedback.*Answers.*Questions/);
  assert.match(files['xl/worksheets/sheet2.xml'], /Asha.*Yes.*Passed.*<v>50<\/v>.*Ben.*No/s);
  assert.match(files['xl/worksheets/sheet3.xml'], /t="inlineStr"><is><t xml:space="preserve">=1\+1 &lt;b&gt;/);
});

test('a failed report is sent on the next run', async () => {
  const { end } = await setup();
  failNext = true;
  await sweep(end + 1000);
  assert.equal(sent.length, 2);
  await sweep(end + 2000);
  assert.equal(sent.length, 3);
});

test('extending the due date sends a fresh report for the new date', async () => {
  const { quiz, end } = await setup();
  await sweep(end + 1000); sent.length = 0;
  const later = daysFromNow(6);
  await S.assignQuiz(mid, quiz.id, { everyone: true, due_date: later });
  await sweep(end + 2000);
  assert.equal(to('boss').length, 0);
  await sweep(T.deadlineOf(later) + 1000);
  assert.equal(to('boss').length, 1);
});

test('submitting late, after the reports went out, sends corrected ones', async () => {
  const { quiz, asha, asg, end } = await setup();
  const t = await S.startAttempt(asha, asg.id);
  await sweep(end + 1000); sent.length = 0;
  await S.submitAttempt(asha, t.attempt_id, { [quiz.questions[0].id]: 0, [quiz.questions[1].id]: 1 });
  await sweep(end + 2000);
  assert.match(to('asha')[0].subject, /100%/);
  assert.equal(to('boss').length, 1);
  assert.equal(to('ben').length, 0);
});

test('drafts, long-closed quizzes and the test account get no reports', async () => {
  const { quiz, end } = await setup();
  await S.setStatus(mid, quiz.id, false);
  await sweep(end + 1000);
  await S.setStatus(mid, quiz.id, true);
  await sweep(end + 9 * 864e5);
  assert.equal(sent.length, 0);
  await D.query(`update managers set email='demo@upskilldesk.app' where id=$1`, [mid]);
  await sweep(end + 1000);
  await D.query(`update managers set email='boss@test.dev' where id=$1`, [mid]);
  assert.equal(to('demo').length, 0);
  assert.equal(sent.length, 2);
});

test('200 closed assignments do not block new invites', async () => {
  const { quiz } = await setup();
  await D.query(`insert into employees(manager_id, name, email, token) select $1, 'Old ' || g, 'old' || g || '@test.dev', 'old-token-' || g from generate_series(1, 210) g`, [mid]);
  await D.query('delete from assignments');
  await D.query(`insert into assignments(quiz_id, employee_id, due_date) select $1, id, '2020-01-01' from employees where name like 'Old%'`, [quiz.id]);
  await S.assignQuiz(mid, quiz.id, { emails: [`ben${n}@test.dev`], due_date: daysFromNow(2) });
  await sweep(Date.now());
  assert.equal(to('ben').length, 1);
  assert.equal(to('old').length, 0);
});

test('feedback needs a submitted quiz and a rating from 1 to 5, and can be changed', async () => {
  const { quiz, asha, asg, submit } = await setup();
  await assert.rejects(S.saveFeedback(asha, asg.id, { rating: 5 }), /Take the quiz first/);
  await submit();
  await assert.rejects(S.saveFeedback(asha, asg.id, { rating: 6 }), /1 to 5/);
  const stamp = await S.changeStamp(mid);
  await S.saveFeedback(asha, asg.id, { rating: 2, difficulty: 'nonsense' });
  assert.notEqual(await S.changeStamp(mid), stamp, 'open manager pages refresh');
  await S.saveFeedback(asha, asg.id, { rating: 5, difficulty: 'right', comment: 'Good' });
  const f = S.feedbackSummary((await S.results(mid, quiz.id)).people);
  assert.equal(f.average, 5);
  assert.equal(f.received, 1);
});

test('nobody can leave feedback on someone else’s assignment', async () => {
  const { asg, submit } = await setup();
  await submit();
  const ben = await D.one('select * from employees where email=$1', [`ben${n}@test.dev`]);
  await assert.rejects(S.saveFeedback(ben, asg.id, { rating: 1 }), /not found/i);
});

test('upgrading marks quizzes that already closed as reported', async () => {
  const { quiz } = await setup();
  await D.query('alter table assignments drop column reported_at, drop column manager_report_at');
  await D.query('update assignments set due_date=$1', [daysFromNow(-3)]);
  await D.migrate(); // what a deploy does
  await sweep(Date.now());
  assert.equal(sent.length, 0);
  assert.ok((await quizReport(mid, quiz.id)).people.every((p) => p.reported_at));
});
