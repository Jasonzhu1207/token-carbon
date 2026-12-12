import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { calculatePhysics } from '../src/engine/physics.mjs';
import { calculateEquivalents } from '../src/engine/equivalents.mjs';
import { getI18n } from '../src/i18n/index.mjs';
import { renderAsciiReceipt, formatLocalDateTime } from '../src/formatters/ascii-receipt.mjs';
import { renderSvgReceipt } from '../src/formatters/svg-receipt.mjs';
import { renderRankingSvgReceipt } from '../src/formatters/ranking-receipt.mjs';
import { renderHtmlTemplate } from '../src/formatters/html-template.mjs';
import { startWebPreview } from '../src/server/web-preview.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';
import { AGENT_KEYS } from '../src/leaderboard/agents.mjs';
import { parseStartParams, pkceChallenge, readState, signState } from '../leaderboard/src/auth.mjs';
import { signSession } from '../leaderboard/src/session.mjs';
import worker from '../leaderboard/src/worker.mjs';

function makeSampleData({ lang = 'zh', tokens = { input: 100_000, output: 20_000, cacheRead: 40_000, cacheWrite: 5_000 }, isAll = false } = {}) {
  const i18n = getI18n(lang);
  const physics = calculatePhysics(tokens);
  const equivalents = calculateEquivalents(physics);
  const timeFilter = new TimeFilter({ all: isAll });
  const total = physics.tokens.total;
  const registry = {
    timeFilter: {
      label: timeFilter.label,
      labelZh: timeFilter.labelZh,
      since: timeFilter.since ? timeFilter.since.toISOString() : null,
      until: timeFilter.until ? timeFilter.until.toISOString() : null,
      isAll: timeFilter.isAll
    },
    stats: { totalTurns: total > 0 ? 12 : 0, activeDays: total > 0 ? 3 : 0, elapsedMs: 5 },
    tokens: { ...tokens, total },
    byApp: {
      codex: total > 0 ? { ...tokens, total, turns: 12 } : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 },
      claude: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, turns: 0 }
    },
    modelStats: {},
    collectors: {}
  };
  return { registry, physics, equivalents, i18n, timeFilter };
}

test('P0-1: bin/token-carbon.mjs uses LF line endings and valid shebang', () => {
  const raw = fs.readFileSync(new URL('../bin/token-carbon.mjs', import.meta.url));
  assert.equal(raw.includes(13), false, 'bin/token-carbon.mjs must not contain CR (\\r) bytes');
  assert.ok(raw.toString('utf8').startsWith('#!/usr/bin/env node\n'), 'shebang must end with LF');
  const gitattrs = fs.readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8');
  assert.match(gitattrs, /eol=lf/);
});

