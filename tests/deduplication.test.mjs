import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ClaudeCollector } from '../src/collectors/claude.mjs';
import { CodexCollector } from '../src/collectors/codex.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

test('Deduplication - Claude Code duplicate message.id deduplication', async () => {
  const tmpDir = path.join(process.cwd(), 'tests', 'fixtures_claude');
  fs.mkdirSync(path.join(tmpDir, 'projects'), { recursive: true });

  const mockFile = path.join(tmpDir, 'projects', 'test-session.jsonl');
  // 两个条目拥有完全相同的 message.id (模拟 thinking 阶段与 text 阶段各输出一次 usage)
  const line1 = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-05-01T10:00:00Z',
    message: {
      id: 'msg-unique-123',
      usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 200 }
    }
  });
  const line2 = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-05-01T10:00:01Z',
    message: {
      id: 'msg-unique-123', // 同一个 ID
      usage: { input_tokens: 1000, output_tokens: 50, cache_read_input_tokens: 200 }
    }
  });
  // 另一个独立 ID
  const line3 = JSON.stringify({
    type: 'assistant',
    timestamp: '2026-05-01T10:05:00Z',
    message: {
      id: 'msg-unique-456',
      usage: { input_tokens: 500, output_tokens: 20, cache_read_input_tokens: 0 }
    }
  });

  fs.writeFileSync(mockFile, [line1, line2, line3].join('\n'), 'utf8');

  try {
    const collector = new ClaudeCollector(tmpDir);
    const filter = new TimeFilter({ all: true });
    const result = await collector.collect(filter);

    // 应该只计算 2 条唯一消息，而不是 3 条
    assert.equal(result.records.length, 2);
    // input 归一化为总输入 token (含 cache_read): (1000 + 200) + 500 = 1700
    assert.equal(result.tokens.input, 1700);
    assert.equal(result.tokens.output, 70);
    assert.equal(result.tokens.cacheRead, 200);
    assert.equal(result.tokens.input - result.tokens.cacheRead, 1500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Deduplication - Codex consecutive duplicate last_token_usage', async () => {
  const tmpDir = path.join(process.cwd(), 'tests', 'fixtures_codex');
  fs.mkdirSync(path.join(tmpDir, 'sessions'), { recursive: true });

  const mockFile = path.join(tmpDir, 'sessions', 'rollout-2026-05-01T10-00-00-019d0000-0000-0000-0000-000000000001.jsonl');
  
  // Codex 步骤前后重复触发的两次完全相同 last_token_usage
  const event1 = JSON.stringify({
    type: 'event_msg',
    timestamp: '2026-05-01T10:00:00Z',
    ordinal: 1,
    payload: {
      type: 'token_count',
      info: {
        last_token_usage: {
          input_tokens: 2000,
          output_tokens: 100,
          cached_input_tokens: 500,
          total_tokens: 2100
        }
      }
    }
  });
  const event2 = JSON.stringify({
    type: 'event_msg',
    timestamp: '2026-05-01T10:00:01Z',
    ordinal: 2,
    payload: {
      type: 'token_count',
      info: {
        last_token_usage: {
          input_tokens: 2000,
          output_tokens: 100,
          cached_input_tokens: 500,
          total_tokens: 2100
        }
      }
    }
  });

  fs.writeFileSync(mockFile, [event1, event2].join('\n'), 'utf8');

  try {
    const collector = new CodexCollector(tmpDir);
    const filter = new TimeFilter({ all: true });
    const result = await collector.collect(filter);

    // 连续相同 token_count 应被压缩为 1 次
    assert.equal(result.records.length, 1);
    assert.equal(result.tokens.input, 2000);
    assert.equal(result.tokens.output, 100);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Deduplication - CC-Switch session exclusion in Codex', async () => {
  const tmpDir = path.join(process.cwd(), 'tests', 'fixtures_codex_exclude');
  fs.mkdirSync(path.join(tmpDir, 'sessions'), { recursive: true });

  const sid = '019d0000-0000-0000-0000-000000000002';
  const mockFile = path.join(tmpDir, 'sessions', `rollout-2026-05-01T10-00-00-${sid}.jsonl`);

  const event1 = JSON.stringify({
    type: 'event_msg',
    timestamp: '2026-05-01T10:00:00Z',
    payload: {
      type: 'token_count',
      info: {
        last_token_usage: { input_tokens: 5000, output_tokens: 200, cached_input_tokens: 0 }
      }
    }
  });
  fs.writeFileSync(mockFile, event1, 'utf8');

  try {
    const collector = new CodexCollector(tmpDir);
    const filter = new TimeFilter({ all: true });

    // 传入该 sid 在 excludedSessionIds 中
    const excluded = new Set([sid]);
    const result = await collector.collect(filter, excluded);

    // 应该跳过该文件，计数为 0
    assert.equal(result.records.length, 0);
    assert.equal(result.tokens.input, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
