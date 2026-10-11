#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { runVibeCarbon, renderAsciiReceipt, renderSvgReceipt, startWebPreview, getI18n } from '../src/index.mjs';
import { createPrompter, isInteractive, joinLeaderboard, logout } from '../src/leaderboard/flow.mjs';
import { loadSession } from '../src/leaderboard/client.mjs';

function parseArgs(args) {
  const options = {
    all: false,
    days: undefined,
    since: undefined,
    until: undefined,
    year: undefined,
    lang: undefined,
    web: false,
    port: 4321,
    exportPath: null,
    json: false,
    noColor: false,
    submit: false,
    noSubmit: false,
    dryRun: false,
    logout: false,
    device: false,
    help: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-a' || arg === '--all') {
      options.all = true;
    } else if (arg === '-d' || arg === '--days') {
      options.days = Number(args[++i]);
    } else if (arg.startsWith('--days=')) {
      options.days = Number(arg.slice('--days='.length));
    } else if (arg.startsWith('-d=')) {
      options.days = Number(arg.slice('-d='.length));
    } else if (arg === '--since' || arg === '--from') {
      options.since = args[++i];
    } else if (arg.startsWith('--since=')) {
      options.since = arg.slice('--since='.length);
    } else if (arg.startsWith('--from=')) {
      options.since = arg.slice('--from='.length);
    } else if (arg === '--until' || arg === '--to') {
      options.until = args[++i];
    } else if (arg.startsWith('--until=')) {
      options.until = arg.slice('--until='.length);
    } else if (arg.startsWith('--to=')) {
      options.until = arg.slice('--to='.length);
    } else if (arg === '--year' || arg === '-y') {
      options.year = Number(args[++i]);
    } else if (arg.startsWith('--year=')) {
      options.year = Number(arg.slice('--year='.length));
    } else if (arg.startsWith('-y=')) {
      options.year = Number(arg.slice('-y='.length));
    } else if (arg === '-w' || arg === '--web') {
      options.web = true;
    } else if (arg === '--port' || arg === '-p') {
      options.port = Number(args[++i]);
    } else if (arg.startsWith('--port=')) {
      options.port = Number(arg.slice('--port='.length));
    } else if (arg.startsWith('-p=')) {
      options.port = Number(arg.slice('-p='.length));
    } else if (arg === '--export' || arg === '--svg') {
      options.exportPath = args[++i];
    } else if (arg.startsWith('--export=')) {
      options.exportPath = arg.slice('--export='.length);
    } else if (arg.startsWith('--svg=')) {
      options.exportPath = arg.slice('--svg='.length);
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--no-color') {
      options.noColor = true;
    } else if (arg === '--submit') {
      options.submit = true;
    } else if (arg === '--no-submit') {
      options.noSubmit = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--logout') {
      options.logout = true;
    } else if (arg === '--device') {
      options.device = true;
    } else if (arg === '--lang' || arg === '-l') {
      options.lang = args[++i];
    } else if (arg.startsWith('--lang=')) {
      options.lang = arg.slice('--lang='.length);
    } else if (arg.startsWith('-l=')) {
      options.lang = arg.slice('-l='.length);
    }
  }

  return options;
}

function showHelp() {
  console.log(`
token-carbon - 程序员 Vibe Coding 碳排放结算与年度热敏小票生成器

使用方法 (Usage):
  token-carbon [选项]

时间过滤 (Time Filters):
  (默认)                 当前年度 (当年 1月1日至今)
  -a, --all              统计全部历史会话
  -d, --days <N>         统计最近 N 天 (例如 --days 30)
  --since <YYYY-MM-DD>   指定起始日期
  --until <YYYY-MM-DD>   指定截止日期
  -y, --year <YYYY>      指定特定年份 (例如 --year 2026)

输出与交互 (Output & Modes):
  (默认)                 终端 ANSI 字符热敏小票
  -w, --web              一键启动轻量本地 Web 预览并调起浏览器
  --export, --svg <路径> 导出高分辨率矢量 SVG 小票图片
  --json                 输出结构化 JSON 数据 (供脚本二次管道消费)
  -l, --lang <zh|en>     设置小票语言 (默认自动匹配系统语言)
  --no-color             禁用终端 ANSI 颜色输出
  -h, --help             查看帮助说明

排行榜 (Leaderboard, 默认在交互终端结算后询问, 回车即同意):
  --submit               不再询问, 直接参与排行榜 (首次需 GitHub 登录)
  --no-submit            不询问也不上传, 保持完全本地
  --dry-run              只显示将要上传的内容, 不发送
  --device               登录时使用设备码而不是网页授权 (SSH/远程环境会自动使用)
  --logout               删除本地保存的排行榜登录会话
  (管道、--json、--export、非交互环境下永远不会询问或上传)

示例 (Examples):
  npx token-carbon
  npx token-carbon --days 7
  npx token-carbon --all --web
  npx token-carbon --export ./2026-carbon-receipt.svg
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    showHelp();
    process.exit(0);
  }

  if (options.logout) {
    logout(getI18n(options.lang).t.leaderboard);
    process.exit(0);
  }

  try {
    const data = await runVibeCarbon(options);

    // 1. JSON 模式
    if (options.json) {
      console.log(JSON.stringify(data, null, 2));
      process.exit(0);
    }

    // 2. 导出 SVG 模式
    if (options.exportPath) {
      const svg = renderSvgReceipt(data);
      const absPath = path.resolve(process.cwd(), options.exportPath);
      fs.writeFileSync(absPath, svg, 'utf8');
      console.log(`\n✅ 矢量小票已成功导出至: ${absPath}`);
      if (!options.web) {
        process.exit(0);
      }
    }

    // 3/4. 终端小票 (--web 时随后进入 Web 预览)
    const receipt = renderAsciiReceipt(data, { noColor: options.noColor });
    console.log(receipt);

    const t = data.i18n.t.leaderboard;
    const interactive = isInteractive();

    // --submit / --dry-run: 用户已显式表态, 无需询问 (非交互环境下只允许已登录的会话)
    if (options.dryRun) {
      await joinLeaderboard(data, { dryRun: true });
    } else if (options.submit) {
      if (!interactive && !loadSession()) {
        console.log(`\n${t.nonInteractive}`);
      } else {
        await joinLeaderboard(data, { device: options.device });
      }
    }

    // 默认交互: 先问是否上榜, 再问是否打开 Web, 回车均为 yes
    let wantWeb = options.web;
    if (interactive && !options.noSubmit) {
      const prompter = createPrompter();
      try {
        if (!options.submit && !options.dryRun) {
          console.log(`\n${t.disclosure}`);
          if (await prompter.confirm(t.askJoin)) await joinLeaderboard(data, { device: options.device });
        }
        if (!options.web && !options.submit && !options.dryRun) {
          wantWeb = await prompter.confirm(t.askWeb);
        }
      } finally {
        prompter.close();
      }
    } else if (!options.web) {
      console.log(`\n💡 ${data.i18n.t.footer.webPrompt}`);
    }

    if (wantWeb) {
      await startWebPreview(data, { port: options.port });
    }
  } catch (err) {
    console.error(`\n❌ 执行失败: ${err.message}`);
    process.exit(1);
  }
}

main();
