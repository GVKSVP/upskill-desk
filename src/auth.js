import bcrypt from 'bcryptjs';
import { one, query } from './db.js';
import { tok } from './services.js';
import { html, plain } from './html.js';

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

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/app');

function authPage(kind, { error, values = {}, next = '' } = {}) {
  const signup = kind === 'signup';
  const body = html`<section class="auth">
  <h1>${signup ? 'Start your free workspace' : 'Manager login'}</h1>
  <p class="muted">${signup ? 'Turn any training material into a staff quiz with Claude, then track who passed.' : 'Welcome back.'}</p>
  ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
  <form method="post" action="/${kind}" class="stack-form">
    <input type="hidden" name="next" value="${next}">
    ${signup ? html`<label>Your name<input name="name" required autocomplete="name" value="${values.name || ''}"></label>
    <label>Company<input name="company" required autocomplete="organization" value="${values.company || ''}"></label>` : ''}
    <label>Work email<input name="email" type="email" required autocomplete="email" value="${values.email || ''}"></label>
    <label>Password<input name="password" type="password" required minlength="${signup ? 8 : 1}" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
    <button class="btn primary">${signup ? 'Create workspace' : 'Log in'}</button>
  </form>
  <form method="post" action="/demo" class="demo-form"><button class="btn">Use the test account</button></form>
  <p class="muted small">${signup ? html`Already have an account? <a href="/login">Log in</a>` : html`New here? <a href="/signup">Create a workspace</a>`}</p>
  <p class="muted small">Are you staff taking a training? <a href="/staff/login">Staff login</a></p>
</section>`;
  return plain({ title: signup ? 'Sign up' : 'Log in', body }).s;
}

export function mountAuth(app) {
  app.get('/login', (req, res) => (req.manager ? res.redirect('/app') : res.send(authPage('login', { next: req.query.next }))));
  app.get('/signup', (req, res) => (req.manager ? res.redirect('/app') : res.send(authPage('signup'))));

  app.post('/login', async (req, res) => {
    const { email = '', password = '', next } = req.body;
    const m = await one('select * from managers where email=$1', [email.trim().toLowerCase()]);
    if (!m || !(await bcrypt.compare(password, m.password_hash)))
      return res.status(401).send(authPage('login', { error: 'That email and password don’t match.', values: { email }, next }));
    await startSession(req, res, m.id);
    res.redirect(safeNext(next));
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
