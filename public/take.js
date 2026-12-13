{
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const boot = JSON.parse($('#boot').textContent);
const base = `/t/${encodeURIComponent(boot.token)}`;
let toastT;
const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 2800); };
async function api(url, body) {
  const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong');
  return d;
}

const intro = $('#intro'), quiz = $('#quiz'), result = $('#result');
let attempt, timer, submitting = false;

$('#start')?.addEventListener('click', async (e) => {
  e.target.disabled = true;
  try { attempt = await api(`/a/${boot.aid}/start`); } catch (err) { toast(err.message, true); e.target.disabled = false; return; }
  intro.hidden = true; quiz.hidden = false;
  quiz.innerHTML = `${attempt.time_limit_min ? '<div class="timer" id="timer" role="timer" aria-live="off"></div>' : ''}
    <form id="qform">${attempt.questions.map((q, i) => `<fieldset class="tq"><legend><span class="num">${i + 1}.</span>${esc(q.text)}</legend>
      ${q.options.map((o) => `<label class="choice"><input type="radio" name="${q.id}" value="${o.i}"> ${esc(o.text)}</label>`).join('')}</fieldset>`).join('')}
      <p class="sub" id="left" aria-live="polite"></p>
      <button class="btn primary big">Submit answers</button></form>`;
  window.scrollTo(0, 0);
  const form = $('#qform');
  const left = () => { const n = attempt.questions.filter((q) => !form.querySelector(`input[name="${q.id}"]:checked`)).length; $('#left').textContent = n ? `${n} still unanswered` : 'All answered'; return n; };
  form.addEventListener('change', left); left();
  form.addEventListener('submit', (ev) => { ev.preventDefault(); if (left() && !confirm('Some questions are unanswered. Submit anyway?')) return; submit(); });
  window.addEventListener('beforeunload', guard);
  if (attempt.time_limit_min) {
    const end = Date.now() + attempt.time_limit_min * 60e3;
    const tick = () => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      const t = $('#timer'); t.textContent = `Time left ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; t.classList.toggle('low', s <= 60);
      if (!s) { clearInterval(timer); toast('Time is up. Submitting your answers.'); submit(); }
    };
    tick(); timer = setInterval(tick, 1000);
  }
});
function guard(e) { if (!submitting) { e.preventDefault(); e.returnValue = ''; } }

async function submit() {
  if (submitting) return;
  submitting = true; clearInterval(timer);
  const answers = {};
  new FormData($('#qform')).forEach((v, k) => (answers[k] = Number(v)));
  let r;
  try { r = await api(`/attempts/${attempt.attempt_id}/submit`, { answers }); }
  catch (err) { submitting = false; toast(err.message, true); return; }
  window.removeEventListener('beforeunload', guard);
  quiz.hidden = true; result.hidden = false;
  if (r.held) {
    result.innerHTML = `<div class="score held"><div class="big">✓</div><h1>Submitted</h1>
      <p class="muted">Thanks! Your score and the right answers will appear on this page after the due date ends${boot.due ? ` (end of ${esc(boot.due)})` : ''}.</p>
      <div class="row gap" style="justify-content:center;margin-top:14px"><a class="btn primary" href="${base}">My trainings</a></div></div>`;
    window.scrollTo(0, 0);
    return;
  }
  showResult(r, true);
  window.scrollTo(0, 0);
}

function showResult(r, fresh) {
  result.hidden = false;
  result.innerHTML = `<div class="score ${r.passed ? 'pass' : 'fail'}">
      <div class="big">${r.score}%</div>
      ${fresh ? `<h1>${r.passed ? 'You passed' : 'Not this time'}</h1>` : `<h2>${r.passed ? 'You passed' : 'Your best result: not passed'}</h2>`}
      <p class="muted">${r.right} of ${r.total} right · pass mark ${r.pass_mark}%</p>
      <div class="row gap" style="justify-content:center;margin-top:14px">
        ${r.passed ? `<a class="btn primary" href="${base}/certificate/${r.attempt_id}">Get your certificate</a>` : fresh ? `<a class="btn primary" href="${base}/a/${boot.aid}">Read the summary and try again</a>` : ''}
        ${fresh ? `<a class="btn" href="${base}">My trainings</a>` : ''}</div></div>
    <h2 style="margin-bottom:12px">Review your answers</h2>
    ${r.review.map((q, i) => `<div class="tq rv ${q.ok ? '' : 'wrong'}" data-q="${q.id}">
      <p style="margin:0 0 6px;font-weight:600">${i + 1}. ${esc(q.text)}</p>
      <p class="ans">${q.ok ? '✓ Right' : '✗ Your answer: ' + esc(q.yours == null ? 'no answer' : q.options[q.yours])}</p>
      ${q.ok ? '' : `<p class="ans">Right answer: <b>${esc(q.options[q.correct])}</b></p>`}
      ${q.explanation ? `<div class="exp">${esc(q.explanation)}</div>` : ''}
      <button type="button" class="link small" data-flag>Was this question confusing?</button>
    </div>`).join('')}`;
}
if (boot.result) showResult(boot.result, false);

result.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-flag], [data-send]'); if (!b) return;
  const box = b.closest('.rv');
  if (b.dataset.flag !== undefined) {
    b.outerHTML = `<div class="flagform"><label>What was confusing? (your manager sees this)<textarea rows="2" maxlength="500"></textarea></label><button type="button" class="btn small" data-send style="justify-self:start">Send to my manager</button></div>`;
    $('textarea', box).focus();
    return;
  }
  b.disabled = true;
  try { await api('/flag', { question_id: box.dataset.q, note: $('textarea', box).value }); $('.flagform', box).outerHTML = '<p class="sub">Thanks, your manager will look at it.</p>'; }
  catch (err) { b.disabled = false; toast(err.message, true); }
});
}
