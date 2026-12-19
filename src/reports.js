// What gets sent once a quiz's due date ends: each person's own result, and for the manager the
// full results with everyone's feedback and an Excel workbook. The workbook can also be downloaded
// at any time from the People and results page.
import { all } from './db.js';
import { esc, fmtDate } from './html.js';
import { fmtDateTime } from './time.js';
import { workbook } from './xlsx.js';
import * as S from './services.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// "Overdue" mixes people who failed with people who never opened it, so reports say which it was.
export const outcome = (p) => (p.passed ? 'Passed' : p.tries ? 'Not passed' : p.status === 'overdue' ? 'Not completed' : 'Not started');

export async function quizReport(mid, quizId) {
  const quiz = await S.getQuiz(mid, quizId);
  const { people, totals } = await S.results(mid, quiz.id);
  const best = new Map((await all(`select distinct on (t.assignment_id) t.assignment_id, t.correct_count, t.total, t.answers
    from attempts t join assignments a on a.id=t.assignment_id where a.quiz_id=$1 and t.submitted_at is not null
    order by t.assignment_id, t.score desc, t.submitted_at desc`, [quiz.id])).map((t) => [t.assignment_id, t]));
  const scores = people.filter((p) => p.best != null).map((p) => p.best);
  return {
    quiz, people, totals, best,
    average: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    feedback: S.feedbackSummary(people),
    stats: await S.questionStats(mid, quiz.id),
  };
}

export function reportWorkbook(r) {
  const { quiz, people, totals, best, feedback, stats } = r;
  const given = people.filter((p) => p.rating);
  const when = (t) => (t ? fmtDateTime(t) : '');
  return workbook([
    { name: 'Summary', widths: [34, 60], head: ['Quiz', quiz.title], rows: [
      ['Report made on', when(new Date())], ['Pass mark (%)', quiz.pass_mark], ['People assigned', totals.assigned],
      ['Completed (submitted)', totals.submitted], ['Not completed', totals.assigned - totals.submitted], ['Passed', totals.passed],
      ['Completed but not passed', people.filter((p) => p.tries && !p.passed).length], ['Average score (%)', r.average ?? 'No scores yet'],
      ['Feedback received', given.length], ['Average rating (out of 5)', feedback.average ?? 'No ratings yet'],
    ] },
    { name: 'Results', widths: [24, 32, 18, 14, 15, 11, 14, 10, 14, 22, 22],
      head: ['Name', 'Email', 'Department', 'Completed', 'Result', 'Score (%)', 'Right answers', 'Tries', 'Due date', 'Last submitted', 'Passed on'],
      rows: people.map((p) => { const t = best.get(p.id); return [p.name, p.email, p.department, p.tries ? 'Yes' : 'No', outcome(p), p.best, t ? `${t.correct_count} of ${t.total}` : '', p.tries, fmtDate(p.due_date), when(p.last_at), when(p.passed_at)]; }) },
    { name: 'Feedback', widths: [24, 32, 18, 14, 16, 70, 22], head: ['Name', 'Email', 'Department', 'Rating (1-5)', 'Difficulty', 'Comment', 'Sent on'],
      rows: given.map((p) => [p.name, p.email, p.department, p.rating, S.DIFFICULTY[p.difficulty], p.comment, when(p.feedback_at)]) },
    { name: 'Answers', widths: [24, 32, 10, 60, 36, 36, 10], head: ['Name', 'Email', 'Question', 'Question text', 'Their answer', 'Right answer', 'Right?'],
      rows: people.flatMap((p) => {
        const by = new Map((best.get(p.id)?.answers || []).map((a) => [a.q, a]));
        return quiz.questions.flatMap((q, i) => { const a = by.get(q.id); return a ? [[p.name, p.email, i + 1, q.text, a.c == null ? 'No answer' : q.options[a.c], q.options[q.correct], a.ok ? 'Yes' : 'No']] : []; });
      }) },
    { name: 'Questions', widths: [10, 60, 36, 12, 12, 14, 36], head: ['Question', 'Question text', 'Right answer', 'Answered', 'Got it wrong', 'Wrong (%)', 'Most common wrong answer'],
      rows: [...stats.questions].sort((a, b) => a.number - b.number).map((q) => [q.number, q.text, q.correct, q.answered, q.wrong, q.wrong_pct, q.most_common_wrong_answer?.option]) },
  ]);
}

