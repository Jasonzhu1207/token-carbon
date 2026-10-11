import { calculatePhysics } from '../../src/engine/physics.mjs';
import { signSession, verifySession } from './session.mjs';
import { parseSubmission, utcDay } from './validate.mjs';

const SESSION_TTL_SEC = 365 * 24 * 3600; // 登录一次管一年: GitHub 设备码验证每小时限 50 次, 少登录就少撞限制 (封禁在提交时检查, 不依赖会话过期)
const DAILY_SUBMIT_CAP = 10000;   // 全局每日提交上限: 每次提交约写 5 行, 保证 D1 免费 10 万行/天不被耗尽
const EXACT_RANK_MAX_USERS = 1000; // 用户数不超过该值才实时精确求排名 (COUNT 按扫描行数计费)
const TOP_N = 100;
const TOP_KEY = 'top';
const TOP_MIN_REFRESH_SEC = 180;   // 提交触发的刷新最多每 3 分钟一次, 控制 KV 写入 (免费 1000 次/天); 本地测试可用同名环境变量覆盖
const MAX_BODY_BYTES = 4096;

const BOARDS = {
  all: { kwh: 'kwh_all', tokens: 'tokens_all', turns: 'turns_all', days: 'active_days_all' },
  '30d': { kwh: 'kwh_30d', tokens: 'tokens_30d', turns: 'turns_30d', days: 'active_days_30d' }
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra }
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

/** 用户的 GitHub 访问令牌只用于这一次身份验证, 验证完立即丢弃, 绝不落盘。 */
async function handleLogin(request, env) {
  const body = await readJson(request);
  const ghToken = body && typeof body.githubToken === 'string' ? body.githubToken : '';
  if (!ghToken || ghToken.length > 255) return json({ error: 'bad_request' }, 400);

  const res = await fetch('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${ghToken}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'token-carbon-leaderboard'
    }
  });
  if (!res.ok) return json({ error: 'github_auth_failed' }, 401);
  const user = await res.json();
  if (!Number.isInteger(user.id) || typeof user.login !== 'string') return json({ error: 'github_auth_failed' }, 401);

  if (await isBanned(env, user.id)) return json({ error: 'banned' }, 403);

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const session = await signSession({ id: user.id, login: user.login, exp }, env.SESSION_SECRET);
  return json({ session, login: user.login, id: user.id, exp });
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

async function handleSubmit(request, env, ctx) {
  const session = await authenticate(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);

  const body = await readJson(request);
  const parsed = parseSubmission(body);
  if (!parsed.ok) return json({ error: 'invalid_payload', detail: parsed.error }, 400);

  if (await isBanned(env, session.id)) return json({ error: 'banned' }, 403);

  const nowSec = Math.floor(Date.now() / 1000);
  const today = utcDay(nowSec);

  const existing = await env.DB.prepare('SELECT submit_day FROM users WHERE github_id = ?').bind(session.id).first();
  if (existing && existing.submit_day === today) {
    return json({ error: 'already_submitted_today', retryAfter: 'next UTC day' }, 429);
  }

  const dayRow = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(`day:${today}`).first();
  if (dayRow && dayRow.v >= DAILY_SUBMIT_CAP) return json({ error: 'daily_capacity_reached' }, 503);

  const { all, d30 } = parsed;
  const pAll = calculatePhysics(all);
  const p30 = calculatePhysics(d30);

  const upsert = env.DB.prepare(
    `INSERT INTO users (
       github_id, login, created_at, submitted_at, submit_day,
       input_all, output_all, cache_read_all, cache_write_all, turns_all, active_days_all,
       input_30d, output_30d, cache_read_30d, cache_write_30d, turns_30d, active_days_30d,
       tokens_all, tokens_30d, kwh_all, kwh_30d
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(github_id) DO UPDATE SET
       login = excluded.login, submitted_at = excluded.submitted_at, submit_day = excluded.submit_day,
       input_all = excluded.input_all, output_all = excluded.output_all,
       cache_read_all = excluded.cache_read_all, cache_write_all = excluded.cache_write_all,
       turns_all = excluded.turns_all, active_days_all = excluded.active_days_all,
       input_30d = excluded.input_30d, output_30d = excluded.output_30d,
       cache_read_30d = excluded.cache_read_30d, cache_write_30d = excluded.cache_write_30d,
       turns_30d = excluded.turns_30d, active_days_30d = excluded.active_days_30d,
       tokens_all = excluded.tokens_all, tokens_30d = excluded.tokens_30d,
       kwh_all = excluded.kwh_all, kwh_30d = excluded.kwh_30d
     WHERE users.submit_day <> excluded.submit_day`
  ).bind(
    session.id, session.login, nowSec, nowSec, today,
    all.input, all.output, all.cacheRead, all.cacheWrite, all.turns, all.activeDays,
    d30.input, d30.output, d30.cacheRead, d30.cacheWrite, d30.turns, d30.activeDays,
    pAll.tokens.total, p30.tokens.total, pAll.energy.facilityKwh, p30.energy.facilityKwh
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

  let rankAll = null;
  let rank30d = null;
  if (total !== null && total <= EXACT_RANK_MAX_USERS) {
    rankAll = await exactRank(env, 'all', pAll.energy.facilityKwh);
    rank30d = await exactRank(env, '30d', p30.energy.facilityKwh);
  }

  ctx.waitUntil(refreshTopIfStale(env));

  return json({
    ok: true,
    login: session.login,
    first: !existing,
    totalUsers: total,
    rank: { all: rankAll, d30: rank30d },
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

/** 两个榜单合并成一个 KV 键, 一次刷新只算一次写入。 */
async function refreshTop(env) {
  const totalRow = await env.DB.prepare("SELECT v FROM meta WHERE k = 'total_users'").first();
  const [all, d30] = await Promise.all([queryBoard(env, 'all'), queryBoard(env, '30d')]);
  const snapshot = {
    generatedAt: Math.floor(Date.now() / 1000),
    totalUsers: totalRow ? totalRow.v : all.length,
    boards: { all, '30d': d30 }
  };
  await env.CACHE.put(TOP_KEY, JSON.stringify(snapshot));
  return snapshot;
}

/** 有人提交后尽快让榜单反映出来, 但不超过每 TOP_MIN_REFRESH_SEC 一次。 */
async function refreshTopIfStale(env) {
  try {
    const cur = await env.CACHE.get(TOP_KEY, 'json');
    const age = cur ? Math.floor(Date.now() / 1000) - cur.generatedAt : Infinity;
    if (age >= Number(env.TOP_MIN_REFRESH_SEC ?? TOP_MIN_REFRESH_SEC)) await refreshTop(env);
  } catch (err) {
    console.error('refresh top failed', err && err.stack ? err.stack : String(err));
  }
}

async function handleTop(request, env) {
  const board = new URL(request.url).searchParams.get('board') === '30d' ? '30d' : 'all';
  const snapshot = (await env.CACHE.get(TOP_KEY, 'json')) || (await refreshTop(env));
  return json(
    { board, generatedAt: snapshot.generatedAt, totalUsers: snapshot.totalUsers, entries: snapshot.boards[board] },
    200,
    { 'cache-control': 'public, max-age=60' }
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/login' && request.method === 'POST') return await handleLogin(request, env);
      if (url.pathname === '/api/submit' && request.method === 'POST') return await handleSubmit(request, env, ctx);
      if (url.pathname === '/api/top' && request.method === 'GET') return await handleTop(request, env);
      if (url.pathname === '/api/health') return json({ ok: true });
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
