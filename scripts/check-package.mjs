// Inspect and exercise the actual archive in a disposable, offline consumer project.
// Run via npm run check:package [-- ./token-carbon-X.Y.Z.tgz].
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Use npm run check:package');
const node = (args, options = {}) => execFileSync(process.execPath, args, {
  encoding: 'utf8', timeout: 60_000, windowsHide: true, ...options
});
const npm = (args, cwd) => node([npmCli, '--offline', '--no-fund', '--no-audit', ...args], { cwd });

const dir = mkdtempSync(path.join(os.tmpdir(), 'token-carbon-package-'));
try {
  const archive = process.argv[2] ? path.resolve(process.argv[2]) : path.join(dir, JSON.parse(
    npm(['pack', '--ignore-scripts', '--json', '--pack-destination', dir], root)
  )[0].filename);
  const cwd = path.join(dir, 'empty project');
  mkdirSync(cwd);
  writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({
    name: 'offline-receipt-smoke', private: true, scripts: { aliases: 'token-carbon -v && vibe-carbon -v' }
  }));
  npm(['install', '--ignore-scripts', '--package-lock=false', '--no-save', archive], cwd);

  const installed = path.join(cwd, 'node_modules', pkg.name);
  const files = readdirSync(installed, { recursive: true, withFileTypes: true })
    .filter(e => !e.isDirectory()).map(e => path.relative(installed, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  for (const name of ['bin/token-carbon.mjs', 'src/index.mjs', 'README.md', 'README_EN.md', 'LICENSE', 'package.json']) {
    assert.ok(files.includes(name), `Missing ${name}`);
  }
  for (const file of files) {
    assert.match(file, /^(?:README(?:_EN)?\.md|LICENSE|package\.json|bin\/token-carbon\.mjs|src\/(?:(?:collectors|engine|formatters|i18n|leaderboard|server)\/)?[a-zA-Z0-9-]+\.mjs)$/);
    assert.ok(!file.includes('cc-switch'), 'Unexpected collector');
    assert.ok(readFileSync(path.join(root, file)).equals(readFileSync(path.join(installed, file))), `Mismatch in ${file}`);
  }
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0);
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly']) {
    assert.equal(pkg.scripts?.[hook], undefined, `Review lifecycle hook ${hook}`);
  }
  assert.deepEqual(npm(['run', '--silent', 'aliases'], cwd).trim().split(/\r?\n/), [pkg.version, pkg.version]);

  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, LOCALAPPDATA: cwd, APPDATA: cwd,
    CODEX_HOME: path.join(cwd, '.codex'), DSH_HOME: cwd, GROK_HOME: cwd, DEVIN_HOME: cwd,
    CI: 'true', TOKEN_CARBON_NO_BROWSER: '1', TOKEN_CARBON_API: 'http://127.0.0.1:1' };
  const cli = (...args) => node([path.join(installed, 'bin/token-carbon.mjs'), '--no-submit', ...args], { cwd, env });
  assert.match(cli('--help', '--lang', 'en'), /--no-submit/);
  assert.match(cli('--lang', 'en'), /No supported local usage found/);
  const folder = path.join(cwd, '.claude', 'projects', 'sample');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'demo.jsonl'), JSON.stringify({
    type: 'assistant', timestamp: new Date(Date.now() - 60000).toISOString(),
    message: { id: 'demo', model: 'example-model', usage: {
      input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 300, cache_creation_input_tokens: 90
    } }
  }) + '\n');
  const report = JSON.parse(cli('--days', '7', '--json'));
  assert.equal(report.physics.tokens.total, 1490);
  assert.equal(report.registry.stats.totalTurns, 1);
  for (const lang of ['en', 'zh']) {
    const file = path.join(cwd, `receipt ${lang}.svg`);
    cli('--all', '--lang', lang, '--export', file);
    const svg = readFileSync(file, 'utf8');
    assert.match(svg, /1,490 TOK/);
    assert.match(svg, /tokencarbon\.si/);
    assert.doesNotMatch(svg, /example-model|undefined|NaN|Infinity/);
  }
  const hash = createHash('sha512').update(readFileSync(archive)).digest('base64');
  console.log(`${pkg.name}@${pkg.version}: ${files.length} verified files, both CLI aliases, JSON and bilingual SVG passed.`);
  console.log('sha512-' + hash);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
