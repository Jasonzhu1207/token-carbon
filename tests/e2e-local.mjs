// 端到端冒烟测试: 针对 wrangler dev --local 的 Worker, 用测试密钥自签会话
// 用法: node e2e-local.mjs <baseUrl> <secret>
// 需要 leaderboard/.dev.vars (仅本地, 已 gitignore):
//   SESSION_SECRET=<secret>   TOP_MIN_REFRESH_SEC=0 TIERS_MIN_REFRESH_SEC=0 (否则榜单/工具榜快照会节流, 断言会读到旧快照)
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
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Local Worker only');
const season = new Date().getUTCFullYear();
const exp = Math.floor(Date.now() / 1000) + 3600;
const tok = (id, login) => signSession({ id, login, exp }, secret);
const win = (n) => ({ input: n * 1000, output: n * 100, cacheRead: n * 500, cacheWrite: n * 50, turns: n, activeDays: Math.min(5, n) });
// 各工具用量: claude 拿大头, withCodex 时再分出 1/5 的轮数给 codex; 30 天窗口同理
const agentWin = (n, withCodex) => {
  const codexTurns = withCodex ? Math.floor(n / 5) : 0;
  const out = { claude: { tokens: 600 * n, turns: n - codexTurns } };
  if (withCodex) out.codex = { tokens: 400 * n, turns: codexTurns };
  return out;
};
const body = (n, withCodex = false) => {
  const m = Math.max(1, Math.floor(n / 2));
  return { all: win(n), d30: win(m), agents: { all: agentWin(n, withCodex), d30: agentWin(m, withCodex) } };
};

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!cond) failed++;
}
async function call(method, path, token, payload) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: payload === undefined ? undefined : JSON.stringify(payload?.all ? { season, ...payload } : payload)
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

let r = await call('POST', '/api/submit', null, body(10));
check('submit without token -> 401', r.status === 401);

r = await call('POST', '/api/submit', 'garbage.token', body(10));
check('submit with forged token -> 401', r.status === 401);

r = await call('POST', '/api/submit', await tok(1, 'alice'), body(10, true));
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
r = await call('POST', '/api/submit', await tok(4, 'mallory'), { ...body(1), agents: { all: { claude: { tokens: 99999999, turns: 1 } }, d30: {} } });
check('agents over the window total -> 400', r.status === 400 && /agents/.test(r.data.detail || ''), JSON.stringify(r.data));
r = await call('POST', '/api/submit', await tok(4, 'mallory'), { ...body(1), agents: { all: { claude: { tokens: 1, turns: 1 } }, d30: { codex: { tokens: 1, turns: 1 } } } });
check('agents d30 without all -> 400', r.status === 400, JSON.stringify(r.data));

await new Promise((res) => setTimeout(res, 1500));
r = await call('GET', '/api/top');
const all = r.data.boards && r.data.boards.all;
check('top(all) sorted desc', r.status === 200 && all.length === 3 && all[0].login === 'bob' && all[2].login === 'alice', JSON.stringify(all && all.map((e) => e.login)));
check('top has totalUsers + generatedAt', r.data.totalUsers === 3 && typeof r.data.generatedAt === 'number');
check('top(30d) present', Array.isArray(r.data.boards['30d']) && r.data.boards['30d'].length === 3);
const topRes = await fetch(base + '/api/top');
check('top is publicly cacheable', (topRes.headers.get('cache-control') || '').includes('max-age='), topRes.headers.get('cache-control'));

const tiers = r.data.tiers;
const tool = (win, key) => tiers.windows[win].tools.find((t) => t.key === key);
check('tiers: 3 reporters in all window', tiers && tiers.windows.all.n === 3 && tiers.windows['30d'].n === 3, JSON.stringify(tiers && tiers.windows.all.n));
check('tiers: claude 3/3 -> hang, codex 1/3 -> top', tool('all', 'claude').users === 3 && tool('all', 'claude').tier === 'hang' && tool('all', 'codex').users === 1 && tool('all', 'codex').tier === 'top', JSON.stringify(tiers.windows.all.tools.map((t) => [t.key, t.users, t.tier])));
check('tiers: token sums are aggregated in D1', tool('all', 'claude').tokens === 336000 && tool('all', 'codex').tokens === 4000 && tool('all', 'codex').turns === 2, JSON.stringify([tool('all', 'claude').tokens, tool('all', 'codex').tokens, tool('all', 'codex').turns]));
check('tiers: unused tools are la with zero users', tool('all', 'grok').tier === 'la' && tool('all', 'grok').users === 0 && tool('all', 'grok').tokens === 0);
check('tiers: 30d window counted separately', tool('30d', 'codex').users === 1 && tool('30d', 'claude').users === 3);

