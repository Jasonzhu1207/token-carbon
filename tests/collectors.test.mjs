import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AntigravityCollector } from '../src/collectors/antigravity.mjs';
import { OpenCodeCollector } from '../src/collectors/opencode.mjs';
import { CcSwitchCollector } from '../src/collectors/cc-switch.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

test('Collectors - Missing paths should return empty result without throwing', async () => {
  const filter = new TimeFilter({ all: true });

  const nonExistent = path.join(process.cwd(), 'non-existent-dir-12345');
  const ag = new AntigravityCollector(nonExistent);
  const opencode = new OpenCodeCollector(path.join(nonExistent, 'opencode.db'));
  const cc = new CcSwitchCollector(path.join(nonExistent, 'cc.db'));

  const [agRes, opencodeRes, ccRes] = await Promise.all([
    ag.collect(filter),
    opencode.collect(filter),
    cc.collect(filter)
  ]);

  assert.equal(agRes.exists, false);
  assert.equal(agRes.records.length, 0);
  assert.equal(opencodeRes.exists, false);
  assert.equal(opencodeRes.records.length, 0);
  assert.equal(ccRes.exists, false);
  assert.equal(ccRes.records.length, 0);
});

test('Collectors - OpenCode only counts assistant role messages', async () => {
  const tmpDbPath = path.join(process.cwd(), 'tests', 'test_opencode.db');
  const db = new DatabaseSync(tmpDbPath);
  db.exec(`
    CREATE TABLE message (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL,
      data TEXT NOT NULL
    )
  `);

  const userMsg = JSON.stringify({ role: 'user', content: 'hello' });
  const assistantMsg = JSON.stringify({
    role: 'assistant',
    modelID: 'test-model',
    tokens: { input: 1200, output: 80, cache: { read: 300, write: 0 } }
  });

  const stmt = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)');
  stmt.run('m1', 's1', 1780000000000, 1780000000000, userMsg);
  stmt.run('m2', 's1', 1780000000100, 1780000000100, assistantMsg);
  db.close();

  try {
    const collector = new OpenCodeCollector(tmpDbPath);
    const filter = new TimeFilter({ all: true });
    const res = await collector.collect(filter);

    assert.equal(res.records.length, 1);
    assert.equal(res.records[0].id, 'm2');
    assert.equal(res.tokens.input, 1200);
    assert.equal(res.tokens.output, 80);
    assert.equal(res.tokens.cacheRead, 300);
  } finally {
    fs.rmSync(tmpDbPath, { force: true });
  }
});

test('Collectors - Antigravity correctly parses steps metadata with KV cache tokens', async () => {
  const tmpBase = path.join(process.cwd(), 'tests', 'fixtures_ag');
  const convDir = path.join(tmpBase, 'conversations');
  fs.mkdirSync(convDir, { recursive: true });

  const tmpDbPath = path.join(convDir, 'mock-conv-123.db');
  const db = new DatabaseSync(tmpDbPath);
  db.exec(`
    CREATE TABLE steps (
      idx INTEGER PRIMARY KEY,
      metadata BLOB
    )
  `);

  // 构建 Protobuf 二进制
  // sub9:
  // field 2 (input): tag 0x10, val 5000 -> [0x10, 0x88, 0x27] (5000: 0x27 << 7 | 0x08 = 5000)
  // field 3 (output): tag 0x18, val 250 -> [0x18, 0xfa, 0x01]
  // field 5 (cache): tag 0x28, val 3000 -> [0x28, 0xb8, 0x17] (3000: 0x17 << 7 | 0x38 = 3000)
  const sub9Buf = Buffer.from([
    0x10, 0x88, 0x27, // fn 2: 5000
    0x18, 0xfa, 0x01, // fn 3: 250
    0x28, 0xb8, 0x17  // fn 5: 3000
  ]);

  // field 9 tag: (9 << 3) | 2 = 0x4a, len = sub9Buf.length
  // field 1 (timestamp) sub: fn 1 tag 0x08, val 1780000000 -> [0x08, 0x80, 0x82, 0x8e, 0xd0, 0x06]
  const timeSub = Buffer.from([0x08, 0x80, 0x82, 0x8e, 0xd0, 0x06]);
  const metaBuf = Buffer.concat([
    Buffer.from([0x0a, timeSub.length]),
    timeSub,
    Buffer.from([0x4a, sub9Buf.length]),
    sub9Buf
  ]);

  const stmt = db.prepare('INSERT INTO steps VALUES (?, ?)');
  stmt.run(0, metaBuf);
  db.close();

  try {
    const collector = new AntigravityCollector(tmpBase);
    const filter = new TimeFilter({ all: true });
    const res = await collector.collect(filter);

    assert.equal(res.records.length, 1);
    // input 归一化为 input + cacheRead = 5000 + 3000 = 8000
    assert.equal(res.tokens.input, 8000);
    assert.equal(res.tokens.output, 250);
    assert.equal(res.tokens.cacheRead, 3000);
    assert.equal(res.tokens.total, 8250);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
