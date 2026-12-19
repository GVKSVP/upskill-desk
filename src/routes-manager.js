import express from 'express';
import { requireManager, isDemo } from './auth.js';
import { html, page, pill, fmtDate, STATUS, ICON } from './html.js';
import { query } from './db.js';
import { mailEnabled } from './mailer.js';
import { claudeSignIns, disconnectClaude } from './oauth.js';
import { readStaffFile } from './sheets.js';
import { today, fmtDateTime } from './time.js';
import { quizReport, reportWorkbook, reportFilename } from './reports.js';
import * as S from './services.js';

const emailNote = (p) => {
  const sent = [p.invited_at && 'invite', p.reminded_at && 'reminder', p.reported_at && 'result'].filter(Boolean);
  return sent.length ? html`<span class="sub">Emailed: ${sent.join(' + ')}</span>` : '';
};
// The emails a quiz sends by itself, as a four-step track with how far each has got.
function mailTrack(people) {
  if (!mailEnabled()) return html`<p class="note">Email is off: copy each person's link and send it to them yourself.</p>`;
  const n = people.length, count = (k) => people.filter((p) => p[k]).length;
  const due = people.filter((p) => p.due_date), ended = due.filter((p) => p.due_date < today()).length;
  const dues = [...new Set(due.map((p) => p.due_date))].sort();
  const next = dues.find((d) => d >= today()) || dues.at(-1);
  const invited = count('invited_at'), reminded = count('reminded_at'), toManager = count('manager_report_at');
  const step = (icon, title, text, state) => html`<li class="${state}"><span class="ticon" aria-hidden="true">${icon}</span><div><b>${title}</b><span>${text}</span></div></li>`;
  return html`<ol class="track" aria-label="Automatic emails">
    ${step(ICON.mail, 'Invite', n ? `Sent to ${invited} of ${n}` : 'Sent when you assign', n && invited === n ? 'done' : invited ? 'part' : '')}
    ${step(ICON.clock, 'Reminder', reminded ? `Sent to ${reminded}` : '12 hours before, if not passed', reminded ? 'done' : '')}
    ${step(ICON.cal, 'Due date', next ? `${next < today() ? 'Ended' : 'Ends'} ${fmtDate(next)}` : n ? 'None set, so no reminder or report' : 'Set when you assign', due.length && ended === due.length ? 'done' : ended ? 'part' : '')}
    ${step(ICON.chart, 'Reports', toManager ? `Sent to you and ${count('reported_at')} staff` : 'Results to staff, Excel to you', toManager ? (ended === due.length ? 'done' : 'part') : '')}
  </ol>`;
}
const stars = (n) => html`<span class="stars" role="img" aria-label="${n} out of 5">${[1, 2, 3, 4, 5].map((i) => html`<i class="${i <= Math.round(n) ? 'on' : ''}">${ICON.star}</i>`)}</span>`;
export const baseOf = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

const bar = (pct) => html`<span class="meter" role="img" aria-label="${pct}% complete"><span style="width:${pct}%"></span></span>`;
const empty = (title, text, extra = '') => html`<div class="empty"><h3>${title}</h3><p>${text}</p>${extra}</div>`;
const askClaude = (prompt) => html`<div class="ask"><span>Ask Claude</span><q>${prompt}</q></div>`;

function quizHeader(quiz, tab) {
  const tabs = [['', 'Edit quiz', 'edit'], ['/people', 'People and results', 'people'], ['/feedback', 'Feedback', 'feedback'], ['/insights', 'Hardest questions', 'insights']];
  return html`<div class="qhead">
  <div class="crumbs"><a href="/app">Dashboard</a> / Quiz</div>
  <div class="qtitle"><h1>${quiz.title}</h1>${pill(quiz.status === 'live' ? 'live' : 'draft')}</div>
  <div class="qactions">
    <button class="btn ${quiz.status === 'live' ? '' : 'primary'}" data-act="status" data-id="${quiz.id}" data-live="${quiz.status === 'live' ? '0' : '1'}">${quiz.status === 'live' ? 'Move back to draft' : 'Publish (go live)'}</button>
    <button class="btn" data-act="duplicate" data-id="${quiz.id}">Duplicate</button>
    <button class="btn danger-ghost" data-act="delete-quiz" data-id="${quiz.id}" data-title="${quiz.title}">Delete</button>
  </div>
  <nav class="tabs">${tabs.map(([p, t, k]) => html`<a href="/app/quizzes/${quiz.id}${p}" class="${k === tab ? 'on' : ''}">${t}</a>`)}</nav>
</div>`;
}