export const reportFilename = (title) => `${title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'quiz'}-results.xlsx`;

/* ---------- emails ---------- */

const MUT = 'color:#5f6475', BOX = 'border:1px solid #e3e5ee;border-radius:12px;padding:14px 16px;margin:0 0 10px';
const h2 = (t) => `<h2 style="font-size:17px;margin:26px 0 10px">${t}</h2>`;
export const button = (href, label) => `<a href="${esc(href)}" style="display:inline-block;background:#2f3ad6;color:#ffffff;padding:12px 20px;border-radius:9px;text-decoration:none;font-weight:bold">${esc(label)}</a>`;
// One look for every email, with inline styles because mail apps ignore stylesheets.
export const shell = (heading, inner, foot) => `<div style="background:#f5f6fa;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#15161d">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e3e5ee;border-radius:16px;overflow:hidden">
<div style="background:#1b2080;color:#ffffff;padding:22px 26px"><div style="font-size:13px;font-weight:bold;color:#c3c8ff">Upskill Desk</div><div style="font-size:22px;font-weight:bold;line-height:1.3;margin-top:6px">${esc(heading)}</div></div>
<div style="padding:22px 26px">${inner}</div>
<div style="padding:14px 26px;border-top:1px solid #e3e5ee;font-size:13px;${MUT}">${foot}</div></div></div>`;
const tiles = (list) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px"><tr>${list.map(([v, l]) => `<td style="background:#f5f6fa;padding:12px 8px;text-align:center;border:2px solid #ffffff"><div style="font-size:22px;font-weight:bold">${esc(v)}</div><div style="font-size:13px;${MUT}">${esc(l)}</div></td>`).join('')}</tr></table>`;

// r: assignment row from reminders.js; review: S.staffReview(), or null when they never submitted.
export function staffReportMail(r, review, { link, base }) {
  const company = r.company || r.manager_name;
  const foot = `Sent on behalf of ${esc(company)}. Reply to reach ${esc(r.manager_name)}.`;
  if (!review) {
    const lead = `The training "${r.quiz}" closed at the end of ${fmtDate(r.due_date)}, and we didn't receive your answers, so it is recorded as not completed.`;
    const next = `If you still need to take it, reply to this email and ask ${r.manager_name} for a new due date.`;
    return { subject: `Not completed: ${r.quiz}`, text: `Hi ${r.name},\n\n${lead}\n\n${next}\n\nUpskill Desk, on behalf of ${company}`,
      html: shell('Training not completed', `<p>Hi ${esc(r.name)},</p><p>${esc(lead)}</p><p>${esc(next)}</p>`, foot) };
  }
  const verdict = review.passed ? 'You passed' : 'Not passed this time';
  const line = `${review.right} of ${review.total} right. The pass mark is ${review.pass_mark}%.`;
  const cert = review.passed ? `${base}/t/${r.token}/certificate/${review.attempt_id}` : null;
  const ans = (q) => (q.yours == null ? 'No answer' : q.options[q.yours]);
  const ask = r.has_feedback ? '' : `How was this quiz? Tell ${r.manager_name} on your results page. It takes a few seconds.`;
  const text = `Hi ${r.name},\n\nHere is your report for "${r.quiz}".\n\n${verdict}: ${review.score}%\n${line}\n\n${review.review.map((q, i) => `${i + 1}. ${q.text}\n   ${q.ok ? 'Right' : 'Wrong'}. Your answer: ${ans(q)}${q.ok ? '' : `\n   Right answer: ${q.options[q.correct]}`}${q.explanation ? `\n   ${q.explanation}` : ''}`).join('\n\n')}\n\n${cert ? `Certificate: ${cert}\n` : ''}Your results page: ${link}\n${ask ? `\n${ask}\n` : ''}\nUpskill Desk, on behalf of ${company}`;
  const html = shell(`${verdict}: ${review.score}%`, `<p>Hi ${esc(r.name)},</p><p>Here is your report for <b>${esc(r.quiz)}</b>. ${esc(line)}</p>
  <p>${button(cert || link, cert ? 'Get your certificate' : 'Open your results')}</p>
  ${ask ? `<p>${esc(ask)} <a href="${esc(link)}" style="color:#2f3ad6">Give feedback</a></p>` : ''}
  ${h2('Your answers')}
  ${review.review.map((q, i) => `<div style="${BOX}"><b>${i + 1}. ${esc(q.text)}</b><br><span style="color:${q.ok ? '#137a46' : '#b42330'};font-weight:bold">${q.ok ? 'Right' : 'Wrong'}</span>: ${esc(ans(q))}${q.ok ? '' : `<br>Right answer: <b>${esc(q.options[q.correct])}</b>`}${q.explanation ? `<br><span style="font-size:14px;${MUT}">${esc(q.explanation)}</span>` : ''}</div>`).join('')}`, foot);
  return { subject: `Your result: ${r.quiz} (${review.score}%)`, text, html };
}

