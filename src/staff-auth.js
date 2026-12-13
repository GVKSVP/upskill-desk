// Staff login. Only people a manager added can get in:
// the first time, they open the private link from their manager and create a password there.
// After that they can sign in at /staff/login with their work email and password, on any device.
import bcrypt from 'bcryptjs';
import { all, one, query } from './db.js';
import { tok, staffByToken } from './services.js';
import { html, plain } from './html.js';

const COOKIE = 'ud_staff';

async function startStaffSession(req, res, empId) {
  const t = tok(24);
  await query('insert into staff_sessions(token, employee_id) values($1,$2)', [t, empId]);
  res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
}

// The signed-in staff member, or null. Removed staff (inactive) never count.
export async function staffFromCookie(req) {
  const t = req.cookies?.[COOKIE];
  if (!t) return null;
  return one(`select e.id, e.token from staff_sessions s join employees e on e.id=s.employee_id where s.token=$1 and e.active`, [t]);
}

// Signs a staff member in if the email and password match. Returns their token, or null.
export async function staffLogin(req, res, rawEmail, password) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) return null;
  // The same email can be staff at more than one company: try each.
  const rows = await all('select id, token, password_hash from employees where email=$1 and active and password_hash is not null order by id desc', [email]);
  for (const r of rows) {
    if (await bcrypt.compare(String(password || ''), r.password_hash)) {
      await startStaffSession(req, res, r.id);
      return r.token;
    }
  }
  return null;
}

function loginPage({ error, email = '' } = {}) {
  return plain({
    title: 'Staff login',
    body: html`<section class="auth">
    <h1>Staff login</h1>
    <p class="muted">See and take the trainings your manager assigned to you.</p>
    ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
    <form method="post" action="/staff/login" class="stack-form">
      <label>Work email<input name="email" type="email" required autocomplete="email" value="${email}"></label>
      <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
      <button class="btn primary">Log in</button>
    </form>
    <p class="muted small"><b>First time here?</b> Open the training link your manager sent you and create your password there.
      Forgot your password? Ask your manager for your link again and set a new one.</p>
    <p class="muted small">Managers can log in here too, or at <a href="/login">Log in</a>.</p>
  </section>`,
  }).s;
}

function passwordPage(emp, { error } = {}) {
  const first = !emp.has_password;
  return plain({
    title: first ? 'Create your password' : 'Change your password',
    body: html`<p class="crumbs"><a href="/t/${emp.token}">My trainings</a></p>
    <section class="auth">
    <h1>${first ? 'Create your password' : 'Change your password'}</h1>
    <p class="muted">${first ? `Then you can log in any time at Staff login with ${emp.email}.` : `You log in with ${emp.email}.`}</p>
    ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
    <form method="post" action="/t/${emp.token}/password" class="stack-form">
      <input type="hidden" name="email" value="${emp.email}" autocomplete="username">
      <label>New password (at least 8 characters)<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
      <label>Type it again<input name="password2" type="password" required minlength="8" autocomplete="new-password"></label>
      <button class="btn primary">${first ? 'Create password' : 'Save new password'}</button>
    </form></section>`,
  }).s;
}

export function mountStaffAuth(app) {
  app.get('/staff', (req, res) => res.redirect('/staff/login'));

  app.get('/staff/login', async (req, res) => {
    const me = await staffFromCookie(req);
    res.redirect(me ? `/t/${me.token}` : '/login');
  });

  app.post('/staff/login', async (req, res) => {
    const t = await staffLogin(req, res, req.body.email, req.body.password);
    if (t) return res.redirect(`/t/${t}`);
    res.status(401).send(loginPage({ error: 'That email and password don’t match. If you haven’t created a password yet, open the link your manager sent you.', email: String(req.body.email || '') }));
  });

  app.post('/staff/logout', async (req, res) => {
    const t = req.cookies?.[COOKIE];
    if (t) await query('delete from staff_sessions where token=$1', [t]);
    res.clearCookie(COOKIE);
    res.redirect('/login');
  });

  // Create or change the password. Reached only through the private link, so only added staff can do it.
  app.get('/t/:token/password', async (req, res) => {
    const emp = await staffByToken(req.params.token);
    if (!emp) return res.redirect('/t/' + encodeURIComponent(req.params.token));
    res.set('X-Robots-Tag', 'noindex').set('Referrer-Policy', 'no-referrer').send(passwordPage(emp));
  });

  app.post('/t/:token/password', async (req, res) => {
    const emp = await staffByToken(req.params.token);
    if (!emp) return res.redirect('/t/' + encodeURIComponent(req.params.token));
    const p = String(req.body.password || ''), p2 = String(req.body.password2 || '');
    const error = p.length < 8 ? 'Use at least 8 characters.' : p !== p2 ? 'The two passwords don’t match.' : '';
    if (error) return res.status(400).send(passwordPage(emp, { error }));
    await query('update employees set password_hash=$2 where id=$1', [emp.id, await bcrypt.hash(p, 10)]);
    await query('delete from staff_sessions where employee_id=$1', [emp.id]); // sign out other devices
    await startStaffSession(req, res, emp.id);
    res.redirect(`/t/${emp.token}?pw=1`);
  });
}
