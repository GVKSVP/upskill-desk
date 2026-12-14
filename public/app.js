{
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bootEl = $('#boot');
const boot = bootEl ? JSON.parse(bootEl.textContent) : {};

let toastT;
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 2600);
}
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  if (method !== 'GET' && typeof live !== 'undefined') live.rebase(); // your own change: don't treat it as news
  return data;
}
const run = (fn) => (...a) => Promise.resolve(fn(...a)).catch((e) => toast(e.message, true));

// mobile table labels
$$('table.stack').forEach((t) => {
  const heads = $$('thead th', t).map((th) => th.textContent);
  $$('tbody tr', t).forEach((tr) => [...tr.cells].forEach((td, i) => (td.dataset.l = heads[i] || '')));
});

// copy buttons
document.addEventListener('click', run(async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); }
  catch { window.prompt('Copy this:', b.dataset.copy); }
}));

// actions
const acts = {
  'new-quiz': async () => { const q = await api('POST', '/api/quizzes'); location.href = `/app/quizzes/${q.id}`; },
  status: async (b) => { await api('POST', `/api/quizzes/${b.dataset.id}/status`, { live: b.dataset.live === '1' }); location.reload(); },
  duplicate: async (b) => { const q = await api('POST', `/api/quizzes/${b.dataset.id}/duplicate`); location.href = `/app/quizzes/${q.id}`; },
  'delete-quiz': async (b) => {
    if (!confirm(`Delete “${b.dataset.title}”? Its results are deleted too.`)) return;
    await api('DELETE', `/api/quizzes/${b.dataset.id}`); location.href = '/app';
  },
  unassign: async (b) => {
    if (!confirm(`Unassign ${b.dataset.name}? Their attempts on this quiz are deleted.`)) return;
    await api('DELETE', `/api/assignments/${b.dataset.aid}`); b.closest('tr').remove(); toast('Unassigned');
  },
  resolve: async (b) => { await api('POST', `/api/flags/${b.dataset.fid}/resolve`); b.closest('li').remove(); toast('Marked resolved'); },
  'remove-emp': async (b) => {
    if (!confirm(`Remove ${b.dataset.name} from the team? Their private link stops working at once.`)) return;
    await api('DELETE', `/api/employees/${b.dataset.eid}`); b.closest('tr').remove(); toast('Removed');
  },
  'disconnect-claude': async () => {
    if (!confirm('Disconnect Claude? It will ask you to sign in again next time.')) return;
    await api('POST', '/api/claude/disconnect'); location.reload();
  },
  rotate: async () => {
    if (!confirm('Make a new MCP link? The old one stops working, so you will need to update it in Claude.')) return;
    await api('POST', '/api/key/rotate'); location.reload();
  },
  print: () => window.print(),
};
document.addEventListener('click', run(async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || !acts[b.dataset.act]) return;
  e.preventDefault();
  b.disabled = true;
  try { await acts[b.dataset.act](b); } finally { b.disabled = false; }
}));

/* ---------- people and results ---------- */
const filters = $('#filters');
if (filters) filters.addEventListener('click', (e) => {
  const c = e.target.closest('.chip'); if (!c) return;
  $$('.chip', filters).forEach((x) => x.classList.toggle('on', x === c));
  $$('#people tbody tr').forEach((tr) => (tr.hidden = c.dataset.f !== 'all' && tr.dataset.status !== c.dataset.f));
});
$$('.due-input').forEach((inp) => inp.addEventListener('change', run(async () => {
  await api('PATCH', `/api/assignments/${inp.dataset.aid}`, { due_date: inp.value || null }); toast('Due date saved');
})));
const assign = $('#assign');
if (assign) assign.addEventListener('submit', run(async (e) => {
  e.preventDefault();
  const f = new FormData(assign);
  const body = { everyone: f.has('everyone'), departments: f.getAll('dept'), employee_ids: f.getAll('emp'), due_date: f.get('due') };
  if (!body.everyone && !body.departments.length && !body.employee_ids.length) return toast('Choose everyone, a department or some people', true);
  const r = await api('POST', `/api/quizzes/${assign.dataset.id}/assign`, body);
  toast(`Assigned to ${r.assigned} ${r.assigned === 1 ? 'person' : 'people'}`);
  setTimeout(() => location.reload(), 700);
}));

