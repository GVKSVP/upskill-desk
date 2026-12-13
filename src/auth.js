// One login for everyone: a manager's email and password open the dashboard,
// a staff member's open their trainings. Sign-up creates a new manager workspace.
import bcrypt from 'bcryptjs';
import { one } from './db.js';
import { tok } from './services.js';
import { html, plain } from './html.js';
import { staffLogin } from './staff-auth.js';
import { loadSessions, signInManager, signOut, whoAmI, tooManyTries, noteFailure, clearFailures } from './sessions.js';

export const DEMO = { email: 'demo@upskilldesk.app', password: 'demo1234' };
export const isDemo = (manager) => manager?.email === DEMO.email;

export const loadManager = loadSessions;

export function requireManager(req, res, next) {
  if (req.manager) return next();
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Please log in again' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

export async function createManager({ email, name, company, password }) {
  const hash = await bcrypt.hash(password, 10);
  return one(`insert into managers(email, name, company, password_hash, api_key) values($1,$2,$3,$4,$5) returning *`,
    [email.toLowerCase(), name, company, hash, tok(24)]);
}

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : '');

// "You're signed in as ..." with a way to continue or log out. Shown wherever someone could sign in again.
export const signedInNote = (who, action = 'log in as someone else') => (who ? html`<div class="note signed-in" role="status">
  <p>You’re signed in as <b>${who.name}</b> (${who.kind === 'manager' ? 'manager' : 'staff'}, ${who.email}).</p>
  <div class="row gap"><a class="btn small primary" href="${who.home}">${who.homeLabel}</a>
    <form method="post" action="/logout"><button class="btn small">Log out</button></form></div>
  <p class="small">Or ${action} below.</p></div>` : '');

export const loginForm = ({ email = '', next = '' } = {}) => html`<form method="post" action="/login" class="stack-form">
    <input type="hidden" name="next" value="${next}">
    <label>Work email<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn primary">Log in</button>
  </form>
  <p class="muted small">Managers go to their dashboard. Staff go to their trainings. <b>Staff, first time?</b> Open the link your manager sent you and create your password there.</p>`;

function authPage(kind, { error, values = {}, next = '', who = null } = {}) {
  const signup = kind === 'signup';
  const body = html`<section class="auth">
  <h1>${signup ? 'Start your free workspace' : 'Log in'}</h1>
  <p class="muted">${signup ? 'For managers: turn any training material into a staff quiz with Claude, then track who passed.' : 'For managers and staff.'}</p>
  ${signedInNote(who, signup ? 'create a new workspace (this logs you out first)' : 'log in as someone else')}
  ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
  ${signup ? html`<form method="post" action="/signup" class="stack-form">
    <label>Your name<input name="name" required maxlength="80" autocomplete="name" value="${values.name || ''}"></label>
    <label>Company<input name="company" required maxlength="120" autocomplete="organization" value="${values.company || ''}"></label>
    <label>Work email<input name="email" type="email" required maxlength="200" autocomplete="email" value="${values.email || ''}"></label>
    <label>Password (at least 8 characters)<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
    <button class="btn primary">Create workspace</button>
  </form>
  <p class="muted small">Staff don’t sign up here: your manager adds you and sends you a link.</p>` : loginForm({ email: values.email, next })}
  <form method="post" action="/demo" class="demo-form"><button class="btn">Use the test account</button></form>
  <p class="muted small">${signup ? html`Already have an account? <a href="/login">Log in</a>` : html`New manager? <a href="/signup">Create a free workspace</a>`}</p>
</section>`;
  return plain({ title: signup ? 'Start free' : 'Log in', body }).s;
}

export function mountAuth(app) {
  // These pages always show, even when signed in, so you can switch accounts.
  app.get('/login', (req, res) => res.send(authPage('login', { next: safeNext(req.query.next), who: whoAmI(req) })));
  app.get('/signup', (req, res) => res.send(authPage('signup', { who: whoAmI(req) })));

  app.post('/login', async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const next = safeNext(req.body.next);
    if (tooManyTries(req, email))
      return res.status(429).send(authPage('login', { error: 'Too many wrong tries. Wait 15 minutes, then try again.', values: { email }, next, who: whoAmI(req) }));
    const m = email ? await one('select * from managers where email=$1', [email]) : null;
    if (m && (await bcrypt.compare(password, m.password_hash))) {
      clearFailures(req, email);
      await signInManager(req, res, m.id);
      return res.redirect(next && !next.startsWith('/t/') ? next : '/app');
    }
    const staffToken = await staffLogin(req, res, email, password); // not a manager: maybe staff
    if (staffToken) { clearFailures(req, email); return res.redirect(`/t/${staffToken}`); }
    noteFailure(req, email);
    res.status(401).send(authPage('login', { error: 'That email and password don’t match. Staff who haven’t created a password yet: open the link your manager sent you.', values: { email }, next, who: whoAmI(req) }));
  });

  app.post('/signup', async (req, res) => {
    const v = Object.fromEntries(['name', 'company', 'email'].map((k) => [k, String(req.body[k] || '').trim()]));
    v.email = v.email.toLowerCase();
    const password = String(req.body.password || '');
    let error = '';
    if (!v.name || !v.company) error = 'Please fill in your name and company.';
    else if (v.name.length > 80 || v.company.length > 120 || v.email.length > 200) error = 'That’s too long. Please shorten it.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) error = 'Please use a valid email.';
    else if (password.length < 8) error = 'Use a password of at least 8 characters.';
    else if (await one('select id from managers where email=$1', [v.email])) error = 'There is already a workspace with that email. Log in instead.';
    if (error) return res.status(400).send(authPage('signup', { error, values: v, who: whoAmI(req) }));
    const m = await createManager({ ...v, password });
    await signInManager(req, res, m.id);
    res.redirect('/app/connect?welcome=1');
  });

  app.post('/demo', async (req, res) => {
    const m = await one('select id from managers where email=$1', [DEMO.email]);
    if (!m) return res.redirect('/login');
    await signInManager(req, res, m.id);
    res.redirect('/app');
  });

  app.post('/logout', async (req, res) => {
    await signOut(req, res);
    res.redirect('/login');
  });
}
