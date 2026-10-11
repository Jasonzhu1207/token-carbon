// 端到端冒烟测试: 针对 wrangler dev --local 的 Worker, 用测试密钥自签会话
// 用法: node e2e-local.mjs <baseUrl> <secret>
// 需要 leaderboard/.dev.vars (仅本地, 已 gitignore):
//   SESSION_SECRET=<secret>   TOP_MIN_REFRESH_SEC=0 (否则榜单快照按 3 分钟节流, 排序断言会读到旧快照)
//   GITHUB_CLIENT_ID=fake-client-id  GITHUB_CLIENT_SECRET=fake-client-secret
//   GITHUB_OAUTH_BASE=http://127.0.0.1:8799  GITHUB_API_BASE=http://127.0.0.1:8799  (本脚本内置的模拟 GitHub)
//   PUBLIC_ORIGIN=<baseUrl>
// 本地库需是空的: wrangler d1 execute token-carbon --local --command "DELETE FROM users; DELETE FROM banned; DELETE FROM meta"
// submit 触发的快照刷新是 waitUntil 异步的, 所以下面读榜前先等一下
import http from 'node:http';
import crypto from 'node:crypto';
const gh = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/login/oauth/access_token') {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const p = JSON.parse(b);
      const ok = p.client_secret === 'fake-client-secret' && /^code-/.test(p.code);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(ok ? { access_token: 'tok-' + p.code.slice(5) } : { error: 'bad_verification_code' }));
    });
  } else if (u.pathname === '/user') {
    const t = (req.headers.authorization || '').replace('Bearer tok-', '');
    const users = { good: { id: 101, login: 'webuser' }, banned: { id: 666, login: 'evil' } };
    res.setHeader('content-type', 'application/json');
    if (users[t]) res.end(JSON.stringify(users[t])); else { res.statusCode = 401; res.end('{}'); }
  } else { res.statusCode = 404; res.end(); }
}).listen(8799, '127.0.0.1');

import { signSession } from '../leaderboard/src/session.mjs';

const [base, secret] = process.argv.slice(2);
const exp = Math.floor(Date.now() / 1000) + 3600;
const tok = (id, login) => signSession({ id, login, exp }, secret);
const win = (n) => ({ input: n * 1000, output: n * 100, cacheRead: n * 500, cacheWrite: n * 50, turns: n, activeDays: 5 });
const body = (n) => ({ all: win(n), d30: win(Math.max(1, Math.floor(n / 2))) });

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!cond) failed++;
}
async function call(method, path, token, payload) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

let r = await call('POST', '/api/submit', null, body(10));
check('submit without token -> 401', r.status === 401);

r = await call('POST', '/api/submit', 'garbage.token', body(10));
check('submit with forged token -> 401', r.status === 401);

r = await call('POST', '/api/submit', await tok(1, 'alice'), body(10));
check('first submit ok', r.status === 200 && r.data.ok && r.data.first === true, JSON.stringify(r.data));
check('rank computed for tiny board', r.data.rank && r.data.rank.all === 1 && r.data.totalUsers === 1);

r = await call('POST', '/api/submit', await tok(1, 'alice'), body(99));
check('same-day resubmit -> 429', r.status === 429 && r.data.error === 'already_submitted_today', JSON.stringify(r.data));

r = await call('POST', '/api/submit', await tok(2, 'bob'), body(500));
check('second user ok, ranks first', r.status === 200 && r.data.rank.all === 1 && r.data.totalUsers === 2, JSON.stringify(r.data));

r = await call('POST', '/api/submit', await tok(3, 'carol'), body(50));
check('third user ranks second', r.status === 200 && r.data.rank.all === 2 && r.data.totalUsers === 3, JSON.stringify(r.data));

r = await call('POST', '/api/submit', await tok(4, 'mallory'), { all: { ...win(1), input: -5 }, d30: win(1) });
check('negative value -> 400', r.status === 400, JSON.stringify(r.data));
r = await call('POST', '/api/submit', await tok(4, 'mallory'), { all: win(1), d30: win(5) });
check('d30 > all -> 400', r.status === 400, JSON.stringify(r.data));
r = await call('POST', '/api/submit', await tok(4, 'mallory'), 'not-json-object');
check('non-object body -> 400', r.status === 400);