/* ---------- team ---------- */
const find = $('#find');
if (find) find.addEventListener('input', () => {
  const q = find.value.trim().toLowerCase();
  $$('#team tbody tr').forEach((tr) => (tr.hidden = q && !tr.dataset.q.includes(q)));
});
$$('.dept-input').forEach((inp) => inp.addEventListener('change', run(async () => {
  await api('PATCH', `/api/employees/${inp.dataset.eid}`, { department: inp.value }); toast('Department saved');
})));
const addOne = $('#add-one');
if (addOne) addOne.addEventListener('submit', run(async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(addOne));
  const r = await api('POST', '/api/employees', { people: [f] });
  if (r.errors.length) return toast(r.errors[0], true);
  toast(r.added.length ? 'Added' : 'Updated'); setTimeout(() => location.reload(), 500);
}));
const paste = $('#paste');
if (paste) {
  const ta = $('textarea', paste), pre = $('#paste-preview'), btn = $('button', paste);
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const parse = () => ta.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const p = l.split(/\t|,|;/).map((x) => x.trim());
    const ei = p.findIndex((x) => EMAIL.test(x));
    if (ei < 0) return { bad: l };
    const rest = p.filter((_, i) => i !== ei);
    return { email: p[ei], name: rest[0] || '', department: rest[1] || '' };
  }).filter((x) => x.bad || !/^name$/i.test(x.name));
  ta.addEventListener('input', () => {
    const rows = parse(); const ok = rows.filter((r) => !r.bad && r.name); const bad = rows.length - ok.length;
    pre.textContent = rows.length ? `${ok.length} ${ok.length === 1 ? 'person' : 'people'} found${bad ? `, ${bad} line${bad === 1 ? '' : 's'} without a name or email will be skipped` : ''}.` : '';
    btn.disabled = !ok.length;
  });
  // Excel / CSV: the server reads the file, we drop the people into the list for the same preview.
  const file = $('#sheet-file'), note = $('#sheet-note');
  file?.addEventListener('change', async () => {
    const f = file.files[0]; if (!f) return;
    note.textContent = `Reading ${f.name}…`;
    try {
      const r = await fetch('/api/employees/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(f.name) }, body: f });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not read that file');
      const clean = (x) => String(x || '').replace(/[,;\t\n]+/g, ' ').trim();
      ta.value = d.people.map((p) => [clean(p.name), clean(p.email), clean(p.department)].join('\t')).join('\n');
      ta.dispatchEvent(new Event('input'));
      note.textContent = `Read ${d.people.length} ${d.people.length === 1 ? 'person' : 'people'} from ${f.name}${d.skipped.length ? `; ${d.skipped.length} row${d.skipped.length === 1 ? '' : 's'} without a name or valid email skipped` : ''}${d.truncated ? ' (first 2,000 rows only)' : ''}. Check the list below, then click Add all.`;
      ta.scrollIntoView({ block: 'center' });
    } catch (err) { note.textContent = ''; toast(err.message, true); }
    file.value = '';
  });
  paste.addEventListener('submit', run(async (e) => {
    e.preventDefault();
    const people = parse().filter((r) => !r.bad && r.name);
    const r = await api('POST', '/api/employees', { people });
    toast(`${r.added.length} added, ${r.updated.length} updated${r.errors.length ? `, ${r.errors.length} skipped` : ''}`);
    setTimeout(() => location.reload(), 900);
  }));
}

