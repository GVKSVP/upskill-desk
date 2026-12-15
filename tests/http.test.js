// Starts the real server on a spare port with a throwaway database and checks the public surface:
// pages load, private pages need a login, and the MCP endpoint demands OAuth.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { freshDbEnv } from './helpers.js';

const port = 4100 + Math.floor(Math.random() * 800);
const base = `http://localhost:${port}`;
let server;

before(async () => {
  const dir = freshDbEnv();
  server = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(port), PGLITE_DIR: dir, PUBLIC_URL: base, KEEP_AWAKE: 'off' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
});
after(() => server?.kill());

const get = (path, opts = {}) => fetch(base + path, { redirect: 'manual', ...opts });

test('health check and home page load', async () => {
  assert.equal((await get('/health')).status, 200);
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Upskill Desk/);
});

test('manager pages need a login', async () => {
  const r = await get('/app');
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /\/login/);
});

test('a wrong password is refused', async () => {
  const r = await get('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'email=nobody%40test.dev&password=wrong-password',
  });
  assert.notEqual(r.status, 302);
});

test('an unknown staff link is refused', async () => {
  assert.equal((await get('/t/not-a-real-token-123')).status, 403);
});

test('the MCP endpoint requires OAuth and advertises how to get it', async () => {
  const r = await get('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate') || '', /Bearer/);
  const meta = await get('/.well-known/oauth-authorization-server');
  assert.equal(meta.status, 200);
  const doc = await meta.json();
  assert.ok(doc.authorization_endpoint && doc.token_endpoint && doc.registration_endpoint);
  assert.ok(doc.code_challenge_methods_supported.includes('S256'));
});

test('static files are cached for a long time', async () => {
  const r = await get('/static/app.css');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control') || '', /immutable/);
});