export function mountManager(app) {
  const r = express.Router();
  const send = (res, args) => res.send(page(args).s);
  const mgr = (req) => ({ name: req.manager.name, company: req.manager.company });

  /* ---------- dashboard ---------- */
  r.get('/app', async (req, res) => {
    const mid = req.manager.id;
    const o = await S.overview(mid);
    const due = await S.overdue(mid, baseOf(req));
    const t = o.totals;
    const live = o.quizzes.filter((q) => q.status === 'live').length;
    const body = !o.quizzes.length ? html`
    <section class="hero-empty">
      <h1>Your first quiz is one message away</h1>
      <p class="lede">Connect Upskill Desk to Claude, give it any training material (a policy, a handbook, a guide or just a topic) and it lands here as a quiz you can edit, assign and track.</p>
      ${askClaude('Make an 8-question quiz from our leave policy for all staff, due next Friday')}
      <div class="row gap"><a class="btn primary" href="/app/connect">Connect Claude</a><button class="btn" data-act="new-quiz">Start a blank quiz</button></div>
    </section>` : html`
    <section class="shero dash">
      <p class="eyebrow">${req.manager.company || 'Dashboard'}</p>
      <div class="shero-main">
        <div>
          <h1>${!t.assigned ? 'No training assigned yet' : t.overdue ? `${t.overdue} training${t.overdue === 1 ? ' is' : 's are'} overdue` : t.completion === 100 ? 'Everyone is up to date' : 'Training is on track'}</h1>
          <p class="lede">${t.assigned ? html`${t.submitted} of ${t.assigned} assignments submitted, ${t.passed} passed, across ${live} live ${live === 1 ? 'quiz' : 'quizzes'}${o.behind ? html` · <b>${o.behind.name}</b> is furthest behind at ${o.behind.completion}%` : ''}.` : 'Open a quiz, choose who should take it, and set a due date.'}</p>
        </div>
        ${t.assigned ? html`<div class="ring" style="--p:${t.completion}" role="img" aria-label="${t.completion}% of assigned training is done"><div><b>${t.completion}%</b><span>done</span></div></div>` : ''}
      </div>
      <ul class="sstats four">
        <li><a href="/app/team"><span class="ticon" aria-hidden="true">${ICON.users}</span><span><b>${o.team_size}</b><span>Staff on the team</span></span></a></li>
        <li><a href="#quizzes"><span class="ticon ok" aria-hidden="true">${ICON.book}</span><span><b>${live}</b><span>Live ${live === 1 ? 'quiz' : 'quizzes'}</span></span></a></li>
        <li><a href="#due"><span class="ticon ${t.overdue ? 'warn' : 'shut'}" aria-hidden="true">${ICON.clock}</span><span><b>${t.overdue}</b><span>Overdue</span></span></a></li>
        <li><a href="#quizzes"><span class="ticon ${o.open_flags ? 'warn' : 'shut'}" aria-hidden="true">${ICON.flag}</span><span><b>${o.open_flags}</b><span>Confusing questions</span></span></a></li>
      </ul>
    </section>
    <section class="card" id="quizzes">
      <div class="card-head"><h2>Quizzes</h2><button class="btn small" data-act="new-quiz">New blank quiz</button></div>
      <div class="scroll"><table class="list stack quizzes">
        <thead><tr><th>Quiz</th><th>Status</th><th>Completion</th><th>Submitted</th><th>Passed</th><th>Overdue</th><th>Flags</th></tr></thead>
        <tbody>${o.quizzes.map((q) => html`<tr>
          <td><a class="strong" href="/app/quizzes/${q.id}">${q.title}</a><span class="sub">${q.questions} questions · pass mark ${q.pass_mark}%</span></td>
          <td>${pill(q.status === 'live' ? 'live' : 'draft')}</td>
          <td class="w-meter">${q.assigned ? html`${bar(q.completion)}<span class="sub">${q.completion}%</span>` : html`<a href="/app/quizzes/${q.id}/people" class="sub">Not assigned yet</a>`}</td>
          <td>${q.submitted}/${q.assigned}</td>
          <td>${q.passed}/${q.assigned}</td>
          <td>${q.overdue ? html`<span class="warn-text">${q.overdue}</span>` : '0'}</td>
          <td>${q.open_flags ? html`<a href="/app/quizzes/${q.id}/insights" class="warn-text">${q.open_flags}</a>` : '0'}</td>
        </tr>`)}</tbody></table></div>
    </section>
    <div class="grid2">
      <section class="card">
        <h2>By department</h2>
        ${o.departments.length ? html`<ul class="bars">${o.departments.map((d) => html`<li class="${o.behind && d.name === o.behind.name ? 'behind' : ''}">
          <span class="bl">${d.name}${o.behind && d.name === o.behind.name ? html` <em>furthest behind</em>` : ''}</span>${bar(d.completion)}<span class="bv">${d.completion}%</span></li>`)}</ul>`
          : html`<p class="muted">Assign a live quiz to see progress by department.</p>`}
      </section>
      <section class="card" id="due">
        <h2>Overdue and due soon</h2>
        ${due.length ? html`<ul class="due">${due.map((d) => html`<li>
            <div><b>${d.name}</b><span class="sub">${d.quiz} · due ${fmtDate(d.due_date)}</span></div>
            ${pill(d.state === 'overdue' ? 'overdue' : 'soon')}
            <button class="btn small" data-copy="${d.link}">Copy link</button></li>`)}</ul>
          ${askClaude('Write a friendly reminder for everyone who is overdue on Upskill Desk')}`
          : html`<p class="muted">Nobody is overdue. Nice.</p>`}
      </section>
    </div>`;
    send(res, { title: 'Dashboard', manager: mgr(req), active: 'dash', body });
  });

  /* ---------- quiz pages ---------- */
  r.get('/app/quizzes/:id', async (req, res) => {
    const quiz = await S.getQuiz(req.manager.id, req.params.id);
    const flags = await S.openFlags(req.manager.id, quiz.id);
    const body = html`${quizHeader(quiz, 'edit')}<div id="editor" class="editor"></div>`;
    send(res, { title: quiz.title, manager: mgr(req), active: 'dash', body, data: { quiz, flags } });
  });

  r.get('/app/quizzes/:id/people', async (req, res) => {
    const mid = req.manager.id;
    const quiz = await S.getQuiz(mid, req.params.id);
    const rs = await S.results(mid, quiz.id);
    const team = await S.listTeam(mid);
    const depts = await S.listDepartments(mid);
    const base = baseOf(req);
    const t = rs.totals;
    const body = html`${quizHeader(quiz, 'people')}
    ${quiz.status !== 'live' ? html`<p class="note">This quiz is a draft. People you assign can open it once you publish it${mailEnabled() ? ', and they are emailed their link then' : ''}.</p>` : ''}
    ${mailTrack(rs.people)}
    <details class="card assign" ${t.assigned ? '' : 'open'}><summary>${t.assigned ? 'Assign more people' : 'Assign this quiz'}</summary>
        ${team.length ? html`<form id="assign" data-id="${quiz.id}" class="stack-form">
          <label class="check"><input type="checkbox" name="everyone"> Everyone on the team (${team.length})</label>
          ${depts.length ? html`<fieldset><legend>Departments</legend>${depts.map((d) => html`<label class="check"><input type="checkbox" name="dept" value="${d.name}"> ${d.name} <span class="sub">${d.people}</span></label>`)}</fieldset>` : ''}
          <details><summary>Pick people</summary><div class="picklist">${team.map((p) => html`<label class="check"><input type="checkbox" name="emp" value="${p.id}"> ${p.name} <span class="sub">${p.department || ''}</span></label>`)}</div></details>
          <label>Due date<input type="date" name="due" required></label>
          <button class="btn primary">Assign</button>
          <p class="sub">Assigning someone again only changes their due date.</p>
        </form>` : empty('No team yet', 'Add staff on the Team page first, or ask Claude to add them.', html`<a class="btn" href="/app/team">Go to Team</a>`)}
    </details>
      <section class="card">
        <div class="card-head"><h2>${t.assigned ? `${t.submitted} of ${t.assigned} completed, ${t.passed} passed` : 'Nobody assigned yet'}</h2>${t.assigned ? html`<div class="row gap"><a class="btn small primary" href="/app/quizzes/${quiz.id}/results.xlsx">Download Excel</a><a class="btn small" href="/app/quizzes/${quiz.id}/results.csv">CSV</a></div>` : ''}</div>
        ${t.assigned ? html`<div class="chips" id="filters">
          <button class="chip on" data-f="all">All ${t.assigned}</button>
          ${['passed', 'failed', 'not_started', 'overdue'].map((k) => html`<button class="chip" data-f="${k}">${STATUS[k]} ${t[k]}</button>`)}
        </div>
        <div class="scroll"><table class="list stack" id="people">
          <thead><tr><th>Person</th><th>Status</th><th>Best score</th><th>Tries</th><th>Due date</th><th></th></tr></thead>
          <tbody>${rs.people.map((p) => html`<tr data-status="${p.status}">
            <td><b>${p.name}</b><span class="sub">${p.department || 'No department'} · ${p.email}</span></td>
            <td>${pill(p.status)}${emailNote(p)}</td>
            <td>${p.best == null ? '–' : html`<b>${p.best}%</b>`}${p.last_at ? html`<span class="sub">Submitted ${fmtDateTime(p.last_at)}</span>` : ''}</td>
            <td>${p.tries}${quiz.max_attempts ? ` of ${quiz.max_attempts}` : ''}</td>
            <td><input type="date" class="due-input" value="${p.due_date || ''}" data-aid="${p.id}" aria-label="Due date for ${p.name}"></td>
            <td class="acts"><button class="btn small" data-copy="${base}/t/${p.token}/a/${p.id}">Copy link</button>
              ${p.pass_attempt ? html`<a class="btn small" href="/t/${p.token}/certificate/${p.pass_attempt}" target="_blank" rel="noopener">Certificate</a>` : ''}
              <button class="btn small ghost" data-act="unassign" data-aid="${p.id}" data-name="${p.name}" aria-label="Unassign ${p.name}">Unassign</button></td>
          </tr>`)}</tbody></table></div>` : html`<p class="muted">Choose people or whole departments above. Their scores and feedback show up here as they finish.</p>`}
      </section>`;
    send(res, { title: `${quiz.title}: people`, manager: mgr(req), active: 'dash', body });
  });

  r.get('/app/quizzes/:id/feedback', async (req, res) => {
    const quiz = await S.getQuiz(req.manager.id, req.params.id);
    const { people, totals } = await S.results(req.manager.id, quiz.id);
    const f = S.feedbackSummary(people);
    const given = people.filter((p) => p.rating).sort((a, b) => b.feedback_at - a.feedback_at);
    const row = (label, n) => html`<li><span class="bl">${label}</span><span class="meter" aria-hidden="true"><span style="width:${Math.round((n / f.received) * 100)}%"></span></span><span class="bv">${n}</span></li>`;
    const body = html`${quizHeader(quiz, 'feedback')}
    ${!f.received ? html`<section class="card">${empty('No feedback yet', totals.submitted ? 'Staff are asked for it as soon as they submit. It shows up here by itself.' : 'Once someone submits this quiz, they are asked how it was. Their answers show up here by themselves.')}</section>` : html`
    <section class="fbtop">
      <div class="card fbscore"><b>${f.average}</b>${stars(f.average)}<span class="sub">${f.received} of ${totals.submitted} who submitted</span></div>
      <div class="card"><h2>Ratings</h2><ul class="bars">${f.ratings.map((r) => row(`${r.rating} star${r.rating === 1 ? '' : 's'}`, r.count))}</ul></div>
      <div class="card"><h2>Difficulty</h2><ul class="bars">${f.difficulty.map((d) => row(d.label, d.count))}</ul></div>
    </section>
    <ul class="quotes">${given.map((p) => html`<li class="card">${stars(p.rating)}${p.comment ? html`<p>${p.comment}</p>` : html`<p class="muted">No comment</p>`}
      <div class="qby"><b>${p.name}</b><span class="sub">${[p.department, S.DIFFICULTY[p.difficulty], p.best != null && `scored ${p.best}%`, fmtDateTime(p.feedback_at)].filter(Boolean).join(' · ')}</span></div></li>`)}</ul>
    ${askClaude(`Read the staff feedback on "${quiz.title}" and improve the quiz where they found it unclear or too hard.`)}`}`;
    send(res, { title: `${quiz.title}: feedback`, manager: mgr(req), active: 'dash', body });
  });

  r.get('/app/quizzes/:id/results.xlsx', async (req, res) => {
    const rep = await quizReport(req.manager.id, req.params.id);
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(reportFilename(rep.quiz.title)).send(reportWorkbook(rep));
  });

  r.get('/app/quizzes/:id/insights', async (req, res) => {
    const st = await S.questionStats(req.manager.id, req.params.id);
    const quiz = await S.getQuiz(req.manager.id, req.params.id);
    const body = html`${quizHeader(quiz, 'insights')}
    <p class="lede">${st.submitted_attempts ? `From ${st.submitted_attempts} submitted ${st.submitted_attempts === 1 ? 'attempt' : 'attempts'}. Hardest first.` : 'No attempts yet. Stats appear once staff submit.'}</p>
    ${askClaude(`Look at the hardest questions and flags in "${quiz.title}" and tell me what to retrain. Rewrite any confusing questions.`)}
    <ol class="hard">${st.questions.map((q) => html`<li class="card">
      <div class="hq"><span class="num">Q${q.number}</span><p>${q.text}</p><a class="btn small" href="/app/quizzes/${quiz.id}#q-${q.id}">Edit</a></div>
      <div class="hstat">${bar(q.wrong_pct)}<span><b>${q.wrong_pct}%</b> got it wrong (${q.wrong} of ${q.answered})</span></div>
      <p class="sub">Right answer: ${q.correct}${q.most_common_wrong_answer ? html` · Most common wrong answer: “${q.most_common_wrong_answer.option}” (${q.most_common_wrong_answer.count})` : ''}</p>
      ${q.flags.length ? html`<ul class="flags">${q.flags.map((f) => html`<li><span>🚩 <b>${f.by || 'Removed staff member'}</b>: ${f.note || 'No note'}</span><button class="btn small ghost" data-act="resolve" data-fid="${f.id}">Mark resolved</button></li>`)}</ul>` : ''}
    </li>`)}</ol>`;
    send(res, { title: `${quiz.title}: insights`, manager: mgr(req), active: 'dash', body });
  });

  r.get('/app/quizzes/:id/results.csv', async (req, res) => {
    const rs = await S.results(req.manager.id, req.params.id);
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Name', 'Email', 'Department', 'Status', 'Best score', 'Tries', 'Due date', 'Passed on']]
      .concat(rs.people.map((p) => [p.name, p.email, p.department, STATUS[p.status], p.best ?? '', p.tries, p.due_date, p.passed_at ? new Date(p.passed_at).toISOString().slice(0, 10) : '']));
    res.type('text/csv').attachment(`${rs.quiz.title.replace(/[^\w-]+/g, '-')}-results.csv`).send(lines.map((l) => l.map(cell).join(',')).join('\n'));
  });

  /* ---------- team ---------- */
  r.get('/app/team', async (req, res) => {
    const mid = req.manager.id;
    const team = await S.listTeam(mid);
    const depts = await S.listDepartments(mid);
    const base = baseOf(req);
    const body = html`<div class="page-head"><h1>Team</h1><p class="lede">Only you can add people. Each person gets a private link to their trainings; removing someone turns their link off at once.</p></div>
    <div class="grid2 wide-left">
      <section class="card">
        <div class="card-head"><h2>${team.length} ${team.length === 1 ? 'person' : 'people'}</h2>
          <input type="search" id="find" placeholder="Search name, email or department" aria-label="Search team"></div>
        ${depts.length ? html`<div class="chips">${depts.map((d) => html`<span class="chip static">${d.name} <b>${d.people}</b></span>`)}</div>` : ''}
        ${team.length ? html`<div class="scroll"><table class="list stack" id="team">
          <thead><tr><th>Person</th><th>Department</th><th>Passed</th><th></th></tr></thead>
          <tbody>${team.map((p) => html`<tr data-q="${`${p.name} ${p.email} ${p.department || ''}`.toLowerCase()}">
            <td><b>${p.name}</b><span class="sub">${p.email} · ${p.has_login ? 'has a staff login' : 'no password yet'}</span></td>
            <td><input class="dept-input" list="depts" value="${p.department || ''}" data-eid="${p.id}" aria-label="Department for ${p.name}" placeholder="None"></td>
            <td>${p.passed}/${p.assigned}</td>
            <td class="acts"><button class="btn small" data-copy="${base}/t/${p.token}">Copy private link</button>
              <button class="btn small ghost" data-act="remove-emp" data-eid="${p.id}" data-name="${p.name}">Remove</button></td>
          </tr>`)}</tbody></table></div>` : empty('Nobody here yet', 'Add one person, paste a list, or ask Claude: “Add these people to Upskill Desk”.')}
        <datalist id="depts">${depts.map((d) => html`<option value="${d.name}">`)}</datalist>
      </section>
      <div>
        <section class="card">
          <h2>Add a person</h2>
          <form id="add-one" class="stack-form">
            <label>Name<input name="name" required autocomplete="off"></label>
            <label>Email<input name="email" type="email" required autocomplete="off"></label>
            <label>Department<input name="department" list="depts" autocomplete="off" placeholder="e.g. Sales"></label>
            <button class="btn primary">Add</button>
          </form>
        </section>
        <section class="card">
          <h2>Add many at once</h2>
          <div class="upload">
            <label class="btn" for="sheet-file">Upload Excel or CSV</label>
            <input type="file" id="sheet-file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" class="visually-hidden">
            <span class="sub">Columns: <b>Name</b>, <b>Email</b>, <b>Department</b> (any order; the header row is optional).</span>
          </div>
          <p id="sheet-note" class="sub" aria-live="polite"></p>
          <p class="sub">Or paste a list, one person per line: name, email, department. Commas or tabs both work.</p>
          <form id="paste" class="stack-form">
            <textarea name="list" rows="6" placeholder="Priya Sharma, priya@company.com, Sales&#10;Rahul Mehta, rahul@company.com, Warehouse" aria-label="List of people"></textarea>
            <p id="paste-preview" class="sub" aria-live="polite"></p>
            <button class="btn primary" disabled>Add all</button>
          </form>
        </section>
      </div>
    </div>`;
    send(res, { title: 'Team', manager: mgr(req), active: 'team', body });
  });

  /* ---------- compliance report ---------- */
  r.get('/app/report', async (req, res) => {
    const mid = req.manager.id;
    const dept = typeof req.query.dept === 'string' ? req.query.dept : '';
    const rows = await S.report(mid, dept);
    const depts = await S.listDepartments(mid);
    const passed = rows.filter((x) => x.passed).length;
    const body = html`<div class="page-head report-head">
      <div><h1>Compliance report</h1>
      <p class="lede">${req.manager.company}${dept ? ` · ${dept}` : ''} · ${passed} of ${rows.length} assigned trainings completed · as of ${fmtDate(new Date())}</p></div>
      <form method="get" class="row gap no-print"><select name="dept" aria-label="Department" onchange="this.form.submit()">
        <option value="">All departments</option>${depts.map((d) => html`<option ${d.name === dept ? 'selected' : ''}>${d.name}</option>`)}</select>
        <button type="button" class="btn" data-act="print">Print or save as PDF</button></form>
    </div>
    <section class="card">${rows.length ? html`<div class="scroll"><table class="list stack">
      <thead><tr><th>Person</th><th>Department</th><th>Training</th><th>Status</th><th>Score</th><th>Completed on</th><th>Due</th></tr></thead>
      <tbody>${rows.map((x) => html`<tr><td><b>${x.name}</b><span class="sub">${x.email}</span></td><td>${x.department || '–'}</td><td>${x.quiz}${x.quiz_status !== 'live' ? ' (draft)' : ''}</td>
        <td>${pill(x.status)}</td><td>${x.best == null ? '–' : `${x.best}%`}</td><td>${x.passed_at ? fmtDate(x.passed_at) : '–'}</td><td>${fmtDate(x.due_date) || '–'}</td></tr>`)}</tbody></table></div>`
      : empty('Nothing to report yet', 'Assign a quiz to see who completed what, and when.')}</section>`;
    send(res, { title: 'Compliance report', manager: mgr(req), active: 'report', body });
  });

  /* ---------- connect Claude ---------- */
  r.get('/app/connect', async (req, res) => {
    const url = `${baseOf(req)}/mcp/${req.manager.api_key}`;
    const signInUrl = `${baseOf(req)}/mcp`;
    const connected = await claudeSignIns(req.manager.id);
    const demo = isDemo(req.manager);
    const body = html`<div class="page-head">
      ${req.query.welcome ? html`<p class="note">Your workspace is ready. Connect Claude to create your first quiz.</p>` : ''}
      <h1>Connect Claude</h1>
      <p class="lede">Claude writes your quizzes, reminders and fixes. Upskill Desk stores them, sends them to your team and keeps score. Your Claude plan does the AI work; Upskill Desk has no AI inside.</p></div>
    <div class="grid2 wide-left">
      <section class="card">
        <h2>Connect with sign-in <span class="pill live">Recommended</span></h2>
        <div class="keybox"><code id="mcp-signin">${signInUrl}</code><button class="btn primary" data-copy="${signInUrl}">Copy</button></div>
        <ol class="steps">
          <li>In Claude, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li>
          <li>Name it <b>Upskill Desk</b>, paste the address above as the URL, and click <b>Add</b>, then <b>Connect</b>.</li>
          <li>An Upskill Desk window opens: sign in with <b>your</b> email and password and click <b>Allow</b>. Claude now works in your workspace only.</li>
          <li>In a new chat, make sure <b>Upskill Desk</b> is on in the tools menu, and ask for a quiz.</li>
        </ol>
        <p class="sub">${connected ? `Claude is connected by sign-in (${connected} connection${connected === 1 ? '' : 's'}).` : 'No Claude sign-ins yet.'}
          ${connected && !demo ? html`<button class="link" data-act="disconnect-claude">Disconnect Claude</button> (Claude will ask you to sign in again).` : ''}</p>
        <details class="other-way"><summary>Other way: a private link (no sign-in window)</summary>
          <div class="keybox"><code id="mcp-url">${url}</code><button class="btn" data-copy="${url}">Copy</button></div>
          <p class="sub">Paste this as the connector URL instead. Keep it private: anyone with this link can manage your quizzes. ${demo ? 'The test account’s link can’t be changed, so it keeps working for everyone trying it.' : html`<button class="link" data-act="rotate">Make a new link</button> (the old one stops working).`}</p>
        </details>
      </section>
      <section class="card">
        <h2>Things to ask</h2>
        <ul class="prompts">
          ${['Make an 8-question quiz from this leave policy, with a short read-first summary. Pass mark 80%.',
             'Add these people to Upskill Desk: Priya Sharma, priya@company.com, Sales; Rahul Mehta, rahul@company.com, Warehouse',
             'Assign the leave policy quiz to Sales and Warehouse, due next Friday, and publish it.',
             'Which questions are people getting wrong? Rewrite the ones staff flagged as confusing.',
             'Write a short reminder for everyone who is overdue, with their link.'].map((p) => html`<li><q>${p}</q><button class="btn small ghost" data-copy="${p}">Copy</button></li>`)}
        </ul>
      </section>
    </div>`;
    send(res, { title: 'Connect Claude', manager: mgr(req), active: 'connect', body });
  });

  /* ---------- JSON API used by the pages ---------- */
  const api = (fn) => async (req, res) => {
    try { res.json((await fn(req, req.manager.id)) ?? { ok: true }); } catch (e) {
      if (e instanceof S.UserError) return res.status(e.status).json({ error: e.message });
      console.error(e); res.status(500).json({ error: 'Something went wrong' });
    }
  };
  r.get('/api/changes', api((req, mid) => S.changeStamp(mid).then((stamp) => ({ stamp }))));
  r.post('/api/quizzes', api((req, mid) => S.createQuiz(mid, { title: 'Untitled quiz', questions: [] })));
  r.put('/api/quizzes/:id', api((req, mid) => S.updateQuiz(mid, req.params.id, req.body)));
  r.post('/api/quizzes/:id/status', api((req, mid) => S.setStatus(mid, req.params.id, !!req.body.live)));
  r.post('/api/quizzes/:id/duplicate', api((req, mid) => S.duplicateQuiz(mid, req.params.id)));
  r.delete('/api/quizzes/:id', api((req, mid) => S.deleteQuiz(mid, req.params.id)));
  r.post('/api/quizzes/:id/assign', api((req, mid) => S.assignQuiz(mid, req.params.id, req.body)));
  r.patch('/api/assignments/:id', api((req, mid) => S.setDue(mid, req.params.id, req.body.due_date)));
  r.delete('/api/assignments/:id', api((req, mid) => S.unassign(mid, req.params.id)));
  // Excel / CSV upload: read the file and hand the people back for the preview (nothing is saved yet)
  r.post('/api/employees/import', express.raw({ type: () => true, limit: '5mb' }), api((req) => readStaffFile(req.body, req.get('x-filename') || '')));
  r.post('/api/employees', api((req, mid) => S.addEmployees(mid, req.body.people)));
  r.patch('/api/employees/:id', api((req, mid) => S.updateEmployee(mid, req.params.id, req.body)));
  r.delete('/api/employees/:id', api((req, mid) => S.removeEmployee(mid, req.params.id)));
  r.post('/api/flags/:id/resolve', api((req, mid) => S.resolveFlag(mid, req.params.id)));
  r.post('/api/claude/disconnect', api(async (req, mid) => {
    if (isDemo(req.manager)) throw new S.UserError('The test account stays connected for everyone trying it.', 403);
    await disconnectClaude(mid);
  }));
  r.post('/api/key/rotate', api(async (req, mid) => {
    if (isDemo(req.manager)) throw new S.UserError('The test account’s link can’t be changed, so it keeps working for everyone trying it.', 403);
    await query('update managers set api_key=$2 where id=$1', [mid, S.tok(24)]); }));

  app.use(['/app', '/api'], requireManager);
  app.use(r);
}
