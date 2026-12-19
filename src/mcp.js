// The MCP endpoint Claude connects to: POST /mcp/<manager's key>.
// Stateless Streamable HTTP: every request gets a fresh server bound to that manager.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import express from 'express';
import { one } from './db.js';
import * as S from './services.js';
import { mcpBearer } from './oauth.js';

const question = z.object({
  type: z.enum(['mcq', 'tf']).default('mcq').describe('mcq = multiple choice, tf = true/false'),
  text: z.string().describe('The question'),
  options: z.array(z.string()).optional().describe('2 to 6 answer options for mcq. Leave out for tf (always True, False).'),
  correct: z.number().int().describe('Index of the right option, counting from 0. For tf: 0 = True, 1 = False.'),
  explanation: z.string().optional().describe('Why the right answer is right; shown to staff after they submit.'),
});

const settings = {
  title: z.string().optional(),
  description: z.string().optional().describe('One line about what the quiz covers'),
  summary: z.string().optional().describe('Read-first lesson staff see before the questions. Plain text; blank lines split paragraphs, lines starting with "- " become bullets, "## " a heading, **bold** works.'),
  pass_mark: z.number().int().min(0).max(100).optional().describe('Percent needed to pass, default 70'),
  max_attempts: z.number().int().min(0).max(20).optional().describe('0 = unlimited'),
  shuffle: z.boolean().optional().describe('Shuffle question and option order for each person'),
  results_after_due: z.boolean().optional().describe('Default true: staff see their score and the right answers only after the due date ends (one submission). The manager always sees results immediately. false = staff see results right after submitting.'),
  time_limit_min: z.number().int().min(0).max(240).optional().describe('Minutes allowed, 0 = no limit'),
};

