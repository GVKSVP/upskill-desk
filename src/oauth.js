// "Sign in with Upskill Desk" for Claude (OAuth 2.1, as the MCP standard asks for).
// When a manager adds https://<app>/mcp as a connector, Claude opens our sign-in window,
// the manager logs in with their Upskill Desk email and password and clicks Allow, and Claude
// gets a token tied to that manager's workspace. No secret link to copy.
// The MCP library handles discovery, client registration, PKCE checks and the token endpoint;
// this file supplies the accounts, the sign-in page and the storage.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { one, query, json } from './db.js';
import { tok } from './services.js';
import { html, plain } from './html.js';
import { signInManager, passwordMatches, tooManyTries, noteFailure, clearFailures } from './sessions.js';

export const PUBLIC_BASE = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const ISSUER = new URL(PUBLIC_BASE + '/');
export const MCP_URL = new URL(PUBLIC_BASE + '/mcp');
const ACCESS_SECONDS = 60 * 60; // 1 hour; Claude refreshes it by itself
const REFRESH_DAYS = 30;
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/* ---------- the provider the MCP library calls ---------- */

const clientsStore = {
  async getClient(clientId) {
    const r = await one('select info from oauth_clients where client_id=$1', [clientId]);
    return r?.info;
  },
  async registerClient(client) {
    const full = { ...client, client_id: crypto.randomUUID(), client_id_issued_at: Math.floor(Date.now() / 1000) };
    await query('insert into oauth_clients(client_id, info) values($1, $2::jsonb)', [full.client_id, json(full)]);
    return full;
  },
};

// Sign-in requests waiting for the manager to log in and click Allow (10 minutes).
const pending = new Map();
const PENDING_MS = 10 * 60e3;
const prunePending = () => { const now = Date.now(); for (const [k, v] of pending) if (v.expires < now) pending.delete(k); };

