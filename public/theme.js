// Light / dark toggle. The choice is saved in this browser; with no choice, the device setting is used.
(() => {
  const root = document.documentElement;
  const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const label = () => document.querySelectorAll('.theme-toggle').forEach((b) => {
    const t = dark() ? 'Switch to light mode' : 'Switch to dark mode';
    b.setAttribute('aria-label', t); b.title = t;
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.theme-toggle')) return;
    root.dataset.theme = dark() ? 'light' : 'dark';
    try { localStorage.setItem('ud-theme', root.dataset.theme); } catch {}
    label();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', label);
  label();
})();
