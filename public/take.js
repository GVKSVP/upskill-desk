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
let attempt, timer, submitting = false, showStep = () => {};
const LETTERS = 'ABCDEFGH';

// "How was this quiz?" goes into the [data-fb] slot once the person has submitted.
let fb = boot.feedback;
const FB_LABELS = ['Poor', 'Could be better', 'Okay', 'Good', 'Excellent'];
const FB_DIFF = { easy: 'Too easy', right: 'About right', hard: 'Too hard' };
const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6-5.900-3.200-5.900 3.200 1.200-6.600L2.500 9.500l6.600-.900z"/></svg>';
function feedback(editing) {
  const slot = $('[data-fb]'); if (!slot) return;
  if (fb && !editing) {
    slot.innerHTML = `<section class="fbcard sent" role="status"><div><h2 tabindex="-1">Thanks for your feedback</h2><p class="sub">You gave it ${fb.rating} out of 5. Your manager can see it.</p></div><button type="button" class="btn small" data-fbedit>Change it</button></section>`;
    return;
  }
  const v = fb || {};
  slot.innerHTML = `<form class="fbcard" id="fbform"><h2>How was this quiz?</h2><p class="sub">It takes a few seconds. Your manager sees your answer with your name.</p>
    <fieldset class="rate"><legend class="visually-hidden">Your rating</legend>${FB_LABELS.map((l, i) => `<label title="${l}"><input type="radio" class="visually-hidden" name="rating" value="${i + 1}" ${v.rating === i + 1 ? 'checked' : ''}><span class="visually-hidden">${i + 1} out of 5, ${l}</span>${STAR}</label>`).join('')}<span id="ratelabel" aria-hidden="true">${v.rating ? FB_LABELS[v.rating - 1] : 'Pick a star'}</span></fieldset>
    <fieldset class="diff"><legend>How hard was it?</legend>${Object.entries(FB_DIFF).map(([k, l]) => `<label><input type="radio" class="visually-hidden" name="difficulty" value="${k}" ${v.difficulty === k ? 'checked' : ''}>${l}</label>`).join('')}</fieldset>
    <label>Anything to improve? (optional)<textarea name="comment" rows="2" maxlength="1000">${esc(v.comment || '')}</textarea></label>
    <button class="btn primary">Send feedback</button></form>`;
}
document.addEventListener('change', (e) => { if (e.target.name === 'rating') $('#ratelabel').textContent = FB_LABELS[e.target.value - 1]; });
document.addEventListener('click', (e) => { if (e.target.closest('[data-fbedit]')) { feedback(true); $('#fbform input:checked').focus(); } });
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'fbform') return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target)), b = $('button', e.target);
  if (!d.rating) { toast('Pick a star to rate it first', true); $('input', e.target).focus(); return; }
  b.disabled = true;
  try { fb = await api(`/a/${boot.aid}/feedback`, { ...d, rating: Number(d.rating) }); feedback(); $('[data-fb] h2').focus(); }
  catch (err) { b.disabled = false; toast(err.message, true); }
});
if (boot.submitted && !boot.result) feedback();

// One question at a time, then a "check your answers" step. Every question stays in the form, so a
// timed-out quiz still sends whatever was answered.
function player(qs) {
  const last = qs.length; // the step after the last question is the check step
  let step = 0;
  quiz.innerHTML = `<div class="qbar"><div class="qbar-row"><b id="where"></b><span id="timer" class="timer" role="timer" aria-live="off" hidden></span></div>
      <div class="qprog"><span></span></div></div>
    <form id="qform">
      ${qs.map((q, i) => `<fieldset class="tq step" data-step="${i}" hidden><legend tabindex="-1">${esc(q.text)}</legend>
        ${q.options.map((o, k) => `<label class="choice"><input type="radio" class="visually-hidden" name="${q.id}" value="${o.i}"><span class="letter" aria-hidden="true">${LETTERS[k]}</span><span>${esc(o.text)}</span></label>`).join('')}</fieldset>`).join('')}
      <section class="tq step" data-step="${last}" hidden><h2 tabindex="-1">Check your answers</h2><p class="muted" id="left"></p>
        <ol class="qcheck">${qs.map((q, i) => `<li><button type="button" data-go="${i}"><span class="num">${i + 1}</span><span class="qt"><b>${esc(q.text)}</b><span class="picked"></span></span></button></li>`).join('')}</ol></section>
      <div class="qnav"><button type="button" class="btn big" id="back">Back</button><button class="btn primary big" id="next"></button></div>
      <p class="sub center keys">Tip: press A, B, C… to pick an answer and Enter to continue.</p>
    </form>`;
  const form = $('#qform');
  const picked = (q) => form.querySelector(`input[name="${q.id}"]:checked`);
  const paint = () => {
    const done = qs.filter(picked).length, left = last - done;
    $('.qprog span').style.width = `${last ? (done / last) * 100 : 100}%`;
    $('#left').textContent = left ? `${left} ${left === 1 ? 'question is' : 'questions are'} still unanswered. Unanswered questions count as wrong.` : 'Everything is answered. Submit when you’re ready.';
    $('#left').classList.toggle('warn-text', left > 0);
    qs.forEach((q, i) => {
      const li = quiz.querySelectorAll('.qcheck li')[i], p = picked(q);
      li.classList.toggle('missing', !p);
      $('.picked', li).textContent = p ? p.closest('.choice').lastElementChild.textContent : 'Not answered';
    });
    $('#next').textContent = step === last ? (left ? 'Submit anyway' : 'Submit answers') : step === last - 1 ? 'Check answers' : picked(qs[step]) ? 'Next' : 'Skip for now';
  };
  showStep = (n, focus = true) => {
    step = Math.max(0, Math.min(last, n));
    quiz.querySelectorAll('.step').forEach((s) => (s.hidden = +s.dataset.step !== step));
    $('#where').textContent = step === last ? 'Almost done' : `Question ${step + 1} of ${last}`;
    $('#back').style.visibility = step ? 'visible' : 'hidden';
    $('.keys').hidden = step === last;
    paint();
    window.scrollTo(0, 0);
    if (focus) quiz.querySelector('.step:not([hidden]) [tabindex="-1"]').focus({ preventScroll: true });
  };
  form.addEventListener('change', paint);
  form.addEventListener('submit', (e) => { e.preventDefault(); if (step === last) submit(); else showStep(step + 1); });
  $('#back').addEventListener('click', () => showStep(step - 1));
  quiz.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) showStep(+b.dataset.go); });
  document.addEventListener('keydown', (e) => {
    if (quiz.hidden || step === last || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' && e.target.tagName === 'LEGEND') { e.preventDefault(); showStep(step + 1); return; }
    const k = e.key.length === 1 ? LETTERS.indexOf(e.key.toUpperCase()) : -1;
    const opt = k >= 0 && quiz.querySelectorAll('.step:not([hidden]) input')[k];
    if (opt) { opt.checked = true; opt.focus(); paint(); }
  });
  showStep(0);
}

