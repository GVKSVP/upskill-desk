import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';
import { seedDemo } from './seed.js';
import { mountMcp } from './mcp.js';
import { mountAuth, loadManager, DEMO, loginForm, signedInNote } from './auth.js';
import { whoAmI, pruneSessions } from './sessions.js';
import { mountOAuth } from './oauth.js';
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

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/static', express.static(path.join(root, '..', 'public'), { maxAge: '1h' }));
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
        <div class="row gap"><a class="btn primary big" href="/signup">Start free</a>
          <form method="post" action="/demo"><button class="btn big">Use the test account</button></form></div>
        <p class="sub">Test account: ${DEMO.email} / ${DEMO.password}</p>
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
  </section>`;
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
setInterval(() => pruneSessions().catch(() => {}), 6 * 3600e3).unref();
app.listen(port, () => console.log(`Upskill Desk running on http://localhost:${port}`));
