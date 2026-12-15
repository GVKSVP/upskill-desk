// Business rules shared by the MCP tools and the web app.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { freshDbEnv, daysFromNow } from './helpers.js';

freshDbEnv();
const D = await import('../src/db.js');
const S = await import('../src/services.js');

let mid, n = 0;
before(async () => {
  await D.initDb();
  mid = (await D.one(`insert into managers(email, name, company, password_hash, api_key)
    values('boss@test.dev', 'Boss', 'Acme', 'x', 'key-test') returning id`)).id;
});

// A live quiz assigned to one new staff member; returns what the tests need.
async function setup({ questions, ...settings }) {
  n++;
  const email = `staff${n}@test.dev`;
  const quiz = await S.createQuiz(mid, { title: `Quiz ${n}`, publish: true, questions, ...settings });
  await S.addEmployees(mid, [{ name: `Staff ${n}`, email }]);
  await S.assignQuiz(mid, quiz.id, { emails: [email], due_date: settings.due ?? daysFromNow(7) });
  const emp = await D.one('select * from employees where email=$1', [email]);
  const asg = await D.one('select id from assignments where employee_id=$1', [emp.id]);
  return { quiz, emp, asg };
}
const attemptOf = (id) => D.one('select score, correct_count, total, passed from attempts where id=$1', [id]);

const TWO = [
  { text: 'Where do fire exits lead?', options: ['Outside', 'The basement'], correct: 0 },
  { text: 'Who do you call first?', options: ['Your manager', 'Emergency services'], correct: 1 },
];

test('a question must have a right answer', async () => {
  await assert.rejects(
    S.createQuiz(mid, { title: 'Broken', questions: [{ text: 'Pick one', options: ['a', 'b'] }] }),
    /pick the right answer/,
  );
});

test('a right answer can be given as the option text', async () => {
  const q = await S.createQuiz(mid, { title: 'By text', questions: [{ text: 'Colour of the sky?', options: ['Green', 'Blue'], correct: 'blue' }] });
  assert.equal(q.questions[0].correct, 1);
});

test('submitting grades against the answer key and pass mark', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO, pass_mark: 50, results_after_due: false });
  const att = await S.startAttempt(emp, asg.id);
  const [q1, q2] = quiz.questions;
  const r = await S.submitAttempt(emp, att.attempt_id, { [q1.id]: 0, [q2.id]: 0 });
  assert.equal(r.score, 50);
  assert.equal(r.right, 1);
  assert.equal(r.passed, true);
  await assert.rejects(S.submitAttempt(emp, att.attempt_id, {}), /already submitted/);
});

test('fixing a wrong answer key re-grades past submissions', async () => {
  const { quiz, emp, asg } = await setup({ questions: [{ text: 'Q', options: ['wrong', 'right'], correct: 0 }] });
  const att = await S.startAttempt(emp, asg.id);
  const [q1] = quiz.questions;
  await S.submitAttempt(emp, att.attempt_id, { [q1.id]: 1 });
  assert.deepEqual(await attemptOf(att.attempt_id), { score: 0, correct_count: 0, total: 1, passed: false });

  await S.updateQuestion(mid, q1.id, { correct: 1 }); // the way Claude fixes it
  assert.deepEqual(await attemptOf(att.attempt_id), { score: 100, correct_count: 1, total: 1, passed: true });

  const cur = await S.getQuiz(mid, quiz.id); // the way the web editor saves
  cur.questions[0].correct = 0;
  await S.updateQuiz(mid, quiz.id, { questions: cur.questions });
  assert.equal((await attemptOf(att.attempt_id)).passed, false);
});

test('re-grading is fair: new questions do not count, a replaced quiz keeps old results', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO });
  const att = await S.startAttempt(emp, asg.id);
  const [q1, q2] = quiz.questions;
  await S.submitAttempt(emp, att.attempt_id, { [q1.id]: 0, [q2.id]: 1 });

  const cur = await S.getQuiz(mid, quiz.id);
  await S.updateQuiz(mid, quiz.id, { questions: [...cur.questions, { text: 'Added later', options: ['a', 'b'], correct: 0 }] });
  assert.deepEqual(await attemptOf(att.attempt_id), { score: 100, correct_count: 2, total: 2, passed: true });

  await S.updateQuiz(mid, quiz.id, { questions: [{ text: 'Brand new quiz', options: ['a', 'b'], correct: 1 }] });
  assert.equal((await attemptOf(att.attempt_id)).score, 100);
});

test('changing the pass mark re-grades pass or fail', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO, pass_mark: 50 });
  const att = await S.startAttempt(emp, asg.id);
  const [q1, q2] = quiz.questions;
  await S.submitAttempt(emp, att.attempt_id, { [q1.id]: 0, [q2.id]: 0 });
  assert.equal((await attemptOf(att.attempt_id)).passed, true);
  await S.updateQuiz(mid, quiz.id, { pass_mark: 80 });
  assert.equal((await attemptOf(att.attempt_id)).passed, false);
});

test('staff do not see their score until the due date ends', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO, results_after_due: true, due: daysFromNow(3) });
  const att = await S.startAttempt(emp, asg.id);
  const r = await S.submitAttempt(emp, att.attempt_id, Object.fromEntries(quiz.questions.map((q) => [q.id, q.correct])));
  assert.equal(r.held, true);
  assert.equal(r.score, undefined);
  const [row] = (await S.myTrainings(emp)).filter((x) => x.id === asg.id).map(S.staffView);
  assert.equal(row.status, 'submitted');
  assert.equal(row.best, null);
  await assert.rejects(S.startAttempt(emp, asg.id), /already submitted/);
});

test('the dashboard counts submissions separately from passes', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO, pass_mark: 100 });
  const att = await S.startAttempt(emp, asg.id);
  await S.submitAttempt(emp, att.attempt_id, { [quiz.questions[0].id]: 1 });
  const row = (await S.listQuizzes(mid)).find((q) => q.id === quiz.id);
  assert.equal(row.assigned, 1);
  assert.equal(row.submitted, 1);
  assert.equal(row.passed, 0);
});

test('adding staff skips bad rows and updates people already on the team', async () => {
  const out = await S.addEmployees(mid, [
    { name: 'Asha', email: 'ASHA@test.dev', department: 'Sales' },
    { name: '', email: 'nobody@test.dev' },
    { name: 'No email', email: 'not-an-email' },
  ]);
  assert.deepEqual(out.added, ['asha@test.dev']);
  assert.equal(out.errors.length, 2);
  const again = await S.addEmployees(mid, [{ name: 'Asha R', email: 'asha@test.dev' }]);
  assert.deepEqual(again.updated, ['asha@test.dev']);
});

test('the change stamp moves when a staff member submits', async () => {
  const { quiz, emp, asg } = await setup({ questions: TWO });
  const before = await S.changeStamp(mid);
  const att = await S.startAttempt(emp, asg.id);
  await S.submitAttempt(emp, att.attempt_id, { [quiz.questions[0].id]: 0 });
  assert.notEqual(await S.changeStamp(mid), before);
});

test('one manager cannot read or edit another manager’s quiz', async () => {
  const other = (await D.one(`insert into managers(email, name, company, password_hash, api_key)
    values('other@test.dev', 'Other', 'Else', 'x', 'key-other') returning id`)).id;
  const q = await S.createQuiz(mid, { title: 'Private', questions: TWO });
  await assert.rejects(S.getQuiz(other, q.id), /not found/i);
  await assert.rejects(S.updateQuiz(other, q.id, { title: 'Hacked' }), /not found/i);
});
