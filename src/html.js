// Tiny HTML templating: every value is escaped unless wrapped in raw().
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
// Changes on every deploy, so browsers fetch the new CSS and scripts.
const V = Date.now().toString(36);

export const raw = (s) => new Raw(String(s));
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(fmt).join('') : esc(v));
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += fmt(vals[i]); });
  return new Raw(out);
}
// JSON for a <script type="application/json"> block
export const boot = (data) => raw(`<script type="application/json" id="boot">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);

// Very small markdown for the read-first summary: ## headings, - bullets, **bold**, paragraphs.
export function lesson(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  return raw(String(text || '').split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return '';
    if (lines.every((l) => /^[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    return lines.map((l) => (l.startsWith('## ') || l.startsWith('# ') ? `<h3>${inline(l.replace(/^#+ /, ''))}</h3>`
      : /^[-*] /.test(l) ? `<ul><li>${inline(l.slice(2))}</li></ul>` : `<p>${inline(l)}</p>`)).join('');
  }).join(''));
}

export const fmtDate = (d) => {
  if (!d) return '';
  const x = typeof d === 'string' && d.length === 10 ? new Date(d + 'T00:00:00Z') : new Date(d);
  return x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

export const STATUS = { passed: 'Passed', failed: 'Failed', not_started: 'Not started', overdue: 'Overdue' };
const PILL = { ...STATUS, live: 'Live', draft: 'Draft', soon: 'Due soon', submitted: 'Submitted' };
export const pill = (s) => html`<span class="pill ${s}">${PILL[s] || s}</span>`;

const LOGO = raw(`<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor"/><path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

function head(title) {
  return html`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Upskill Desk</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/app.css?v=${V}">
<link rel="icon" href="data:image/svg+xml,${raw(encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#2f3ad6"/><path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'))}">
</head>`;
}

// Manager pages
export function page({ title, manager, active, body, data, script = 'app' }) {
  const nav = [['/app', 'Dashboard', 'dash'], ['/app/team', 'Team', 'team'], ['/app/report', 'Report', 'report'], ['/app/connect', 'Connect Claude', 'connect']];
  return html`${head(title)}<body data-page="${active}">
<header class="top"><div class="wrap topin">
  <a class="brand" href="/app">${LOGO}<span>Upskill Desk</span></a>
  <nav>${nav.map(([h, t, k]) => html`<a href="${h}" class="${k === active ? 'on' : ''}">${t}</a>`)}</nav>
  <form method="post" action="/logout" class="who"><span>${manager.company || manager.name}</span><button class="link">Log out</button></form>
</div></header>
<main class="wrap">${body}</main>
<div id="toast" role="status" aria-live="polite"></div>
${data !== undefined ? boot(data) : ''}<script src="/static/${script}.js?v=${V}" defer></script>
</body></html>`;
}

// Staff and public pages: no manager navigation
export function plain({ title, body, data, script, cls = '' }) {
  return html`${head(title)}<body class="plain ${cls}">
<header class="top slim"><div class="wrap topin"><a class="brand" href="/">${LOGO}<span>Upskill Desk</span></a></div></header>
<main class="wrap narrow">${body}</main>
<div id="toast" role="status" aria-live="polite"></div>
${data !== undefined ? boot(data) : ''}${script ? html`<script src="/static/${script}.js?v=${V}" defer></script>` : ''}
</body></html>`;
}

export const bare = (title, body, cls = '') => html`${head(title)}<body class="${cls}">${body}</body></html>`;
