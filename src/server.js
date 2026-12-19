import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';
import { seedDemo } from './seed.js';
import { mountMcp } from './mcp.js';
import { mountAuth, loadManager, DEMO, loginForm, signedInNote } from './auth.js';
import { whoAmI, pruneSessions } from './sessions.js';
import { mountOAuth, PUBLIC_BASE } from './oauth.js';
import { startKeepAwake, noteVisit } from './keepawake.js';
import { mountManager, baseOf } from './routes-manager.js';
import { mountStaff } from './routes-staff.js';
import { mountStaffAuth } from './staff-auth.js';
import { html, plain } from './html.js';
import { UserError } from './services.js';
import { startReminders, setBase } from './reminders.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
// Remember the public address for links in emails (PUBLIC_URL, when set, always wins).
app.use((req, res, next) => { if (!/^(localhost|127\.|\[::1\])/.test(req.hostname || '')) setBase(baseOf(req)); next(); });

app.use(noteVisit); // real visits keep the app awake for a while (see keepawake.js)
app.get('/health', (req, res) => res.json({ ok: true }));
// Page links add ?v=<deploy stamp> to these files, so browsers can keep them for a year.
app.use('/static', express.static(path.join(root, '..', 'public'), { maxAge: '365d', immutable: true }));
// Pages depend on who is signed in, so browsers must never reuse an old copy.
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
mountMcp(app, baseOf); // has its own JSON parser and key check

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use((req, res, next) => loadManager(req, res, next).catch(next));
mountOAuth(app); // Claude's "Sign in with Upskill Desk" window (OAuth)

