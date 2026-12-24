import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { startWebPreview, runVibeCarbon, renderHtmlTemplate, renderSvgReceipt, renderRankingSvgReceipt } from '../src/index.mjs';
import { AGENT_KEYS } from '../src/leaderboard/agents.mjs';
import { apiBase, buildSubmission } from '../src/leaderboard/client.mjs';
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

test('CLI offers Enter to publish annual usage only at the interactive board prompt', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tc-prompt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, LOCALAPPDATA: dir, APPDATA: dir,
    DSH_HOME: dir, DEVIN_HOME: dir, GROK_HOME: dir, CODEX_HOME: dir, TOKEN_CARBON_NO_BROWSER: '1',
    TOKEN_CARBON_API: 'http://127.0.0.1:1', TZ: 'UTC', LC_ALL: 'zh_CN', CI: '', TC_TEST_PIPE: '' };
  const folder = path.join(dir, '.claude', 'projects');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'demo.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: new Date().toISOString(),
    message: { id: 'demo', model: 'local-model', usage: { input_tokens: 1234, output_tokens: 10 } }
  }));
  fs.mkdirSync(path.join(dir, '.token-carbon'));
  fs.writeFileSync(path.join(dir, '.token-carbon', 'session.json'), JSON.stringify({
    session: 'fixture', login: 'Tester', id: 1, api: env.TOKEN_CARBON_API, exp: Date.now() / 1000 + 3600
  }));
  // Exercise the real readline prompt and request builder without hitting GitHub or a live board.
  const mock = path.join(dir, 'mock.mjs');
  fs.writeFileSync(mock, `
    if (!process.env.TC_TEST_PIPE) process.stdin.isTTY = process.stdout.isTTY = true;
    globalThis.fetch = async (url, options) => {
      console.error('REQUEST', url, options.body);
      if (url === 'https://github.com/login/device/code') {
        return Response.json({ device_code: 'demo', user_code: 'DEMO', verification_uri: 'https://example.org', interval: 0.001 });
      }
      if (url === 'https://github.com/login/oauth/access_token') return Response.json({ error: 'access_denied' });
      return Response.json({ ok: true, login: 'Tester', rank: { all: 1 }, totalUsers: 1 });
    };
  `);
  function cli(input, args = [], overrides = {}) {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(mock).href, './bin/token-carbon.mjs', ...args],
      { input, encoding: 'utf8', timeout: 10_000, env: { ...env, ...overrides } });
    assert.equal(result.status, 0, result.error?.message || result.stderr);
    return result;
  }
  const annual = cli('\r');
  assert.match(annual.stdout, /公开 GitHub[\s\S]+按回车提交，输入 n 跳过 \[Y\/n\][\s\S]+Tester 已上榜/);
  assert.match(annual.stderr, /REQUEST http:\/\/127\.0\.0\.1:1\/api\/submit .*"input":1234/);
  assert.equal(annual.stderr.match(/REQUEST/g).length, 1);
  assert.doesNotMatch(annual.stderr, /local-model|demo.jsonl/);
  for (const input of ['n\r', 'x\r', '\x03', '']) assert.doesNotMatch(cli(input).stderr, /REQUEST/);
  assert.match(cli('\r', ['--lang', 'en']).stdout, /Press Enter to publish or type n to skip \[Y\/n\]/);
  const filtered = ['--lang', 'en', '--days', '7'];
  const skip = cli('\r', filtered);
  assert.match(skip.stdout, /press Enter to skip \[y\/N\]/);
  assert.doesNotMatch(skip.stderr, /REQUEST/);
  assert.match(cli('y\r', filtered).stderr, /REQUEST/);
  for (const result of [cli('\r', [], { CI: 'true' }), cli('\r', [], { TC_TEST_PIPE: '1' }),
    cli('\r', ['--no-submit']), cli('\r', ['--dry-run']), cli('\r', ['--json']),
    cli('\r', ['--export', path.join(dir, 'receipt.svg')])]) {
    assert.doesNotMatch(result.stdout, /公开上榜？/);
    assert.doesNotMatch(result.stderr, /REQUEST/);
  }
  fs.unlinkSync(path.join(dir, '.token-carbon', 'session.json'));
  const firstRun = cli('\r', ['--device']);
  assert.match(firstRun.stdout, /取消了授权/);
  assert.doesNotMatch(firstRun.stderr, /api\/submit/);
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

test('local preview applies the same filter to downloads and JSON without exposing authentication material', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tc-web-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const customPaths = Object.fromEntries(AGENT_KEYS.map(k => [k, path.join(dir,k)]));
  const folder = path.join(customPaths.claude, 'projects');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'sample.jsonl');
  fs.writeFileSync(file, [2, 6].map((month, index) => JSON.stringify({
    type: 'assistant', timestamp: new Date(2025,month,1,1).toISOString(),
    message: { id: String(index), model: 'sample-model', usage: { input_tokens: 120_000, output_tokens: 0 } }
  })).join('\n'));
  const now = new Date(2025,6,2,12);
  const data = await runVibeCarbon({ customPaths, now, lang:'en' });
  const preview = await startWebPreview(data, {
    port: 0, openBrowser: false, offline: true, customPaths,
    submission: { ok: true, login: 'Alice', secret: 'not-public', session: { login:'Alice', session:'not-public' } }
  });
  t.after(() => preview.server.close());
  const get = (suffix, opts) => fetch(preview.url + suffix, opts);
  const selected = await get('/api/data?days=7');
  const json = await selected.json();
  assert.equal(json.registry.tokens.total, 120_000);
  assert.ok(!JSON.stringify(json).includes('not-public'));
  fs.unlinkSync(file);
  const html = await get('/?days=7&lang=zh');
  assert.match(html.headers.get('content-security-policy'), /script-src 'sha256-/);
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.equal(html.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(html.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.match(await html.text(), /120,000 TOK/);
  assert.match(await (await get('/receipt.svg?days=7')).text(), /120,000 TOK/);
  assert.match(await (await get('/receipt.svg')).text(), /240,000 TOK/);
  for (const q of ['days=a','days=1&days=2','since=2025-02-30','year=2026&all=true','until=tomorrow']) {
    assert.equal((await get('/?' + q)).status, 400, q);
  }
  assert.equal((await get('/api/data', { headers: { Origin:'https://example.net' } })).status, 403);
  assert.equal((await get('/api/data', { method:'POST' })).status, 405);
  assert.equal((await get('/unknown')).status, 404);
});

test('API overrides require HTTPS except for loopback and the CLI has English help', t => {
  const api = process.env.TOKEN_CARBON_API;
  t.after(() => {
    if (api === undefined) delete process.env.TOKEN_CARBON_API;
    else process.env.TOKEN_CARBON_API = api;
  });
  for (const example of ['http://example.net', 'file:///tmp/dev', 'https://example.net?foo=1']) {
    process.env.TOKEN_CARBON_API = example;
    assert.throws(apiBase, /HTTPS/);
  }
  process.env.TOKEN_CARBON_API = 'http://127.0.0.1:8080/';
  assert.equal(apiBase(), 'http://127.0.0.1:8080');
  const help = spawnSync(process.execPath, ['./bin/token-carbon.mjs', '--lang', 'en', '--help'], { encoding:'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Stay local/);
  assert.match(help.stdout, /tokencarbon\.si\/#privacy/);
});