test('P0-2: Worker web auth enforces PKCE ticket in URL fragment and never puts session in redirect URL', async () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = await pkceChallenge(verifier);

  // Unit-level auth.mjs roundtrip for web PKCE
  assert.deepEqual(parseStartParams(new URLSearchParams({ source: 'web', challenge })), { source: 'web', challenge });
  assert.equal(parseStartParams(new URLSearchParams({ source: 'web', challenge: 'bad' })), null);
  const now = 1_700_000_000;
  const st = await signState({ source: 'web', challenge }, 'secret', now);
  assert.deepEqual(await readState(st, 'secret', now + 5), { source: 'web', challenge });

  // Mock GitHub OAuth & API HTTP server
  const gh = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/login/oauth/access_token') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ access_token: 'gh-tok-ok' }));
    } else if (u.pathname === '/user') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 777, login: 'octo-web' }));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((r) => gh.listen(0, '127.0.0.1', r));
  const ghOrigin = `http://127.0.0.1:${gh.address().port}`;

  const fakeEnv = {
    SESSION_SECRET: 'test-session-secret',
    GITHUB_CLIENT_ID: 'cid',
    GITHUB_CLIENT_SECRET: 'csec',
    GITHUB_OAUTH_BASE: ghOrigin,
    GITHUB_API_BASE: ghOrigin,
    PUBLIC_ORIGIN: 'https://tokencarbon.si',
    DB: {
      prepare: () => ({
        bind: () => ({
          first: async () => null,
          run: async () => ({ meta: { changes: 1 } })
        })
      })
    },
    CACHE: { get: async () => null, put: async () => {} },
    ASSETS: { fetch: async () => new Response('ok') }
  };

  try {
    // 1. source=web without challenge must be rejected with 400
    const badStart = await worker.fetch(new Request('https://tokencarbon.si/api/auth/start?source=web'), fakeEnv, {});
    assert.equal(badStart.status, 400);

    // 2. source=web with valid PKCE challenge redirects to GitHub authorize
    const startRes = await worker.fetch(
      new Request(`https://tokencarbon.si/api/auth/start?source=web&challenge=${challenge}`),
      fakeEnv,
      {}
    );
    assert.equal(startRes.status, 302);
    const ghLoc = new URL(startRes.headers.get('location'));
    const signedState = ghLoc.searchParams.get('state');
    assert.ok(signedState);

    // 3. Callback redirects to publicOrigin with #ticket=... in fragment, NEVER session in query/hash
    const cbRes = await worker.fetch(
      new Request(`https://tokencarbon.si/api/auth/callback?code=code-123&state=${encodeURIComponent(signedState)}`),
      fakeEnv,
      {}
    );
    assert.equal(cbRes.status, 302);
    const redirectLoc = cbRes.headers.get('location');
    const redirectUrl = new URL(redirectLoc);
    assert.equal(redirectUrl.origin, 'https://tokencarbon.si');
    assert.equal(redirectUrl.search, '', 'redirect must not put credentials in URL query');
    assert.ok(!redirectLoc.includes('session='), 'redirect URL must never include session token');
    const hashParams = new URLSearchParams(redirectUrl.hash.slice(1));
    const ticket = hashParams.get('ticket');
    assert.ok(ticket, 'redirect fragment must carry short-lived PKCE ticket');

    // 4. Wrong verifier fails redemption
    const badRedeem = await worker.fetch(
      new Request('https://tokencarbon.si/api/auth/redeem', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket, verifier: crypto.randomBytes(32).toString('base64url') })
      }),
      fakeEnv,
      {}
    );
    assert.equal(badRedeem.status, 401);

    // 5. Right verifier redeems ticket for long-lived session via JSON body
    const okRedeem = await worker.fetch(
      new Request('https://tokencarbon.si/api/auth/redeem', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket, verifier })
      }),
      fakeEnv,
      {}
    );
    assert.equal(okRedeem.status, 200);
    const redeemed = await okRedeem.json();
    assert.equal(redeemed.login, 'octo-web');
    assert.equal(redeemed.id, 777);
    assert.ok(typeof redeemed.session === 'string' && redeemed.session.includes('.'));

  // 6. Unlisted user gets 404 from /api/me
    const session = await signSession({ id: 777, login: 'octo-web', exp: Math.floor(Date.now() / 1000) + 3600 }, fakeEnv.SESSION_SECRET);
    const meRes = await worker.fetch(
      new Request('https://tokencarbon.si/api/me', { headers: { authorization: `Bearer ${session}` } }),
      fakeEnv,
      {}
    );
    assert.equal(meRes.status, 404);

    // 7. Subdomain custom domain (board.tokencarbon.si) preserves origin for PKCE sessionStorage continuity
    const subStart = await worker.fetch(
      new Request(`https://board.tokencarbon.si/api/auth/start?source=web&challenge=${challenge}`),
      fakeEnv,
      {}
    );
    assert.equal(subStart.status, 302);
    const subGhLoc = new URL(subStart.headers.get('location'));
    assert.equal(subGhLoc.searchParams.get('redirect_uri'), 'https://tokencarbon.si/api/auth/callback');
    const subCb = await worker.fetch(
      new Request(`https://tokencarbon.si/api/auth/callback?code=code-123&state=${encodeURIComponent(subGhLoc.searchParams.get('state'))}`),
      fakeEnv,
      {}
    );
    assert.equal(subCb.status, 302);
    const subRedirect = new URL(subCb.headers.get('location'));
    assert.equal(subRedirect.origin, 'https://board.tokencarbon.si');
    assert.ok(new URLSearchParams(subRedirect.hash.slice(1)).get('ticket'));

    // 8. Untrusted / spoofed origins never become open redirects
    for (const evil of ['https://other.tokencarbon.si', 'https://evil.com', 'https://eviltokencarbon.si', 'http://board.tokencarbon.si']) {
      const evilStart = await worker.fetch(
        new Request(`${evil}/api/auth/start?source=web&challenge=${challenge}`),
        fakeEnv,
        {}
      );
      const evilState = new URL(evilStart.headers.get('location')).searchParams.get('state');
      const evilCb = await worker.fetch(
        new Request(`https://tokencarbon.si/api/auth/callback?code=code-123&state=${encodeURIComponent(evilState)}`),
        fakeEnv,
        {}
      );
      assert.equal(new URL(evilCb.headers.get('location')).origin, 'https://tokencarbon.si');
    }
  } finally {
    gh.close();
  }
});

