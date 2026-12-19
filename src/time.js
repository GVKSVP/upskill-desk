// Dates in the app's time zone. A due date of 2026-12-20 means "by the end of 20 Dec" in APP_TZ.
export const TZ = process.env.APP_TZ || 'Asia/Kolkata';

const parts = (t, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).formatToParts(new Date(t)).map((p) => [p.type, p.value]));

// Today's date (YYYY-MM-DD) in APP_TZ.
export function today(t = Date.now()) {
  const p = parts(t, TZ);
  return `${p.year}-${p.month}-${p.day}`;
}

const offsetMs = (t) => {
  const p = parts(t, TZ);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
};

// "18 Dec 2026, 4:20 pm" in APP_TZ.
export const fmtDateTime = (t) => new Date(t).toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

// The moment a due date ends (midnight after it, in APP_TZ), as epoch milliseconds.
export function deadlineOf(due) {
  const [y, m, d] = due.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d + 1);
  return guess - offsetMs(guess);
}