// 老客户端不带 agents 也能提交, 只是不进工具榜
r = await call('POST', '/api/submit', await tok(5, 'legacy'), { all: win(3), d30: win(1) });
check('submit without agents (old client) -> 200', r.status === 200 && r.data.ok, JSON.stringify(r.data));
await new Promise((res) => setTimeout(res, 1500));
r = await call('GET', '/api/top');
check('legacy user is on the carbon board but not in the tier sample', r.data.totalUsers === 4 && r.data.tiers.windows.all.n === 3, JSON.stringify([r.data.totalUsers, r.data.tiers.windows.all.n]));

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
check('auth/start redirects to GitHub authorize', w.status === 302 && loc.pathname === '/login/oauth/authorize' && loc.searchParams.get('client_id') === 'fake-client-id');
check('authorize redirect_uri is our callback', loc.searchParams.get('redirect_uri') === base.replace('localhost', '127.0.0.1') + '/api/auth/callback' || loc.searchParams.get('redirect_uri').endsWith('/api/auth/callback'));
const state = loc.searchParams.get('state');

check('auth/start rejects low port', (await start({ port: '80', challenge })).status === 400);
check('auth/start rejects bad challenge', (await start({ port: '40000', challenge: 'short' })).status === 400);

const cb = (q) => fetch(base + '/api/auth/callback?' + new URLSearchParams(q), noFollow);
w = await cb({ code: 'code-good', state });
const back = new URL(w.headers.get('location') || 'http://none');
check('callback redirects to loopback with ticket', w.status === 302 && back.host === '127.0.0.1:40000' && back.pathname === '/callback' && !!back.searchParams.get('ticket'));
const ticket = back.searchParams.get('ticket');

r = await call('POST', '/api/auth/redeem', null, { ticket, verifier: crypto.randomBytes(32).toString('base64url') });
check('redeem with wrong verifier -> 401', r.status === 401, JSON.stringify(r.data));
r = await call('POST', '/api/auth/redeem', null, { ticket, verifier });
check('redeem with right verifier -> session', r.status === 200 && r.data.login === 'webuser' && !!r.data.session);
const webSession = r.data.session;
r = await call('POST', '/api/auth/redeem', null, { ticket, verifier });
check('a ticket cannot be spent twice', r.status === 401);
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
r = await call('GET', '/api/me', webSession);
check('authenticated profile includes submitted numbers', r.data.tokens?.all === 8050 && r.data.season === season);
r = await call('POST', '/api/feedback', webSession, { message: 'feedback for this local Worker' });
check('private feedback saved', r.status === 200);
r = await call('GET', '/api/feedback', await tok(1, 'alice'));
check('feedback scoped to GitHub ID', r.data.message === '');
r = await call('DELETE', '/api/feedback', webSession);
check('own feedback deleted', r.status === 200 && (await call('GET', '/api/feedback', webSession)).data.message === '');
r = await call('DELETE', '/api/me', webSession, { confirm: 'alice' });
check('withdraw requires confirmation', r.status === 400);
r = await call('DELETE', '/api/me', webSession, { confirm: 'webuser' });
check('withdraw own record', r.status === 200 && r.data.removed && (await call('GET', '/api/me', webSession)).status === 404);
r = await call('POST', '/api/submit', webSession, body(7));
check('withdrawal preserves the UTC day limit', r.status === 429);
r = await call('POST', '/api/submit', webSession, { season: season + 1, ...body(7) });
check('wrong year never lands on the board', r.status === 409);
r = await call('POST', '/api/feedback', webSession, { message: '大'.repeat(1600) });
check('oversized UTF-8 payload rejected by byte length', r.status === 413);
gh.close();

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
