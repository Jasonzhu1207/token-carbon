import { calculatePhysics } from '../../src/engine/physics.mjs';
import { getI18n } from '../../src/i18n/index.mjs';
import { renderRankingSvgReceipt } from '../../src/formatters/ranking-receipt.mjs';
import { signSession, verifySession } from './session.mjs';
import { parseStartParams, readState, redeemTicket, signState, signTicket, pkceChallenge, TICKET_TTL_SEC } from './auth.mjs';
import { parseSubmission } from './validate.mjs';
import { boardPeriod, profile, publicBoard, refreshTop } from './boards.mjs';

const SESSION_TTL_SEC = 365 * 86400;
const DAILY_SUBMIT_CAP = 3000; // Leave D1 write headroom for indexes, OAuth, withdrawals and feedback.
const MAX_BODY_BYTES = 4096;
const FEEDBACK_TTL_SEC = 90 * 86400;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', ...extra
    }
  });
}

class TooLarge extends Error {}

async function readJson(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) throw new TooLarge();
  if (!request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength + length > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new TooLarge();
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    return null;
  }
}

async function isBanned(env, githubId) {
  const row = await env.DB.prepare('SELECT 1 AS x FROM banned WHERE github_id = ?').bind(githubId).first();
  return Boolean(row);
}

const GITHUB_UA = 'token-carbon-leaderboard';
const trimSlash = (u) => (u.endsWith('/') ? u.slice(0, -1) : u);
const githubOAuth = (env) => trimSlash(env.GITHUB_OAUTH_BASE || 'https://github.com');
const githubApi = (env) => trimSlash(env.GITHUB_API_BASE || 'https://api.github.com');
const publicOrigin = (env, request) => trimSlash(env.PUBLIC_ORIGIN || new URL(request.url).origin);
const nowSec = () => Math.floor(Date.now() / 1000);

/** 仅允许回跳到 PUBLIC_ORIGIN 本身或其同协议同端口的 board 子域名，杜绝开放重定向。 */
function allowedWebOrigin(env, request, candidate) {
  const fallback = publicOrigin(env, request);
  if (!candidate) return fallback;
  try {
    const pub = new URL(fallback);
    const cand = new URL(candidate);
    if (cand.origin === pub.origin) return cand.origin;
    if (cand.protocol === pub.protocol && cand.port === pub.port && cand.hostname === 'board.' + pub.hostname) {
      return cand.origin;
    }
  } catch {}
  return fallback;
}

// GitHub 不可达/超时时按"验证失败"处理, 而不是抛 500
async function fetchGithubUser(env, ghToken) {
  try {
    const res = await fetch(`${githubApi(env)}/user`, {
      headers: { authorization: `Bearer ${ghToken}`, accept: 'application/vnd.github+json', 'user-agent': GITHUB_UA },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const user = await res.json();
    return Number.isInteger(user.id) && typeof user.login === 'string' ? user : null;
  } catch {
    return null;
  }
}

async function issueSession(env, user) {
  const exp = nowSec() + SESSION_TTL_SEC;
  const session = await signSession({ id: user.id, login: user.login, exp }, env.SESSION_SECRET);
  return json({ session, login: user.login, id: user.id, exp });
}

/** 设备码登录: 用户的 GitHub 访问令牌只用于这一次身份验证, 验证完立即丢弃, 绝不落盘。 */
async function handleLogin(request, env) {
  const body = await readJson(request);
  const ghToken = body && typeof body.githubToken === 'string' ? body.githubToken : '';
  if (!ghToken || ghToken.length > 255) return json({ error: 'bad_request' }, 400);

  const user = await fetchGithubUser(env, ghToken);
  if (!user) return json({ error: 'github_auth_failed' }, 401);
  if (await isBanned(env, user.id)) return json({ error: 'banned' }, 403);
  return issueSession(env, user);
}

function page(title, message, status = 200) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>` +
    `<body style="font:15px/1.7 ui-monospace,Consolas,monospace;background:#e7e3da;color:#1c1b18;margin:0;display:grid;place-items:center;min-height:100vh">` +
    `<main style="background:#faf9f6;padding:32px 36px;max-width:420px;box-shadow:0 14px 30px -18px rgba(0,0,0,.45)"><h1 style="font-size:16px;margin:0 0 10px">${esc(title)}</h1><p style="margin:0">${esc(message)}</p></main>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }
  );
}

