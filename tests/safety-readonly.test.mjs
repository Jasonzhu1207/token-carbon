import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

test('Safety - All collectors run in read-only mode against live directories', async () => {
  const filter = new TimeFilter({ days: 1 });

  // 追踪 fs.writeFileSync, fs.unlinkSync, fs.mkdirSync 调用
  let dangerousWriteAttempted = false;
  const originalWrite = fs.writeFileSync;
  const originalUnlink = fs.unlinkSync;

  const projectDir = process.cwd().toLowerCase();

  const guard = (filePath) => {
    const target = path.resolve(String(filePath)).toLowerCase();
    if (!target.startsWith(projectDir)) {
      dangerousWriteAttempted = true;
      throw new Error(`VIOLATION: Attempted to write to external path: ${target}`);
    }
  };

  fs.writeFileSync = function(file, ...args) {
    guard(file);
    return originalWrite.apply(this, [file, ...args]);
  };
  fs.unlinkSync = function(file, ...args) {
    guard(file);
    return originalUnlink.apply(this, [file, ...args]);
  };

  try {
    const collectors = [
      new CcSwitchCollector(),
      new CodexCollector(),
      new ClaudeCollector(),
      new OpenCodeCollector(),
      new AntigravityCollector(),
      new GrokCollector(),
      new DshCollector(),
      new DevinCollector()
    ];

    for (const c of collectors) {
      await c.collect(filter);
    }

    assert.equal(dangerousWriteAttempted, false, 'No write was performed outside project directory');
  } finally {
    fs.writeFileSync = originalWrite;
    fs.unlinkSync = originalUnlink;
  }
});
