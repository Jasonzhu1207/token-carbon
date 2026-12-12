import { tiersFromRow, tiersSelect } from './tiers.mjs';
import { utcDay } from './validate.mjs';

const TOP_N = 100;
const EXACT_RANK_MAX_USERS = 1000;
const TOP_MIN_REFRESH_SEC = 180;
const MAX_SNAPSHOT_AGE_SEC = 900;
const TIERS_SCAN_BUDGET = 1_000_000;
const MEMO_TTL_MS = 30_000;
const memo = new WeakMap();

export function boardPeriod(now = Math.floor(Date.now() / 1000)) {
  const day = utcDay(now);
  const start = now - (now % 86400);
  return { now, day, start, season: Number(day.slice(0, 4)), since: utcDay(start - 29 * 86400) };
}

// The only two places generating ranks share the same eligibility and tie rules.
function boardScope({ season, since }, recent) {
  return recent
    ? { where: 'season = ? AND tokens_30d > 0 AND submit_day >= ?', args: [season, since], col: '30d' }
    : { where: 'season = ?', args: [season], col: 'all' };
}

function countQuery(env, { season, since }) {
  return env.DB.prepare(
    'SELECT SUM(listed) AS n, SUM(CASE WHEN day >= ? THEN recent ELSE 0 END) AS n30 FROM daily_counts WHERE season = ?'
  ).bind(since, season);
}

function counts(row) {
  return { all: row.n || 0, d30: row.n30 || 0 };
}

// Denominator includes everyone on this board. Never count tied users as beaten.
function standing(above, atLeast, total) {
  const rank = above + 1;
  const beat = atLeast == null || total < atLeast || !total ? null
    : Math.min(99.9, Math.round(1000 * (total - atLeast) / total) / 10);
  return { rank, beat };
}

