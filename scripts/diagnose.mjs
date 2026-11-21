#!/usr/bin/env node

/**
 * token-carbon 跨平台环境与数据采集诊断排查脚本
 * 用途：排查在 Windows / macOS / Linux / WSL 环境下数据收集耗时过长或结果为 0 的原因
 */

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { TimeFilter, DEFAULT_YEAR } from '../src/collectors/time-filter.mjs';
import { CodexCollector } from '../src/collectors/codex.mjs';
import { ClaudeCollector } from '../src/collectors/claude.mjs';
import { OpenCodeCollector } from '../src/collectors/opencode.mjs';
import { GrokCollector } from '../src/collectors/grok.mjs';
import { AntigravityCollector } from '../src/collectors/antigravity.mjs';
import { DshCollector } from '../src/collectors/dsh.mjs';
import { DevinCollector } from '../src/collectors/devin.mjs';

console.log('='.repeat(65));
console.log('       🔍 TOKEN-CARBON 数据采集与性能诊断报告');
console.log('='.repeat(65));

// 1. 系统与运行环境
const now = new Date();
console.log('\n[1/5] 系统基础环境');
console.log(`  - 操作系统:      ${os.type()} (${os.platform()}) ${os.release()} ${os.arch()}`);
console.log(`  - Node.js 版本:  ${process.version} (推荐 >= 22.15.0)`);
console.log(`  - 当前系统时间:  ${now.toISOString()} (本地: ${now.toLocaleString()})`);
console.log(`  - 系统主目录:    ${os.homedir()}`);
console.log(`  - APPDATA:       ${process.env.APPDATA || '(未定义)'}`);
console.log(`  - LOCALAPPDATA:  ${process.env.LOCALAPPDATA || '(未定义)'}`);
console.log(`  - zstd 支持:     ${typeof zlib.zstdDecompressSync === 'function' ? '✅ 支持' : '❌ 不支持 (老版本 Node)'}`);

let nodeSqliteSupported = false;
try {
  const { DatabaseSync } = await import('node:sqlite');
  nodeSqliteSupported = typeof DatabaseSync === 'function';
} catch (e) {
  nodeSqliteSupported = false;
}
console.log(`  - node:sqlite:   ${nodeSqliteSupported ? '✅ 支持' : '❌ 不支持 (缺少 node:sqlite 内置模块)'}`);

// 2. 检查默认时间过滤器
console.log('\n[2/5] 时间范围配置检查');
const filterDefault = new TimeFilter();
const filterAll = new TimeFilter({ all: true });
console.log(`  - 默认年份配置:  DEFAULT_YEAR = ${DEFAULT_YEAR}`);
console.log(`  - 默认范围:      ${filterDefault.since?.toISOString()} 至 ${filterDefault.until?.toISOString()}`);
if (now.getFullYear() !== DEFAULT_YEAR) {
  console.log(`  ⚠️ 警告: 当前系统时间年份 (${now.getFullYear()}) 与 DEFAULT_YEAR (${DEFAULT_YEAR}) 不一致！若未加 -a 参数可能会过滤掉所有数据！`);
}

// 3. 各工具目录存在性与路径探查
console.log('\n[3/5] 各 AI 编程工具本地存储路径检查');
const home = os.homedir();
const checkPaths = [
  { name: 'Codex (OpenAI)', paths: [path.join(home, '.codex')] },
  { name: 'Claude Code', paths: [path.join(home, '.claude')] },
  { name: 'Antigravity', paths: [path.join(home, '.gemini', 'antigravity'), path.join(home, '.gemini', 'antigravity-ide')] },
  {
    name: 'OpenCode',
    paths: [
      path.join(home, '.local', 'share', 'opencode', 'opencode.db'),
      process.env.APPDATA ? path.join(process.env.APPDATA, 'opencode', 'opencode.db') : null,
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'opencode', 'opencode.db') : null
    ].filter(Boolean)
  },
  { name: 'Grok Build', paths: [process.env.GROK_HOME, path.join(home, '.grok')].filter(Boolean) },
  { name: 'DeepSeek Harness', paths: [process.env.DSH_HOME, path.join(home, '.dsh')].filter(Boolean) },
  {
    name: 'Devin',
    paths: [
      path.join(home, '.local', 'share', 'devin', 'cli', 'sessions.db'),
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'devin', 'cli', 'sessions.db') : null,
      process.env.APPDATA ? path.join(process.env.APPDATA, 'devin', 'cli', 'sessions.db') : null
    ].filter(Boolean)
  }
];

