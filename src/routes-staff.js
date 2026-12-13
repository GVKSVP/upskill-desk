import express from 'express';
import { html, plain, bare, pill, lesson, fmtDate } from './html.js';
import * as S from './services.js';
import { staffFromCookie } from './staff-auth.js';

const denied = () => plain({
  title: 'No access',
  body: html`<section class="center-msg"><h1>Ask your manager for access</h1>
  <p class="lede">This training link isn’t valid. It may have been mistyped, or you may have been removed from the team. Only your manager can give you a link.</p></section>`,
}).s;

export function mountStaff(app) {
  const r = express.Router({ mergeParams: true });

  // every staff route is identified only by the private token
  r.use(async (req, res, next) => {
    req.emp = await S.staffByToken(req.params.token);
    if (!req.emp) return req.method === 'GET' ? res.status(403).send(denied()) : res.status(403).json({ error: 'This link no longer works. Ask your manager.' });
    res.set('X-Robots-Tag', 'noindex');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  r.get('/', async (req, res) => {
    const e = req.emp;
    const list = (await S.myTrainings(e)).map(S.staffView);
    const open = list.filter((x) => !x.passed && !x.held && !(x.status === 'overdue'));
    const signedIn = (await staffFromCookie(req))?.id === e.id;
    const body = html`${req.query.pw ? html`<p class="note ok" role="status">Password saved. Next time, log in on the Upskill Desk home page with ${e.email}.</p>` : ''}
    ${!e.has_password ? html`<section class="card setpw"><div><h2>Create your password</h2>
      <p class="sub">So you can log in any time on the Upskill Desk home page with ${e.email}, without this link.</p></div>
      <a class="btn primary" href="/t/${e.token}/password">Create password</a></section>` : ''}
    <section class="staff-head">
      <div class="row gap staff-acct"><p class="muted">${e.company}</p>
        ${e.has_password ? html`<a class="small" href="/t/${e.token}/password">Change password</a>` : ''}
        ${signedIn ? html`<form method="post" action="/logout"><button class="btn small ghost">Log out</button></form>` : ''}</div>
      <h1>Hi ${e.name.split(' ')[0]}, ${open.length ? `you have ${open.length} training${open.length === 1 ? '' : 's'} to do` : 'you’re all caught up'}</h1>
    </section>
    ${list.length ? html`<ul class="trainings">${list.map((x) => html`<li class="card">
      <div><h2>${x.quiz}</h2><p class="sub">${x.due_date ? `Due ${fmtDate(x.due_date)}` : 'No due date'}${x.held ? ` · your result appears after ${fmtDate(x.due_date)}` : x.best != null ? ` · best score ${x.best}%` : ''}</p></div>
      <div class="row gap">${pill(x.status)}
        ${x.held ? html`<a class="btn" href="/t/${e.token}/a/${x.id}">View</a>`
          : x.passed ? html`<a class="btn" href="/t/${e.token}/a/${x.id}">See result</a><a class="btn primary" href="/t/${e.token}/certificate/${x.pass_attempt}">Certificate</a>`
          : x.status === 'overdue' ? (x.tries ? html`<a class="btn" href="/t/${e.token}/a/${x.id}">See result</a>` : html`<span class="sub">Closed. Ask your manager to extend it.</span>`)
          : html`<a class="btn primary" href="/t/${e.token}/a/${x.id}">${x.tries ? 'Try again' : 'Start'}</a>`}</div>
    </li>`)}</ul>` : html`<p class="lede">Nothing assigned to you yet.</p>`}`;
    res.send(plain({ title: 'My trainings', body }).s);
  });

  r.get('/a/:aid', async (req, res) => {
    const e = req.emp;
    let a;
    try { a = await S.staffAssignment(e, req.params.aid); } catch { return res.status(404).send(denied()); }
    const { quiz, row, block, tries_left } = a;
    const held = block === 'submitted';
    const result = !held && row.tries > 0 ? await S.staffReview(e, row) : null;
    const body = html`<p class="crumbs"><a href="/t/${e.token}">My trainings</a></p>
    <section id="intro">
      <h1>${quiz.title}</h1>
      ${quiz.description ? html`<p class="lede">${quiz.description}</p>` : ''}
      <ul class="facts">
        <li><b>${quiz.questions.length}</b> questions</li>
        <li>Pass mark <b>${quiz.pass_mark}%</b></li>
        ${row.due_date ? html`<li>Due <b>${fmtDate(row.due_date)}</b></li>` : ''}
        ${quiz.time_limit_min ? html`<li><b>${quiz.time_limit_min}</b> minute limit</li>` : ''}
        ${tries_left != null ? html`<li><b>${tries_left}</b> ${tries_left === 1 ? 'try' : 'tries'} left</li>` : ''}
      </ul>
      ${quiz.summary ? html`<article class="lesson card"><p class="eyebrow">Read this first</p>${lesson(quiz.summary)}</article>` : ''}
      ${held ? html`<p class="note ok" role="status"><b>✓ Submitted.</b> Your score and the right answers will appear here after the due date ends (end of ${fmtDate(row.due_date)}).</p>`
        : block === 'passed' ? html`<p class="note ok">You passed with ${row.best}%. <a href="/t/${e.token}/certificate/${row.pass_attempt}">See your certificate</a></p>`
        : block ? html`<p class="note">${block === 'closed' ? (row.tries ? 'This quiz closed on its due date. Your result is below.' : 'This quiz closed on its due date. Ask your manager to extend it.') : 'You have used all your tries. Ask your manager for another.'}</p>`
        : html`${quiz.results_after_due && row.due_date ? html`<p class="sub">You can submit once. Your score and the answers appear after the due date ends.</p>` : ''}<button class="btn primary big" id="start">${quiz.time_limit_min ? `Start the ${quiz.time_limit_min}-minute quiz` : row.tries ? 'Try again' : 'Start the quiz'}</button>`}
    </section>
    <section id="quiz" hidden></section>
    <section id="result" hidden></section>`;
    res.send(plain({ title: quiz.title, body, script: 'take', data: { token: e.token, aid: row.id, result, due: row.due_date ? fmtDate(row.due_date) : null } }).s);
  });

  r.get('/certificate/:attemptId', async (req, res) => {
    // the manager of this person may always open it; the person only once results are visible
    const c = await S.certificate(req.emp, req.params.attemptId, { manager: req.manager?.id === req.emp.manager_id });
    if (!c) return res.status(404).send(denied());
    res.send(bare('Certificate', html`<main class="cert-wrap">
      <article class="cert">
        <p class="eyebrow">Certificate of completion</p>
        <p>This certifies that</p>
        <h1>${c.name}</h1>
        <p>has completed the training</p>
        <h2>${c.quiz}</h2>
        <p class="cert-meta">with a score of <b>${c.score}%</b> on <b>${fmtDate(c.submitted_at)}</b></p>
        <div class="cert-foot"><span>${c.company}</span><span>Verified by Upskill Desk · No. ${String(c.id).padStart(6, '0')}</span></div>
      </article>
      <p class="no-print center"><button class="btn primary" onclick="window.print()">Print or save as PDF</button> <a class="btn" href="/t/${req.emp.token}">Back to my trainings</a></p>
    </main>`, 'cert-page').s);
  });

  const api = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) {
      if (e instanceof S.UserError) return res.status(e.status).json({ error: e.message });
      console.error(e); res.status(500).json({ error: 'Something went wrong' });
    }
  };
  r.post('/a/:aid/start', api((req) => S.startAttempt(req.emp, req.params.aid)));
  r.post('/attempts/:id/submit', api((req) => S.submitAttempt(req.emp, req.params.id, req.body.answers)));
  r.post('/flag', api((req) => S.flagQuestion(req.emp, req.body.question_id, req.body.note)));

  app.use('/t/:token', r);
}