test('P0-2 & P1-2: Worker full SQLite D1 integration (submit, 429, top, devin tiers, /api/me 200/404/401, banned)', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../leaderboard/schema.sql', import.meta.url), 'utf8'));

  const makeStmt = (sql, bound = []) => ({
    bind(...args) { return makeStmt(sql, args); },
    async first() { return db.prepare(sql).get(...bound) ?? null; },
    async all() { return { results: db.prepare(sql).all(...bound) }; },
    async run() {
      const info = db.prepare(sql).run(...bound);
      return { meta: { changes: info.changes } };
    }
  });
  const kv = new Map();
  const env = {
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    TOP_MIN_REFRESH_SEC: '0',
    TIERS_MIN_REFRESH_SEC: '0',
    DB: {
      prepare: (sql) => makeStmt(sql),
      batch: async (stmts) => {
        const out = [];
        for (const s of stmts) out.push(await s.all());
        return out;
      }
    },
    CACHE: {
      get: async (k) => kv.get(k) ?? null,
      put: async (k, v) => { kv.set(k, v); }
    },
    ASSETS: { fetch: async () => new Response('ok') }
  };

  const bg = [];
  const ctx = { waitUntil: (p) => bg.push(p) };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const aliceTok = await signSession({ id: 101, login: 'alice', exp }, env.SESSION_SECRET);
  const bobTok = await signSession({ id: 202, login: 'bob', exp }, env.SESSION_SECRET);
  const ghostTok = await signSession({ id: 303, login: 'ghost', exp }, env.SESSION_SECRET);

  const subPayload = {
    season: new Date().getUTCFullYear(),
    all: { input: 500000, output: 100000, cacheRead: 200000, cacheWrite: 10000, turns: 50, activeDays: 10 },
    d30: { input: 100000, output: 20000, cacheRead: 40000, cacheWrite: 2000, turns: 10, activeDays: 3 },
    agents: {
      all: { codex: { tokens: 400000, turns: 30 }, devin: { tokens: 200000, turns: 20 } },
      d30: { devin: { tokens: 120000, turns: 10 } }
    }
  };

  // Alice submits with devin agent
  const subRes = await worker.fetch(new Request('https://tokencarbon.si/api/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${aliceTok}` },
    body: JSON.stringify(subPayload)
  }), env, ctx);
  assert.equal(subRes.status, 200);
  const subJson = await subRes.json();
  assert.equal(subJson.ok, true);
  assert.equal(subJson.rank.all, 1);
  assert.equal(subJson.totalUsers, 1);

  // Same-day resubmit -> 429
  const dupRes = await worker.fetch(new Request('https://tokencarbon.si/api/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${aliceTok}` },
    body: JSON.stringify(subPayload)
  }), env, ctx);
  assert.equal(dupRes.status, 429);

  // Banned user -> 403
  db.prepare('INSERT INTO banned (github_id, reason, banned_at) VALUES (?, ?, ?)').run(202, 'spam', 1);
  const banRes = await worker.fetch(new Request('https://tokencarbon.si/api/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bobTok}` },
    body: JSON.stringify(subPayload)
  }), env, ctx);
  assert.equal(banRes.status, 403);

  await Promise.all(bg);

  // /api/top contains devin in tiers & alice in both all and 30d boards
  const topRes = await worker.fetch(new Request('https://tokencarbon.si/api/top'), env, ctx);
  assert.equal(topRes.status, 200);
  const topJson = await topRes.json();
  assert.equal(topJson.boards.all[0].login, 'alice');
  assert.equal(topJson.boards['30d'][0].login, 'alice');
  const devinTier = topJson.tiers.windows['30d'].tools.find((t) => t.key === 'devin');
  assert.equal(devinTier.users, 1);
  assert.equal(devinTier.tier, 'hang');

  // /api/me returns 200 for listed alice, 404 for unlisted ghost, 401 for bad token
  const meOk = await worker.fetch(new Request('https://tokencarbon.si/api/me', { headers: { authorization: `Bearer ${aliceTok}` } }), env, ctx);
  assert.equal(meOk.status, 200);
  const meJson = await meOk.json();
  assert.equal(meJson.rank.all, 1);
  assert.equal(meJson.rank.d30, 1);
  assert.equal(meJson.turns.d30, 10);

  const me404 = await worker.fetch(new Request('https://tokencarbon.si/api/me', { headers: { authorization: `Bearer ${ghostTok}` } }), env, ctx);
  assert.equal(me404.status, 404);

  const me401 = await worker.fetch(new Request('https://tokencarbon.si/api/me', { headers: { authorization: 'Bearer forged.tok' } }), env, ctx);
  assert.equal(me401.status, 401);

  db.close();
});