/* ---------- live updates: when staff submit (or Claude changes something), open pages refresh ---------- */
var live = (() => {
  let stamp = null, touched = false, timer = null;
  const get = () => fetch('/api/changes', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => d && d.stamp).catch(() => null);
  const onEditor = () => !!document.getElementById('editor');
  document.addEventListener('input', (e) => { if (e.target.closest('main')) touched = true; }, true);
  function banner() {
    if (document.getElementById('live-note')) return;
    const n = document.createElement('div'); n.id = 'live-note'; n.setAttribute('role', 'status');
    n.innerHTML = 'New results or changes are in. <button type="button" class="btn small primary">Refresh</button>';
    n.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(n);
  }
  async function check() {
    if (document.hidden) return;
    const s = await get(); if (!s) return;
    if (stamp === null || s === stamp) { stamp = s; return; }
    stamp = s;
    const a = document.activeElement;
    const busy = touched || onEditor() || (a && a.closest('main') && a.matches('input, textarea, select'));
    if (busy) banner(); else location.reload();
  }
  if (document.querySelector('header.top nav')) { // manager pages only
    check(); timer = setInterval(check, 8000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  }
  return { rebase: () => { if (timer) get().then((s) => { if (s) stamp = s; }); } };
})();

/* ---------- quiz editor ---------- */
const ed = $('#editor');
if (ed && boot.quiz) {
  const pick = (q) => ({ title: q.title, description: q.description, summary: q.summary, pass_mark: q.pass_mark, max_attempts: q.max_attempts,
    shuffle: q.shuffle, results_after_due: q.results_after_due !== false, time_limit_min: q.time_limit_min || 0, questions: q.questions.map((x) => ({ ...x, options: [...x.options] })) });
  let st = pick(boot.quiz);
  const flagsBy = {};
  (boot.flags || []).forEach((f) => (flagsBy[f.question_id] ||= []).push(f));
  let dirty = false;
  const setDirty = (v) => { dirty = v; const s = $('.savebar .state'); if (s) { s.textContent = v ? 'Unsaved changes' : 'All changes saved'; s.classList.toggle('dirty', v); } };

  const qHtml = (q, i) => {
    const fl = flagsBy[q.id] || [];
    const opts = q.type === 'tf' ? ['True', 'False'] : q.options;
    return `<div class="qcard ${fl.length ? 'flagged' : ''}" id="q-${q.id || 'new' + i}" data-qi="${i}">
      <div class="qtop"><span class="num">Question ${i + 1}</span>
        <select data-k="type" aria-label="Question type"><option value="mcq" ${q.type === 'mcq' ? 'selected' : ''}>Multiple choice</option><option value="tf" ${q.type === 'tf' ? 'selected' : ''}>True / false</option></select>
        <button type="button" class="btn small ghost" data-q="up" ${i ? '' : 'disabled'} aria-label="Move up">↑</button>
        <button type="button" class="btn small ghost" data-q="down" ${i < st.questions.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button>
        <button type="button" class="btn small danger-ghost" data-q="del">Delete</button></div>
      ${fl.length ? `<div class="flagbox"><b>🚩 Flagged as confusing by ${fl.length} ${fl.length === 1 ? 'person' : 'people'}.</b> Editing this question and saving resolves the flags.${fl.map((f) => `<p>“${esc(f.note || 'No note')}” (${esc(f.by || 'staff member')})</p>`).join('')}</div>` : ''}
      <label>Question<textarea data-k="text" rows="2">${esc(q.text)}</textarea></label>
      ${q.correct == null ? '<p class="pick-right" role="status">Click the circle next to the right answer.</p>' : ''}
      <div class="opts" role="radiogroup" aria-label="Answer options; pick the right one">
        ${opts.map((o, k) => `<div class="opt ${q.correct === k ? 'right' : ''}">
          <input type="radio" name="c${i}" value="${k}" ${q.correct === k ? 'checked' : ''} aria-label="Mark option ${k + 1} as the right answer">
          <input type="text" data-oi="${k}" value="${esc(o)}" ${q.type === 'tf' ? 'readonly' : ''} aria-label="Option ${k + 1}">
          <span class="rlabel">${q.correct === k ? 'Right' : ''}</span>
          ${q.type === 'mcq' && opts.length > 2 ? `<button type="button" class="btn small ghost" data-q="delopt" data-oi="${k}" aria-label="Remove option ${k + 1}">✕</button>` : ''}
        </div>`).join('')}
        ${q.type === 'mcq' && opts.length < 6 ? '<button type="button" class="btn small ghost" data-q="addopt" style="justify-self:start">+ Add option</button>' : ''}
      </div>
      <label>Explanation shown after submitting<textarea data-k="explanation" rows="2">${esc(q.explanation)}</textarea></label>
    </div>`;
  };

  const render = () => {
    ed.innerHTML = `<section class="card">
      <div class="stack-form">
        <label>Title<input data-f="title" value="${esc(st.title)}"></label>
        <label>One-line description<input data-f="description" value="${esc(st.description)}"></label>
        <div class="ed-grid">
          <label>Pass mark (%)<input type="number" min="0" max="100" data-f="pass_mark" value="${st.pass_mark}"></label>
          <label>Tries allowed (0 = unlimited)<input type="number" min="0" max="20" data-f="max_attempts" value="${st.max_attempts}"></label>
          <label>Time limit, minutes (0 = none)<input type="number" min="0" max="240" data-f="time_limit_min" value="${st.time_limit_min}"></label>
          <label class="check"><input type="checkbox" data-f="shuffle" ${st.shuffle ? 'checked' : ''}> Shuffle for each person</label>
          <label class="check"><input type="checkbox" data-f="results_after_due" ${st.results_after_due ? 'checked' : ''}> Hide scores and answers from staff until the due date ends (you see them straight away)</label>
        </div>
        <label>Read-first summary (staff read this before the questions)<textarea data-f="summary" rows="7" placeholder="Short lesson. Use ## for a heading, - for bullets, **bold**.">${esc(st.summary)}</textarea></label>
      </div></section>
      <h2>${st.questions.length} ${st.questions.length === 1 ? 'question' : 'questions'}</h2>
      ${st.questions.map(qHtml).join('') || '<div class="empty card"><h3>No questions yet</h3><p>Add one below, or ask Claude to write them.</p></div>'}
      <div><button type="button" class="btn" data-q="addq">+ Add question</button></div>
      <div class="savebar"><span class="state">All changes saved</span><a class="btn" href="/app/quizzes/${boot.quiz.id}/people">Assign</a><button type="button" class="btn primary" id="save">Save changes</button></div>`;
    setDirty(dirty);
  };
  render();
  if (location.hash) setTimeout(() => { const t = document.getElementById(location.hash.slice(1)); if (t) { t.scrollIntoView({ block: 'center' }); $('textarea', t)?.focus(); } }, 50);

  ed.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.f) {
      const k = t.dataset.f;
      st[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value;
    } else {
      const card = t.closest('.qcard'); if (!card) return;
      const q = st.questions[+card.dataset.qi];
      if (t.dataset.k === 'text' || t.dataset.k === 'explanation') q[t.dataset.k] = t.value;
      else if (t.dataset.oi !== undefined && t.type === 'text') q.options[+t.dataset.oi] = t.value;
    }
    setDirty(true);
  });
  ed.addEventListener('change', (e) => {
    const t = e.target, card = t.closest('.qcard'); if (!card) return;
    const q = st.questions[+card.dataset.qi];
    if (t.type === 'radio') { q.correct = +t.value; render(); setDirty(true); }
    if (t.dataset.k === 'type') { q.type = t.value; if (q.type === 'tf') { q.options = ['True', 'False']; if (q.correct != null) q.correct = Math.min(q.correct, 1); } else if (q.options.length < 2) q.options = ['', '']; render(); setDirty(true); }
  });
  ed.addEventListener('click', run(async (e) => {
    const b = e.target.closest('[data-q], #save'); if (!b) return;
    if (b.id === 'save') return save();
    const card = b.closest('.qcard'), i = card ? +card.dataset.qi : -1, qs = st.questions;
    const act = b.dataset.q;
    if (act === 'addq') qs.push({ id: null, type: 'mcq', text: '', options: ['', '', '', ''], correct: null, explanation: '' });
    if (act === 'del') { if (!confirm(`Delete question ${i + 1}?`)) return; qs.splice(i, 1); }
    if (act === 'up') [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]];
    if (act === 'down') [qs[i + 1], qs[i]] = [qs[i], qs[i + 1]];
    if (act === 'addopt') qs[i].options.push('');
    if (act === 'delopt') { const k = +b.dataset.oi; qs[i].options.splice(k, 1); if (qs[i].correct === k) qs[i].correct = null; else if (qs[i].correct > k) qs[i].correct--; }
    render(); setDirty(true);
    if (act === 'addq') { const last = ed.querySelectorAll('.qcard'); last[last.length - 1].scrollIntoView({ block: 'center' }); $('textarea', last[last.length - 1]).focus(); }
  }));
  async function save() {
    const missing = st.questions.findIndex((q) => q.correct == null);
    if (missing >= 0) { document.getElementById(`q-${st.questions[missing].id || 'new' + missing}`)?.scrollIntoView({ block: 'center' }); throw new Error(`Question ${missing + 1}: pick the right answer before saving.`); }
    const saved = await api('PUT', `/api/quizzes/${boot.quiz.id}`, st);
    // flags on questions that changed are resolved on the server
    const keep = new Set(saved.questions.map((q) => q.id));
    const changed = new Set(st.questions.filter((q) => q.id && boot.quiz.questions.some((o) => o.id === q.id && (o.text !== q.text || JSON.stringify(o.options) !== JSON.stringify(q.options) || o.correct !== q.correct))).map((q) => q.id));
    Object.keys(flagsBy).forEach((id) => { if (!keep.has(+id) || changed.has(+id)) delete flagsBy[id]; });
    boot.quiz = saved; st = pick(saved);
    const h1 = $('.qtitle h1'); if (h1) h1.textContent = saved.title;
    dirty = false; render(); toast('Saved');
  }
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); run(save)(); } });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
}
}