await new Promise((res) => setTimeout(res, 1500));
r = await call('GET', '/api/top');
const all = r.data.boards && r.data.boards.all;
check('top(all) sorted desc', r.status === 200 && all.length === 3 && all[0].login === 'bob' && all[2].login === 'alice', JSON.stringify(all && all.map((e) => e.login)));
check('top has totalUsers + generatedAt', r.data.totalUsers === 3 && typeof r.data.generatedAt === 'number');
check('top(30d) present', Array.isArray(r.data.boards['30d']) && r.data.boards['30d'].length === 3);
const topRes = await fetch(base + '/api/top');
check('top is publicly cacheable', (topRes.headers.get('cache-control') || '').includes('max-age=120'), topRes.headers.get('cache-control'));

r = await call('GET', '/api/nope');
check('unknown api -> 404', r.status === 404);

const page = await fetch(base + '/');
const html = await page.text();
check('static page served', page.status === 200 && html.includes('Token Carbon'));

r = await call('POST', '/api/login', null, { githubToken: 'definitely-not-valid' });
check('login with invalid GitHub token -> 401', r.status === 401, JSON.stringify(r.data));
r = await call('POST', '/api/login', null, {});
check('login without token -> 400', r.status === 400);

// ---------- 网页授权 (模拟 GitHub, 端口 8799; Worker 需配置 GITHUB_OAUTH_BASE/GITHUB_API_BASE 指向它) ----------
const noFollow = { redirect: 'manual' };
const verifier = crypto.randomBytes(32).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const start = (q) => fetch(base + '/api/auth/start?' + new URLSearchParams(q), noFollow);

let w = await start({ port: '40000', challenge });
const loc = new URL(w.headers.get('location') || 'http://none');
check('auth/start redirects to GitHub authorize', w.status === 302 && loc.pathname === '/login/oauth/authorize' && loc.searchParams.get('client_id') === 'fake-client-id', w.headers.get('location'));
check('authorize redirect_uri is our callback', loc.searchParams.get('redirect_uri') === base.replace('localhost', '127.0.0.1') + '/api/auth/callback' || loc.searchParams.get('redirect_uri').endsWith('/api/auth/callback'));
const state = loc.searchParams.get('state');

check('auth/start rejects low port', (await start({ port: '80', challenge })).status === 400);
check('auth/start rejects bad challenge', (await start({ port: '40000', challenge: 'short' })).status === 400);

const cb = (q) => fetch(base + '/api/auth/callback?' + new URLSearchParams(q), noFollow);
w = await cb({ code: 'code-good', state });
const back = new URL(w.headers.get('location') || 'http://none');
check('callback redirects to loopback with ticket', w.status === 302 && back.host === '127.0.0.1:40000' && back.pathname === '/callback' && !!back.searchParams.get('ticket'), w.headers.get('location'));
const ticket = back.searchParams.get('ticket');

r = await call('POST', '/api/auth/redeem', null, { ticket, verifier: crypto.randomBytes(32).toString('base64url') });
check('redeem with wrong verifier -> 401', r.status === 401, JSON.stringify(r.data));
r = await call('POST', '/api/auth/redeem', null, { ticket, verifier });
check('redeem with right verifier -> session', r.status === 200 && r.data.login === 'webuser' && !!r.data.session, JSON.stringify(r.data).slice(0, 120));
const webSession = r.data.session;
r = await call('POST', '/api/submit', webSession, body(7));
check('web-issued session can submit', r.status === 200 && r.data.login === 'webuser', JSON.stringify(r.data));
r = await call('POST', '/api/submit', ticket, body(7));
check('ticket cannot be used as a session', r.status === 401);

w = await cb({ code: 'code-good', state: state.slice(0, -2) + 'xx' });
check('callback with tampered state -> error page', w.status === 400);
w = await cb({ code: 'code-good' });
check('callback without state -> error page', w.status === 400);
w = await cb({ error: 'access_denied', state });
check('access_denied -> loopback error', new URL(w.headers.get('location') || 'http://none').searchParams.get('error') === 'access_denied');
w = await cb({ code: 'bogus', state });
check('bad code -> loopback github_error', new URL(w.headers.get('location') || 'http://none').searchParams.get('error') === 'github_error');
gh.close();

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
