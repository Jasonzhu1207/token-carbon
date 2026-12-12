import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { DevinCollector, resolveTimestamp } from '../src/collectors/devin.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

const all = new TimeFilter({ all: true });

test('Devin - Non-existent path returns exists: false gracefully without throwing', async () => {
  const nonExistent = path.join(os.tmpdir(), 'non-existent-devin-' + Date.now(), 'sessions.db');
  const collector = new DevinCollector(nonExistent);
  const res = await collector.collect(all);
  assert.equal(res.exists, false);
  assert.equal(res.records.length, 0);
  assert.equal(res.tokens.total, 0);
});

test('Devin - an existing SQLite file with missing tables reports an unsupported schema', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devin-empty-'));
  const dbPath = path.join(tmpDir, 'sessions.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE dummy (id TEXT);');
  db.close();

  try {
    const collector = new DevinCollector(dbPath);
    const res = await collector.collect(all);
    assert.equal(res.exists, true);
    assert.equal(res.error, 'unsupported_schema');
    assert.equal(res.records.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Devin - resolveTimestamp handles seconds, ms, and ISO string dates', () => {
  // Unix seconds
  assert.equal(resolveTimestamp(1780000000, null, null), 1780000000000);
  // Unix milliseconds
  assert.equal(resolveTimestamp(1780000000123, null, null), 1780000000123);
  // ISO string in chat_message metadata
  assert.equal(resolveTimestamp(null, '2026-10-17T11:23:46Z', null), Date.parse('2026-10-17T11:23:46Z'));
  // Fallback to session created_at
  assert.equal(resolveTimestamp(null, null, 1780000000), 1780000000000);
});

test('Devin - Parses WAL-mode database, correctly calculates tokens, ignores user/tool, extracts costs and models', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devin-test-'));
  const dbPath = path.join(tmpDir, 'sessions.db');

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      working_directory TEXT,
      model TEXT,
      agent_mode TEXT,
      backend_type TEXT,
      created_at INTEGER,
      last_activity_at INTEGER,
      main_chain_id TEXT,
      cogs_json TEXT,
      metadata TEXT
    );

    CREATE TABLE message_nodes (
      node_id TEXT PRIMARY KEY,
      parent_node_id TEXT,
      session_id TEXT NOT NULL,
      created_at INTEGER,
      chat_message TEXT NOT NULL,
      metadata TEXT
    );
  `);

  // 写入会话
  const sessStmt = db.prepare(`
    INSERT INTO sessions (id, title, working_directory, model, agent_mode, backend_type, created_at, last_activity_at, main_chain_id, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  sessStmt.run(
    'chivalrous-wash',
    'Add Devin adapter',
    '/workspace/vibe-carbon',
    'claude-3-7-sonnet',
    'full_agent',
    'cli',
    1780000000,
    1780003600,
    'node-3',
    JSON.stringify({ total_credit_cost: 1.25, total_acu_cost: 0.85 })
  );

  const nodeStmt = db.prepare(`
    INSERT INTO message_nodes (node_id, parent_node_id, session_id, created_at, chat_message, metadata)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // 1. 用户提问 (role: user) - 不应计入 token 用量
  nodeStmt.run(
    'node-1',
    null,
    'chivalrous-wash',
    1780000000,
    JSON.stringify({
      message_id: 'm1',
      role: 'user',
      content: 'Please adapt devin'
    }),
    null
  );

  // 2. 主链第 1 轮助手响应 (role: assistant)
  nodeStmt.run(
    'node-2',
    'node-1',
    'chivalrous-wash',
    1780000100,
    JSON.stringify({
      message_id: 'm2',
      role: 'assistant',
      content: 'I will analyze the schema.',
      metadata: {
        num_tokens: 514,
        metrics: {
          ttft_ms: 5453,
          total_time_ms: 5885,
          input_tokens: 18902,
          output_tokens: 514,
          cache_read_tokens: 12000,
          cache_creation_tokens: 300
        },
        created_at: '2026-10-17T11:23:46Z'
      }
    }),
    null
  );

  // 3. 子代理助手响应 (role: assistant, 分支节点不在 main_chain 线上)
  nodeStmt.run(
    'sub-node-1',
    'node-2',
    'chivalrous-wash',
    1780000200,
    JSON.stringify({
      message_id: 'm-sub-1',
      role: 'assistant',
      content: 'Running background subagent command',
      metadata: {
        metrics: {
          input_tokens: 5000,
          output_tokens: 200,
          cache_read_tokens: null,
          cache_creation_tokens: null
        }
      }
    }),
    null
  );

  // 4. 工具回调 (role: tool) - 不应计入
  nodeStmt.run(
    'tool-node-1',
    'sub-node-1',
    'chivalrous-wash',
    1780000250,
    JSON.stringify({
      message_id: 'm-tool-1',
      role: 'tool',
      content: 'Command exited with 0'
    }),
    null
  );

  // 5. 主链末尾助手响应 (role: assistant, node-3 挂在 node-2 上)
  nodeStmt.run(
    'node-3',
    'node-2',
    'chivalrous-wash',
    1780000300,
    JSON.stringify({
      message_id: 'm3',
      role: 'assistant',
      content: 'Done adapting Devin!',
      metadata: {
        metrics: {
          input_tokens: 20000,
          output_tokens: 100,
          cache_read_tokens: 18000,
          cache_creation_tokens: null
        }
      }
    }),
    null
  );

  db.close();

  try {
    // 默认模式：统计所有实际发生的 LLM 调用 (包含主链和子代理)
    const collector = new DevinCollector(dbPath);
    const res = await collector.collect(all);

    assert.equal(res.exists, true);
    assert.equal(res.records.length, 3); // node-2, sub-node-1, node-3

    // 检查 node-2 指标
    const rNode2 = res.records.find((r) => r.id === 'm2');
    assert.ok(rNode2);
    assert.equal(rNode2.source, 'devin');
    assert.equal(rNode2.model, 'claude-3-7-sonnet');
    assert.equal(rNode2.tokens.input, 18902);
    assert.equal(rNode2.tokens.output, 514);
    assert.equal(rNode2.tokens.cacheRead, 12000);
    assert.equal(rNode2.tokens.cacheWrite, 300);
    assert.equal(rNode2.tokens.total, 18902 + 300 + 514);

    // 检查 sub-node-1 指标 (null 转 0)
    const rSub = res.records.find((r) => r.id === 'm-sub-1');
    assert.ok(rSub);
    assert.equal(rSub.tokens.input, 5000);
    assert.equal(rSub.tokens.output, 200);
    assert.equal(rSub.tokens.cacheRead, 0);
    assert.equal(rSub.tokens.cacheWrite, 0);
    assert.equal(rSub.tokens.total, 5200);

    // 检查整体汇总
    assert.equal(res.tokens.input, 18902 + 5000 + 20000);
    assert.equal(res.tokens.output, 514 + 200 + 100);
    assert.equal(res.tokens.cacheRead, 12000 + 0 + 18000);
    assert.equal(res.tokens.cacheWrite, 300);
    assert.equal(res.tokens.total, (18902 + 300 + 514) + 5200 + (20000 + 100));

    // 检查 sessions 费用提取
    assert.equal(res.costs.credit, 1.25);
    assert.equal(res.costs.acu, 0.85);

    // 测试 mainChainOnly 模式：排除子代理分支 sub-node-1
    const mainChainCollector = new DevinCollector(dbPath, { mainChainOnly: true });
    const mcRes = await mainChainCollector.collect(all);
    assert.equal(mcRes.records.length, 2);
    assert.deepEqual(
      mcRes.records.map((r) => r.id).sort(),
      ['m2', 'm3']
    );
    assert.equal(mcRes.tokens.input, 18902 + 20000);
    assert.equal(mcRes.tokens.output, 514 + 100);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
