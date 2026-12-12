// Read-only launch smoke test. Never follows the GitHub authorization redirect.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const main = 'https://tokencarbon.si';
const base = new URL(process.argv[2] || main);
const local = ['127.0.0.1', 'localhost'].includes(base.hostname);
assert.ok(local || base.origin === main, 'Unexpected destination');
const read = url => fetch(new URL(url, base), {
  redirect: 'manual', signal: AbortSignal.timeout(15000),
  headers: { 'cache-control': 'no-cache', 'user-agent': 'token-carbon-release-check' }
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
console.log('Static assets and security headers OK');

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

for (const mode of ['source=web', 'port=42187']) {
  const challenge = randomBytes(32).toString('base64url');
  const response = await read(`/api/auth/start?${mode}&challenge=${challenge}`);
  assert.equal(response.status, 302);
  const dest = new URL(response.headers.get('location'));
  assert.equal(dest.pathname, '/login/oauth/authorize');
  if (!local) assert.equal(dest.origin, 'https://github.com');
  assert.equal(dest.searchParams.get('redirect_uri'), base.origin + '/api/auth/callback');
  assert.ok(dest.searchParams.has('state') && !dest.searchParams.has('scope'));
  assert.match(response.headers.get('cache-control'), /no-store/);
}
console.log('Browser and CLI GitHub authorization redirects OK');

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
