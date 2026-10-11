import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession } from '../leaderboard/src/session.mjs';
import { parseSubmission, utcDay } from '../leaderboard/src/validate.mjs';
import { parseStartParams, pkceChallenge, readState, redeemTicket, signState, signTicket } from '../leaderboard/src/auth.mjs';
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

test('validate - utcDay formats epoch seconds', () => {
  assert.equal(utcDay(0), '1970-01-01');
  assert.equal(utcDay(1760140800), '2025-10-11');
});

test('flow - Enter defaults to yes, n/no decline', () => {
  for (const a of ['', '  ', 'y', 'Y', 'yes', '是']) assert.equal(isYes(a), true, JSON.stringify(a));
  for (const a of ['n', 'N', 'no', 'nope', 'x']) assert.equal(isYes(a), false, JSON.stringify(a));
});

const verifier = 'a'.repeat(43);

test('auth - start params only allow high loopback ports and a 43-char challenge', async () => {
  const challenge = await pkceChallenge(verifier);
  const q = (o) => new URLSearchParams(o);
  assert.deepEqual(parseStartParams(q({ port: '54321', challenge })), { port: 54321, challenge });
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