async function issueTokens(clientId, managerId, scopes, resource) {
  const access = tok(32), refresh = tok(32);
  await query(`insert into oauth_tokens(token_hash, kind, client_id, manager_id, scopes, resource, expires_at)
    values($1,'access',$2,$3,$4,$5, now() + interval '${ACCESS_SECONDS} seconds')`, [hash(access), clientId, managerId, scopes, resource]);
  await query(`insert into oauth_tokens(token_hash, kind, client_id, manager_id, scopes, resource, expires_at)
    values($1,'refresh',$2,$3,$4,$5, now() + interval '${REFRESH_DAYS} days')`, [hash(refresh), clientId, managerId, scopes, resource]);
  return { access_token: access, token_type: 'bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh, ...(scopes ? { scope: scopes } : {}) };
}

export const provider = {
  clientsStore,

  // Show our sign-in window. The library has already checked the client, redirect address and PKCE challenge.
  async authorize(client, params, res) {
    prunePending();
    const id = tok(18);
    pending.set(id, {
      clientId: client.client_id, clientName: client.client_name || 'Claude', redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge, state: params.state, scopes: (params.scopes || []).join(' '),
      resource: params.resource?.href || null, expires: Date.now() + PENDING_MS,
    });
    res.set('Cache-Control', 'no-store').set('X-Frame-Options', 'DENY');
    res.send(signInPage(id, res.req));
  },

  async challengeForAuthorizationCode(client, code) {
    const c = await one('select code_challenge, client_id from oauth_codes where code_hash=$1', [hash(code)]);
    if (!c || c.client_id !== client.client_id) throw new InvalidGrantError('Invalid authorization code');
    return c.code_challenge;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
    // Mark used in the same step, so a code can never be exchanged twice.
    const c = await one(`update oauth_codes set used=true where code_hash=$1 and not used and expires_at > now() returning *`, [hash(code)]);
    if (!c || c.client_id !== client.client_id) throw new InvalidGrantError('Invalid or expired authorization code');
    if (redirectUri && redirectUri !== c.redirect_uri) throw new InvalidGrantError('redirect_uri does not match');
    return issueTokens(client.client_id, c.manager_id, c.scopes, c.resource);
  },

  async exchangeRefreshToken(client, refreshToken) {
    // Refresh tokens are single-use: each refresh gives a new pair.
    const t = await one(`delete from oauth_tokens where token_hash=$1 and kind='refresh' and expires_at > now() returning *`, [hash(refreshToken)]);
    if (!t || t.client_id !== client.client_id) throw new InvalidGrantError('Invalid or expired refresh token');
    const m = await one('select id from managers where id=$1', [t.manager_id]);
    if (!m) throw new InvalidGrantError('Account no longer exists');
    return issueTokens(client.client_id, t.manager_id, t.scopes, t.resource);
  },

  async verifyAccessToken(token) {
    const t = await one(`select client_id, manager_id, scopes, resource, expires_at from oauth_tokens
      where token_hash=$1 and kind='access' and expires_at > now()`, [hash(token)]);
    if (!t) throw new InvalidTokenError('Invalid or expired token');
    return {
      token, clientId: t.client_id, scopes: t.scopes ? t.scopes.split(' ') : [],
      expiresAt: Math.floor(new Date(t.expires_at).getTime() / 1000),
      resource: t.resource ? new URL(t.resource) : undefined, extra: { managerId: t.manager_id },
    };
  },

  async revokeToken(client, { token }) {
    await query('delete from oauth_tokens where token_hash=$1 and client_id=$2', [hash(token), client.client_id]);
  },
};

/* ---------- the sign-in window ---------- */

function signInPage(id, req, { error, email = '' } = {}) {
  const p = pending.get(id);
  const host = p ? (() => { try { return new URL(p.redirectUri).host; } catch { return p.redirectUri; } })() : '';
  const m = req?.manager;
  const body = html`<section class="auth oauth">
    <p class="eyebrow">Connect to Claude</p>
    <h1>Sign in to Upskill Desk</h1>
    <p class="muted"><b>${p?.clientName || 'Claude'}</b> wants to manage quizzes, staff and results in your Upskill Desk workspace.
      You’ll return to <b>${host}</b> afterwards.</p>
    ${error ? html`<p class="err" role="alert">${error}</p>` : ''}
    ${m ? html`<form method="post" action="/oauth/approve" class="stack-form">
        <input type="hidden" name="request" value="${id}">
        <p class="note">Signed in as <b>${m.name}</b> (${m.email}), workspace <b>${m.company}</b>.</p>
        <button class="btn primary" name="decision" value="allow">Allow access</button>
        <button class="btn" name="decision" value="deny">Cancel</button>
      </form>
      <details class="small"><summary>Use a different manager account</summary>${credForm(id, email)}</details>`
    : credForm(id, email)}
    <p class="muted small">Only managers sign in here. No account yet? <a href="/signup" target="_blank" rel="noopener">Create a free workspace</a>, then come back to this window.</p>
  </section>`;
  return plain({ title: 'Sign in to connect Claude', body }).s;
}

const credForm = (id, email) => html`<form method="post" action="/oauth/approve" class="stack-form">
    <input type="hidden" name="request" value="${id}">
    <label>Work email<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn primary" name="decision" value="allow">Sign in and allow</button>
    <button class="btn" name="decision" value="deny" formnovalidate>Cancel</button>
  </form>`;

function backTo(p, params) {
  const u = new URL(p.redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  if (p.state != null) u.searchParams.set('state', p.state);
  return u.href;
}

/* ---------- wiring ---------- */

// Checks the Bearer token on /mcp; on failure it answers 401 and tells Claude where to sign in.
export const mcpBearer = requireBearerAuth({
  verifier: provider,
  resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(MCP_URL),
});

export function mountOAuth(app) {
  app.use(mcpAuthRouter({
    provider,
    issuerUrl: ISSUER,
    baseUrl: ISSUER,
    resourceServerUrl: MCP_URL,
    resourceName: 'Upskill Desk',
    serviceDocumentationUrl: new URL(PUBLIC_BASE + '/'),
  }));
  // Some clients look for the resource metadata at the root as well.
  const prm = { resource: MCP_URL.href, authorization_servers: [ISSUER.href], resource_name: 'Upskill Desk', bearer_methods_supported: ['header'] };
  app.get('/.well-known/oauth-protected-resource', (req, res) => res.set('Access-Control-Allow-Origin', '*').json(prm));

  app.post('/oauth/approve', async (req, res) => {
    prunePending();
    const id = String(req.body.request || '');
    const p = pending.get(id);
    if (!p) return res.status(400).send(plain({ title: 'Sign-in expired', body: html`<section class="center-msg"><h1>This sign-in window expired</h1><p class="lede">Go back to Claude and click Connect again.</p></section>` }).s);
    if (req.body.decision !== 'allow') {
      pending.delete(id);
      return res.redirect(302, backTo(p, { error: 'access_denied', error_description: 'The manager cancelled' }));
    }
    let managerId = null;
    const email = String(req.body.email || '').trim().toLowerCase();
    if (email || req.body.password) {
      if (tooManyTries(req, email)) return res.status(429).send(signInPage(id, req, { error: 'Too many wrong tries. Wait 15 minutes, then try again.', email }));
      const m = email ? await one('select id, password_hash from managers where email=$1', [email]) : null;
      if (!m || !(await passwordMatches(req.body.password, m.password_hash))) {
        noteFailure(req, email);
        return res.status(401).send(signInPage(id, req, { error: 'That email and password don’t match a manager account.', email }));
      }
      clearFailures(req, email);
      managerId = m.id;
      await signInManager(req, res, m.id); // also signs this browser in to the app
    } else if (req.manager) {
      managerId = req.manager.id;
    } else {
      return res.status(401).send(signInPage(id, req, { error: 'Please sign in.' }));
    }
    pending.delete(id);
    const code = tok(32);
    await query(`insert into oauth_codes(code_hash, client_id, manager_id, code_challenge, redirect_uri, resource, scopes, expires_at)
      values($1,$2,$3,$4,$5,$6,$7, now() + interval '5 minutes')`, [hash(code), p.clientId, managerId, p.codeChallenge, p.redirectUri, p.resource, p.scopes]);
    res.redirect(302, backTo(p, { code }));
  });

  // Housekeeping: expired codes and tokens.
  setInterval(() => {
    query('delete from oauth_codes where expires_at < now() - interval \'1 day\'').catch(() => {});
    query('delete from oauth_tokens where expires_at < now()').catch(() => {});
  }, 6 * 3600e3).unref();
}

// For the Connect page: how many Claude sign-ins this manager has, and a way to end them all.
export const claudeSignIns = async (mid) => (await one(`select count(distinct client_id)::int as n from oauth_tokens where manager_id=$1 and kind='refresh' and expires_at > now()`, [mid])).n;
export const disconnectClaude = (mid) => query('delete from oauth_tokens where manager_id=$1', [mid]);

