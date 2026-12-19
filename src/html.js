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

// Line icons shared by the staff and manager pages
const svg = (d) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
export const ICON = {
  book: svg('<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5a2.5 2.5 0 0 0 0 5H20"/><path d="M8 7h8M8 11h6"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  cal: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  award: svg('<circle cx="12" cy="9" r="6"/><path d="m8.5 14-1.5 7 5-3 5 3-1.5-7"/>'),
  key: svg('<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>'),
  users: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>'),
  retry: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  chart: svg('<path d="M4 4v16h16M9 16v-5M14 16V8M19 16v-3"/>'),
  star: raw('<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6-5.900-3.200-5.900 3.200 1.200-6.600L2.500 9.500l6.600-.900z"/></svg>'),
  flag: svg('<path d="M5 21V4M5 4h13l-3 4 3 4H5"/>'),
};

const LOGO = raw(`<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="currentColor"/><path d="M9 16.5l4.5 4.5L23 11.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

const THEME_BTN = raw(`<button type="button" class="theme-toggle" aria-label="Switch to dark mode" title="Switch to dark mode"><svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>`);

const FONT = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Inter:wght@400;500;600;700&display=swap';

function head(title) {
  return html`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Upskill Desk</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="${FONT}" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="${FONT}"></noscript>
<script>try{var t=localStorage.getItem('ud-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}</script>
<link rel="stylesheet" href="/static/app.css?v=${V}">
<script src="/static/theme.js?v=${V}" defer></script>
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
  <form method="post" action="/logout" class="who">${THEME_BTN}<span>${manager.company || manager.name}</span><button class="link">Log out</button></form>
</div></header>
<main class="wrap">${body}</main>
<div id="toast" role="status" aria-live="polite"></div>
${data !== undefined ? boot(data) : ''}<script src="/static/${script}.js?v=${V}" defer></script>
</body></html>`;
}

// Staff and public pages: no manager navigation
export function plain({ title, body, data, script, cls = '' }) {
  return html`${head(title)}<body class="plain ${cls}">
<header class="top slim"><div class="wrap topin"><a class="brand" href="/">${LOGO}<span>Upskill Desk</span></a>${THEME_BTN}</div></header>
<main class="wrap narrow">${body}</main>
<div id="toast" role="status" aria-live="polite"></div>
${data !== undefined ? boot(data) : ''}${script ? html`<script src="/static/${script}.js?v=${V}" defer></script>` : ''}
</body></html>`;
}

export const bare = (title, body, cls = '') => html`${head(title)}<body class="${cls}">${body}</body></html>`;
