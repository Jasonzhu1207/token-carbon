import { renderRankingSvgReceipt } from '../src/formatters/ranking-receipt.mjs';
import { getI18n } from '../src/i18n/index.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession } from '../leaderboard/src/session.mjs';
import { parseSubmission, utcDay } from '../leaderboard/src/validate.mjs';
import { parseStartParams, pkceChallenge, readState, redeemTicket, signState, signTicket } from '../leaderboard/src/auth.mjs';
import { tierOf, tiersFromRow, tiersSelect } from '../leaderboard/src/tiers.mjs';
import { isYes } from '../src/leaderboard/flow.mjs';

const win = { input: 100, output: 50, cacheRead: 10, cacheWrite: 5, turns: 3, activeDays: 2 };

test('session - sign/verify roundtrip', async () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  const token = await signSession({ id: 42, login: 'octocat', exp }, 's3cret');
  const p = await verifySession(token, 's3cret');
  assert.equal(p.id, 42);
  assert.equal(p.login, 'octocat');
});

test('session - rejects tampering, wrong secret, expiry and garbage', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = await signSession({ id: 1, login: 'a', exp: now + 60 }, 'k');
  assert.equal(await verifySession(token, 'other'), null);
  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ id: 2, login: 'a', exp: now + 60 })).toString('base64url');
  assert.equal(await verifySession(`${forged}.${sig}`, 'k'), null);
  assert.equal(await verifySession(`${body}.AAAA`, 'k'), null);
  const expired = await signSession({ id: 1, login: 'a', exp: now - 1 }, 'k');
  assert.equal(await verifySession(expired, 'k'), null);
  assert.equal(await verifySession('', 'k'), null);
  assert.equal(await verifySession(undefined, 'k'), null);
  assert.equal(await verifySession(token, ''), null);
});

test('validate - accepts a well-formed submission', () => {
  const r = parseSubmission({ all: win, d30: { ...win, input: 10 } });
  assert.equal(r.ok, true);
});

test('validate - rejects malformed, negative, float, huge and inconsistent values', () => {
  assert.equal(parseSubmission(null).ok, false);
  assert.equal(parseSubmission({ all: win }).ok, false);
  assert.equal(parseSubmission({ all: { ...win, input: -1 }, d30: win }).ok, false);
  assert.equal(parseSubmission({ all: { ...win, input: 1.5 }, d30: win }).ok, false);
  assert.equal(parseSubmission({ all: { ...win, input: '5' }, d30: win }).ok, false);
  assert.equal(parseSubmission({ all: { ...win, input: 1e15 }, d30: win }).ok, false);
  assert.equal(parseSubmission({ all: win, d30: { ...win, activeDays: 40 } }).ok, false);
  assert.equal(parseSubmission({ all: win, d30: { ...win, input: 101 } }).ok, false);
  const { cacheWrite, ...missing } = win;
  assert.equal(parseSubmission({ all: missing, d30: win }).ok, false);
});

test('validate - agents are optional and normalised to compact pairs', () => {
  assert.equal(parseSubmission({ all: win, d30: win }).agents, null);
  const r = parseSubmission({
    all: win,
    d30: win,
    agents: { all: { codex: { tokens: 100, turns: 2 }, claude: { tokens: 50, turns: 1 }, mystery: { tokens: 1, turns: 1 } }, d30: { codex: { tokens: 10, turns: 1 } } }
  });
  assert.equal(r.ok, true);
  // 未知工具名被忽略, 零用量不保留
  assert.deepEqual(r.agents, { all: { codex: [100, 2], claude: [50, 1] }, d30: { codex: [10, 1] } });
  const z = parseSubmission({ all: win, d30: win, agents: { all: { grok: { tokens: 0, turns: 0 } }, d30: {} } });
  assert.deepEqual(z.agents, { all: {}, d30: {} });
});

