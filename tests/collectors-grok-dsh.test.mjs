import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { GrokCollector } from '../src/collectors/grok.mjs';
import { DshCollector, splitZstdFrames } from '../src/collectors/dsh.mjs';
import { CollectorRegistry } from '../src/collectors/registry.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-test-'));
const all = new TimeFilter({ all: true });

// 事件格式取自 Grok Build 的 updates.jsonl (与 cc-switch 的测试样本一致)
const grokLine = (ts, promptId, usage, kind = 'turn_completed') => JSON.stringify({
  timestamp: ts, method: '_x.ai/session/update',
  params: { update: { sessionUpdate: kind, prompt_id: promptId, stop_reason: 'end_turn', usage } }
});

function makeGrokHome() {
  const home = tmp();
  const sid = '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const lines = [
    JSON.stringify({ timestamp: '2026-07-20T13:26:00Z', method: '_x.ai/session/update', params: { update: { sessionUpdate: 'agent_message_chunk' } } }),
    grokLine('2026-07-20T13:26:20Z', 'px', { inputTokens: 9999, outputTokens: 9, cachedReadTokens: 0 }, 'usage_snapshot'),
    grokLine('2026-07-20T13:26:24Z', 'p1', { inputTokens: 16632, outputTokens: 104, cachedReadTokens: 0, modelUsage: { 'grok-4.5-build': { inputTokens: 16632, outputTokens: 104, cachedReadTokens: 0 } } }),
    grokLine('2026-07-20T13:30:00Z', 'p2', { modelUsage: { 'grok-4.5-build': { inputTokens: 20000, outputTokens: 300, cachedReadTokens: 16000 }, 'grok-4.5-mini': { inputTokens: 1000, outputTokens: 50, cachedReadTokens: 0 } } }),
    'not json'
  ].join('\n');
  for (const root of ['sessions', 'archived_sessions']) {
    const dir = path.join(home, root, 'E--proj', sid);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'updates.jsonl'), lines);
  }
  return { home, sid };
}

test('Grok - sums turn_completed events, skips snapshots, dedups archived copies', async () => {
  const { home } = makeGrokHome();
  const r = await new GrokCollector(home).collect(all);
  assert.equal(r.exists, true);
  assert.equal(r.records.length, 2);
  const [a, b] = r.records;
  assert.deepEqual(a.tokens, { input: 16632, output: 104, cacheRead: 0, cacheWrite: 0, total: 16736 });
  assert.equal(a.timestamp, Date.parse('2026-07-20T13:26:24Z'));
  assert.equal(b.model, 'grok-4.5-build');
  assert.deepEqual(b.tokens, { input: 21000, output: 350, cacheRead: 16000, cacheWrite: 0, total: 21350 });
  fs.rmSync(home, { recursive: true, force: true });
});

test('Grok - sessions already recorded by CC-Switch are skipped; missing dir is not an error', async () => {
  const { home, sid } = makeGrokHome();
  const r = await new GrokCollector(home).collect(all, new Set([sid]));
  assert.equal(r.records.length, 0);
  const none = await new GrokCollector(path.join(home, 'nope')).collect(all);
  assert.equal(none.exists, false);
  fs.rmSync(home, { recursive: true, force: true });
});

const dshMsg = (id, time, usage, model = 'deepseek-v4-pro') => JSON.stringify({
  type: 'assistant/message', seq: 1, time,
  data: { turn: 1, step: 1, message: { role: 'assistant', content: [], source: { kind: 'model', model }, id }, usage }
});

function makeDshHome(compress) {
  const home = tmp();
  const t = Date.parse('2026-08-01T10:00:00Z');
  const chunks = [
    JSON.stringify({ type: 'session', version: 0, id: 's1', createdAt: t, cwd: 'E:/proj' }) + '\n',
    JSON.stringify({ type: 'user/message', seq: 2, time: t, data: { content: [{ type: 'text', text: 'x'.repeat(5000) }] } }) + '\n',
    dshMsg('m1', t + 1000, { inputTokens: 15094, outputTokens: 263 }) + '\n' +
      dshMsg('m2', t + 2000, { inputTokens: 2153, outputTokens: 149, cacheReadTokens: 15093 }, 'fireworks/deepseek-v4-flash') + '\n'
  ];
  const write = (sid, parts) => {
    const dir = path.join(home, 'sessions', '--E-proj--', sid);
    fs.mkdirSync(dir, { recursive: true });
    if (compress) {
      // DSH 每次追加写一个独立的 zstd 帧; 末尾留半个帧模拟写到一半
      const frames = parts.map((p) => zlib.zstdCompressSync(Buffer.from(p)));
      const torn = zlib.zstdCompressSync(Buffer.from(dshMsg('m9', t, { inputTokens: 1, outputTokens: 1 }) + '\n')).subarray(0, 10);
      fs.writeFileSync(path.join(dir, 'session.jsonl.zstd'), Buffer.concat([...frames, torn]));
    } else {
      fs.writeFileSync(path.join(dir, 'session.jsonl'), parts.join(''));
    }
  };
  write('s1', chunks);
  // 分叉出来的会话会带上原会话的历史, 同一条消息 id 只算一次
  write('session-fork', chunks);
  return home;
}

