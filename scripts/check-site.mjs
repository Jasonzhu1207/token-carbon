// Read-only launch smoke test. Never follows the GitHub authorization redirect.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkPublished } from './check-published.mjs';

const main = 'https://tokencarbon.si';
const published = process.argv[2] === '--published';
const base = new URL(published ? main : process.argv[2] || main);
const local = ['127.0.0.1', 'localhost'].includes(base.hostname);
assert.ok(local || base.origin === main, 'Unexpected destination');
const read = (url, headers) => fetch(new URL(url, base), {
  redirect: 'manual', signal: AbortSignal.timeout(15000),
  headers: { 'cache-control': 'no-cache', 'user-agent': 'token-carbon-release-check', ...headers }
});
const json = async url => {
  const res = await read(url);
  assert.equal(res.status, 200, url);
  return res.json();
};

for (const file of ['index.html', 'style.css', 'app.js', 'sample-zh.svg', 'sample-en.svg',
  'share.png', 'logo-192.png', 'favicon.ico', 'favicon.png', 'robots.txt', 'sitemap.xml']) {
  const response = await read(file === 'index.html' ? '/' : '/' + file);
  assert.equal(response.status, 200, file);
  const data = Buffer.from(await response.arrayBuffer());
  const onDisk = readFileSync(new URL('../leaderboard/public/' + file, import.meta.url));
  assert.ok(data.equals(onDisk), `Unexpected content for ${file}`);
  if (file === 'index.html') {
    assert.match(response.headers.get('content-security-policy') || '', /script-src 'self'/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  }
}
// Browser-like navigation can receive extra edge scripts absent from a CLI fetch.
for (const origin of local ? [base.origin] : [main, 'https://board.tokencarbon.si']) {
  const nav = await read(origin + '/?lang=en', {
    accept: 'text/html,application/xhtml+xml', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
  });
  assert.equal(nav.status, 200);
  const html = await nav.text();
  assert.deepEqual(html.match(/<script\b[^>]*>/gi), ['<script defer src="/app.js">'], `Unexpected script on ${origin}`);
}
console.log('Static assets, browser scripts and security headers OK');

const health = await json('/api/health');
const now = new Date();
assert.ok(health.ok && health.webLogin);
assert.equal(health.season, now.getUTCFullYear());
const top = await json('/api/top');
assert.equal(top.season, health.season);
assert.equal(top.totalUsers, top.totals.all);
assert.ok(top.totals.d30 <= top.totals.all);
assert.ok(Math.abs(Date.now() / 1000 - top.generatedAt) < 900, 'Snapshot more than 15 minutes from local time');
const since = new Date(now.getTime() - 29 * 86400_000).toISOString().slice(0, 10);
assert.equal(top.recentSince, since);
for (const window of ['all', '30d']) {
  const rows = top.boards[window];
  const n = window === 'all' ? top.totals.all : top.totals.d30;
  assert.equal(rows.length, Math.min(n, 100));
  assert.ok(top.tiers.windows[window].n <= n);
  assert.equal(top.tiers.windows[window].tools.length, 7);
  for (const [index, row] of rows.entries()) {
    assert.ok(row.submittedDay.startsWith(health.season + '-'));
    assert.ok(row.kwh >= 0 && row.tokens >= 0);
    if (window === '30d') assert.ok(row.submittedDay >= since && row.tokens > 0);
    if (index) assert.ok(rows[index - 1].kwh >= row.kwh);
    assert.equal(row.rank, rows[index - 1]?.kwh === row.kwh ? rows[index - 1].rank : index + 1);
    if (n <= 100) {
      const beat = rows.filter(other => other.kwh < row.kwh).length;
      assert.equal(row.beat, Math.round(1000 * beat / n) / 10);
    }
  }
}
console.log(`Board OK: season ${health.season}, annual ${top.totalUsers}, recent ${top.totals.d30}`);

const authCases = [[base.origin, 'source=web'], [base.origin, 'port=42187']];
if (!local) authCases.push(['https://board.tokencarbon.si', 'source=web']);
for (const [origin, mode] of authCases) {
  const challenge = randomBytes(32).toString('base64url');
  const response = await read(`${origin}/api/auth/start?${mode}&challenge=${challenge}`);
  assert.equal(response.status, 302);
  const dest = new URL(response.headers.get('location'));
  assert.equal(dest.pathname, '/login/oauth/authorize');
  if (!local) assert.equal(dest.origin, 'https://github.com');
  assert.equal(dest.searchParams.get('redirect_uri'), base.origin + '/api/auth/callback');
  assert.ok(dest.searchParams.has('state') && !dest.searchParams.has('scope'));
  assert.match(response.headers.get('cache-control'), /no-store/);
  // Exercise state verification and a cancellation without contacting GitHub, signing in or saving a session.
  const cancel = new URL('/api/auth/callback', base);
  cancel.searchParams.set('state', dest.searchParams.get('state'));
  cancel.searchParams.set('error', 'access_denied');
  const back = await read(cancel);
  assert.equal(back.status, 302);
  const expected = mode === 'source=web' ? origin + '/#error=access_denied'
    : 'http://127.0.0.1:42187/callback?error=access_denied';
  assert.ok(back.headers.get('location') === expected, 'Incorrect cancellation destination');
  assert.match(back.headers.get('cache-control'), /no-store/);
}
console.log('Browser and CLI GitHub authorization redirects and cancellations OK');

if (!local) {
  for (const domain of ['tokencarbon.si', 'board.tokencarbon.si', 'www.tokencarbon.si']) {
    const dest = `https://${domain === 'www.tokencarbon.si' ? 'tokencarbon.si' : domain}/api/health?probe=1`;
    const response = await read(`http://${domain}/api/health?probe=1`);
    assert.ok([301, 308].includes(response.status));
    assert.equal(response.headers.get('location'), dest);
  }
  const www = await read('https://www.tokencarbon.si/api/health?probe=1');
  assert.equal(www.headers.get('location'), main + '/api/health?probe=1');
  const board = await json('https://board.tokencarbon.si/api/health');
  assert.ok(board.ok && board.webLogin && board.season === health.season);
  console.log('HTTPS and alternate hosts OK');
}
if (published) {
  try { console.log(await checkPublished()); }
  catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
