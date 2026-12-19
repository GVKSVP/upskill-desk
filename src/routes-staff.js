import express from 'express';
import { html, plain, bare, lesson, fmtDate, ICON } from './html.js';
import { today } from './time.js';
import * as S from './services.js';
import { staffFromCookie } from './staff-auth.js';

const DAY = 86400000;
const utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
// "Due today", "Due tomorrow", "Due in 3 days"... plus a tone for colour, and the day results show up.
function dueInfo(due) {
  if (!due) return { label: 'No due date', tone: '', resultDay: null };
  const days = Math.round((utc(due) - utc(today())) / DAY);
  const resultDay = new Date(utc(due) + DAY).toISOString().slice(0, 10);
  const label = days < 0 ? `Was due ${fmtDate(due)}` : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow'
    : days < 7 ? `Due in ${days} days` : `Due ${fmtDate(due)}`;
  return { label, tone: days <= 1 ? 'urgent' : days <= 3 ? 'soon' : '', resultDay };
}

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
    const outOfTries = (x) => x.max_attempts && x.tries >= x.max_attempts;
    const todo = list.filter((x) => !x.passed && !x.held && x.status !== 'overdue' && !outOfTries(x))
      .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
    const done = list.filter((x) => !todo.includes(x));
    const finished = list.filter((x) => x.passed || x.held).length;
    const pct = list.length ? Math.round((finished / list.length) * 100) : 0;
    const signedIn = (await staffFromCookie(req))?.id === e.id;
    const first = e.name.split(' ')[0];
    const go = (x) => `/t/${e.token}/a/${x.id}`;

    const card = (x) => {
      const due = dueInfo(x.due_date);
      const mins = x.time_limit_min || Math.max(2, Math.round(x.questions * 0.6));
      let state, act;
      if (x.held) {
        state = html`<span class="tstate wait">${ICON.clock}Submitted · result on ${fmtDate(due.resultDay)}</span>`;
        act = html`<a class="btn" href="${go(x)}">View</a>`;
      } else if (x.passed) {
        state = html`<span class="tstate ok">${ICON.check}Passed${x.best != null ? ` with ${x.best}%` : ''}</span>`;
        act = html`<a class="btn" href="${go(x)}">See answers</a><a class="btn primary" href="/t/${e.token}/certificate/${x.pass_attempt}">${ICON.award}Certificate</a>`;
      } else if (x.status === 'overdue') {
        state = html`<span class="tstate bad">${ICON.lock}Closed on ${fmtDate(x.due_date)}${x.best != null ? ` · best ${x.best}%` : ''}</span>`;
        act = x.tries ? html`<a class="btn" href="${go(x)}">See result</a>` : html`<span class="sub">Ask your manager to extend it.</span>`;
      } else if (outOfTries(x)) {
        state = html`<span class="tstate bad">${ICON.lock}No tries left${x.best != null ? ` · best ${x.best}%` : ''}</span>`;
        act = html`<a class="btn" href="${go(x)}">See result</a>`;
      } else {
        state = x.tries
          ? html`<span class="tstate bad">Not passed yet${x.best != null ? ` · best ${x.best}%` : ''}</span>`
          : html`<span class="tstate due ${due.tone}">${ICON.cal}${due.label}</span>`;
        act = html`<a class="btn primary go" href="${go(x)}">${x.tries ? 'Try again' : 'Start'}<span aria-hidden="true">→</span></a>`;
      }
      return html`<li class="tcard ${todo.includes(x) ? 'open' : 'closed'}">
        <span class="ticon ${x.passed ? 'ok' : x.held ? 'wait' : todo.includes(x) ? '' : 'shut'}" aria-hidden="true">${x.passed ? ICON.check : x.held ? ICON.clock : todo.includes(x) ? ICON.book : ICON.lock}</span>
        <div class="tbody">
          <h3><a href="${go(x)}">${x.quiz}</a></h3>
          <p class="tmeta"><span>${x.questions} question${x.questions === 1 ? '' : 's'}</span><span>${x.time_limit_min ? `${mins} min limit` : `about ${mins} min`}</span>${x.pass_mark != null ? html`<span>Pass mark ${x.pass_mark}%</span>` : ''}${x.tries && !x.held ? html`<span>${x.tries} ${x.tries === 1 ? 'try' : 'tries'} used</span>` : ''}</p>
          ${state}
        </div>
        <div class="tact">${act}</div>
      </li>`;
    };

    const body = html`${req.query.pw ? html`<p class="note ok" role="status">Password saved. Next time, log in on the Upskill Desk home page with ${e.email}.</p>` : ''}
    <section class="shero">
      <div class="shero-top">
        <p class="eyebrow">${e.company}</p>
        <div class="row gap staff-links">
          ${e.has_password ? html`<a class="small" href="/t/${e.token}/password">Change password</a>` : ''}
          ${signedIn ? html`<form method="post" action="/logout"><button class="btn small ghost">Log out</button></form>` : ''}
        </div>
      </div>
      <div class="shero-main">
        <div>
          <h1>Hi ${first}</h1>
          <p class="lede">${!list.length ? 'Nothing is assigned to you yet. Your manager will send you a link when there is.'
            : todo.length ? `You have ${todo.length} training${todo.length === 1 ? '' : 's'} to do${todo[0].due_date ? `. The next one is ${dueInfo(todo[0].due_date).label.toLowerCase()}.` : '.'}`
            : 'You’re all caught up. Nice work.'}</p>
        </div>
        ${list.length ? html`<div class="ring" style="--p:${pct}" role="img" aria-label="${finished} of ${list.length} trainings finished"><div><b>${finished}/${list.length}</b><span>finished</span></div></div>` : ''}
      </div>
      ${list.length ? html`<ul class="sstats">
        <li><b>${todo.length}</b><span>To do</span></li>
        <li><b>${list.filter((x) => x.held).length}</b><span>Waiting for result</span></li>
        <li><b>${list.filter((x) => x.passed).length}</b><span>Passed</span></li>
      </ul>` : ''}
    </section>
    ${!e.has_password ? html`<section class="setpw">
      <span class="ticon" aria-hidden="true">${ICON.key}</span>
      <div><h2>Create a password</h2><p class="sub">Then you can log in any time on the Upskill Desk home page with ${e.email}, without this link.</p></div>
      <a class="btn" href="/t/${e.token}/password">Create password</a></section>` : ''}
    ${todo.length ? html`<h2 class="shead">To do <span>${todo.length}</span></h2><ul class="tlist">${todo.map(card)}</ul>` : ''}
    ${list.length && !todo.length ? html`<div class="allclear"><span class="ticon ok" aria-hidden="true">${ICON.check}</span><div><h2>Nothing left to do</h2><p class="sub">New trainings from your manager will show up here.</p></div></div>` : ''}
    ${done.length ? html`<h2 class="shead">Completed <span>${done.length}</span></h2><ul class="tlist">${done.map(card)}</ul>` : ''}`;
    res.send(plain({ title: 'My trainings', body, cls: 'staff' }).s);
  });

  r.get('/a/:aid', async (req, res) => {
    const e = req.emp;
    let a;
    try { a = await S.staffAssignment(e, req.params.aid); } catch { return res.status(404).send(denied()); }
    const { quiz, row, block, tries_left } = a;
    const held = block === 'submitted';
    const result = !held && row.tries > 0 ? await S.staffReview(e, row) : null;
    const body = html`<p class="crumbs"><a href="/t/${e.token}">← My trainings</a></p>
    <section id="intro">
      <div class="shero qintro">
        <p class="eyebrow">${e.company}</p>
        <h1>${quiz.title}</h1>
        ${quiz.description ? html`<p class="lede">${quiz.description}</p>` : ''}
        <ul class="facts">
          <li>${ICON.book}<span><b>${quiz.questions.length}</b> question${quiz.questions.length === 1 ? '' : 's'}</span></li>
          <li>${ICON.award}<span>Pass mark <b>${quiz.pass_mark}%</b></span></li>
          ${row.due_date ? html`<li>${ICON.cal}<span>Due <b>${fmtDate(row.due_date)}</b></span></li>` : ''}
          ${quiz.time_limit_min ? html`<li>${ICON.clock}<span><b>${quiz.time_limit_min}</b> minute limit</span></li>` : ''}
          ${tries_left != null ? html`<li>${ICON.retry}<span><b>${tries_left}</b> ${tries_left === 1 ? 'try' : 'tries'} left</span></li>` : ''}
        </ul>
      </div>
      ${quiz.summary ? html`<article class="lesson card"><p class="eyebrow">Read this first</p>${lesson(quiz.summary)}</article>` : ''}
      ${held ? html`<p class="note ok" role="status"><b>✓ Submitted.</b> Your score and the right answers will appear here after the due date ends (end of ${fmtDate(row.due_date)}).</p><div data-fb></div>`
        : block === 'passed' ? html`<p class="note ok">You passed with ${row.best}%. <a href="/t/${e.token}/certificate/${row.pass_attempt}">See your certificate</a></p>`
        : block ? html`<p class="note">${block === 'closed' ? (row.tries ? 'This quiz closed on its due date. Your result is below.' : 'This quiz closed on its due date. Ask your manager to extend it.') : 'You have used all your tries. Ask your manager for another.'}</p>`
        : html`${quiz.results_after_due && row.due_date ? html`<p class="sub">You can submit once. Your score and the answers appear after the due date ends.</p>` : ''}<button class="btn primary big" id="start">${quiz.time_limit_min ? `Start the ${quiz.time_limit_min}-minute quiz` : row.tries ? 'Try again' : 'Start the quiz'}</button>`}
    </section>
    <section id="quiz" hidden></section>
    <section id="result" hidden></section>`;
    res.send(plain({ title: quiz.title, body, script: 'take', cls: 'staff', data: { token: e.token, aid: row.id, result, due: row.due_date ? fmtDate(row.due_date) : null,
      submitted: row.tries > 0, feedback: row.rating ? { rating: row.rating, difficulty: row.difficulty, comment: row.comment } : null } }).s);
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
  r.post('/a/:aid/feedback', api((req) => S.saveFeedback(req.emp, req.params.aid, req.body)));
  r.post('/flag', api((req) => S.flagQuestion(req.emp, req.body.question_id, req.body.note)));

  app.use('/t/:token', r);
}
