// Automatic staff emails:
//  - an invite when a person has a live quiz assigned (once per assignment);
//  - one reminder 12 hours before the due date ends, if they haven't passed yet.
// Runs every few minutes and shortly after anything that assigns, publishes or changes a due date.
import { all, one, query } from './db.js';
import { mailEnabled, sendMail } from './mailer.js';
import { deadlineOf } from './time.js';
import { esc } from './html.js';

const EVERY_MS = 5 * 60 * 1000;
export const REMIND_BEFORE_MS = 12 * 60 * 60 * 1000;

let base = process.env.PUBLIC_URL || '';
export const setBase = (b) => { if (!process.env.PUBLIC_URL && b) base = b; };

const niceDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function compose(kind, r, link) {
  const due = r.due_date ? niceDate(r.due_date) : null;
  const company = r.company || r.manager_name;
  const subject = kind === 'invite'
    ? `New training: ${r.quiz}${due ? ` (due ${due})` : ''}`
    : `Reminder: "${r.quiz}" is due ${due}`;
  const lead = kind === 'invite'
    ? `${r.manager_name} at ${company} has asked you to complete the training "${r.quiz}"${due ? `, due by the end of ${due}` : ''}.`
    : `This is a reminder that the training "${r.quiz}" is due by the end of ${due}, and it isn't complete yet.`;
  const text = `Hi ${r.name},\n\n${lead}\n\nOpen your private link to read the short lesson and take the quiz (pass mark ${r.pass_mark}%):\n${link}\n\nThis link is only for you, so please don't share it. Once you create a password, you can also sign in at ${base}/login.\n\nUpskill Desk, on behalf of ${company}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:520px">
  <p>Hi ${esc(r.name)},</p><p>${esc(lead)}</p>
  <p>Read the short lesson, then take the quiz. The pass mark is ${r.pass_mark}%.</p>
  <p><a href="${esc(link)}" style="display:inline-block;background:#4338ca;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open my training</a></p>
  <p style="color:#555;font-size:13px">This link is only for you, so please don't share it. Once you create a password, you can also sign in at ${esc(base)}/login.<br>Upskill Desk, on behalf of ${esc(company)}</p></div>`;
  return { subject, text, html };
}

// Claim the row first so two overlapping runs can never send the same email twice.
async function claim(id, col) {
  return one(`update assignments set ${col}=now() where id=$1 and ${col} is null returning id`, [id]);
}

let running = false;
export async function sweep(now = Date.now()) {
  if (!mailEnabled() || !base || running) return { sent: 0 };
  running = true;
  let sent = 0;
  try {
    const rows = await all(`select a.id, a.due_date, a.invited_at, a.reminded_at, z.title as quiz, z.pass_mark,
        e.name, e.email, e.token, m.name as manager_name, m.email as manager_email, m.company
      from assignments a join quizzes z on z.id=a.quiz_id join employees e on e.id=a.employee_id join managers m on m.id=z.manager_id
      where z.status='live' and e.active and (a.invited_at is null or (a.due_date is not null and a.reminded_at is null))
        and not exists (select 1 from attempts t where t.assignment_id=a.id and t.passed)
        -- results hidden until the due date: having submitted is enough, no reminder
        and not (z.results_after_due and a.due_date is not null
          and exists (select 1 from attempts t where t.assignment_id=a.id and t.submitted_at is not null))
      order by a.id limit 200`);
    for (const r of rows) {
      const deadline = r.due_date ? deadlineOf(r.due_date) : null;
      if (deadline && now >= deadline) continue; // closed: nothing useful to send
      const inWindow = deadline && now >= deadline - REMIND_BEFORE_MS;
      const kind = !r.invited_at ? 'invite' : inWindow && !r.reminded_at ? 'reminder' : null;
      if (!kind) continue;
      const col = kind === 'invite' ? 'invited_at' : 'reminded_at';
      if (!(await claim(r.id, col))) continue;
      try {
        const m = compose(kind, r, `${base}/t/${r.token}/a/${r.id}`);
        await sendMail({ to: r.email, toName: r.name, ...m, replyTo: { email: r.manager_email, name: r.manager_name } });
        sent++;
        // An invite sent inside the last 12 hours already says the due date, so no separate reminder.
        if (kind === 'invite' && inWindow) await query('update assignments set reminded_at=now() where id=$1', [r.id]);
      } catch (err) {
        await query(`update assignments set ${col}=null where id=$1`, [r.id]); // retry next run
        console.error(`Email to ${r.email} failed:`, err.message);
      }
    }
  } finally {
    running = false;
  }
  return { sent };
}

let soon = null;
// Run shortly after a change (batched), so invites go out within seconds of assigning.
export function kick() {
  if (!mailEnabled() || soon) return;
  soon = setTimeout(() => { soon = null; sweep().catch((e) => console.error('Email run failed:', e.message)); }, 3000);
}

export function startReminders() {
  if (!mailEnabled()) { console.log('Email is off (set BREVO_API_KEY and MAIL_FROM to turn it on)'); return; }
  console.log(`Email is on: invites, and reminders ${REMIND_BEFORE_MS / 3600000} hours before due dates end`);
  setInterval(() => sweep().catch((e) => console.error('Email run failed:', e.message)), EVERY_MS).unref();
  setTimeout(kick, 10000).unref?.();
}
