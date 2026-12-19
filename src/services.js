// All business rules live here. The web app and the MCP tools both call these,
// so Claude and a person editing in the app always get the same behaviour.
import crypto from 'node:crypto';
import { one, all, query, json } from './db.js';
import { today, deadlineOf } from './time.js';
import { kick } from './reminders.js';
import { mailEnabled } from './mailer.js';

export const tok = (n = 18) => crypto.randomBytes(n).toString('base64url');
export { today };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const notFound = (what) => new UserError(`${what} not found`, 404);

/* ---------- quizzes ---------- */

function normQuestion(q, i) {
  const type = ['tf', 'true_false', 'truefalse'].includes(q.type) ? 'tf' : 'mcq';
  const text = String(q.text ?? q.question ?? '').trim();
  if (!text) throw new UserError(`Question ${i + 1} has no text`);
  const options = type === 'tf'
    ? ['True', 'False']
    : (Array.isArray(q.options) ? q.options : []).map((o) => String(o).trim()).filter(Boolean);
  if (type === 'mcq' && (options.length < 2 || options.length > 6))
    throw new UserError(`Question ${i + 1} needs 2 to 6 options`);
  let c = q.correct ?? q.correct_index;
  if (c === undefined || c === null || (typeof c === 'string' && !c.trim()))
    throw new UserError(`Question ${i + 1}: pick the right answer`);
  if (typeof c === 'boolean') c = c ? 0 : 1;
  if (typeof c === 'string' && !/^\d+$/.test(c.trim())) {
    c = options.findIndex((o) => o.toLowerCase() === c.trim().toLowerCase());
  }
  c = Number(c);
  if (!Number.isInteger(c) || c < 0 || c >= options.length)
    throw new UserError(`Question ${i + 1}: the right answer must be an option number from 0 to ${options.length - 1}`);
  return { id: q.id ? Number(q.id) : null, type, text, options, correct: c, explanation: String(q.explanation ?? '').trim() };
}

function intIn(v, lo, hi, name) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new UserError(`${name} must be a whole number from ${lo} to ${hi}`);
  return n;
}

function normSettings(input, base) {
  const s = { ...base };
  if (input.title !== undefined) s.title = String(input.title).trim();
  if (input.description !== undefined) s.description = String(input.description).trim();
  if (input.summary !== undefined) s.summary = String(input.summary).trim();
  if (input.pass_mark !== undefined) s.pass_mark = intIn(input.pass_mark, 0, 100, 'Pass mark');
  if (input.max_attempts !== undefined) s.max_attempts = intIn(input.max_attempts ?? 0, 0, 20, 'Attempts allowed');
  if (input.shuffle !== undefined) s.shuffle = !!input.shuffle;
  if (input.results_after_due !== undefined) s.results_after_due = !!input.results_after_due;
  if (input.time_limit_min !== undefined)
    s.time_limit_min = input.time_limit_min === null || input.time_limit_min === '' || Number(input.time_limit_min) === 0
      ? null : intIn(input.time_limit_min, 1, 240, 'Time limit');
  if (!s.title) throw new UserError('The quiz needs a title');
  return s;
}

async function syncQuestions(quizId, qs) {
  const existing = new Set((await all('select id from questions where quiz_id=$1', [quizId])).map((r) => r.id));
  const keep = new Set();
  for (const [i, q] of qs.entries()) {
    if (q.id && existing.has(q.id)) {
      keep.add(q.id);
      const before = await one('select text, options, correct from questions where id=$1', [q.id]);
      await query('update questions set position=$2, type=$3, text=$4, options=$5::jsonb, correct=$6, explanation=$7 where id=$1',
        [q.id, i, q.type, q.text, json(q.options), q.correct, q.explanation]);
      // a rewritten question answers its "confusing" flags
      if (before.text !== q.text || JSON.stringify(before.options) !== JSON.stringify(q.options) || before.correct !== q.correct)
        await query('update flags set resolved=true where question_id=$1', [q.id]);
    } else {
      await query('insert into questions(quiz_id, position, type, text, options, correct, explanation) values($1,$2,$3,$4,$5::jsonb,$6,$7)',
        [quizId, i, q.type, q.text, json(q.options), q.correct, q.explanation]);
    }
  }
  for (const id of existing) if (!keep.has(id)) await query('delete from questions where id=$1', [id]);
}

