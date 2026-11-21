import { calculatePhysics } from '../../src/engine/physics.mjs';
import { signSession, verifySession } from './session.mjs';
import { parseStartParams, readState, redeemTicket, signState, signTicket } from './auth.mjs';
import { parseSubmission, utcDay } from './validate.mjs';
import { tiersFromRow, tiersSelect } from './tiers.mjs';

const SESSION_TTL_SEC = 365 * 24 * 3600; // 登录一次管一年: GitHub 设备码验证每小时限 50 次, 少登录就少撞限制 (封禁在提交时检查, 不依赖会话过期)
const DAILY_SUBMIT_CAP = 15000;   // 全局每日提交上限: 每次提交最多写 5 行 (用户行 + 两个索引 + 两个计数器), 15000 x 5 = 7.5 万, 低于 D1 免费 10 万行/天
const EXACT_RANK_MAX_USERS = 1000; // 用户数不超过该值才实时精确求排名 (COUNT 按扫描行数计费)
const TOP_N = 100;
const TOP_KEY = 'top';
const TOP_MIN_REFRESH_SEC = 180;   // 提交触发的刷新最多每 3 分钟一次, 控制 KV 写入 (免费 1000 次/天); 本地测试可用同名环境变量覆盖
const TIERS_SCAN_BUDGET = 2_000_000; // 工具榜每天最多读这么多行 (D1 免费 500 万行/天, 留一半给其它查询); 用户越多刷新越稀
const MAX_BODY_BYTES = 4096;

const BOARDS = {
  all: { kwh: 'kwh_all', tokens: 'tokens_all', turns: 'turns_all', days: 'active_days_all' },
  '30d': { kwh: 'kwh_30d', tokens: 'tokens_30d', turns: 'turns_30d', days: 'active_days_30d' }
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', ...extra }
  });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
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

/** 仅允许回跳到 PUBLIC_ORIGIN 本身或其同协议同端口子域名 (如 board.tokencarbon.si)，杜绝开放重定向。 */
function allowedWebOrigin(env, request, candidate) {
  const fallback = publicOrigin(env, request);
  if (!candidate) return fallback;
  try {
    const pub = new URL(fallback);
    const cand = new URL(candidate);
    if (cand.origin === pub.origin) return cand.origin;
    if (cand.protocol === pub.protocol && cand.port === pub.port && cand.hostname.endsWith('.' + pub.hostname)) {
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
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }
  );
}

