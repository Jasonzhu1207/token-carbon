import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import worker from '../leaderboard/src/worker.mjs';
import { refreshTop } from '../leaderboard/src/boards.mjs';
import { signSession } from '../leaderboard/src/session.mjs';
import { parseSubmission } from '../leaderboard/src/validate.mjs';

const day = 86400_000;
const sql = name => readFileSync(new URL('../leaderboard/' + name, import.meta.url), 'utf8');
const win = n => ({ input: n * 100, output: n * 10, cacheRead: n * 20, cacheWrite: 0, turns: n, activeDays: n ? 1 : 0 });
const usage = (n, recent = n, season = 2026) => ({
  season, all: win(n), d30: win(recent),
  agents: {
    all: { codex: { tokens: n * 110, turns: n } },
    d30: { codex: { tokens: recent * 110, turns: recent } }
  }
});

function fixture(t, date = '2026-10-01T00:00:00Z') {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(date) });
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(sql('schema.sql'));
  const stmt = (query, args = []) => ({
    bind: (...values) => stmt(query, values),
    first: () => db.prepare(query).get(...args) ?? null,
    all: () => ({ results: db.prepare(query).all(...args) }),
    run: () => /^(?:SELECT|WITH)/.test(query) ? { results: db.prepare(query).all(...args) } : { meta: db.prepare(query).run(...args) }
  });
  const kv = new Map();
  const env = {
    SESSION_SECRET: randomBytes(32).toString('hex'),
    TOP_MIN_REFRESH_SEC: '0',
    TIERS_MIN_REFRESH_SEC: '0',
    DB: {
      prepare: stmt,
      batch(statements) {
        db.exec('BEGIN');
        try {
          const out = statements.map(s => s.run());
          db.exec('COMMIT');
          return out;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      }
    },
    CACHE: {
      writes: 0,
      get: async key => kv.get(key) ?? null,
      async put(key, data) { kv.set(key, data); this.writes++; }
    }
  };
  async function call(method, path, id, data, expected = 200) {
    const bg = [];
    const headers = { 'content-type': 'application/json' };
    if (id) {
      const session = await signSession({ id, login: 'user' + id, exp: Date.now() / 1000 + 60 }, env.SESSION_SECRET);
      headers.authorization = 'Bearer ' + session;
    }
    const res = await worker.fetch(new Request('https://example.test/api/' + path, {
      method, headers, body: data && JSON.stringify(data)
    }), env, { waitUntil: p => bg.push(p) });
    await Promise.all(bg);
    const body = res.headers.get("content-type").includes("svg") ? await res.text() : await res.json();
    assert.equal(res.status, expected, `${method} ${path}: ${body.error ?? ''}`);
    return body;
  }
  return {
    db, env, kv, call,
    top: () => call('GET', 'top'),
    submit: (id, data, status) => call('POST', 'submit', id, data, status),
    me: (id, status) => call('GET', 'me', id, undefined, status),
    remove: (id, confirm = 'user' + id, status) => call('DELETE', 'me', id, { confirm }, status)
  };
}