// Re-mark submitted answers against the current answer key and pass mark, so fixing a
// wrong "right answer" corrects past results. Only questions the person actually saw count:
// questions added later are left out, deleted ones drop out.
async function regradeQuiz(quizId) {
  const quiz = await one('select pass_mark from quizzes where id=$1', [quizId]);
  const key = new Map((await all('select id, correct from questions where quiz_id=$1', [quizId])).map((q) => [q.id, q.correct]));
  const atts = await all(`select t.id, t.answers, t.score, t.correct_count, t.total, t.passed from attempts t
    join assignments a on a.id=t.assignment_id where a.quiz_id=$1 and t.submitted_at is not null`, [quizId]);
  for (const t of atts) {
    const graded = (Array.isArray(t.answers) ? t.answers : []).filter((g) => key.has(g.q))
      .map((g) => ({ ...g, ok: g.c !== null && g.c === key.get(g.q) }));
    if (!graded.length) continue; // the whole quiz was replaced: keep the old result
    const right = graded.filter((g) => g.ok).length;
    const total = graded.length;
    const score = Math.round((right / total) * 100);
    const passed = score >= quiz.pass_mark;
    if (score === t.score && right === t.correct_count && total === t.total && passed === t.passed
      && JSON.stringify(graded) === JSON.stringify(t.answers)) continue;
    await query('update attempts set score=$2, correct_count=$3, total=$4, passed=$5, answers=$6::jsonb where id=$1',
      [t.id, score, right, total, passed, json(graded)]);
  }
}

