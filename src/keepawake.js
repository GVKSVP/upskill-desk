// Render's free plan puts the app to sleep after 15 minutes with no visits, and the next visitor
// then waits about a minute. While the app runs on Render, it visits its own public /health page
// every 10 minutes so it never reaches 15 idle minutes. /health doesn't touch the database, so the
// database can still sleep and save its free hours. Set KEEP_AWAKE=off to turn this off.
const EVERY_MS = 10 * 60 * 1000;

export function startKeepAwake(base) {
  if (process.env.KEEP_AWAKE === 'off') return;
  if (!process.env.RENDER_EXTERNAL_URL && process.env.KEEP_AWAKE !== 'on') return;
  const ping = () => fetch(`${base}/health`, { signal: AbortSignal.timeout(30000) }).catch(() => {});
  setInterval(ping, EVERY_MS).unref();
  console.log(`Keep-awake on: visiting ${base}/health every ${EVERY_MS / 60000} minutes`);
}