test('P0-2 & P1-2 & P2-2: leaderboard/public/index.html has zero innerHTML, valid JS, 7 tools incl. devin, OG tags, and no fake 98.0 fallback', () => {
  const html = fs.readFileSync(new URL('../leaderboard/public/index.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../leaderboard/public/app.js', import.meta.url), 'utf8');
  const headers = fs.readFileSync(new URL('../leaderboard/public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /script-src 'self'/);
  assert.doesNotMatch(html, /<script(?! defer src="\/app.js")/);
  const source = html + js;
  assert.equal(source.includes('innerHTML'), false, 'site must not use innerHTML');
  assert.equal(source.includes("urlParams.get('session')"), false, 'index.html must not read session from URL query');
  assert.equal(source.includes("?? '98.0'"), false, 'index.html must not fabricate 98.0 beat%');
  assert.ok(html.includes('7 款') && html.includes('7 tools'), 'index.html must state 7 tools');
  assert.ok(!html.includes('6 款') && !html.includes('6 tools'), 'index.html must not say 6 tools');
  for (const key of AGENT_KEYS) {
    assert.ok(js.includes(`${key}:`), `TOOL_NAMES must include ${key}`);
  }
  assert.ok(html.includes('property="og:title"') && html.includes('name="twitter:card"'), 'OG/Twitter meta tags must be present');
  assert.ok(js.includes('res.status === 404'), 'fetchMyProfile must handle 404 for unlisted users');

  assert.doesNotThrow(() => new Function(js), 'app.js must parse cleanly');
  assert.ok(html.includes('npx token-carbon@latest --no-submit --web'));
  assert.ok(html.includes('id="feedback"') && html.includes('id="privacy"'));
  assert.ok(js.includes('navigator.clipboard.writeText') && js.includes('URL.revokeObjectURL'));
  assert.ok(js.includes("api('me', 'DELETE'") && js.includes("api('feedback'"));
});

test('P0-3 & P1-1: local --web server binds only to 127.0.0.1, strips session tokens from /api/data, and respects offline mode', async () => {
  const secretToken = 'SUPER_SECRET_ONE_YEAR_SESSION_TOKEN_DO_NOT_LEAK';
  const data = makeSampleData({ lang: 'zh' });

  // 1. Submitted preview: loopback-only, /api/data must not leak bearer token, no wildcard CORS on /api/top
  const preview = await startWebPreview(data, {
    port: 0,
    openBrowser: false,
    submission: {
      ok: true,
      login: 'alice',
      id: 42,
      totalUsers: 50,
      rank: { all: 2, d30: 1 },
      beat: { all: 96.0, d30: 98.0 },
      session: { session: secretToken, login: 'alice', id: 42, exp: 9_999_999_999, api: 'https://tokencarbon.si' }
    }
  });
  try {
    assert.equal(preview.server.address().address, '127.0.0.1');
    assert.ok(preview.url.startsWith('http://127.0.0.1:'));

    const apiDataRes = await fetch(`${preview.url}/api/data`);
    assert.equal(apiDataRes.status, 200);
    const apiDataText = await apiDataRes.text();
    assert.equal(apiDataText.includes(secretToken), false, '/api/data must never expose raw session token');
    const parsed = JSON.parse(apiDataText);
    assert.equal(parsed.submission.login, 'alice');
    assert.equal(parsed.submission.session?.session, undefined);
  } finally {
    preview.server.close();
  }

  // 2. EADDRINUSE fallback still binds strictly to 127.0.0.1
  const blocker = http.createServer((_req, res) => res.end('busy'));
  await new Promise((r) => blocker.listen(0, '127.0.0.1', r));
  const occupiedPort = blocker.address().port;
  const fallbackPreview = await startWebPreview(data, { port: occupiedPort, openBrowser: false, offline: true });
  try {
    assert.notEqual(fallbackPreview.port, occupiedPort);
    assert.equal(fallbackPreview.server.address().address, '127.0.0.1');
  } finally {
    fallbackPreview.server.close();
    blocker.close();
  }

  // 3. Offline mode (--no-submit): /api/top does NOT perform outbound network calls and HTML has no remote avatars
  const offlinePreview = await startWebPreview(data, { port: 0, openBrowser: false, offline: true });
  try {
    const topRes = await fetch(`${offlinePreview.url}/api/top`);
    assert.equal(topRes.headers.get('access-control-allow-origin'), null, '/api/top must not expose wildcard CORS');
    assert.deepEqual(await topRes.json(), { offline: true });

    const htmlRes = await fetch(`${offlinePreview.url}/`);
    const html = await htmlRes.text();
    assert.equal(html.includes('avatars.githubusercontent.com'), false, 'offline HTML must not load remote GitHub avatars');
    assert.equal(html.includes('innerHTML'), false, 'html-template must not use innerHTML');
    assert.ok(html.includes('--no-submit'));

    // 4. DNS rebinding protection: non-loopback Host header must be rejected with 403
    const rebindStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port: offlinePreview.port,
        path: '/api/data',
        headers: { Host: 'evil.example.com' }
      }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(rebindStatus, 403);
  } finally {
    offlinePreview.server.close();
  }
});

test('P0-4 & P1-4: Node engine >=22.15.0, lazy node:sqlite imports, and cc-switch excluded from npm files', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.engines.node, '>=22.15.0');
  assert.ok(pkg.files.includes('!src/collectors/cc-switch.mjs'));

  for (const file of ['opencode.mjs', 'antigravity.mjs', 'devin.mjs', 'cc-switch.mjs']) {
    const src = fs.readFileSync(new URL(`../src/collectors/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /^import\s+.*['"]node:sqlite['"]/m, `${file} must lazy-import node:sqlite`);
  }
});

test('P1-2: Unsubmitted ranking receipt and HTML template never show fake TOP TIER / 99.0% / 1 person, and escape HTML', () => {
  for (const lang of ['zh', 'en']) {
    const data = makeSampleData({ lang });
    const svg = renderRankingSvgReceipt(data);
    assert.equal(svg.includes('TOP TIER'), false);
    assert.equal(svg.includes('99.0%'), false);
    assert.equal(svg.includes('榜上共 1 人'), false);
    assert.equal(svg.includes('Total 1 people'), false);
    assert.ok(lang === 'zh' ? svg.includes('尚未上榜') : svg.includes('UNRANKED'));

    // HTML template with cached session (not submitted) must not mark LISTED or load remote avatar
    const html = renderHtmlTemplate({ ...data, session: { login: '<script>alert(1)</script>', id: 999 } });
    assert.equal(html.includes('<script>alert(1)</script>'), false, 'login must be HTML-escaped');
    assert.equal(html.includes('avatars.githubusercontent.com'), false, 'unsubmitted HTML must not load remote GitHub avatar');
    assert.ok(html.includes('autoLoadBoard = false'), 'unsubmitted HTML must not auto-fetch /api/top');
    assert.ok(lang === 'zh' ? html.includes('本地预览') : html.includes('LOCAL'));
  }

  // Listed on a large board where exact rank is null: no fabricated 99.0%
  const listedNoRank = renderRankingSvgReceipt({
    ...makeSampleData({ lang: 'en' }),
    submission: { ok: true, login: 'bob', totalUsers: 2500, rank: { all: null, d30: null }, beat: { all: null, d30: null } }
  });
  assert.ok(listedNoRank.includes('LISTED'));
  assert.ok(listedNoRank.includes('2500'));
  assert.equal(listedNoRank.includes('99.0%'), false);

  // Submitted with rankAll but null rank30d: no stray leading middot in rank-subtext
  const htmlNo30d = renderHtmlTemplate({
    ...makeSampleData({ lang: 'zh' }),
    submission: { ok: true, login: 'alice', totalUsers: 1500, rank: { all: 5, d30: null }, beat: { all: 99.7, d30: null } }
  });
  assert.ok(htmlNo30d.includes('<div class="rank-subtext">榜上共 1500 人</div>'));

  // Unsubmitted custom time filter (--days 7) displays active period rather than hardcoding 2026
  const tf7 = new TimeFilter({ days: 7 });
  const days7Data = {
    ...makeSampleData({ lang: 'zh' }),
    timeFilter: tf7
  };
  days7Data.registry.timeFilter = { label: tf7.label, labelZh: tf7.labelZh, isAll: false };
  const htmlDays7 = renderHtmlTemplate(days7Data);
  const svgDays7 = renderRankingSvgReceipt(days7Data);
  assert.ok(htmlDays7.includes('最近 7 天'));
  assert.ok(svgDays7.includes('最近 7 天本地战报'));
});

test('P1-3: 0-token receipts show actionable guidance, timestamps use local time, and CLI supports --version & documents --port', () => {
  const zeroZh = makeSampleData({ lang: 'zh', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, isAll: false });
  const asciiZh = renderAsciiReceipt(zeroZh, { noColor: true });
  assert.ok(asciiZh.includes('未检测到本地用量'));
  assert.ok(asciiZh.includes('--all'));
  assert.ok(asciiZh.includes('Cursor'));

  const zeroAllEn = makeSampleData({ lang: 'en', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, isAll: true });
  const asciiEn = renderAsciiReceipt(zeroAllEn, { noColor: true });
  assert.ok(asciiEn.includes('No supported local usage found'));
  assert.equal(asciiEn.includes('Try --all'), false, 'when already using --all, do not tell user to try --all');
  assert.ok(asciiEn.includes('Cursor/Copilot'));

  const svgZero = renderSvgReceipt(zeroZh);
  assert.ok(svgZero.includes('未检测到本地用量'));

  const sampleDate = new Date(2026, 9, 11, 8, 5, 9);
  assert.equal(formatLocalDateTime(sampleDate), '2026-10-11 08:05:09');

  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const verLong = execFileSync(process.execPath, ['./bin/token-carbon.mjs', '--version'], { encoding: 'utf8' }).trim();
  const verShort = execFileSync(process.execPath, ['./bin/token-carbon.mjs', '-v'], { encoding: 'utf8' }).trim();
  assert.equal(verLong, pkg.version);
  assert.equal(verShort, pkg.version);

  const helpOut = execFileSync(process.execPath, ['./bin/token-carbon.mjs', '--help'], { encoding: 'utf8' });
  assert.ok(helpOut.includes('--port') && helpOut.includes('-p'));
  assert.ok(helpOut.includes('--version') && helpOut.includes('-v'));
});
