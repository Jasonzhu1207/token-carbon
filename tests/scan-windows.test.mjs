import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { CollectorRegistry, runVibeCarbon, TimeFilter } from '../src/index.mjs';
import { AGENT_KEYS } from '../src/leaderboard/agents.mjs';
import { leaderboardFilters } from '../src/collectors/time-filter.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-scan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const customPaths = Object.fromEntries(AGENT_KEYS.map(k => [k, path.join(root, k)]));
  const add = (file, rows) => {
    const f = path.join(customPaths.codex, file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const content = Buffer.from(rows.map(r => JSON.stringify(r)).join('\r\n'));
    fs.writeFileSync(f, file.endsWith('.zst') ? zlib.zstdCompressSync(content) : content);
  };
  return { root, add, customPaths };
}

function event(n, time) {
  return {
    type: 'event_msg', timestamp: time.toISOString(),
    payload: { type: 'token_count', info: {
      last_token_usage: { input_tokens: 1000, output_tokens: 80, cached_input_tokens: 20 },
      total_token_usage: { input_tokens: n * 1000, output_tokens: n * 80 }
    } }
  };
}

test('Codex - archive copies, same-cost calls, large rows, zstd and fork history', async (t) => {
  const { add, customPaths } = fixture(t);
  const now = new Date(2026, 11, 12, 12);
  const a = event(1, new Date(2026, 11, 12, 0, 5));
  const b = event(2, now);
  const rows = [{type:'session_meta', payload:{id:'parent'}}, a, a, {type:'response_item', payload:'a'.repeat(1_200_000)}, b];
  add('sessions/rollout-original.jsonl', rows);
  add('archived_sessions/rollout-copy.jsonl.zst', rows);
  add('sessions/rollout-child.jsonl.zst', [
    {type:'session_meta',payload:{id:'child',forked_from_id:'parent'}}, a, b, event(3, now)
  ]);
  const data = await runVibeCarbon({ customPaths, now, includeLeaderboard: true });
  assert.equal(data.registry.tokens.total, 3240);
  assert.equal(data.registry.stats.activeDays, 1);
  assert.equal(data.registry.stats.totalTurns, 3);
  assert.deepEqual(data.windows.recent.tokens, data.windows.annual.tokens);
  assert.equal(data.registry.collectors.codex.warning, undefined);
});

test('Aggregate windows share a single scan, keep time ranges separate and omit error paths', async (t) => {
  const { customPaths } = fixture(t);
  const registry = new CollectorRegistry(customPaths);
  const now = new Date(2027, 5, 2, 12);
  const { season, annual, recent } = leaderboardFilters(now);
  assert.equal(season, 2027);
  let calls = 0;
  registry.codex.collect = async () => {
    calls++;
    return { exists: true, records: [0, 12, 55, 200].map(days => ({
      timestamp: +now - days * 86_400_000, tokens: { input: 3, output: 1 }
    })) };
  };
  registry.claude.collect = async () => { throw Error('/private/local/path'); };
  const windows = await registry.collectWindows({ annual, recent, selected:new TimeFilter({ days:7, now }) });
  assert.equal(calls, 1);
  assert.equal(windows.annual.tokens.total, 12);
  assert.equal(windows.recent.tokens.total, 8);
  assert.equal(windows.selected.tokens.total, 4);
  assert.equal(windows.annual.collectors.claude.warning, 'read_error');
  assert.ok(!JSON.stringify(windows).includes('private'));
});

test('January submission is capped at the start of its season', () => {
  const { annual, recent, season } = leaderboardFilters(new Date(2027, 0, 5));
  assert.equal(season, 2027);
  assert.deepEqual(annual.since, new Date(2027, 0, 1));
  assert.deepEqual(annual.since, recent.since);
});

test('SQLite cursors retain their native statement across GC on Node 22.15', () => {
  const test = `
    import { DatabaseSync } from 'node:sqlite';
    import { BaseCollector } from './src/collectors/base.mjs';
    const db = new DatabaseSync(':memory:');
    const cursor = new BaseCollector('sqlite').rows(db,
      'WITH RECURSIVE nums(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM nums WHERE x<100) SELECT x FROM nums');
    let n = 0;
    for (const { x } of cursor) {
      if (x % 10 === 0) global.gc();
      n += x;
    }
    db.close();
    if (n !== 5050) process.exit(1);
  `;
  execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', test], { stdio:'pipe' });
});

test('DSH handles fields in any order and UTF-8 split across frames, with unreadable sources identified', async t => {
  const { customPaths } = fixture(t);
  const folder = path.join(customPaths.dsh, 'sessions', 'project', 'session');
  fs.mkdirSync(folder, { recursive: true });
  const message = Buffer.from(JSON.stringify({
    time: '2026-05-06T00:00:00Z', extra: 'x'.repeat(100), type: 'assistant/message',
    data: { message: { id: 'row', source: { model: '示例' } }, usage: { inputTokens: 12, outputTokens: 3 } }
  }));
  const cut = message.indexOf('示') + 1;
  const noise = JSON.stringify({ text: 'x'.repeat(450000) }) + '\n';
  const frames = [Buffer.from(noise), message.subarray(0, cut), message.subarray(cut)];
  const file = path.join(folder, 'session.jsonl.zstd');
  fs.writeFileSync(file, Buffer.concat(frames.map(f => zlib.zstdCompressSync(f))));
  fs.writeFileSync(customPaths.opencode, 'not a valid database');
  const result = await runVibeCarbon({ customPaths, all:true });
  assert.equal(result.registry.modelStats['示例'], 15);
  assert.equal(result.registry.tokens.total, 15);
  assert.equal(result.registry.collectors.opencode.exists, true);
  assert.equal(result.registry.collectors.opencode.warning, 'read_error');
  assert.equal(result.registry.collectors.dsh.warning, undefined);
  fs.writeFileSync(file, 'not a zstandard file');
  const failed = await runVibeCarbon({ customPaths, all:true });
  assert.equal(failed.registry.collectors.dsh.warning, 'read_error');
  assert.equal(failed.registry.collectors.grok.warning, undefined);
  assert.equal(failed.registry.collectors.grok.exists, false);
  assert.ok(!JSON.stringify(failed.registry).includes(folder));
});