for (const item of checkPaths) {
  const found = item.paths.filter(p => fs.existsSync(p));
  if (found.length > 0) {
    console.log(`  ✅ ${item.name}: 找到目录 -> ${found.join(', ')}`);
  } else {
    console.log(`  ⚪ ${item.name}: 未检测到本地数据目录`);
  }
}

// 4. 单独对每个 Collector 进行性能与数据基准测试
console.log('\n[4/5] 独立采集器耗时与数据统计 (单独计时排查卡顿源)');

const collectors = [
  { name: 'codex', instance: new CodexCollector() },
  { name: 'claude', instance: new ClaudeCollector() },
  { name: 'antigravity', instance: new AntigravityCollector() },
  { name: 'opencode', instance: new OpenCodeCollector() },
  { name: 'grok', instance: new GrokCollector() },
  { name: 'dsh', instance: new DshCollector() },
  { name: 'devin', instance: new DevinCollector() }
];

let totalTokensDefault = 0;
let totalTokensAll = 0;
let slowCollectors = [];

for (const c of collectors) {
  process.stdout.write(`  ▶ 测试 [${c.name}] ... `);
  const t0 = Date.now();
  let resDefault, resAll, errInfo = null;

  try {
    resDefault = await c.instance.collect(filterDefault);
    resAll = await c.instance.collect(filterAll);
  } catch (err) {
    errInfo = err;
  }
  const dt = Date.now() - t0;

  if (errInfo) {
    console.log(`❌ 异常 (${dt}ms): ${errInfo.message}`);
    continue;
  }

  if (dt > 3000) {
    slowCollectors.push({ name: c.name, timeMs: dt });
  }

  const defTok = resDefault.tokens?.total || 0;
  const allTok = resAll.tokens?.total || 0;
  totalTokensDefault += defTok;
  totalTokensAll += allTok;

  const countDefault = resDefault.records?.length || 0;
  const countAll = resAll.records?.length || 0;

  console.log(`耗时 ${dt}ms | 存在: ${resDefault.exists ? '是' : '否'}`);
  console.log(`      └─ 默认 2026 范围: 记录 ${countDefault} 条, Tokens: ${defTok}`);
  console.log(`      └─ 全部历史范围:   记录 ${countAll} 条, Tokens: ${allTok}`);

  // 关键差异提醒
  if (defTok === 0 && allTok > 0) {
    console.log(`      🚨 关键发现: 默认2026范围下为0，但全部历史下有 ${allTok} tokens！原因是会话时间戳不在2026年度！`);
  }
}

// 5. 总结与建议
console.log('\n[5/5] 诊断结论与排查建议');
console.log('-'.repeat(65));
console.log(`  汇总 - 默认(2026年度) Token 总数: ${totalTokensDefault}`);
console.log(`  汇总 - 全部历史(-a) Token 总数:    ${totalTokensAll}`);

if (slowCollectors.length > 0) {
  console.log(`\n  ⚠️ 发现导致卡顿的采集器:`);
  for (const s of slowCollectors) {
    console.log(`     - [${s.name}]: 单独耗时 ${s.timeMs}ms (超过3秒)`);
  }
} else {
  console.log(`\n  ✅ 没有发现单独耗时超过 3 秒的采集器。`);
}

if (totalTokensDefault === 0 && totalTokensAll > 0) {
  console.log(`\n  💡 结论: 默认 ${DEFAULT_YEAR} 年度范围内为 0，但历史日志中有数据。`);
  console.log(`     👉 解决办法: 运行命令时加上 -a 或 --all 参数，例如：`);
  console.log(`        npx token-carbon --all`);
} else if (totalTokensAll === 0) {
  console.log(`\n  💡 结论: 全部历史范围内也为 0。可能原因:`);
  console.log(`     1. 当前使用的是尚未适配的工具 (例如 VS Code Copilot、Cursor、Windsurf 等，这些工具暂不在原生采集列表中);`);
  console.log(`     2. 工具数据存放在 WSL 内 (Windows 宿主机无法直接扫描 WSL 内部 Linux 路径，请在 WSL 终端内运行);`);
  console.log(`     3. 自定义了安装路径或环境变量 (例如 GROK_HOME、DSH_HOME、DEVIN_HOME 等);`);
  console.log(`     4. OpenCode / Devin 的数据库存放在自定义目录或非默认路径。`);
}

console.log('='.repeat(65));
