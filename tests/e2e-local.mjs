// 端到端冒烟测试: 针对 wrangler dev --local 的 Worker, 用测试密钥自签会话
// 用法: node e2e-local.mjs <baseUrl> <secret>
// 需要 leaderboard/.dev.vars 里有 SESSION_SECRET=<secret> 和 TOP_MIN_REFRESH_SEC=0 (否则榜单快照按 3 分钟节流, 排序断言会读到旧快照)
// submit 触发的快照刷新是 waitUntil 异步的, 所以下面读榜前先等一下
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
r = await call('GET', '/api/top?board=all');
check('top(all) sorted desc', r.status === 200 && r.data.entries.length === 3 && r.data.entries[0].login === 'bob' && r.data.entries[2].login === 'alice', JSON.stringify(r.data.entries.map((e) => e.login)));
check('top has totalUsers', r.data.totalUsers === 3);
const topRes = await fetch(base + '/api/top?board=all');
check('top is publicly cacheable', (topRes.headers.get('cache-control') || '').includes('max-age=60'), topRes.headers.get('cache-control'));

r = await call('GET', '/api/top?board=30d');
check('top(30d) works', r.status === 200 && r.data.board === '30d' && r.data.entries.length === 3);

r = await call('GET', '/api/nope');
check('unknown api -> 404', r.status === 404);

const page = await fetch(base + '/');
const html = await page.text();
check('static page served', page.status === 200 && html.includes('Token Carbon'));

r = await call('POST', '/api/login', null, { githubToken: 'definitely-not-valid' });
check('login with invalid GitHub token -> 401', r.status === 401, JSON.stringify(r.data));
r = await call('POST', '/api/login', null, {});
check('login without token -> 400', r.status === 400);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