const loopback = (port, params) => {
  const u = new URL(`http://127.0.0.1:${port}/callback`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store' } });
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
  return new Response(null, { status: 302, headers: { location: authorize.toString(), 'cache-control': 'no-store' } });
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
    return new Response(null, { status: 302, headers: { location: u.toString(), 'cache-control': 'no-store' } });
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
  if (await isBanned(env, user.id)) return json({ error: 'banned' }, 403);
  return issueSession(env, user);
}

async function authenticate(request, env) {
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return verifySession(token, env.SESSION_SECRET);
}

async function exactRank(env, board, value) {
  const col = BOARDS[board].kwh;
  const row = await env.DB.prepare(`SELECT COUNT(*) + 1 AS rank FROM users WHERE ${col} > ?`).bind(value).first();
  return row ? row.rank : null;
}

/**
 * 名次只在"查询便宜"时才算: 小榜单 (<= EXACT_RANK_MAX_USERS) 或者已进入前 TOP_N。
 * COUNT 按扫描行数计费, 名次越靠后扫描越多, 大榜单里对排在后面的人不做精确名次 (返回 null)。
 */
async function cheapRank(env, board, value, total) {
  if (total !== null && total <= EXACT_RANK_MAX_USERS) return exactRank(env, board, value);
  const snap = await getSnapshot(env);
  const entries = snap && snap.boards[board];
  if (entries && entries.length >= TOP_N && value >= entries[entries.length - 1].kwh) return exactRank(env, board, value);
  return null;
}

async function handleSubmit(request, env, ctx) {
  const session = await authenticate(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);

  const body = await readJson(request);
  const parsed = parseSubmission(body);
  if (!parsed.ok) return json({ error: 'invalid_payload', detail: parsed.error }, 400);

  if (await isBanned(env, session.id)) return json({ error: 'banned' }, 403);

  const submittedAt = nowSec();
  const today = utcDay(submittedAt);

  const existing = await env.DB.prepare('SELECT submit_day FROM users WHERE github_id = ?').bind(session.id).first();
  if (existing && existing.submit_day === today) {
    return json({ error: 'already_submitted_today', retryAfter: 'next UTC day' }, 429);
  }

  const dayRow = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(`day:${today}`).first();
  if (dayRow && dayRow.v >= DAILY_SUBMIT_CAP) return json({ error: 'daily_capacity_reached' }, 503);

  const { all, d30, agents } = parsed;
  const pAll = calculatePhysics(all);
  const p30 = calculatePhysics(d30);

  const upsert = env.DB.prepare(
    `INSERT INTO users (
       github_id, login, created_at, submitted_at, submit_day,
       input_all, output_all, cache_read_all, cache_write_all, turns_all, active_days_all,
       input_30d, output_30d, cache_read_30d, cache_write_30d, turns_30d, active_days_30d,
       tokens_all, tokens_30d, kwh_all, kwh_30d, agents
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(github_id) DO UPDATE SET
       login = excluded.login, submitted_at = excluded.submitted_at, submit_day = excluded.submit_day,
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
    agents ? JSON.stringify(agents) : null
  );
  const bumpDay = env.DB.prepare(
    'INSERT INTO meta (k, v) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET v = v + 1'
  ).bind(`day:${today}`);

  const [upsertRes] = await env.DB.batch([upsert, bumpDay]);
  if (!upsertRes.meta.changes) return json({ error: 'already_submitted_today', retryAfter: 'next UTC day' }, 429);

  let total;
  if (!existing) {
    await env.DB.prepare(
      "INSERT INTO meta (k, v) VALUES ('total_users', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1"
    ).run();
  }
  const totalRow = await env.DB.prepare("SELECT v FROM meta WHERE k = 'total_users'").first();
  total = totalRow ? totalRow.v : null;

  const [rankAll, rank30d] = await Promise.all([
    cheapRank(env, 'all', pAll.energy.facilityKwh, total),
    cheapRank(env, '30d', p30.energy.facilityKwh, total)
  ]);

  ctx.waitUntil(refreshTopIfStale(env));

  const beatAll = (rankAll && total) ? Number(Math.max(0, Math.min(100, ((total - rankAll) / total) * 100)).toFixed(1)) : null;
  const beat30d = (rank30d && total) ? Number(Math.max(0, Math.min(100, ((total - rank30d) / total) * 100)).toFixed(1)) : null;

  return json({
    ok: true,
    login: session.login,
    first: !existing,
    totalUsers: total,
    rank: { all: rankAll, d30: rank30d },
    beat: { all: beatAll, d30: beat30d },
    kwh: { all: pAll.energy.facilityKwh, d30: p30.energy.facilityKwh }
  });
}

async function queryBoard(env, board) {
  const b = BOARDS[board];
  const { results } = await env.DB.prepare(
    `SELECT github_id AS id, login, ${b.tokens} AS tokens, ${b.kwh} AS kwh, ${b.turns} AS turns, ${b.days} AS days
     FROM users ORDER BY ${b.kwh} DESC LIMIT ?`
  ).bind(TOP_N).all();
  return results.map((r, i) => ({ rank: i + 1, ...r }));
}

/** 工具榜至少隔多久重算一次: 每次要扫一遍用户表, 用户越多越稀 (最密 1 小时一次)。 */
function tiersMinAge(env, total) {
  if (env.TIERS_MIN_REFRESH_SEC !== undefined) return Number(env.TIERS_MIN_REFRESH_SEC);
  const perDay = Math.min(24, Math.max(1, Math.floor(TIERS_SCAN_BUDGET / Math.max(1, total))));
  return Math.floor(86400 / perDay);
}

/** 没到重算时间就沿用快照里上一份, 所以工具榜不增加任何 KV 写入。 */
async function loadTiers(env, total) {
  let prev = null;
  try {
    const text = await env.CACHE.get(TOP_KEY, 'text');
    prev = (text && JSON.parse(text).tiers) || null;
  } catch {}
  if (prev && nowSec() - prev.generatedAt < tiersMinAge(env, total)) return prev;
  try {
    const row = await env.DB.prepare(`SELECT ${tiersSelect()} FROM users WHERE agents IS NOT NULL`).first();
    return tiersFromRow(row || {}, nowSec());
  } catch (err) {
    console.error('refresh tiers failed', err && err.stack ? err.stack : String(err));
    return prev;
  }
}

/** 榜单和工具榜合并成一个 KV 键, 一次刷新只算一次写入。 */
async function refreshTop(env) {
  const totalRow = await env.DB.prepare("SELECT v FROM meta WHERE k = 'total_users'").first();
  const [all, d30] = await Promise.all([queryBoard(env, 'all'), queryBoard(env, '30d')]);
  const totalUsers = totalRow ? totalRow.v : all.length;
  const snapshot = {
    generatedAt: nowSec(),
    totalUsers,
    boards: { all, '30d': d30 },
    tiers: await loadTiers(env, totalUsers)
  };
  const text = JSON.stringify(snapshot);
  await env.CACHE.put(TOP_KEY, text);
  memo = { text, at: Date.now() };
  return snapshot;
}

/** 有人提交后尽快让榜单反映出来, 但不超过每 TOP_MIN_REFRESH_SEC 一次。 */
async function refreshTopIfStale(env) {
  try {
    const cur = await getSnapshot(env, true);
    const age = cur ? nowSec() - cur.generatedAt : Infinity;
    if (age >= Number(env.TOP_MIN_REFRESH_SEC ?? TOP_MIN_REFRESH_SEC)) await refreshTop(env);
  } catch (err) {
    console.error('refresh top failed', err && err.stack ? err.stack : String(err));
  }
}

// 同一个 isolate 内短暂缓存快照原文: 流量高峰时绝大多数 /api/top 不再读 KV, 也不再解析 JSON
let memo = { text: null, at: 0 };
const MEMO_TTL_MS = 30_000;

async function getSnapshotText(env, fresh = false) {
  if (!fresh && memo.text && Date.now() - memo.at < MEMO_TTL_MS) return memo.text;
  let text = await env.CACHE.get(TOP_KEY, 'text');
  if (!text) text = JSON.stringify(await refreshTop(env));
  memo = { text, at: Date.now() };
  return text;
}

async function getSnapshot(env, fresh = false) {
  try {
    return JSON.parse(await getSnapshotText(env, fresh));
  } catch {
    return null;
  }
}

/** 一次返回两个榜单, 前端切换标签不再重复请求; 直接透传 KV 里的原文。 */
async function handleTop(request, env) {
  const text = await getSnapshotText(env);
  return new Response(text, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=120, stale-while-revalidate=600',
      'access-control-allow-origin': '*'
    }
  });
}

async function handleMe(request, env) {
  const session = await authenticate(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);

  const user = await env.DB.prepare(
    'SELECT github_id AS id, login, tokens_all, tokens_30d, kwh_all, kwh_30d, turns_all, turns_30d, active_days_all, active_days_30d, agents FROM users WHERE github_id = ?'
  ).bind(session.id).first();
  if (!user) return json({ error: 'not_found' }, 404);

  const totalRow = await env.DB.prepare("SELECT v FROM meta WHERE k = 'total_users'").first();
  const total = totalRow ? totalRow.v : null;
  const [rankAll, rank30d] = await Promise.all([
    cheapRank(env, 'all', user.kwh_all, total),
    cheapRank(env, '30d', user.kwh_30d, total)
  ]);

  const beatAll = (rankAll && total) ? Number(Math.max(0, Math.min(100, ((total - rankAll) / total) * 100)).toFixed(1)) : null;
  const beat30d = (rank30d && total) ? Number(Math.max(0, Math.min(100, ((total - rank30d) / total) * 100)).toFixed(1)) : null;

  return json({
    ok: true,
    id: user.id,
    login: user.login,
    totalUsers: total,
    rank: { all: rankAll, d30: rank30d },
    beat: { all: beatAll, d30: beat30d },
    kwh: { all: user.kwh_all, d30: user.kwh_30d },
    tokens: { all: user.tokens_all, d30: user.tokens_30d },
    turns: { all: user.turns_all, d30: user.turns_30d },
    days: { all: user.active_days_all, d30: user.active_days_30d },
    agents: user.agents ? JSON.parse(user.agents) : null
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type'
        }
      });
    }
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/login' && request.method === 'POST') return await handleLogin(request, env);
      if (url.pathname === '/api/auth/start' && request.method === 'GET') return await handleAuthStart(request, env);
      if (url.pathname === '/api/auth/callback' && request.method === 'GET') return await handleAuthCallback(request, env);
      if (url.pathname === '/api/auth/redeem' && request.method === 'POST') return await handleAuthRedeem(request, env);
      if (url.pathname === '/api/submit' && request.method === 'POST') return await handleSubmit(request, env, ctx);
      if (url.pathname === '/api/me' && request.method === 'GET') return await handleMe(request, env);
      if (url.pathname === '/api/top' && request.method === 'GET') return await handleTop(request, env);
      if (url.pathname === '/api/health') return json({ ok: true, webLogin: Boolean(env.GITHUB_CLIENT_SECRET && env.GITHUB_CLIENT_ID) });
      if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error('worker error', err && err.stack ? err.stack : String(err));
      return json({ error: 'internal_error' }, 500);
    }
  },

  async scheduled(_event, env) {
    await refreshTop(env);
  }
};
