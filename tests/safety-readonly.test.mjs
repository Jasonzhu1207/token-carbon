import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { BaseCollector } from '../src/collectors/base.mjs';
import { CcSwitchCollector } from '../src/collectors/cc-switch.mjs';
import { CodexCollector } from '../src/collectors/codex.mjs';
import { ClaudeCollector } from '../src/collectors/claude.mjs';
import { OpenCodeCollector } from '../src/collectors/opencode.mjs';
import { AntigravityCollector } from '../src/collectors/antigravity.mjs';
import { GrokCollector } from '../src/collectors/grok.mjs';
import { DshCollector } from '../src/collectors/dsh.mjs';
import { DevinCollector } from '../src/collectors/devin.mjs';
import { TimeFilter } from '../src/collectors/time-filter.mjs';

test('Safety - BaseCollector must not expose write methods', () => {
  const base = new BaseCollector('test');
  assert.equal(typeof base.writeSafe, 'undefined');
  assert.equal(typeof base.deleteSafe, 'undefined');
  assert.equal(typeof base.readTextSafe, 'function');
  assert.equal(typeof base.findFilesSafe, 'function');
});

test('Safety - collectors leave session files and SQLite records intact, including WAL', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-readonly-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dbFile = path.join(root, 'opencode.db');
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE message (id TEXT, time_created INTEGER, data TEXT)');
  db.prepare('INSERT INTO message VALUES (?, ?, ?)').run('sample', Date.now(), JSON.stringify({
    role: 'assistant', tokens: { input: 500, output: 70 }
  }));
  db.close();
  const projects = path.join(root, 'projects');
  fs.mkdirSync(projects);
  const log = path.join(projects, 'test.jsonl');
  fs.writeFileSync(log, JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(),
    message: { id: 'sample', usage: { input_tokens: 100, output_tokens: 20 } } }));
  const originals = [dbFile, log].map(file => [file, fs.readFileSync(file)]);
  const writes = [];
  for (const method of ['writeFileSync', 'unlinkSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'truncateSync']) {
    t.mock.method(fs, method, () => { writes.push(method); throw new Error('Unexpected write'); });
  }
  const filter = new TimeFilter({ all: true });
  const collectors = [
    new CcSwitchCollector(path.join(root, 'missing.db')), new CodexCollector(root), new ClaudeCollector(root),
    new OpenCodeCollector(dbFile), new AntigravityCollector(root), new GrokCollector(root),
    new DshCollector(root), new DevinCollector(path.join(root, 'missing.db'))
  ];
  const results = await Promise.all(collectors.map(c => c.collect(filter)));
  t.mock.restoreAll();
  assert.equal(results[2].tokens.total, 120);
  assert.equal(results[3].tokens.total, 570);
  assert.deepEqual(writes, []);
  for (const [file, bytes] of originals) assert.ok(fs.readFileSync(file).equals(bytes));
  // Native SQLite can create -shm and -wal helpers when opening in read-only mode.
  const checked = new DatabaseSync(dbFile, { readOnly: true });
  try {
    assert.equal(checked.prepare('SELECT COUNT(*) AS n FROM message').get().n, 1);
  } finally { checked.close(); }
});