app.get('/', (req, res) => {
  const body = html`<section class="landing">
    <div class="landing-grid">
      <div class="hero">
        <h1>Turn any training material into a staff quiz, with the Claude you already pay for</h1>
        <p class="lede">Give Claude a policy, handbook, SOP or just a topic. It writes the quiz. Upskill Desk sends each person a private link, grades them, issues certificates and shows you who is behind.</p>
        <div class="row gap"><a class="btn primary big" href="/signup">Start free</a></div>
        <p class="sub">Test account: log in with <b>${DEMO.email}</b> / <b>${DEMO.password}</b></p>
      </div>
      <section class="auth home-login" aria-labelledby="login-h">
        <h2 id="login-h">Log in</h2>
        <p class="muted">For managers and staff. We open the right page for you.</p>
        ${signedInNote(whoAmI(req))}${loginForm()}
      </section>
    </div>
    <ol class="how">
      <li><b>Ask Claude</b><span>“Make a quiz from our leave policy, due Friday.”</span></li>
      <li><b>Check it in Upskill Desk</b><span>Edit any question, set the pass mark, publish.</span></li>
      <li><b>Staff take it</b><span>They log in or open their link, take the quiz and get a certificate.</span></li>
    </ol>
  </section>
  <section class="mk" aria-labelledby="why-h">
    <h2 id="why-h">The problem</h2>
    <p class="lede">Every company has policies, safety rules and SOPs that staff must know. Most of them send a PDF and hope people read it. When an auditor, a client or a new law asks for proof that staff were trained, there is none.</p>
  </section>
  <section class="mk" aria-labelledby="feat-h">
    <h2 id="feat-h">What Upskill Desk does</h2>
    <ul class="feats">
      <li><b>Claude writes the quiz</b><span>Paste a policy, handbook or SOP, or just name a topic. Claude writes a short lesson and the questions, with explanations.</span></li>
      <li><b>You stay in control</b><span>Edit any question or answer, set the pass mark, tries allowed, time limit and due date before anything goes live.</span></li>
      <li><b>A private link for each person</b><span>Only staff you added can take a quiz. Add them one by one, from an Excel or CSV file, or by asking Claude.</span></li>
      <li><b>Works like a real exam</b><span>Staff see their score and the right answers after the due date, so answers can’t be passed around. You see every result straight away.</span></li>
      <li><b>Emails that send themselves</b><span>Each person gets their link, a reminder 12 hours before the due date, and their result after it.</span></li>
      <li><b>The full report in your inbox</b><span>When a quiz closes you get everyone’s marks, answers and feedback as an Excel file, plus certificates and a compliance report for audits.</span></li>
    </ul>
  </section>
  <section class="mk" aria-labelledby="who-h">
    <h2 id="who-h">Made for small teams that must prove training</h2>
    <ul class="tags"><li>Clinics and pharmacies</li><li>Logistics and warehouses</li><li>Restaurants and cafés</li><li>Retail stores</li><li>Offices: HR, POSH and IT policies</li><li>Schools and training centres</li></ul>
  </section>
  <section class="mk" aria-labelledby="price-h">
    <h2 id="price-h">Simple pricing</h2>
    <p class="lede">No AI bill from us: the writing happens in the Claude you already pay for, so Upskill Desk can stay cheap.</p>
    <div class="plans">
      <div class="plan"><h3>Free</h3><p class="price">$0</p><p class="muted">Up to 10 staff, every feature included.</p><a class="btn" href="/signup">Start free</a></div>
      <div class="plan best"><h3>Team</h3><p class="price">$2 <small>per staff member / month</small></p><p class="muted">After your first 10 staff. A 50-person company pays $80 a month.</p><a class="btn primary" href="/signup">Start free</a></div>
    </div>
    <p class="small">Early access: every workspace is free while we are in early access. Paid plans start later, with notice.</p>
  </section>
  <section class="mk" aria-labelledby="faq-h">
    <h2 id="faq-h">Questions</h2>
    <div class="faq">
      <details><summary>Do I need Claude?</summary><p>The manager uses Claude (any plan that supports connectors) to write quizzes and ask about results. Staff don’t need Claude or any account: they use their link or log in with a password.</p></details>
      <details><summary>Does Upskill Desk use AI itself?</summary><p>No. There is no AI inside Upskill Desk and no AI keys. Claude does the writing on your own plan and sends the result to Upskill Desk through MCP, the standard way Claude connects to apps.</p></details>
      <details><summary>Can Claude see other companies’ data?</summary><p>No. You connect Claude by signing in to your own workspace, and Claude can only reach that workspace. You can disconnect it at any time from the Connect Claude page.</p></details>
      <details><summary>Is our data safe?</summary><p>Passwords are stored only as secure hashes, staff links are long random keys, and each staff member sees only their own trainings. Data is stored in Singapore.</p></details>
      <details><summary>Can staff take quizzes on their phone?</summary><p>Yes. Every page works on phones, in light or dark mode.</p></details>
      <details><summary>Can I fix a question after it goes live?</summary><p>Yes. Edit it in the app or ask Claude to rewrite it. The “Hardest questions” page shows which questions people got wrong most and which ones staff flagged as confusing.</p></details>
    </div>
  </section>
  <section class="mk cta">
    <h2>Turn your next policy into a quiz in 2 minutes</h2>
    <div class="row gap"><a class="btn primary big" href="/signup">Start free</a><a class="btn big" href="/login">Log in</a></div>
  </section>
  <footer class="foot"><span>© 2026 Upskill Desk</span><span>No AI inside: your Claude does the writing</span><span>Hosted in Singapore</span></footer>`;
  res.send(plain({ title: 'Staff training quizzes, written by Claude', body, cls: 'home' }).s);
});

mountAuth(app);
mountManager(app);
mountStaffAuth(app);
mountStaff(app);

app.use((req, res) => res.status(404).send(plain({ title: 'Not found', body: html`<section class="center-msg"><h1>Page not found</h1><p><a href="/">Go home</a></p></section>` }).s));
app.use((err, req, res, next) => {
  if (err instanceof UserError) {
    return req.accepts('html') && !req.originalUrl.startsWith('/api')
      ? res.status(err.status).send(plain({ title: 'Not found', body: html`<section class="center-msg"><h1>${err.message}</h1><p><a href="/app">Back to dashboard</a></p></section>` }).s)
      : res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  res.status(500).send('Something went wrong');
});

const port = Number(process.env.PORT) || 3000;
await initDb();
await seedDemo();
startReminders();
startKeepAwake(PUBLIC_BASE);
setInterval(() => pruneSessions().catch(() => {}), 6 * 3600e3).unref();
app.listen(port, () => console.log(`Upskill Desk running on http://localhost:${port}`));
