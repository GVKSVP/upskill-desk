// Render's free plan puts the app to sleep after 15 minutes with no visits, and the next visitor
// then waits about a minute. So while people are using the app, it keeps itself awake: every
// 10 minutes it visits its own public /health page, but only if a real visitor (a manager, staff
// member, Claude or a monitor) came in the last hour. After an hour with no real visits it stops,
// and Render puts it to sleep about 15 minutes later, which saves the free plan's hours.
// /health doesn't touch the database, so the database can still sleep.
// KEEP_AWAKE=off turns this off; KEEP_AWAKE_MINUTES changes the one-hour window.
const EVERY_MS = 10 * 60 * 1000;
const SELF = 'x-upskill-keepawake';
let lastVisit = Date.now(); // a fresh start counts as a visit: someone just woke the app

// Express middleware: notes every request that isn't our own ping.
export function noteVisit(req, res, next) {
  if (!req.get(SELF)) lastVisit = Date.now();
  next();
}

export function startKeepAwake(base) {
  if (process.env.KEEP_AWAKE === 'off') return;
  if (!process.env.RENDER_EXTERNAL_URL && process.env.KEEP_AWAKE !== 'on') return;
  const windowMs = (Number(process.env.KEEP_AWAKE_MINUTES) || 60) * 60 * 1000;
  setInterval(() => {
    if (Date.now() - lastVisit > windowMs) return; // nobody around: let it sleep
    fetch(`${base}/health`, { headers: { [SELF]: '1' }, signal: AbortSignal.timeout(30000) }).catch(() => {});
  }, EVERY_MS).unref();
  console.log(`Keep-awake on: stays awake for ${windowMs / 60000} minutes after the last visit`);
}
