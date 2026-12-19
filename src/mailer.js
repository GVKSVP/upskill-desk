// Sends email through Brevo's HTTP API (free plan: 300 emails a day).
// HTTP rather than SMTP because many free hosts, Render included, block SMTP ports.
// Without BREVO_API_KEY and MAIL_FROM, email is simply off and the app works as before.

const KEY = () => process.env.BREVO_API_KEY;
const FROM = () => process.env.MAIL_FROM;

export const mailEnabled = () => !!(KEY() && FROM());

export async function sendMail({ to, toName, subject, text, html, replyTo, attachments }) {
  if (!mailEnabled()) throw new Error('Email is not configured');
  const body = {
    sender: { email: FROM(), name: process.env.MAIL_FROM_NAME || 'Upskill Desk' },
    to: [{ email: to, ...(toName ? { name: toName } : {}) }],
    subject,
    textContent: text,
    htmlContent: html,
    ...(replyTo?.email ? { replyTo } : {}),
    ...(attachments?.length ? { attachment: attachments.map((a) => ({ name: a.name, content: a.content.toString('base64') })) } : {}),
  };
  const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': KEY(), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