const loopback = (port, params) => {
  const u = new URL(`http://127.0.0.1:${port}/callback`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
};

/** 网页授权第 1 步: 把回跳目标与 PKCE challenge 签进 state, 跳转到 GitHub。 */
async function handleAuthStart(request, env) {
  if (!env.GITHUB_CLIENT_SECRET || !env.GITHUB_CLIENT_ID) return json({ error: 'web_login_unavailable' }, 501);
  const params = parseStartParams(new URL(request.url).searchParams);
  if (!params || (params.source === 'web' && !params.challenge)) return json({ error: 'bad_request' }, 400);

  const authorize = new URL(`${githubOAuth(env)}/login/oauth/authorize`);
  authorize.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', `${publicOrigin(env, request)}/api/auth/callback`);
  const stateParams = params.source === 'web'
    ? { ...params, origin: allowedWebOrigin(env, request, new URL(request.url).origin) }
    : params;
  authorize.searchParams.set('state', await signState(stateParams, env.SESSION_SECRET, nowSec()));
  return new Response(null, { status: 302, headers: { location: authorize.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}

/** 网页授权第 2 步: GitHub 回调。换取身份后只留一张 2 分钟的一次性票据, GitHub 令牌随即丢弃。 */
async function handleAuthCallback(request, env) {
  if (!env.GITHUB_CLIENT_SECRET || !env.GITHUB_CLIENT_ID) return page('暂不可用 / Unavailable', '网页登录还没配置好，终端里加 --device 用验证码登录。 / Browser sign-in is not set up. Use --device in the terminal.', 501);
  const q = new URL(request.url).searchParams;
  const state = await readState(q.get('state'), env.SESSION_SECRET, nowSec());
  if (!state) return page('链接过期了 / Link expired', '回终端重新运行一次 token-carbon。 / Run token-carbon again in the terminal.', 400);

  const isWeb = state.source === 'web';
  const webTarget = allowedWebOrigin(env, request, state.origin);
  const webRedirect = (params) => {
    const u = new URL(webTarget);
    const hash = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) hash.set(k, v);
    u.hash = hash.toString();
    return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  };

  if (q.get('error')) {
    const err = q.get('error') === 'access_denied' ? 'access_denied' : 'github_error';
    return isWeb ? webRedirect({ error: err }) : loopback(state.port, { error: err });
  }
  const code = q.get('code') || '';
  if (!code || code.length > 255) return isWeb ? webRedirect({ error: 'github_error' }) : loopback(state.port, { error: 'github_error' });

  let tokenData = {};
  try {
    const tokenRes = await fetch(`${githubOAuth(env)}/login/oauth/access_token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': GITHUB_UA },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${publicOrigin(env, request)}/api/auth/callback`
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (tokenRes.ok) tokenData = await tokenRes.json();
  } catch {}
  if (typeof tokenData.access_token !== 'string') return isWeb ? webRedirect({ error: 'github_error' }) : loopback(state.port, { error: 'github_error' });

  const user = await fetchGithubUser(env, tokenData.access_token);
  if (!user) return isWeb ? webRedirect({ error: 'github_error' }) : loopback(state.port, { error: 'github_error' });
  if (await isBanned(env, user.id)) return isWeb ? webRedirect({ error: 'banned' }) : loopback(state.port, { error: 'banned' });

  if (isWeb) {
    if (!state.challenge) return webRedirect({ error: 'web_login_failed' });
    const ticket = await signTicket({ id: user.id, login: user.login, challenge: state.challenge }, env.SESSION_SECRET, nowSec());
    return webRedirect({ ticket });
  }

  const ticket = await signTicket({ id: user.id, login: user.login, challenge: state.challenge }, env.SESSION_SECRET, nowSec());
  return loopback(state.port, { ticket });
}

/** 网页授权第 3 步: CLI 或网页端用 PKCE verifier 兑换长期会话。 */
async function handleAuthRedeem(request, env) {
  const body = await readJson(request);
  const ticket = body && typeof body.ticket === 'string' ? body.ticket : '';
  const verifier = body && typeof body.verifier === 'string' ? body.verifier : '';
  const user = await redeemTicket(ticket, verifier, env.SESSION_SECRET, nowSec());
  if (!user) return json({ error: 'invalid_ticket' }, 401);
  // Digest the signed payload, independent of base64 padding on the signature.
  const digest = await pkceChallenge(ticket.split('.')[0]);
  const spent = await env.DB.prepare('INSERT OR IGNORE INTO spent (digest, expires) VALUES (?, ?)')
    .bind(digest, nowSec() + TICKET_TTL_SEC).run();
  if (!spent.meta.changes) return json({ error: 'invalid_ticket' }, 401);
  if (await isBanned(env, user.id)) return json({ error: 'banned' }, 403);
  return issueSession(env, user);
}

async function authenticate(request, env) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return verifySession(token, env.SESSION_SECRET);
}

const duplicate = () => json({ error: 'already_submitted_today', retryAfter: 'next UTC day' }, 429);
const dailyGuard = (env, day, id) => pkceChallenge(JSON.stringify([env.SESSION_SECRET, 'withdraw', day, id]));
const refreshSoon = (ctx, env) => ctx.waitUntil(
  refreshTop(env).catch(() => console.error({ event: 'snapshot_failed' }))
);

async function handleSubmit(request, env, ctx, session) {
  const period = boardPeriod();
  const { now: submittedAt, day: today, season } = period;
  const body = await readJson(request);
  // 1.2.x hard-coded 2026. Never silently move its numbers into another year.
  if (body && typeof body === 'object' && (body.season === undefined ? 2026 : body.season) !== season) {
    return json({ error: 'season_mismatch', season }, 409);
  }
  const parsed = parseSubmission(body, season);
  if (!parsed.ok) return json({ error: 'invalid_payload', detail: parsed.error }, 400);
  if (await isBanned(env, session.id)) return json({ error: 'banned' }, 403);

  const guard = await dailyGuard(env, today, session.id);
  const existing = await env.DB.prepare('SELECT season, submit_day FROM users WHERE github_id = ?').bind(session.id).first();
  if (existing?.submit_day === today) return duplicate();
  const { all, d30, agents } = parsed;
  const pAll = calculatePhysics(all);
  const p30 = calculatePhysics(d30);

  // The write cap, same-day check, withdrawal guard and count triggers are one SQLite statement.
  const upsert = env.DB.prepare(
    `INSERT INTO users (
       github_id, login, created_at, submitted_at, submit_day,
       input_all, output_all, cache_read_all, cache_write_all, turns_all, active_days_all,
       input_30d, output_30d, cache_read_30d, cache_write_30d, turns_30d, active_days_30d,
       tokens_all, tokens_30d, kwh_all, kwh_30d, agents, season
     ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE COALESCE((SELECT writes FROM daily_counts WHERE season = ? AND day = ?), 0) < ?
       AND NOT EXISTS (SELECT 1 FROM spent WHERE digest = ?)
     ON CONFLICT(github_id) DO UPDATE SET
       season = excluded.season, login = excluded.login, submitted_at = excluded.submitted_at, submit_day = excluded.submit_day,
       input_all = excluded.input_all, output_all = excluded.output_all,
       cache_read_all = excluded.cache_read_all, cache_write_all = excluded.cache_write_all,
       turns_all = excluded.turns_all, active_days_all = excluded.active_days_all,
       input_30d = excluded.input_30d, output_30d = excluded.output_30d,
       cache_read_30d = excluded.cache_read_30d, cache_write_30d = excluded.cache_write_30d,
       turns_30d = excluded.turns_30d, active_days_30d = excluded.active_days_30d,
       tokens_all = excluded.tokens_all, tokens_30d = excluded.tokens_30d,
       kwh_all = excluded.kwh_all, kwh_30d = excluded.kwh_30d, agents = excluded.agents
     WHERE users.submit_day <> excluded.submit_day`
  ).bind(
    session.id, session.login, submittedAt, submittedAt, today,
    all.input, all.output, all.cacheRead, all.cacheWrite, all.turns, all.activeDays,
    d30.input, d30.output, d30.cacheRead, d30.cacheWrite, d30.turns, d30.activeDays,
    pAll.tokens.total, p30.tokens.total, pAll.energy.facilityKwh, p30.energy.facilityKwh,
    agents ? JSON.stringify(agents) : null, season,
    season, today, DAILY_SUBMIT_CAP, guard
  );
  const result = await upsert.run();
  if (!result.meta.changes) {
    const day = await env.DB.prepare('SELECT writes FROM daily_counts WHERE season = ? AND day = ?').bind(season, today).first();
    return day?.writes >= DAILY_SUBMIT_CAP ? json({ error: 'daily_capacity_reached' }, 503) : duplicate();
  }

  refreshSoon(ctx, env);
  const entry = await profile(env, period, session.id);
  if (!entry.ok) return json(entry, 404);
  return json({ ...entry, first: existing?.season !== season });
}

async function handleWithdraw(request, env, ctx, session) {
  const body = await readJson(request);
  if (body?.confirm !== session.login) return json({ error: 'confirmation_required' }, 400);
  const { day, start } = boardPeriod();
  const digest = await dailyGuard(env, day, session.id);
  const [, removal] = await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO spent(digest, expires)
       SELECT ?, ? FROM users WHERE github_id = ? AND submit_day = ?`
    ).bind(digest, start + 86400, session.id, day),
    env.DB.prepare('DELETE FROM users WHERE github_id = ?').bind(session.id)
  ]);
  if (removal.meta.changes) refreshSoon(ctx, env);
  return json({ ok: true, removed: Boolean(removal.meta.changes) });
}

async function handleFeedback(request, env, session) {
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT message, updated_at AS updatedAt FROM feedback WHERE github_id = ?')
      .bind(session.id).first();
    return json({ ok: true, message: row?.message ?? '', updatedAt: row?.updatedAt ?? null });
  }
  if (request.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM feedback WHERE github_id = ?').bind(session.id).run();
    return json({ ok: true });
  }
  const body = await readJson(request);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 800) return json({ error: 'invalid_message' }, 400);
  if (await isBanned(env, session.id)) return json({ error: 'banned' }, 403);
  const updatedAt = nowSec();
  const result = await env.DB.prepare(
    `INSERT INTO feedback(github_id, login, message, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(github_id) DO UPDATE SET login = excluded.login, message = excluded.message,
        updated_at = excluded.updated_at WHERE feedback.updated_at <= ?`
  ).bind(session.id, session.login, message, updatedAt, updatedAt - 15).run();
  return result.meta.changes ? json({ ok: true, updatedAt }) : limited(15);
}

const limited = (seconds) => json({ error: 'rate_limited' }, 429, { 'retry-after': String(seconds) });
const authRoutes = {
  'POST /api/login': handleLogin,
  'GET /api/auth/start': handleAuthStart,
  'GET /api/auth/callback': handleAuthCallback,
  'POST /api/auth/redeem': handleAuthRedeem
};
const privateRoutes = new Set([
  'POST /api/submit', 'GET /api/me', 'GET /api/me/receipt', 'DELETE /api/me',
  'GET /api/feedback', 'POST /api/feedback', 'DELETE /api/feedback'
]);

async function route(request, env, ctx, key) {
  if (key === 'GET /api/top') return publicBoard(env);
  if (key === 'GET /api/health') {
    return json({ ok: true, season: boardPeriod().season, webLogin: Boolean(env.SESSION_SECRET && env.GITHUB_CLIENT_SECRET && env.GITHUB_CLIENT_ID) });
  }
  const auth = authRoutes[key];
  if (!auth && !privateRoutes.has(key)) return json({ error: 'not_found' }, 404);
  if (!env.SESSION_SECRET) return json({ error: 'service_unavailable' }, 503);

  const ip = request.headers.get('cf-connecting-ip');
  if (ip && env.AUTH_LIMIT && !(await env.AUTH_LIMIT.limit({ key: ip })).success) return limited(60);
  if (auth) return auth(request, env);

  const session = await authenticate(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);
  if (env.ACCOUNT_LIMIT && !(await env.ACCOUNT_LIMIT.limit({ key: String(session.id) })).success) return limited(60);
  if (key === 'POST /api/submit') return handleSubmit(request, env, ctx, session);
  if (key === 'DELETE /api/me') return handleWithdraw(request, env, ctx, session);
  if (key === 'GET /api/me' || key === 'GET /api/me/receipt') {
    const data = await profile(env, boardPeriod(), session.id);
    if (!data.ok || key === 'GET /api/me') return json(data, data.ok ? 200 : 404);
    const params = new URL(request.url).searchParams;
    const board = params.get('board') === '30d' ? '30d' : 'all';
    if (board === '30d' && !data.tokens.d30) return json({ error: 'no_recent_data' }, 404);
    const i18n = getI18n(params.get('lang') === 'en' ? 'en' : 'zh');
    return new Response(renderRankingSvgReceipt({ submission: data, board, i18n }), {
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox"
      }
    });
  }
  return handleFeedback(request, env, session);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const key = `${request.method} ${url.pathname}`;
    const operation = (authRoutes[key] || privateRoutes.has(key) || key === 'GET /api/top') ? key : 'other';
    try {
      const response = await route(request, env, ctx, key);
      if (response.status >= 400 && operation !== 'other' && response.status !== 404) {
        console.warn({ event: 'api_rejected', operation, status: response.status });
      }
      return response;
    } catch (err) {
      if (err instanceof TooLarge) return json({ error: 'body_too_large' }, 413);
      console.error({ event: 'api_failed', operation });
      return json({ error: 'internal_error' }, 500);
    }
  },

  async scheduled(_event, env) {
    const period = boardPeriod();
    await Promise.all([
      refreshTop(env, period),
      env.DB.batch([
        env.DB.prepare('DELETE FROM spent WHERE expires <= ?').bind(period.now),
        env.DB.prepare('DELETE FROM feedback WHERE updated_at <= ?').bind(period.now - FEEDBACK_TTL_SEC)
      ])
    ]);
  }
};
