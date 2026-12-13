import bcrypt from 'bcryptjs';
import { one, query } from './db.js';
import { tok } from './services.js';
import { html, plain } from './html.js';
import { staffLogin, staffFromCookie } from './staff-auth.js';

const COOKIE = 'ud_sid';
export const DEMO = { email: 'demo@upskilldesk.app', password: 'demo1234' };

export async function loadManager(req, res, next) {
  const sid = req.cookies?.[COOKIE];
  if (sid) req.manager = await one('select m.* from sessions s join managers m on m.id=s.manager_id where s.token=$1', [sid]);
  next();
}

export function requireManager(req, res, next) {
  if (req.manager) return next();
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Please log in again' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

async function startSession(req, res, mid) {
  const t = tok(24);
  await query('insert into sessions(token, manager_id) values($1,$2)', [t, mid]);
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
}

export async function createManager({ email, name, company, password }) {
  const hash = await bcrypt.hash(password, 10);
  return one(`insert into managers(email, name, company, password_hash, api_key) values($1,$2,$3,$4,$5) returning *`,
    [email.toLowerCase(), name, company, hash, tok(24)]);
}

export const loginForm = ({ email = '', next = '' } = {}) => html`<form method="post" action="/login" class="stack-form">
    <input type="hidden" name="next" value="${next}">
    <label>Work email<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn primary">Log in</button>
  </form>
  <p class="muted small">Managers go to their dashboard. Staff go to their trainings. <b>Staff, first time?</b> Open the link your manager sent you and create your password there.</p>`;

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/app');

function authPage(kind, { error, values = {}, next = '' } = {}) {
  const signup = kind === 'signup';
  const body = html`<section class="auth">
  <h1>${signup ? 'Start your free workspace' : 'Log in'}</h1>
  <p class="muted">${signup ? 'Turn any training material into a staff quiz with Claude, then track who passed.' : 'For managers and staff.'}</p>
  ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
  ${!signup ? loginForm({ email: values.email, next }) : html`<form method="post" action="/signup" class="stack-form">
    <input type="hidden" name="next" value="${next}">
    ${html`<label>Your name<input name="name" required autocomplete="name" value="${values.name || ''}"></label>
    <label>Company<input name="company" required autocomplete="organization" value="${values.company || ''}"></label>`}
    <label>Work email<input name="email" type="email" required autocomplete="email" value="${values.email || ''}"></label>
    <label>Password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
    <button class="btn primary">Create workspace</button>
  </form>`}
  <form method="post" action="/demo" class="demo-form"><button class="btn">Use the test account</button></form>
  <p class="muted small">${signup ? html`Already have an account? <a href="/login">Log in</a>` : html`New here? <a href="/signup">Create a workspace</a>`}</p>
</section>`;
  return plain({ title: signup ? 'Sign up' : 'Log in', body }).s;
}

export function mountAuth(app) {
  app.get('/login', async (req, res) => {
    if (req.manager) return res.redirect('/app');
    const me = await staffFromCookie(req);
    if (me) return res.redirect(`/t/${me.token}`);
    res.send(authPage('login', { next: req.query.next }));
  });
  app.get('/signup', (req, res) => (req.manager ? res.redirect('/app') : res.send(authPage('signup'))));

  app.post('/login', async (req, res) => {
    const { email = '', password = '', next } = req.body;
    const m = await one('select * from managers where email=$1', [email.trim().toLowerCase()]);
    if (m && (await bcrypt.compare(password, m.password_hash))) {
      await startSession(req, res, m.id);
      return res.redirect(safeNext(next));
    }
    // not a manager: maybe staff
    const staffToken = await staffLogin(req, res, email, password);
    if (staffToken) return res.redirect(`/t/${staffToken}`);
    res.status(401).send(authPage('login', { error: 'That email and password don’t match.', values: { email }, next }));
  });

  app.post('/signup', async (req, res) => {
    const v = Object.fromEntries(['name', 'company', 'email', 'password'].map((k) => [k, String(req.body[k] || '').trim()]));
    let error = '';
    if (!v.name || !v.company) error = 'Please fill in your name and company.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) error = 'Please use a valid email.';
    else if (v.password.length < 8) error = 'Use a password of at least 8 characters.';
    else if (await one('select id from managers where email=$1', [v.email.toLowerCase()])) error = 'There is already an account with that email. Try logging in.';
    if (error) return res.status(400).send(authPage('signup', { error, values: v }));
    const m = await createManager(v);
    await startSession(req, res, m.id);
    res.redirect('/app/connect?welcome=1');
  });

  app.post('/demo', async (req, res) => {
    const m = await one('select id from managers where email=$1', [DEMO.email]);
    if (!m) return res.redirect('/login');
    await startSession(req, res, m.id);
    res.redirect('/app');
  });

  app.post('/logout', async (req, res) => {
    const sid = req.cookies?.[COOKIE];
    if (sid) await query('delete from sessions where token=$1', [sid]);
    res.clearCookie(COOKIE);
    res.redirect('/login');
  });
}