async function getRank(env, period, recent, value, total) {
  const { where, args, col } = boardScope(period, recent);
  const limit = total > EXACT_RANK_MAX_USERS ? TOP_N : EXACT_RANK_MAX_USERS;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n, SUM(energy > ?) AS above FROM (
       SELECT kwh_${col} AS energy FROM users WHERE ${where} AND kwh_${col} >= ?
       ORDER BY kwh_${col} DESC, github_id ASC LIMIT ?
     )`
  ).bind(value, ...args, value, limit + 1).first();
  if (!row.n || row.above >= limit) return {};
  return standing(row.above, row.n > limit ? null : row.n, total);
}

export async function profile(env, period, id) {
  const user = await env.DB.prepare(
    `SELECT github_id AS id, login, season, submit_day, tokens_all, tokens_30d, kwh_all, kwh_30d,
       turns_all, turns_30d, active_days_all, active_days_30d, agents FROM users WHERE github_id = ?`
  ).bind(id).first();
  if (!user || user.season !== period.season) {
    return { error: 'not_found', previousSeason: user?.season ?? null };
  }

  const totals = counts(await countQuery(env, period).first());
  const fresh = user.submit_day >= period.since && user.tokens_30d > 0;
  const [annual, recent] = await Promise.all([
    getRank(env, period, false, user.kwh_all, totals.all),
    fresh ? getRank(env, period, true, user.kwh_30d, totals.d30) : {}
  ]);
  const metrics = (column) => ({ all: user[column + '_all'], d30: fresh ? user[column + '_30d'] : null });
  const agents = user.agents ? JSON.parse(user.agents) : null;
  if (agents && !fresh) agents.d30 = {};
  return {
    ok: true, id: user.id, login: user.login, season: user.season, submittedDay: user.submit_day,
    totalUsers: totals.all, totals,
    rank: { all: annual.rank ?? null, d30: recent.rank ?? null },
    beat: { all: annual.beat ?? null, d30: recent.beat ?? null },
    kwh: metrics('kwh'), tokens: metrics('tokens'), turns: metrics('turns'), days: metrics('active_days'), agents
  };
}

function boardQuery(env, period, recent) {
  const { where, args, col } = boardScope(period, recent);
  return env.DB.prepare(
    `SELECT github_id AS id, login, submit_day AS submittedDay, tokens_${col} AS tokens, kwh_${col} AS kwh,
            turns_${col} AS turns, active_days_${col} AS days
     FROM users WHERE ${where} ORDER BY kwh_${col} DESC, github_id ASC LIMIT ?`
  ).bind(...args, TOP_N + 1);
}

async function rankBoard(env, period, recent, total, results) {
  const ranked = [];
  for (let i = 0; i < Math.min(results.length, TOP_N);) {
    let end = i + 1;
    while (end < results.length && results[end].kwh === results[i].kwh) end++;
    // A tie may span the cutoff. We know the rank, but not its full group size.
    const place = end > TOP_N && total <= EXACT_RANK_MAX_USERS
      ? await getRank(env, period, recent, results[i].kwh, total)
      : standing(i, end > TOP_N ? null : end, total);
    for (; i < Math.min(end, TOP_N); i++) ranked.push({ ...place, ...results[i] });
  }
  return ranked;
}

function tiersQuery(env, period) {
  return env.DB.prepare(
    `WITH entries AS (
       SELECT agents, (submit_day >= ? AND tokens_30d > 0) AS fresh
       FROM users WHERE season = ? AND agents IS NOT NULL
     ) SELECT ${tiersSelect()} FROM entries`
  ).bind(period.since, period.season);
}

async function buildSnapshot(env, period, prev) {
  const minAge = Number(env.TIERS_MIN_REFRESH_SEC ?? Math.min(86400,
    Math.ceil(86400 * (prev?.totalUsers || 0) / TIERS_SCAN_BUDGET)));
  const reuseTiers = prev?.tiers?.generatedAt >= period.start && period.now - prev.tiers.generatedAt < minAge;
  // All three lists and their denominators read the same D1 transaction.
  const queries = [countQuery(env, period), boardQuery(env, period, false), boardQuery(env, period, true)];
  if (!reuseTiers) queries.push(tiersQuery(env, period));
  const [count, annual, recent, tools] = await env.DB.batch(queries);
  const totals = counts(count.results[0]);
  const tiers = reuseTiers ? prev.tiers : tiersFromRow(tools.results[0], period.now);
  const [all, d30] = await Promise.all([
    rankBoard(env, period, false, totals.all, annual.results),
    rankBoard(env, period, true, totals.d30, recent.results)
  ]);
  return {
    generatedAt: period.now, season: period.season, recentSince: period.since,
    totalUsers: totals.all, totals, boards: { all, '30d': d30 }, tiers
  };
}

const keyFor = (period) => `top:v3:${period.day}`;
const remember = (env, snapshot) => {
  const data = { at: Date.now(), snapshot, text: JSON.stringify(snapshot) };
  memo.set(env.CACHE, data);
  return data;
};

async function cached(env, period, bypassMemo) {
  const local = memo.get(env.CACHE);
  if (!bypassMemo && local?.snapshot.generatedAt >= period.start && Date.now() - local.at < MEMO_TTL_MS) return local;
  const text = await env.CACHE.get(keyFor(period), 'text');
  if (!text) return null;
  const snap = JSON.parse(text);
  if (snap.generatedAt < period.start || snap.season !== period.season) return null;
  const data = { at: Date.now(), snapshot: snap, text };
  memo.set(env.CACHE, data);
  return data;
}

// A D1 conditional write elects a single publisher across isolates, even on a KV miss.
// The new UTC day's key is independent, so the old window is never shown after midnight.
async function publish(env, period, previous) {
  const age = Number(env.TOP_MIN_REFRESH_SEC ?? TOP_MIN_REFRESH_SEC);
  const lease = await env.DB.prepare(
    `INSERT INTO meta(k, v) VALUES ('snapshot_v3', ?)
     ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE v <= ?`
  ).bind(period.now, Math.max(period.start - 1, period.now - age)).run();
  if (!lease.meta.changes) return null;
  const snapshot = await buildSnapshot(env, period, previous);
  const data = remember(env, snapshot);
  await env.CACHE.put(keyFor(period), data.text, { expirationTtl: 2 * 86400 });
  return data;
}

export async function refreshTop(env, period = boardPeriod()) {
  const current = await cached(env, period, true);
  if (current && period.now - current.snapshot.generatedAt < Number(env.TOP_MIN_REFRESH_SEC ?? TOP_MIN_REFRESH_SEC)) return;
  await publish(env, period, current?.snapshot);
}

export async function publicBoard(env) {
  const period = boardPeriod();
  let data = await cached(env, period);
  if (!data || period.now - data.snapshot.generatedAt > MAX_SNAPSHOT_AGE_SEC) {
    // KV replication can lag. A read-only fallback must not trigger another KV write.
    data = await publish(env, period, data?.snapshot) || remember(env, await buildSnapshot(env, period));
  }
  const maxAge = Math.min(120, period.start + 86400 - period.now);
  return new Response(data.text, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${maxAge}, must-revalidate`,
      'access-control-allow-origin': '*',
      'x-content-type-options': 'nosniff'
    }
  });
}
