// Sign-in sessions for managers and staff, kept in one place so a browser is only ever
// signed in as ONE person: signing in as anyone first signs the browser out of everything.
import bcrypt from 'bcryptjs';
import { one, query } from './db.js';
import { tok } from './services.js';

// Passwords copied from a page often pick up a space at the start or end; accept those too.
export async function passwordMatches(password, hash) {
  if (!hash) return false;
  const p = String(password ?? '');
  if (await bcrypt.compare(p, hash)) return true;
  return p.trim() !== p && p.trim() !== '' && bcrypt.compare(p.trim(), hash);
}

export const MGR_COOKIE = 'ud_sid';
export const STAFF_COOKIE = 'ud_staff';
const DAYS = 30;
const cookieOpts = (req) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });

export async function signOut(req, res) {
  const m = req.cookies?.[MGR_COOKIE], s = req.cookies?.[STAFF_COOKIE];
  if (m) await query('delete from sessions where token=$1', [m]);
  if (s) await query('delete from staff_sessions where token=$1', [s]);
  if (m) res.clearCookie(MGR_COOKIE, cookieOpts(req));
  if (s) res.clearCookie(STAFF_COOKIE, cookieOpts(req));
  if (req.cookies) { delete req.cookies[MGR_COOKIE]; delete req.cookies[STAFF_COOKIE]; }
  req.manager = null;
  req.staffUser = null;
}

export async function signInManager(req, res, managerId) {
  await signOut(req, res);
  const t = tok(24);
  await query('insert into sessions(token, manager_id) values($1,$2)', [t, managerId]);
  res.cookie(MGR_COOKIE, t, { ...cookieOpts(req), maxAge: DAYS * 864e5 });
}

export async function signInStaff(req, res, employeeId) {
  await signOut(req, res);
  const t = tok(24);
  await query('insert into staff_sessions(token, employee_id) values($1,$2)', [t, employeeId]);
  res.cookie(STAFF_COOKIE, t, { ...cookieOpts(req), maxAge: DAYS * 864e5 });
}

// Runs on every request: sets req.manager or req.staffUser. Sessions older than 30 days don't count.
export async function loadSessions(req, res, next) {
  try {
    const m = req.cookies?.[MGR_COOKIE], s = req.cookies?.[STAFF_COOKIE];
    if (m) req.manager = await one(`select m.* from sessions x join managers m on m.id=x.manager_id
      where x.token=$1 and x.created_at > now() - interval '${DAYS} days'`, [m]);
    if (s) req.staffUser = await one(`select e.id, e.token, e.name, e.email from staff_sessions x join employees e on e.id=x.employee_id
      where x.token=$1 and e.active and x.created_at > now() - interval '${DAYS} days'`, [s]);
    next();
  } catch (e) { next(e); }
}

// Who this browser is signed in as, for "You're signed in as ..." notices.
export function whoAmI(req) {
  if (req.manager) return { name: req.manager.name, email: req.manager.email, kind: 'manager', home: '/app', homeLabel: 'Open my dashboard' };
  if (req.staffUser) return { name: req.staffUser.name, email: req.staffUser.email, kind: 'staff', home: `/t/${req.staffUser.token}`, homeLabel: 'Open my trainings' };
  return null;
}

// Clears expired sessions now and then.
export async function pruneSessions() {
  await query(`delete from sessions where created_at < now() - interval '${DAYS} days'`);
  await query(`delete from staff_sessions where created_at < now() - interval '${DAYS} days'`);
}

// Slows down password guessing: 8 wrong tries per address+email in 15 minutes, then a pause.
const fails = new Map();
const WINDOW = 15 * 60e3, LIMIT = 8;
const k = (req, email) => `${req.ip}|${String(email || '').trim().toLowerCase()}`;
export function tooManyTries(req, email) {
  const f = fails.get(k(req, email));
  if (!f) return false;
  if (Date.now() - f.t > WINDOW) { fails.delete(k(req, email)); return false; }
  return f.n >= LIMIT;
}
export function noteFailure(req, email) {
  if (fails.size > 20000) fails.clear();
  const key = k(req, email), f = fails.get(key);
  if (!f || Date.now() - f.t > WINDOW) fails.set(key, { n: 1, t: Date.now() });
  else f.n++;
}
export const clearFailures = (req, email) => fails.delete(k(req, email));