function buildServer(manager, base) {
  const mid = manager.id;
  const server = new McpServer({ name: 'Upskill Desk', version: '1.0.0' }, {
    instructions: `Upskill Desk turns training material into staff quizzes and tracks who passed. You (Claude) write the quizzes and messages; Upskill Desk stores them, sends each staff member a private link, grades them and keeps results.
Typical flow: create_quiz (with a read-first summary, 5-10 questions and explanations) → add_employees if needed → assign_quiz with a due date → publish_quiz. Later: get_results, get_question_stats (hardest questions and staff flags) → update_question to fix confusing ones, get_overdue to write reminder messages (the app already emails automatic reminders when email is on).
Always share the app link from the result so the manager can review and edit it. App for this account: ${base}/app`,
  });

  const out = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
  const tool = (name, cfg, fn) => server.registerTool(name, cfg, async (args) => {
    try { return out(await fn(args || {})); } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e.message || 'Something went wrong' }] };
    }
  });
  const quizLink = (id) => `${base}/app/quizzes/${id}`;
  const ro = { readOnlyHint: true, openWorldHint: false };

  tool('create_quiz', {
    title: 'Create a quiz',
    description: 'Create a training quiz from material the user gave you (a policy, handbook, SOP, guide, link or topic). Write a short read-first summary and clear questions, each with an explanation. Starts as a draft unless publish is true.',
    inputSchema: { ...settings, title: z.string(), questions: z.array(question).min(1), publish: z.boolean().optional().describe('Go live straight away') },
  }, async (a) => {
    const q = await S.createQuiz(mid, a);
    return { created: q.title, quiz_id: q.id, status: q.status, questions: q.questions.length, edit_in_app: quizLink(q.id) };
  });

  tool('list_quizzes', { title: 'List quizzes', description: 'All quizzes with status and completion numbers.', inputSchema: {}, annotations: ro },
    async () => (await S.listQuizzes(mid)).map((q) => ({ ...q, link: quizLink(q.id) })));

  tool('get_quiz', { title: 'Get a quiz', description: 'A quiz with all its questions, options, right answers and settings.', inputSchema: { quiz_id: z.number().int() }, annotations: ro },
    async ({ quiz_id }) => ({ ...(await S.getQuiz(mid, quiz_id)), link: quizLink(quiz_id) }));

  tool('update_quiz', {
    title: 'Update a quiz',
    description: 'Change quiz settings or summary. If questions is given it REPLACES the whole list (keep each existing question\'s id to keep its stats). To change one question use update_question.',
    inputSchema: { quiz_id: z.number().int(), ...settings, questions: z.array(question.extend({ id: z.number().int().optional() })).optional() },
  }, async ({ quiz_id, ...rest }) => { const q = await S.updateQuiz(mid, quiz_id, rest); return { updated: q.title, questions: q.questions.length, link: quizLink(q.id) }; });

  tool('update_question', {
    title: 'Rewrite one question',
    description: 'Change one question (for example one that staff flagged as confusing). Changing it marks its flags resolved.',
    inputSchema: { question_id: z.number().int(), type: z.enum(['mcq', 'tf']).optional(), text: z.string().optional(), options: z.array(z.string()).optional(), correct: z.number().int().optional(), explanation: z.string().optional() },
  }, async ({ question_id, ...rest }) => S.updateQuestion(mid, question_id, rest));

  tool('publish_quiz', {
    title: 'Publish or unpublish', description: 'live=true lets assigned staff open it; live=false puts it back to draft.',
    inputSchema: { quiz_id: z.number().int(), live: z.boolean() },
  }, async ({ quiz_id, live }) => { const q = await S.setStatus(mid, quiz_id, live); return { quiz: q.title, status: q.status }; });

  tool('duplicate_quiz', { title: 'Duplicate a quiz', description: 'Copy a quiz as a new draft.', inputSchema: { quiz_id: z.number().int() } },
    async ({ quiz_id }) => { const q = await S.duplicateQuiz(mid, quiz_id); return { created: q.title, quiz_id: q.id, link: quizLink(q.id) }; });

  tool('add_employees', {
    title: 'Add staff', description: 'Add staff members (or update existing ones by email). Each gets a private link. Departments are created as needed.',
    inputSchema: { people: z.array(z.object({ name: z.string(), email: z.string(), department: z.string().optional() })).min(1) },
  }, async ({ people }) => ({ ...(await S.addEmployees(mid, people)), team_page: `${base}/app/team` }));

  tool('remove_employee', {
    title: 'Remove staff member', description: 'Remove someone from the team. Their private links stop working at once.',
    inputSchema: { email: z.string() }, annotations: { destructiveHint: true },
  }, async ({ email }) => S.removeEmployee(mid, email));

  tool('list_team', { title: 'List team', description: 'Staff members with department and progress, plus departments.', inputSchema: {}, annotations: ro },
    async () => ({
      departments: await S.listDepartments(mid),
      people: (await S.listTeam(mid)).map(({ token, ...p }) => ({ ...p, private_link: `${base}/t/${token}` })),
    }));

  tool('assign_quiz', {
    title: 'Assign a quiz', description: 'Assign a quiz to everyone, whole departments, or people by email, with a due date. The link closes after the due date. Re-assigning updates the due date. When email is on, the app itself emails each person their link once the quiz is live, a reminder 12 hours before the due date, and their result after it; the manager is emailed everyone\'s marks and feedback with an Excel file. The result says whether email is on.',
    inputSchema: { quiz_id: z.number().int(), everyone: z.boolean().optional(), departments: z.array(z.string()).optional(), emails: z.array(z.string()).optional(), due_date: z.string().optional().describe('YYYY-MM-DD') },
  }, async ({ quiz_id, ...rest }) => ({ ...(await S.assignQuiz(mid, quiz_id, rest)), note: 'Staff can open it once the quiz is live.', people_page: `${quizLink(quiz_id)}/people` }));

  tool('get_results', { title: 'Get results', description: 'Who passed, failed, has not started or is overdue on a quiz, with scores, and the feedback each person gave (rating out of 5, difficulty, comment). Use it to suggest how to improve the quiz.', inputSchema: { quiz_id: z.number().int() }, annotations: ro },
    async ({ quiz_id }) => {
      const r = await S.results(mid, quiz_id);
      return { ...r, feedback: S.feedbackSummary(r.people), people: r.people.map((p) => ({ name: p.name, email: p.email, department: p.department, status: p.status, best_score: p.best, tries: p.tries, due_date: p.due_date, submitted_at: p.last_at,
        feedback: p.rating ? { rating: p.rating, difficulty: S.DIFFICULTY[p.difficulty] || null, comment: p.comment } : null })) };
    });

  tool('get_question_stats', {
    title: 'Hardest questions and flags', description: 'For each question: how many got it wrong, the most common wrong answer, and notes from staff who flagged it as confusing. Hardest first. Use it to suggest what to retrain and to rewrite unclear questions.',
    inputSchema: { quiz_id: z.number().int() }, annotations: ro,
  }, async ({ quiz_id }) => S.questionStats(mid, quiz_id));

  tool('get_overdue', {
    title: 'Overdue and due soon', description: 'Staff who are overdue or due within 3 days, with their private link, so you can write a reminder message for each one.',
    inputSchema: {}, annotations: ro,
  }, async () => S.overdue(mid, base));

  tool('get_overview', { title: 'Overview', description: 'Completion across all live quizzes, by quiz and by department, and open flags.', inputSchema: {}, annotations: ro },
    async () => S.overview(mid));

  return server;
}

export function mountMcp(app, baseOf) {
  const serve = async (manager, req, res) => {
    const server = buildServer(manager, baseOf(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  };
  // 1. Private-link style: /mcp/<key>
  const handler = async (req, res) => {
    const manager = await one('select id, company from managers where api_key=$1', [req.params.key]);
    if (!manager) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unknown Upskill Desk key. Copy the MCP link again from the Connect page.' }, id: null });
    await serve(manager, req, res);
  };
  // 2. Sign-in style: /mcp with a token from the Upskill Desk sign-in window
  const signedIn = async (req, res) => {
    const manager = await one('select id, company from managers where id=$1', [req.auth.extra.managerId]);
    if (!manager) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'This account no longer exists.' }, id: null });
    await serve(manager, req, res);
  };
  const notAllowed = (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.post('/mcp', mcpBearer, express.json({ limit: '2mb' }), (req, res, next) => signedIn(req, res).catch(next));
  app.get('/mcp', mcpBearer, notAllowed);
  app.delete('/mcp', mcpBearer, notAllowed);
  app.post('/mcp/:key', express.json({ limit: '2mb' }), (req, res, next) => handler(req, res).catch(next));
  app.get('/mcp/:key', notAllowed);
  app.delete('/mcp/:key', notAllowed);
}
