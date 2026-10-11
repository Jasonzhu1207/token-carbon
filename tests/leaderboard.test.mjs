import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession, verifySession } from '../leaderboard/src/session.mjs';
import { parseSubmission, utcDay } from '../leaderboard/src/validate.mjs';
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
