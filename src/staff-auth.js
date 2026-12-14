// Staff accounts. Only people a manager added can get in: the first time, they open the
// private link from their manager and create a password there. After that they log in on
// the one login page (/login) with their work email and that password, on any device.
import bcrypt from 'bcryptjs';
import { all, query } from './db.js';
import { staffByToken } from './services.js';
import { html, plain } from './html.js';
import { signInStaff, passwordMatches } from './sessions.js';

// The signed-in staff member, or null (set by loadSessions on every request).
export const staffFromCookie = async (req) => req.staffUser || null;

// Signs a staff member in if the email and password match. Returns their token, or null.
export async function staffLogin(req, res, rawEmail, password) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !password) return null;
  // The same email can be staff at more than one company: try each.
  const rows = await all('select id, token, password_hash from employees where email=$1 and active and password_hash is not null order by id desc', [email]);
  for (const r of rows) {
    if (await passwordMatches(password, r.password_hash)) {
      await signInStaff(req, res, r.id);
      return r.token;
    }
  }
  return null;
}

function passwordPage(emp, { error } = {}) {
  const first = !emp.has_password;
  return plain({
    title: first ? 'Create your password' : 'Change your password',
    body: html`<p class="crumbs"><a href="/t/${emp.token}">My trainings</a></p>
    <section class="auth">
    <h1>${first ? 'Create your password' : 'Change your password'}</h1>
    <p class="muted">${first ? `Then you can log in any time on the Upskill Desk home page with ${emp.email}.` : `You log in with ${emp.email}.`}</p>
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
  // Old addresses: there is one login page now.
  app.get(['/staff', '/staff/login'], (req, res) => res.redirect(req.staffUser ? `/t/${req.staffUser.token}` : '/login'));
  app.post('/staff/login', (req, res) => res.redirect(307, '/login'));
  app.post('/staff/logout', (req, res) => res.redirect(307, '/logout'));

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
    const error = p.length < 8 ? 'Use at least 8 characters.' : p.length > 200 ? 'That password is too long.' : p !== p2 ? 'The two passwords don’t match.' : '';
    if (error) return res.status(400).send(passwordPage(emp, { error }));
    await query('update employees set password_hash=$2 where id=$1', [emp.id, await bcrypt.hash(p, 10)]);
    await query('delete from staff_sessions where employee_id=$1', [emp.id]); // sign out their other devices
    await signInStaff(req, res, emp.id); // this browser is now this staff member (any manager session here ends)
    res.redirect(`/t/${emp.token}?pw=1`);
  });
}