test('2026 upgrade preserves records and seeds counts, including zero-recent users', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE users(github_id INTEGER PRIMARY KEY, login TEXT, submit_day TEXT,
      kwh_all REAL, kwh_30d REAL, tokens_30d INTEGER, agents TEXT);
      INSERT INTO users VALUES(7, 'alice', '2026-10-01', 4.5, 0, 0, NULL), (8, 'bob', '2026-10-01', 5, 1, 1000, '{}')`);
    db.exec(sql('migrations/0002_seasons.sql'));
    assert.deepEqual({ ...db.prepare('SELECT * FROM daily_counts').get() },
      { season: 2026, day: '2026-10-01', listed: 2, recent: 1, writes: 2 });
    assert.equal(db.prepare('SELECT kwh_all FROM users WHERE github_id=7 AND season=2026').get().kwh_all, 4.5);
    db.exec('DELETE FROM users WHERE github_id=8');
    assert.equal(db.prepare('SELECT recent FROM daily_counts').get().recent, 0);
  } finally { db.close(); }
});

test('cached input, empty totals, leap years and incompatible windows are validated', () => {
  const ok = (all, d30 = win(0), year = 2026) => parseSubmission({ all, d30 }, year).ok;
  assert.equal(ok(win(0)), false);
  assert.equal(ok({ ...win(2), cacheRead: 201 }), false);
  assert.equal(ok(win(2), { ...win(2), cacheRead: 0 }), false);
  assert.equal(ok({ ...win(400), activeDays: 366 }), false);
  assert.equal(ok({ ...win(400), activeDays: 366 }, win(0), 2028), true);
  assert.equal(ok(win(44), { ...win(40), activeDays: 32 }), false);
  assert.equal(ok({ ...win(1), activeDays: 2 }), false);
});

test('competition rank, strict beat percentage and per-window totals match on submit, profile and public lists', async t => {
  const { submit, me, top } = fixture(t);
  await submit(3, usage(10, 2));
  await submit(2, usage(5, 0));
  const entry = await submit(1, usage(10, 2));
  const list = await top();
  assert.deepEqual(list.totals, { all: 3, d30: 2 });
  assert.deepEqual(list.boards.all.map(x => [x.id, x.rank, x.beat]), [[1, 1, 33.3], [3, 1, 33.3], [2, 3, 0]]);
  assert.deepEqual(list.boards['30d'].map(x => x.beat), [0, 0]);
  assert.deepEqual(entry.rank, { all: 1, d30: 1 });
  assert.deepEqual(entry.beat, { all: 33.3, d30: 0 });
  assert.deepEqual((await me(3)).beat, entry.beat);
  assert.deepEqual((await me(2)).rank, { all: 3, d30: null });
  assert.equal(entry.submittedDay, '2026-10-01');
  assert.equal(entry.agents.all.codex[0], 1100);
});

test('the thirtieth UTC day is included, then recent rank, participants and tool data expire without new writes', async t => {
  const { env, submit, me, top } = fixture(t);
  await submit(1, usage(8));
  t.mock.timers.tick(29 * day);
  await submit(2, usage(4));
  assert.equal((await top()).totals.d30, 2);
  t.mock.timers.tick(day);
  await worker.scheduled(null, env);
  const list = await top();
  assert.equal(list.recentSince, '2026-10-02');
  assert.deepEqual(list.totals, { all: 2, d30: 1 });
  assert.deepEqual(list.boards['30d'].map(row => row.id), [2]);
  assert.equal(list.tiers.windows['30d'].tools[0].tokens, 440);
  assert.equal(list.tiers.windows.all.tools[0].tokens, 1320);
  const old = await me(1);
  assert.equal(old.rank.d30, null);
  assert.equal(old.tokens.d30, null);
  assert.deepEqual(old.agents.d30, {});
  assert.equal((await me(2)).rank.d30, 1);
  const update = await submit(1, usage(9, 1));
  assert.equal(update.first, false);
  assert.deepEqual(update.totals, { all: 2, d30: 2 });
});

test('UTC year turnover invalidates both caches, gates old clients and keeps previous records withdrawable', async t => {
  const { env, submit, me, top, remove, db } = fixture(t, '2026-12-31T23:59:59Z');
  const legacy = usage(5);
  delete legacy.season;
  await submit(1, legacy);
  await submit(2, usage(6));
  assert.equal((await top()).season, 2026);
  env.TOP_MIN_REFRESH_SEC = '180';
  t.mock.timers.tick(1000);
  const next = await top();
  assert.equal(next.season, 2027);
  assert.equal(next.totalUsers, 0);
  assert.equal(next.tiers.windows.all.n, 0);
  assert.equal((await me(1, 404)).previousSeason, 2026);
  assert.equal((await submit(1, legacy, 409)).error, 'season_mismatch');
  await submit(1, usage(2, 1, 2026), 409);
  assert.equal((await submit(1, usage(2, 1, 2027))).first, true);
  assert.equal((await remove(2)).removed, true);
  assert.equal(db.prepare('SELECT SUM(listed) AS n FROM daily_counts WHERE season = 2026').get().n, 0);
  t.mock.timers.tick(300000);
  await worker.scheduled(null, env);
  assert.deepEqual((await top()).totals, { all: 1, d30: 1 });
});

test('concurrent duplicate and withdrawal keep counts and daily capacity consistent', async t => {
  const { db, env, call, me, submit, remove, top } = fixture(t);
  const attempts = await Promise.allSettled([submit(1, usage(7)), submit(1, usage(7))]);
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  assert.match(attempts.find(a => a.status === 'rejected').reason.message, /already_submitted_today/);
  await submit(2, usage(8));
  await call('DELETE', 'me', null, { confirm: 'user1' }, 401);
  await remove(1, 'user2', 400);
  assert.equal((await remove(1)).removed, true);
  assert.equal((await remove(1)).removed, false);
  await me(1, 404);
  assert.equal((await top()).totalUsers, 1);
  assert.equal((await top()).tiers.windows.all.n, 1);
  assert.equal((await me(2)).rank.all, 1);
  await submit(1, usage(2), 429);
  assert.equal(db.prepare('SELECT writes FROM daily_counts').get().writes, 2);
  db.exec('UPDATE daily_counts SET writes = 3000');
  await submit(3, usage(3), 503);
  t.mock.timers.tick(day);
  await worker.scheduled(null, env);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM spent').get().n, 0);
  assert.equal((await submit(1, usage(4))).totalUsers, 2);
});

test('a shared lease limits concurrent KV writes and the public read fallback remains populated', async t => {
  const { env, kv, top, submit } = fixture(t);
  env.TOP_MIN_REFRESH_SEC = '180';
  await submit(1, usage(3));
  t.mock.timers.tick(181000);
  await Promise.all(Array.from({ length: 10 }, () => refreshTop(env)));
  assert.equal(env.CACHE.writes, 2);
  kv.clear();
  t.mock.timers.tick(31000);
  assert.equal((await top()).totalUsers, 1);
  assert.equal(env.CACHE.writes, 2);
});

test('feedback is private, editable, deletable and pruned after 90 days independently from board history', async t => {
  const { call, submit, top, env } = fixture(t);
  const save = (text, status) => call('POST', 'feedback', 1, { message: text }, status);
  await submit(1, usage(3));
  await save(' '.repeat(5), 400);
  await save('x'.repeat(801), 400);
  await save(' only local text ');
  await save('new text', 429);
  assert.equal((await call('GET', 'feedback', 1)).message, 'only local text');
  assert.equal((await call('GET', 'feedback', 2)).message, '');
  assert.ok(!JSON.stringify(await top()).includes('only local text'));
  await call('GET', 'feedback', null, undefined, 401);
  await call('DELETE', 'feedback', 1);
  assert.equal((await call('GET', 'feedback', 1)).message, '');
  await save('sample');
  t.mock.timers.tick(90 * day);
  await worker.scheduled(null, env);
  assert.equal((await call('GET', 'feedback', 1)).message, '');
});

test('rate bindings shield API calls, a missing key fails closed and streamed JSON is limited in bytes', async t => {
  const { env, call } = fixture(t);
  env.AUTH_LIMIT = { limit: async () => ({ success: false }) };
  const res = await worker.fetch(new Request('https://example.test/api/auth/start', { headers: { 'cf-connecting-ip': '192.0.2.1' } }), env, {});
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '60');
  const body = new ReadableStream({ start(c) {
    for (let i = 0; i < 6; i++) c.enqueue(new TextEncoder().encode('字'.repeat(300)));
    c.close();
  } });
  const big = await worker.fetch(new Request('https://example.test/api/login', { method: 'POST', duplex: 'half', body }), env, {});
  assert.equal(big.status, 413);
  env.ACCOUNT_LIMIT = env.AUTH_LIMIT;
  await call('GET', 'me', 4, undefined, 429);
  delete env.SESSION_SECRET;
  await call('POST', 'login', null, {}, 503);
});

test('website poster uses the selected period, the last submission day and the shared CLI renderer', async t => {
  const { call, submit } = fixture(t);
  await submit(1, usage(5000, 10));
  const annual = await call('GET', 'me/receipt?lang=en', 1);
  const recent = await call('GET', 'me/receipt?lang=en&board=30d', 1);
  assert.match(annual, /2026 ANNUAL STANDING/);
  assert.match(annual, /550\.0K TOK/);
  assert.match(recent, /30 DAYS AT SUBMISSION/);
  assert.match(recent, /1\.1K TOK/);
  assert.doesNotMatch(recent, /550\.0K TOK/);
  assert.match(recent, /2026-10-01/);
  assert.match(recent, /tokencarbon\.si/);
  t.mock.timers.tick(30 * day);
  await call('GET', 'me/receipt?board=30d', 1, undefined, 404);
  await call('GET', 'me/receipt', null, undefined, 401);
});

test('a tie crossing the top-100 cutoff is consistent and large boards withhold uncertain metrics', async t => {
  const { db, env, submit, top, me } = fixture(t);
  await submit(1, usage(7));
  const columns = db.prepare('PRAGMA table_info(users)').all().map(col => col.name);
  const clone = db.prepare(`INSERT INTO users SELECT ?, ?, ${columns.slice(2).join(', ')} FROM users WHERE github_id = 1`);
  for (let i = 2; i <= 101; i++) clone.run(i, 'user' + i);
  await refreshTop(env);
  const small = await top();
  assert.equal(small.boards.all.length, 100);
  assert.equal(small.boards.all[99].rank, 1);
  assert.equal(small.boards.all[99].beat, (await me(101)).beat.all);
  for (let i = 102; i <= 1000; i++) clone.run(i, 'user' + i);
  const below = await submit(1001, usage(2));
  assert.equal(below.rank.all, null);
  assert.equal(below.beat.all, null);
  const big = await top();
  assert.equal(big.totalUsers, 1001);
  assert.equal(big.boards.all[99].rank, 1);
  assert.equal(big.boards.all[99].beat, null);
  assert.equal((await me(101)).beat.all, null);
});
