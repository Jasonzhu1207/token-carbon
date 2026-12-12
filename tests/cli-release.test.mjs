import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runVibeCarbon, renderHtmlTemplate, renderSvgReceipt, renderRankingSvgReceipt } from '../src/index.mjs';
import { AGENT_KEYS } from '../src/leaderboard/agents.mjs';
import { buildSubmission } from '../src/leaderboard/client.mjs';
import fs from 'node:fs';

test('CLI rejects invalid options before reading logs and skips auth for an empty year', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tc-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, LOCALAPPDATA: dir, APPDATA: dir,
    DSH_HOME: dir, DEVIN_HOME: dir, GROK_HOME: dir, CODEX_HOME: dir, TOKEN_CARBON_NO_BROWSER: '1' };
  const cli = (...args) => spawnSync(process.execPath, ['./bin/token-carbon.mjs', '--lang', 'en', ...args],
    { env, encoding:'utf8', timeout:10_000 });
  for (const args of [['--days=nope'], ['--until'], ['--unknown'], ['--year','2025','--days','1'],
    ['--since','2026-02-31'], ['--json','--submit'], ['--submit','--no-submit'], ['-p=66000']]) {
    const result = cli(...args);
    assert.equal(result.status, 1, args.join(' '));
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.trim());
  }
  const empty = cli('--submit');
  assert.match(empty.stdout, /No usage this year/);
  assert.doesNotMatch(empty.stdout, /GitHub/);
  const json = cli('--no-submit', '--json', '--days=7');
  assert.equal(json.status, 0);
  const data = JSON.parse(json.stdout);
  assert.equal(data.registry.tokens.total, 0);
  assert.equal(data.windows, undefined);
});

test('Receipt follows the selection, ranking follows the published year even when rerun on a different machine', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tc-year-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const customPaths = Object.fromEntries(AGENT_KEYS.map(k => [k, path.join(dir,k)]));
  const folder = path.join(customPaths.claude, 'projects');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'private-project.jsonl'), [1, 4, 5].map((month, i) => JSON.stringify({
    type: 'assistant', timestamp: new Date(2027,month,1,1).toISOString(),
    message: { id: String(i), model: 'private-model', usage: { input_tokens: 1_000_000, output_tokens: 0 } }
  })).join('\n'));
  const stamp = new Date(2027,5,2,12);
  fs.utimesSync(path.join(folder, 'private-project.jsonl'), stamp, stamp);
  const data = await runVibeCarbon({ customPaths, lang:'zh', now: stamp, days:7, includeLeaderboard:true });
  const payload = await buildSubmission(data);
  assert.deepEqual(Object.keys(payload), ['season','all','d30','agents']);
  assert.equal(payload.season, 2027);
  assert.equal(payload.all.input, 3_000_000);
  assert.equal(payload.d30.input, 1_000_000);
  assert.ok(!JSON.stringify(payload).includes('private'));
  const listed = { ...data, submission: { ok:true, season:2027, login:'Tester', rank:{all:1}, beat:{all:0} } };
  assert.match(renderSvgReceipt(listed), /最近 7 天/);
  assert.match(renderSvgReceipt(listed), /1,000,000 TOK/);
  assert.match(renderSvgReceipt(listed), /粗略估算 · tokencarbon.si/);
  assert.match(renderRankingSvgReceipt(listed), /1.80 kWh \(3.00M TOK\)/);
  assert.match(renderHtmlTemplate(listed), /2027 年度当前总排位/);
  Object.assign(listed.submission, { kwh:{all:4}, tokens:{all:8e6}, turns:{all:7}, agents:{all:{codex:[8e6,7]}} });
  const saved = renderRankingSvgReceipt(listed);
  assert.match(saved, /4.00 kWh \(8.00M TOK\)/);
  assert.match(saved, /1.64 kg CO2e/);
  assert.match(saved, /Codex.*100%/);
  assert.match(saved, /7 轮/);
  assert.doesNotMatch(saved, /private|NaN|Claude Code/);
});