for (const compress of [true, false]) {
  test(`DSH - reads ${compress ? 'zstd multi-frame' : 'plain'} logs, cache reads added to input, forked history counted once`, async () => {
    const home = makeDshHome(compress);
    const r = await new DshCollector(home).collect(all);
    assert.equal(r.exists, true);
    assert.equal(r.records.length, 2);
    assert.deepEqual(r.records[0].tokens, { input: 15094, output: 263, cacheRead: 0, cacheWrite: 0, total: 15357 });
    assert.deepEqual(r.records[1].tokens, { input: 17246, output: 149, cacheRead: 15093, cacheWrite: 0, total: 17395 });
    assert.equal(r.records[1].model, 'fireworks/deepseek-v4-flash');
    assert.equal(r.tokens.total, 15357 + 17395);
    fs.rmSync(home, { recursive: true, force: true });
  });
}

test('DSH - splitZstdFrames stops at a torn tail and at garbage', () => {
  const a = zlib.zstdCompressSync(Buffer.from('a\n'));
  const b = zlib.zstdCompressSync(Buffer.from('b'.repeat(100000) + '\n'));
  assert.equal(splitZstdFrames(Buffer.concat([a, b])).length, 2);
  assert.equal(splitZstdFrames(Buffer.concat([a, b.subarray(0, b.length - 3)])).length, 1);
  assert.equal(splitZstdFrames(Buffer.concat([a, Buffer.from('garbage')])).length, 1);
  assert.equal(splitZstdFrames(Buffer.alloc(0)).length, 0);
});

test('Registry - aggregates native collectors with cacheWrite and correct tool mapping', async () => {
  const reg = new CollectorRegistry({ grok: path.join(os.tmpdir(), 'tc-none-grok'), dsh: path.join(os.tmpdir(), 'tc-none-dsh') });
  const tok = (i, o, cr = 0, cw = 0) => ({ input: i + cr, output: o, cacheRead: cr, cacheWrite: cw, total: i + cr + cw + o });
  reg.grok.collect = async () => ({
    exists: true, records: [{ source: 'grok', appType: 'grok', id: 'g1', timestamp: Date.now(), model: 'grok-4.5-build', tokens: tok(10, 5) }]
  });
  reg.dsh.collect = async () => ({
    exists: true, records: [{ source: 'dsh', appType: 'dsh', id: 'd1', timestamp: Date.now(), model: 'deepseek-v4-pro', tokens: tok(20, 10, 50, 0) }]
  });
  reg.claude.collect = async () => ({
    exists: true, records: [{ source: 'claude', appType: 'claude', id: 'c1', timestamp: Date.now(), model: 'claude-sonnet-5.5', tokens: tok(10, 5, 20, 30) }]
  });
  for (const k of ['codex', 'opencode', 'antigravity', 'devin']) reg[k].collect = async () => ({ exists: false, records: [] });
  const r = await reg.collectAll(all);
  assert.equal(r.byApp.grok.total, 15);
  assert.equal(r.byApp.grok.turns, 1);
  assert.equal(r.byApp.dsh.total, 80);
  assert.equal(r.byApp.dsh.cacheRead, 50);
  assert.equal(r.byApp.claude.total, 65);
  assert.equal(r.byApp.claude.cacheWrite, 30);
  assert.equal(r.tokens.total, 15 + 80 + 65);
  assert.equal(r.stats.totalTurns, 3);
});

test('DSH - counts cacheWriteTokens in records and tokens.total', async () => {
  const home = tmp();
  const sid = 's-cw';
  const t = Date.parse('2026-08-01T12:00:00Z');
  const dir = path.join(home, 'sessions', '--proj--', sid);
  fs.mkdirSync(dir, { recursive: true });
  const line = dshMsg('cw1', t, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 30 });
  fs.writeFileSync(path.join(dir, 'session.jsonl'), line + '\n');

  const r = await new DshCollector(home).collect(all);
  assert.equal(r.exists, true);
  assert.equal(r.records.length, 1);
  // input = 100 + 20 = 120, output = 50, cacheRead = 20, cacheWrite = 30, total = 120 + 30 + 50 = 200
  assert.deepEqual(r.records[0].tokens, {
    input: 120,
    output: 50,
    cacheRead: 20,
    cacheWrite: 30,
    total: 200
  });
  assert.equal(r.tokens.total, 200);
  assert.equal(r.tokens.cacheWrite, 30);
  fs.rmSync(home, { recursive: true, force: true });
});