export async function createQuiz(mid, input) {
  const s = normSettings(input, { title: '', description: '', summary: '', pass_mark: 70, max_attempts: 0, shuffle: false, time_limit_min: null, results_after_due: true });
  const qs = (input.questions || []).map(normQuestion);
  const status = input.publish ? 'live' : 'draft';
  if (status === 'live' && !qs.length) throw new UserError('A quiz needs at least one question before it can go live');
  const quiz = await one(`insert into quizzes(manager_id, title, description, summary, pass_mark, max_attempts, shuffle, time_limit_min, status, results_after_due)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
  [mid, s.title, s.description, s.summary, s.pass_mark, s.max_attempts, s.shuffle, s.time_limit_min, status, s.results_after_due]);
  await syncQuestions(quiz.id, qs.map((q) => ({ ...q, id: null })));
  if (status === 'live') kick();
  return getQuiz(mid, quiz.id);
}

export async function getQuiz(mid, id) {
  const quiz = await one('select * from quizzes where id=$1 and manager_id=$2', [Number(id), mid]);
  if (!quiz) throw notFound('Quiz');
  quiz.questions = await all('select id, type, text, options, correct, explanation from questions where quiz_id=$1 order by position, id', [quiz.id]);
  return quiz;
}

export async function updateQuiz(mid, id, input) {
  const cur = await getQuiz(mid, id);
  const s = normSettings(input, cur);
  let qs = null;
  if (Array.isArray(input.questions)) {
    qs = input.questions.map(normQuestion);
    if (cur.status === 'live' && !qs.length) throw new UserError('A live quiz needs at least one question');
  }
  await query(`update quizzes set title=$2, description=$3, summary=$4, pass_mark=$5, max_attempts=$6, shuffle=$7,
    time_limit_min=$8, results_after_due=$9, updated_at=now() where id=$1`,
  [cur.id, s.title, s.description, s.summary, s.pass_mark, s.max_attempts, s.shuffle, s.time_limit_min, s.results_after_due]);
  if (qs) await syncQuestions(cur.id, qs);
  await regradeQuiz(cur.id);
  return getQuiz(mid, cur.id);
}

export async function updateQuestion(mid, qid, input) {
  const q = await one(`select q.* from questions q join quizzes z on z.id=q.quiz_id where q.id=$1 and z.manager_id=$2`, [Number(qid), mid]);
  if (!q) throw notFound('Question');
  const quiz = await getQuiz(mid, q.quiz_id);
  const merged = { ...q, ...input, id: q.id };
  if (input.type === 'tf' && input.correct === undefined) merged.correct = 0;
  const nq = normQuestion(merged, quiz.questions.findIndex((x) => x.id === q.id));
  await syncQuestions(quiz.id, quiz.questions.map((x) => (x.id === q.id ? nq : x)));
  await regradeQuiz(quiz.id);
  return (await getQuiz(mid, quiz.id)).questions.find((x) => x.id === q.id);
}

export async function setStatus(mid, id, live) {
  const quiz = await getQuiz(mid, id);
  if (live && !quiz.questions.length) throw new UserError('Add at least one question before going live');
  await query('update quizzes set status=$2, updated_at=now() where id=$1', [quiz.id, live ? 'live' : 'draft']);
  if (live) kick();
  return { ...quiz, status: live ? 'live' : 'draft' };
}

export async function duplicateQuiz(mid, id) {
  const q = await getQuiz(mid, id);
  return createQuiz(mid, { ...q, title: `${q.title} (copy)`, publish: false });
}

export async function deleteQuiz(mid, id) {
  const q = await getQuiz(mid, id);
  await query('delete from quizzes where id=$1', [q.id]);
  return { deleted: q.title };
}

/* ---------- team ---------- */

async function deptId(mid, name) {
  name = String(name || '').trim();
  if (!name) return null;
  await query('insert into departments(manager_id, name) values($1,$2) on conflict do nothing', [mid, name]);
  return (await one('select id from departments where manager_id=$1 and name=$2', [mid, name])).id;
}

export async function addEmployees(mid, list) {
  const out = { added: [], updated: [], errors: [] };
  for (const [i, p] of (list || []).entries()) {
    const name = String(p.name || '').trim();
    const email = String(p.email || '').trim().toLowerCase();
    if (!name || !EMAIL.test(email)) { out.errors.push(`Row ${i + 1}: needs a name and a valid email`); continue; }
    const d = await deptId(mid, p.department);
    const ex = await one('select id, active from employees where manager_id=$1 and email=$2', [mid, email]);
    if (ex) {
      await query('update employees set name=$2, department_id=coalesce($3, department_id), active=true where id=$1', [ex.id, name, d]);
      out.updated.push(email);
    } else {
      await query('insert into employees(manager_id, department_id, name, email, token) values($1,$2,$3,$4,$5)', [mid, d, name, email, tok()]);
      out.added.push(email);
    }
  }
  return out;
}

export async function updateEmployee(mid, id, input) {
  const e = await one('select * from employees where id=$1 and manager_id=$2 and active', [Number(id), mid]);
  if (!e) throw notFound('Staff member');
  const d = input.department !== undefined ? await deptId(mid, input.department) : e.department_id;
  const name = input.name !== undefined ? String(input.name).trim() : e.name;
  if (!name) throw new UserError('Name is required');
  await query('update employees set name=$2, department_id=$3 where id=$1', [e.id, name, d]);
  return { ok: true };
}

export async function removeEmployee(mid, idOrEmail) {
  const key = String(idOrEmail).trim().toLowerCase();
  const e = await one('select id, name, email from employees where manager_id=$1 and active and (email=$2 or id::text=$2)', [mid, key]);
  if (!e) throw notFound('Staff member');
  // a new token means every link they had stops working
  await query('update employees set active=false, token=$2, password_hash=null where id=$1', [e.id, tok()]);
  await query('delete from staff_sessions where employee_id=$1', [e.id]); // and their login stops working
  // drop departments nobody is in any more, so old names don't linger as suggestions
  await query(`delete from departments d where d.manager_id=$1
    and not exists (select 1 from employees x where x.department_id=d.id and x.active)`, [mid]);
  return { removed: e.email };
}

export async function listTeam(mid) {
  return all(`select e.id, e.name, e.email, e.token, d.name as department, (e.password_hash is not null) as has_login,
      (select count(*)::int from assignments a where a.employee_id=e.id) as assigned,
      (select count(distinct a.id)::int from assignments a join attempts t on t.assignment_id=a.id where a.employee_id=e.id and t.passed) as passed
    from employees e left join departments d on d.id=e.department_id
    where e.manager_id=$1 and e.active order by d.name nulls last, e.name`, [mid]);
}

export async function listDepartments(mid) {
  return all(`select d.id, d.name, count(e.id)::int as people from departments d
    left join employees e on e.department_id=d.id and e.active
    where d.manager_id=$1 group by d.id order by d.name`, [mid]);
}

/* ---------- assignments and results ---------- */

export async function assignQuiz(mid, quizId, { emails, employee_ids, departments, everyone, due_date } = {}) {
  const quiz = await getQuiz(mid, quizId);
  if (due_date && !DATE.test(due_date)) throw new UserError('Due date must look like 2026-12-31');
  const ids = new Set();
  const add = (rows) => rows.forEach((r) => ids.add(r.id));
  if (everyone) add(await all('select id from employees where manager_id=$1 and active', [mid]));
  if (departments?.length)
    add(await all(`select e.id from employees e join departments d on d.id=e.department_id
      where e.manager_id=$1 and e.active and lower(d.name) = any($2::text[])`, [mid, departments.map((d) => String(d).toLowerCase())]));
  if (emails?.length)
    add(await all('select id from employees where manager_id=$1 and active and email = any($2::text[])', [mid, emails.map((e) => String(e).toLowerCase())]));
  if (employee_ids?.length)
    add(await all('select id from employees where manager_id=$1 and active and id = any($2::int[])', [mid, employee_ids.map(Number)]));
  if (!ids.size) throw new UserError('Nobody matched. Add staff to the team first, or check the names of departments and emails.');
  for (const eid of ids)
    await query(`insert into assignments(quiz_id, employee_id, due_date) values($1,$2,$3)
      on conflict (quiz_id, employee_id) do update set due_date=coalesce(excluded.due_date, assignments.due_date),
        ${['reminded_at', 'reported_at', 'manager_report_at'].map((c) => `${c}=case when excluded.due_date is distinct from assignments.due_date and excluded.due_date is not null then null else assignments.${c} end`).join(', ')}`,
    [quiz.id, eid, due_date || null]);
  kick();
  const live = quiz.status === 'live';
  return {
    quiz: quiz.title, assigned: ids.size, due_date: due_date || null, live,
    email: !mailEnabled() ? 'Email is off: share each person\'s link yourself.'
      : live ? 'Each person is emailed their private link now, plus a reminder 12 hours before the due date if they haven\'t passed. After the due date each person gets their result, and you get everyone\'s marks and feedback with an Excel file.'
        : 'Invites are emailed when the quiz is published.',
  };
}

async function ownedAssignment(mid, aid) {
  const a = await one(`select a.* from assignments a join quizzes z on z.id=a.quiz_id where a.id=$1 and z.manager_id=$2`, [Number(aid), mid]);
  if (!a) throw notFound('Assignment');
  return a;
}
export async function setDue(mid, aid, due) {
  const a = await ownedAssignment(mid, aid);
  if (due && !DATE.test(due)) throw new UserError('Due date must look like 2026-12-31');
  await query(`update assignments set due_date=$2, ${['reminded_at', 'reported_at', 'manager_report_at'].map((c) => `${c}=case when due_date is distinct from $2 then null else ${c} end`).join(', ')} where id=$1`, [a.id, due || null]);
  kick();
  return { ok: true };
}
export async function unassign(mid, aid) {
  const a = await ownedAssignment(mid, aid);
  await query('delete from assignments where id=$1', [a.id]);
  return { ok: true };
}

export function statusOf(r) {
  if (r.passed) return 'passed';
  if (r.due_date && r.due_date < today()) return 'overdue';
  return r.tries > 0 ? 'failed' : 'not_started';
}

// One row for each assignment, with its attempts folded in.
async function assignmentRows(mid, { quizId, employeeId } = {}) {
  const where = ['z.manager_id=$1', 'e.active'];
  const params = [mid];
  if (quizId) { params.push(Number(quizId)); where.push(`a.quiz_id=$${params.length}`); }
  if (employeeId) { params.push(Number(employeeId)); where.push(`a.employee_id=$${params.length}`); }
  const rows = await all(`select a.id, a.quiz_id, z.title as quiz, z.status as quiz_status, z.results_after_due, a.due_date, a.invited_at, a.reminded_at, a.reported_at, a.manager_report_at,
      f.rating, f.difficulty, f.comment, f.updated_at as feedback_at,
      e.id as employee_id, e.name, e.email, e.token, d.name as department,
      coalesce(max(t.score) filter (where t.submitted_at is not null), -1)::int as best,
      count(t.submitted_at)::int as tries,
      coalesce(bool_or(t.passed), false) as passed,
      min(t.submitted_at) filter (where t.passed) as passed_at,
      max(t.submitted_at) as last_at,
      min(t.id) filter (where t.passed) as pass_attempt
    from assignments a join quizzes z on z.id=a.quiz_id join employees e on e.id=a.employee_id
    left join departments d on d.id=e.department_id left join attempts t on t.assignment_id=a.id
    left join feedback f on f.assignment_id=a.id
    where ${where.join(' and ')} group by a.id, z.id, e.id, d.name, f.id order by e.name`, params);
  return rows.map((r) => ({ ...r, best: r.best < 0 ? null : r.best, status: statusOf(r) }));
}

const tally = (rows) => {
  const c = { assigned: rows.length, submitted: 0, passed: 0, failed: 0, not_started: 0, overdue: 0 };
  rows.forEach((r) => { c[r.status]++; if (r.tries > 0) c.submitted++; });
  c.completion = rows.length ? Math.round((c.passed / rows.length) * 100) : 0;
  return c;
};

export async function results(mid, quizId) {
  const quiz = await getQuiz(mid, quizId);
  const rows = await assignmentRows(mid, { quizId: quiz.id });
  return { quiz: { id: quiz.id, title: quiz.title, status: quiz.status, pass_mark: quiz.pass_mark }, totals: tally(rows), people: rows };
}

export async function questionStats(mid, quizId) {
  const quiz = await getQuiz(mid, quizId);
  const atts = await all(`select t.answers from attempts t join assignments a on a.id=t.assignment_id
    where a.quiz_id=$1 and t.submitted_at is not null`, [quiz.id]);
  const flags = await openFlags(mid, quiz.id);
  const stats = quiz.questions.map((q, i) => {
    let answered = 0, wrong = 0;
    const picks = q.options.map(() => 0);
    for (const t of atts) {
      const a = (t.answers || []).find((x) => x.q === q.id);
      if (!a) continue;
      answered++;
      if (!a.ok) wrong++;
      if (a.c != null && picks[a.c] !== undefined) picks[a.c]++;
    }
    let commonWrong = null;
    picks.forEach((n, k) => { if (k !== q.correct && n > 0 && (!commonWrong || n > commonWrong.count)) commonWrong = { option: q.options[k], count: n }; });
    return {
      id: q.id, number: i + 1, text: q.text, options: q.options, correct: q.options[q.correct],
      answered, wrong, wrong_pct: answered ? Math.round((wrong / answered) * 100) : 0,
      most_common_wrong_answer: commonWrong,
      flags: flags.filter((f) => f.question_id === q.id).map((f) => ({ id: f.id, note: f.note, by: f.by, at: f.created_at })),
    };
  });
  return { quiz: { id: quiz.id, title: quiz.title }, submitted_attempts: atts.length, questions: stats.sort((a, b) => b.wrong_pct - a.wrong_pct || b.flags.length - a.flags.length) };
}

export async function openFlags(mid, quizId) {
  const params = [mid];
  let extra = '';
  if (quizId) { params.push(Number(quizId)); extra = 'and z.id=$2'; }
  return all(`select f.id, f.question_id, f.note, f.created_at, q.text as question, z.id as quiz_id, z.title as quiz, e.name as by
    from flags f join questions q on q.id=f.question_id join quizzes z on z.id=q.quiz_id
    left join employees e on e.id=f.employee_id
    where z.manager_id=$1 and not f.resolved ${extra} order by f.created_at desc`, params);
}

export async function resolveFlag(mid, fid) {
  const f = await one(`select f.id from flags f join questions q on q.id=f.question_id join quizzes z on z.id=q.quiz_id
    where f.id=$1 and z.manager_id=$2`, [Number(fid), mid]);
  if (!f) throw notFound('Flag');
  await query('update flags set resolved=true where id=$1', [f.id]);
  return { ok: true };
}

export async function listQuizzes(mid) {
  const quizzes = await all(`select z.id, z.title, z.status, z.pass_mark, z.updated_at,
      (select count(*)::int from questions q where q.quiz_id=z.id) as questions
    from quizzes z where z.manager_id=$1 order by z.updated_at desc`, [mid]);
  const rows = await assignmentRows(mid);
  const flags = await openFlags(mid);
  return quizzes.map((z) => ({ ...z, ...tally(rows.filter((r) => r.quiz_id === z.id)), open_flags: flags.filter((f) => f.quiz_id === z.id).length }));
}

// A short fingerprint of everything the manager pages show. It changes when staff start or submit a
// quiz, flag a question, or when Claude or another tab edits quizzes, staff or assignments, so open
// manager pages can tell they're out of date.
export async function changeStamp(mid) {
  const r = await one(`select
      (select count(*) || '.' || coalesce(max(extract(epoch from coalesce(t.submitted_at, t.started_at)))::text, '')
         from attempts t join assignments a on a.id=t.assignment_id join quizzes z on z.id=a.quiz_id where z.manager_id=$1) as att,
      (select count(*) || '.' || coalesce(max(extract(epoch from updated_at))::text, '') || '.' || string_agg(status, '' order by id) from quizzes where manager_id=$1) as qz,
      (select count(*) || '.' || coalesce(sum(id), 0) || '.' || count(*) filter (where password_hash is not null) from employees where manager_id=$1 and active) as emp,
      (select count(*) || '.' || coalesce(sum(a.id), 0) || '.' || coalesce(string_agg(coalesce(a.due_date, '-'), ',' order by a.id), '')
          || '.' || count(a.invited_at) || '.' || count(a.reminded_at) || '.' || count(a.reported_at) || '.' || count(a.manager_report_at)
         from assignments a join quizzes z on z.id=a.quiz_id where z.manager_id=$1) as asg,
      (select count(*) filter (where not f.resolved) || '.' || count(*) from flags f join questions q on q.id=f.question_id join quizzes z on z.id=q.quiz_id where z.manager_id=$1) as fl,
      (select count(*) || '.' || coalesce(max(extract(epoch from f.updated_at))::text, '') from feedback f join assignments a on a.id=f.assignment_id join quizzes z on z.id=a.quiz_id where z.manager_id=$1) as fb`, [mid]);
  return crypto.createHash('sha1').update(Object.values(r).join('|')).digest('base64url').slice(0, 16);
}

export async function overview(mid) {
  const quizzes = await listQuizzes(mid);
  const rows = (await assignmentRows(mid)).filter((r) => r.quiz_status === 'live');
  const byDept = {};
  rows.forEach((r) => { (byDept[r.department || 'No department'] ||= []).push(r); });
  const departments = Object.entries(byDept).map(([name, rs]) => ({ name, ...tally(rs) })).sort((a, b) => a.completion - b.completion);
  return {
    totals: tally(rows),
    quizzes,
    departments,
    behind: departments.find((d) => d.completion < 100) || null,
    open_flags: (await openFlags(mid)).length,
    team_size: (await one('select count(*)::int as n from employees where manager_id=$1 and active', [mid])).n,
  };
}

export async function overdue(mid, base) {
  const soon = today(Date.now() + 3 * 864e5);
  const rows = (await assignmentRows(mid)).filter((r) => r.quiz_status === 'live' && !r.passed && r.due_date && r.due_date <= soon);
  return rows.map((r) => ({
    name: r.name, email: r.email, department: r.department, quiz: r.quiz, due_date: r.due_date,
    state: r.status === 'overdue' ? 'overdue' : 'due soon', tries: r.tries, best_score: r.best,
    link: `${base}/t/${r.token}`,
  }));
}

export async function report(mid, dept) {
  let rows = await assignmentRows(mid);
  if (dept) rows = rows.filter((r) => (r.department || '') === dept);
  return rows;
}

/* ---------- staff side (identified only by their private token) ---------- */

export async function staffByToken(token) {
  if (!token || token.length < 10) return null;
  return one(`select e.id, e.name, e.email, e.manager_id, e.token, (e.password_hash is not null) as has_password, m.company from employees e join managers m on m.id=e.manager_id
    where e.token=$1 and e.active`, [token]);
}

export async function myTrainings(emp) {
  const rows = (await assignmentRows(emp.manager_id, { employeeId: emp.id })).filter((r) => r.quiz_status === 'live');
  if (!rows.length) return rows;
  const meta = new Map((await all(`select z.id, z.pass_mark, z.time_limit_min, z.max_attempts,
      (select count(*) from questions q where q.quiz_id=z.id)::int as questions
    from quizzes z where z.id = any($1::int[])`, [rows.map((r) => r.quiz_id)])).map((m) => [m.id, m]));
  return rows.map((r) => {
    const m = meta.get(r.quiz_id) || {};
    return { ...r, pass_mark: m.pass_mark, time_limit_min: m.time_limit_min, max_attempts: m.max_attempts, questions: m.questions ?? 0 };
  });
}

// Staff see their score and answers only once the due date has ended (if the quiz says so).
// Managers always see results straight away.
export const resultsHeld = (row) => !!(row.results_after_due && row.due_date && Date.now() < deadlineOf(row.due_date));

// What a staff member may see about one assignment: while results are held, nothing about scores.
export function staffView(row) {
  if (resultsHeld(row) && row.tries > 0) return { ...row, status: 'submitted', best: null, passed: false, pass_attempt: null, held: true };
  return { ...row, held: false };
}

export async function staffAssignment(emp, aid) {
  const r = (await myTrainings(emp)).find((x) => x.id === Number(aid));
  if (!r) throw notFound('Training');
  const quiz = await getQuiz(emp.manager_id, r.quiz_id);
  let block = null;
  if (resultsHeld(r) && r.tries > 0) block = 'submitted';
  else if (r.passed) block = 'passed';
  else if (r.status === 'overdue') block = 'closed';
  else if (quiz.max_attempts && r.tries >= quiz.max_attempts) block = 'no_tries';
  return { row: r, quiz, block, tries_left: quiz.max_attempts ? Math.max(0, quiz.max_attempts - r.tries) : null };
}

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export async function startAttempt(emp, aid) {
  const { row, quiz, block } = await staffAssignment(emp, aid);
  if (block) throw new UserError({ passed: 'You already passed this one.', closed: 'This quiz closed on its due date. Ask your manager to extend it.', no_tries: 'You have used all your attempts. Ask your manager for another.', submitted: 'You already submitted this one. Your result appears after the due date.' }[block], 403);
  const att = await one('insert into attempts(assignment_id) values($1) returning id, started_at', [row.id]);
  let qs = quiz.questions.map((q) => ({ id: q.id, type: q.type, text: q.text, options: q.options.map((text, i) => ({ i, text })) }));
  if (quiz.shuffle) qs = shuffle(qs).map((q) => (q.type === 'tf' ? q : { ...q, options: shuffle(q.options) }));
  return { attempt_id: att.id, time_limit_min: quiz.time_limit_min, questions: qs };
}

export async function submitAttempt(emp, attemptId, answers = {}) {
  const att = await one(`select t.*, a.quiz_id, a.due_date, z.results_after_due from attempts t join assignments a on a.id=t.assignment_id
    join quizzes z on z.id=a.quiz_id where t.id=$1 and a.employee_id=$2`, [Number(attemptId), emp.id]);
  if (!att) throw notFound('Attempt');
  if (att.submitted_at) throw new UserError('This attempt was already submitted');
  const quiz = await getQuiz(emp.manager_id, att.quiz_id);
  const graded = quiz.questions.map((q) => {
    const raw = answers[q.id];
    const c = raw === undefined || raw === null || raw === '' ? null : Number(raw);
    return { q: q.id, c, ok: c === q.correct };
  });
  const right = graded.filter((g) => g.ok).length;
  const total = graded.length;
  const score = total ? Math.round((right / total) * 100) : 0;
  const passed = score >= quiz.pass_mark;
  await query('update attempts set submitted_at=now(), score=$2, correct_count=$3, total=$4, passed=$5, answers=$6::jsonb where id=$1',
    [att.id, score, right, total, passed, json(graded)]);
  // Started before the deadline but submitted after the reports went out: send corrected ones.
  await query('update assignments set reported_at=null, manager_report_at=null where id=$1 and (reported_at is not null or manager_report_at is not null)', [att.assignment_id]);
  if (resultsHeld(att)) return { attempt_id: att.id, held: true, due_date: att.due_date };
  return {
    attempt_id: att.id, score, right, total, passed, pass_mark: quiz.pass_mark,
    review: quiz.questions.map((q, i) => ({ id: q.id, text: q.text, options: q.options, correct: q.correct, yours: graded[i].c, ok: graded[i].ok, explanation: q.explanation })),
  };
}

// The staff member's best submitted attempt, question by question (shown once results are visible).
export async function staffReview(emp, row) {
  const t = await one(`select id, score, correct_count, total, passed, answers from attempts
    where assignment_id=$1 and submitted_at is not null order by score desc, submitted_at desc limit 1`, [row.id]);
  if (!t) return null;
  const quiz = await getQuiz(emp.manager_id, row.quiz_id);
  const by = Object.fromEntries((t.answers || []).map((g) => [g.q, g]));
  return {
    attempt_id: t.id, score: t.score, right: t.correct_count, total: t.total, passed: t.passed, pass_mark: quiz.pass_mark,
    review: quiz.questions.map((q) => ({ id: q.id, text: q.text, options: q.options, correct: q.correct,
      yours: by[q.id]?.c ?? null, ok: !!by[q.id]?.ok, explanation: q.explanation })),
  };
}

export async function flagQuestion(emp, qid, note) {
  const ok = await one(`select q.id from questions q join assignments a on a.quiz_id=q.quiz_id where q.id=$1 and a.employee_id=$2`, [Number(qid), emp.id]);
  if (!ok) throw notFound('Question');
  await query('insert into flags(question_id, employee_id, note) values($1,$2,$3)', [ok.id, emp.id, String(note || '').trim().slice(0, 500)]);
  return { ok: true };
}

export const DIFFICULTY = { easy: 'Too easy', right: 'About right', hard: 'Too hard' };

// What someone thought of a quiz. One per assignment; sending it again replaces it.
export async function saveFeedback(emp, aid, { rating, difficulty, comment } = {}) {
  const { row } = await staffAssignment(emp, aid);
  if (!row.tries) throw new UserError('Take the quiz first, then tell us how it was.');
  const n = intIn(rating, 1, 5, 'Rating');
  const d = Object.hasOwn(DIFFICULTY, difficulty) ? difficulty : '';
  const c = String(comment ?? '').trim().slice(0, 1000);
  await query(`insert into feedback(assignment_id, rating, difficulty, comment) values($1,$2,$3,$4)
    on conflict (assignment_id) do update set rating=excluded.rating, difficulty=excluded.difficulty, comment=excluded.comment, updated_at=now()`, [row.id, n, d, c]);
  return { rating: n, difficulty: d, comment: c };
}

// people: rows from results()
export function feedbackSummary(people) {
  const given = people.filter((p) => p.rating);
  return {
    received: given.length,
    average: given.length ? Math.round((given.reduce((a, p) => a + p.rating, 0) / given.length) * 10) / 10 : null,
    ratings: [5, 4, 3, 2, 1].map((n) => ({ rating: n, count: given.filter((p) => p.rating === n).length })),
    difficulty: Object.keys(DIFFICULTY).map((k) => ({ label: DIFFICULTY[k], count: given.filter((p) => p.difficulty === k).length })),
  };
}

export async function certificate(emp, attemptId, { manager = false } = {}) {
  const c = await one(`select t.id, t.score, t.submitted_at, z.title as quiz, z.results_after_due, a.due_date, e.name, m.company
    from attempts t join assignments a on a.id=t.assignment_id join quizzes z on z.id=a.quiz_id
    join employees e on e.id=a.employee_id join managers m on m.id=e.manager_id
    where t.id=$1 and e.id=$2 and t.passed`, [Number(attemptId), emp.id]);
  if (!c || (!manager && resultsHeld(c))) return null;
  return c;
}