test('validate - agents must be consistent with the window totals', () => {
  const agents = (all, d30 = {}) => ({ all: win, d30: win, agents: { all, d30 } });
  // win: input 100 + output 50 + cacheWrite 5 = 155 tokens, 3 turns
  assert.equal(parseSubmission(agents({ codex: { tokens: 156, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: 100, turns: 2 }, claude: { tokens: 56, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: 100, turns: 4 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: -1, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: 1.5, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: 'lots' })).ok, false);
  assert.equal(parseSubmission({ all: win, d30: win, agents: 'x' }).ok, false);
  // 30 天里有、全部历史里没有 / 比全部历史大 都不成立
  assert.equal(parseSubmission(agents({}, { codex: { tokens: 1, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: 10, turns: 1 } }, { codex: { tokens: 11, turns: 1 } })).ok, false);
  assert.equal(parseSubmission(agents({ codex: { tokens: 10, turns: 1 } }, { codex: { tokens: 10, turns: 1 } })).ok, true);
});

test('tiers - tier boundaries by share of active users', () => {
  assert.equal(tierOf(1), 'hang');
  assert.equal(tierOf(0.4), 'hang');
  assert.equal(tierOf(0.39), 'top');
  assert.equal(tierOf(0.2), 'top');
  assert.equal(tierOf(0.19), 'ren');
  assert.equal(tierOf(0.08), 'ren');
  assert.equal(tierOf(0.07), 'npc');
  assert.equal(tierOf(0.02), 'npc');
  assert.equal(tierOf(0.019), 'la');
  assert.equal(tierOf(0), 'la');
});

test('tiers - SQL select is built from the whitelist only and has the columns tiersFromRow reads', () => {
  const sql = tiersSelect();
  assert.match(sql, /SUM\(\(.*\) > 0\) AS all_n/);
  assert.match(sql, /AS d30_grok_t/);
  assert.match(sql, /json_extract\(agents, '\$\.all\.codex\[0\]'\)/);
  assert.doesNotMatch(sql, /[;"]/);
});

test('tiers - rows become a sorted, tiered list; empty board is all la with n=0', () => {
  const row = {
    all_n: 100, all_codex_u: 80, all_codex_t: 800, all_codex_r: 80,
    all_claude_u: 30, all_claude_t: 3000, all_claude_r: 30,
    all_opencode_u: 5, all_opencode_t: 5, all_opencode_r: 1,
    all_antigravity_u: 10, all_antigravity_t: 9, all_antigravity_r: 2,
    all_grok_u: 1, all_grok_t: null, all_grok_r: null,
    d30_n: 0
  };
  const t = tiersFromRow(row, 123);
  assert.equal(t.generatedAt, 123);
  const all = t.windows.all;
  assert.equal(all.n, 100);
  assert.deepEqual(all.tools.map((x) => [x.key, x.tier]), [
    ['codex', 'hang'], ['claude', 'top'], ['antigravity', 'ren'], ['opencode', 'npc'], ['grok', 'la'], ['dsh', 'la'], ['devin', 'la']
  ]);
  assert.equal(all.tools[0].share, 0.8);
  assert.equal(all.tools[4].tokens, 0);
  assert.equal(t.windows['30d'].n, 0);
  assert.ok(t.windows['30d'].tools.every((x) => x.tier === 'la' && x.users === 0));
  assert.equal(tiersFromRow({}, 1).windows.all.n, 0);
});

test('validate - utcDay formats epoch seconds', () => {
  assert.equal(utcDay(0), '1970-01-01');
  assert.equal(utcDay(1760140800), '2025-10-11');
});

test('flow - only Enter takes the displayed default, missing or invalid input declines', () => {
  for (const defaultYes of [true, false]) {
    for (const a of ['y', 'Y', 'yes', '是', '好']) assert.equal(isYes(a, defaultYes), true, JSON.stringify(a));
    for (const a of [undefined, null, '  ', 'n', 'N', 'no', 'nope', 'x']) {
      assert.equal(isYes(a, defaultYes), false, JSON.stringify(a));
    }
  }
  assert.equal(isYes(''), false);
  assert.equal(isYes('', true), true);
});

const verifier = 'a'.repeat(43);

test('auth - start params only allow high loopback ports and a 43-char challenge', async () => {
  const challenge = await pkceChallenge(verifier);
  const q = (o) => new URLSearchParams(o);
  assert.deepEqual(parseStartParams(q({ port: '54321', challenge })), { port: 54321, challenge });
  assert.deepEqual(parseStartParams(q({ source: 'web' })), { source: 'web' });
  assert.equal(parseStartParams(q({ port: '80', challenge })), null);
  assert.equal(parseStartParams(q({ port: '70000', challenge })), null);
  assert.equal(parseStartParams(q({ port: 'abc', challenge })), null);
  assert.equal(parseStartParams(q({ port: '54321', challenge: 'short' })), null);
  assert.equal(parseStartParams(q({ port: '54321' })), null);
});

test('auth - state and ticket roundtrip, expiry, and purpose separation', async () => {
  const now = 1_000_000;
  const challenge = await pkceChallenge(verifier);
  const state = await signState({ port: 5000, challenge }, 'k', now);
  assert.deepEqual(await readState(state, 'k', now + 1), { port: 5000, challenge });
  const webState = await signState({ source: 'web' }, 'k', now);
  assert.deepEqual(await readState(webState, 'k', now + 1), { source: 'web' });
  assert.equal(await readState(state, 'k', now + 601), null);
  assert.equal(await readState(state, 'other', now + 1), null);

  const ticket = await signTicket({ id: 7, login: 'octo', challenge }, 'k', now);
  assert.deepEqual(await redeemTicket(ticket, verifier, 'k', now + 1), { id: 7, login: 'octo' });
  assert.equal(await redeemTicket(ticket, verifier, 'k', now + 121), null);
  // 票据/state 互相不能冒充, 也不能当会话用
  assert.equal(await readState(ticket, 'k', now + 1), null);
  assert.equal(await redeemTicket(state, verifier, 'k', now + 1), null);
  assert.equal(await verifySession(ticket, 'k', now + 1), null);
  assert.equal(await verifySession(ticket, 'k|ticket', now + 1), null);
});

test('auth - ticket is useless without the matching PKCE verifier', async () => {
  const challenge = await pkceChallenge(verifier);
  const ticket = await signTicket({ id: 7, login: 'octo', challenge }, 'k', 0);
  assert.equal(await redeemTicket(ticket, 'b'.repeat(43), 'k', 1), null);
  assert.equal(await redeemTicket(ticket, '', 'k', 1), null);
  assert.equal(await redeemTicket(ticket, undefined, 'k', 1), null);
  assert.equal(await redeemTicket(ticket, 'short', 'k', 1), null);
});

test('renderRankingSvgReceipt - produces valid SVG with rank, beat and metrics', () => {
  const i18n = getI18n('zh');
  const svg = renderRankingSvgReceipt({
    i18n,
    physics: {
      tokens: { total: 12500000 },
      energy: { facilityKwh: 15.82 },
      carbon: { kg: 6.48 }
    },
    equivalents: { kettles: 125 },
    submission: {
      login: 'Jasonzhu1207',
      totalUsers: 1420,
      rank: { all: 3, d30: 1 },
      beat: { all: 99.8, d30: 99.9 }
    }
  });

  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes('@Jasonzhu1207'));
  assert.ok(svg.includes('NO. 03'));
  assert.ok(svg.includes('99.8%'));
  assert.ok(svg.includes('15.82 kWh'));
  assert.ok(!svg.includes('[object Object]'));
});

test('renderRankingSvgReceipt - handles structured equivalents.kettles object without [object Object]', () => {
  const i18n = getI18n('zh');
  const svg = renderRankingSvgReceipt({
    i18n,
    physics: {
      tokens: { total: 12500000 },
      energy: { facilityKwh: 15.82 },
      carbon: { kg: 6.48 }
    },
    equivalents: { kettles: { value: 125, formatted: '125.0' } },
    submission: {
      login: 'Jasonzhu1207',
      totalUsers: 1420,
      rank: { all: 3, d30: 1 },
      beat: { all: 99.8, d30: 99.9 }
    }
  });

  assert.ok(svg.includes('烧开 125.0 壶水'));
  assert.ok(!svg.includes('[object Object]'));
});