$('#start')?.addEventListener('click', async (e) => {
  e.target.disabled = true;
  try { attempt = await api(`/a/${boot.aid}/start`); } catch (err) { toast(err.message, true); e.target.disabled = false; return; }
  intro.hidden = true; quiz.hidden = false;
  player(attempt.questions);
  window.addEventListener('beforeunload', guard);
  if (attempt.time_limit_min) {
    const end = Date.now() + attempt.time_limit_min * 60e3;
    const tick = () => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      const t = $('#timer'); t.hidden = false; t.textContent = `Time left ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; t.classList.toggle('low', s <= 60);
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
  catch (err) { submitting = false; showStep(Infinity); toast(err.message, true); return; } // stay on the last step so they can press Submit again
  window.removeEventListener('beforeunload', guard);
  quiz.hidden = true; result.hidden = false;
  if (r.held) {
    result.innerHTML = `<div class="score held"><div class="bigtick" aria-hidden="true">✓</div><h1>Submitted</h1>
      <p class="muted">Thanks! Your score and the right answers will appear on this page after the due date ends${boot.due ? ` (end of ${esc(boot.due)})` : ''}.</p>
      <div class="row gap" style="justify-content:center;margin-top:14px"><a class="btn primary" href="${base}">My trainings</a></div></div><div data-fb></div>`;
    feedback();
    window.scrollTo(0, 0);
    return;
  }
  showResult(r, true);
  window.scrollTo(0, 0);
}

function showResult(r, fresh) {
  result.hidden = false;
  const wrong = r.review.filter((q) => !q.ok).length;
  result.innerHTML = `<div class="score ${r.passed ? 'pass' : 'fail'} ${fresh && r.passed ? 'party' : ''}">
      ${fresh && r.passed ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--i:${i};--x:${(i * 37) % 100}"></i>`).join('')}</div>` : ''}
      <div class="ring big-ring" style="--p:${r.score}"><div><b>${r.score}%</b><span>your score</span></div></div>
      ${fresh ? `<h1>${r.passed ? 'You passed!' : 'Not this time'}</h1>` : `<h2>${r.passed ? 'You passed' : 'Your best result: not passed'}</h2>`}
      <p class="muted">${r.right} of ${r.total} right · pass mark ${r.pass_mark}%</p>
      <div class="row gap" style="justify-content:center;margin-top:14px">
        ${r.passed ? `<a class="btn primary" href="${base}/certificate/${r.attempt_id}">Get your certificate</a>` : fresh ? `<a class="btn primary" href="${base}/a/${boot.aid}">Read the summary and try again</a>` : ''}
        ${fresh ? `<a class="btn" href="${base}">My trainings</a>` : ''}</div></div>
    <div data-fb></div>
    <div class="card-head"><h2>Review your answers</h2>${wrong && wrong < r.review.length ? `<button type="button" class="chip" id="only-wrong" aria-pressed="false">Show only wrong answers (${wrong})</button>` : ''}</div>
    ${r.review.map((q, i) => `<div class="tq rv ${q.ok ? '' : 'wrong'}" data-q="${q.id}">
      <p style="margin:0 0 6px;font-weight:600">${i + 1}. ${esc(q.text)}</p>
      <p class="ans">${q.ok ? '✓ Right' : '✗ Your answer: ' + esc(q.yours == null ? 'no answer' : q.options[q.yours])}</p>
      ${q.ok ? '' : `<p class="ans">Right answer: <b>${esc(q.options[q.correct])}</b></p>`}
      ${q.explanation ? `<div class="exp">${esc(q.explanation)}</div>` : ''}
      <button type="button" class="link small" data-flag>Was this question confusing?</button>
    </div>`).join('')}`;
  feedback();
}
if (boot.result) showResult(boot.result, false);

result.addEventListener('click', async (e) => {
  const w = e.target.closest('#only-wrong');
  if (w) {
    const on = w.classList.toggle('on'); w.setAttribute('aria-pressed', on);
    result.querySelectorAll('.rv:not(.wrong)').forEach((x) => (x.hidden = on));
    return;
  }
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