const SHOW = 60; // people listed in the email itself; the workbook always has everyone
export function managerReportMail(rep, { name, due, link }) {
  const { quiz, people, totals, feedback, stats } = rep;
  const given = people.filter((p) => p.rating);
  const hard = stats.questions.filter((q) => q.wrong).slice(0, 3);
  const score = (p) => (p.best == null ? '–' : `${p.best}%`);
  const lead = `"${quiz.title}" closed at the end of ${fmtDate(due)}. ${totals.submitted} of ${plural(totals.assigned, 'person', 'people')} completed it and ${totals.passed} passed. The attached Excel file has everyone's marks, answers and feedback.`;
  const fbLine = given.length ? `${plural(given.length, 'person', 'people')} gave feedback, with an average rating of ${feedback.average} out of 5.` : 'Nobody has given feedback yet.';
  const said = (p) => [`${p.rating} out of 5`, S.DIFFICULTY[p.difficulty]].filter(Boolean).join(', ');
  const shown = people.slice(0, SHOW), more = people.length > SHOW ? `And ${people.length - SHOW} more in the Excel file.` : '';
  const text = `Hi ${name},\n\n${lead}\n\nRESULTS\n${shown.map((p) => `- ${p.name}: ${outcome(p)}, ${score(p)}`).join('\n')}${more ? `\n${more}` : ''}\n\nFEEDBACK\n${fbLine}\n${given.map((p) => `- ${p.name}: ${said(p)}${p.comment ? `. "${p.comment}"` : ''}`).join('\n')}\n\n${hard.length ? `HARDEST QUESTIONS\n${hard.map((q) => `- ${q.text} (${q.wrong_pct}% got it wrong)`).join('\n')}\n\n` : ''}Open the results: ${link}`;
  const th = `style="text-align:left;font-size:13px;${MUT};padding:8px 6px;border-bottom:1px solid #e3e5ee"`, td = 'style="padding:9px 6px;border-bottom:1px solid #e3e5ee;vertical-align:top"';
  const colour = (p) => (p.passed ? '#137a46' : p.tries ? '#b42330' : '#a65300');
  const html = shell(`Results are in: ${quiz.title}`, `<p>Hi ${esc(name)},</p><p>${esc(lead)}</p>
  ${tiles([[`${totals.submitted}/${totals.assigned}`, 'Completed'], [String(totals.passed), 'Passed'], [rep.average == null ? '–' : `${rep.average}%`, 'Average score'], [feedback.average == null ? '–' : `${feedback.average}/5`, 'Rating']])}
  <p>${button(link, 'Open the results')}</p>
  ${h2('Results')}<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:14px"><tr><th ${th}>Name</th><th ${th}>Result</th><th ${th}>Score</th></tr>
  ${shown.map((p) => `<tr><td ${td}><b>${esc(p.name)}</b><br><span style="font-size:13px;${MUT}">${esc(p.department || p.email)}</span></td><td ${td}><span style="color:${colour(p)};font-weight:bold">${outcome(p)}</span></td><td ${td}>${score(p)}</td></tr>`).join('')}</table>${more ? `<p>${more}</p>` : ''}
  ${h2('Feedback')}<p>${esc(fbLine)}</p>${given.map((p) => `<div style="${BOX}"><b>${esc(p.name)}</b> <span style="${MUT}">${esc(said(p))}</span>${p.comment ? `<br>${esc(p.comment)}` : ''}</div>`).join('')}
  ${hard.length ? `${h2('Hardest questions')}${hard.map((q) => `<div style="${BOX}">${esc(q.text)}<br><b>${q.wrong_pct}%</b> got it wrong (${q.wrong} of ${q.answered})</div>`).join('')}` : ''}`,
  'Sent automatically when the due date ended.');
  return { subject: `Results: ${quiz.title} (${totals.submitted} of ${totals.assigned} completed)`, text, html };
}
