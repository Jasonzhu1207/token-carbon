#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { runVibeCarbon, renderAsciiReceipt, renderSvgReceipt, startWebPreview, getI18n } from '../src/index.mjs';
import { createPrompter, isInteractive, joinLeaderboard, logout } from '../src/leaderboard/flow.mjs';
import { loadSession } from '../src/leaderboard/client.mjs';

function getPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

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
    version: false,
    help: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-v' || arg === '--version') {
      options.version = true;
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
token-carbon - 把 AI 编程工具的 token 用量折成电和碳，打成一张小票

用法 (Usage):
  token-carbon [选项]

时间范围 (Period):
  (默认)                 2026 全年
  -a, --all              全部历史
  -d, --days <N>         最近 N 天
  --since <YYYY-MM-DD>   起始日期
  --until <YYYY-MM-DD>   截止日期
  -y, --year <YYYY>      某一年

输出 (Output):
  (默认)                 在终端打印小票
  -w, --web              在浏览器里看海报，可存 PNG / SVG (仅监听 127.0.0.1)
  -p, --port <端口>      --web 预览端口，默认 4321
  --export, --svg <路径> 导出 SVG
  --json                 输出 JSON
  -l, --lang <zh|en>     语言，默认跟随系统
  --no-color             不要颜色
  -v, --version          显示版本号
  -h, --help             显示这段帮助

排行榜 (Leaderboard，交互终端里打印完会问一句，回车就是同意):
  --submit               不问，直接上榜 (第一次要 GitHub 登录)
  --no-submit            不问，也不上传 (完全本地，不发起网络请求)
  --dry-run              只看会上传什么，不发送
  --device               用验证码登录 (SSH、无图形界面时默认就是这个)
  --logout               退出登录，删掉本地会话 (榜上的数字不受影响)
  (管道、--json、--export 等非交互环境默认不询问)

示例 (Examples):
  npx token-carbon
  npx token-carbon --days 7
  npx token-carbon --all --web
  npx token-carbon --export ./2026-carbon-receipt.svg
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.version) {
    console.log(getPackageVersion());
    process.exit(0);
  }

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
      console.log(`\n${data.i18n.t.cli.exported(absPath)}`);
      if (!options.web) {
        process.exit(0);
      }
    }

    // 3/4. 终端小票 (--web 时随后进入 Web 预览)
    const receipt = renderAsciiReceipt(data, { noColor: options.noColor });
    console.log(receipt);

    const t = data.i18n.t.leaderboard;
    const interactive = isInteractive();

    let lastSubmission = null;

    // --submit / --dry-run: 用户已显式表态, 无需询问 (非交互环境下只允许已登录的会话)
    if (options.dryRun) {
      await joinLeaderboard(data, { dryRun: true });
    } else if (options.submit && !options.noSubmit) {
      if (!interactive && !loadSession()) {
        console.log(`\n${t.nonInteractive}`);
      } else {
        lastSubmission = await joinLeaderboard(data, { device: options.device });
      }
    }

    // 默认交互: 先问是否上榜, 再问是否打开 Web, 回车均为 yes
    let wantWeb = options.web;
    if (interactive && !options.noSubmit) {
      const prompter = createPrompter();
      try {
        if (!options.submit && !options.dryRun) {
          console.log(`\n${t.disclosure}`);
          if (await prompter.confirm(t.askJoin)) {
            lastSubmission = await joinLeaderboard(data, { device: options.device });
          }
        }
        if (!options.web && !options.submit && !options.dryRun) {
          wantWeb = await prompter.confirm(t.askWeb);
        }
      } finally {
        prompter.close();
      }
    } else if (!options.web) {
      console.log(`\n${data.i18n.t.footer.webPrompt}`);
    }

    if (wantWeb) {
      await startWebPreview(data, {
        port: options.port,
        submission: lastSubmission,
        offline: options.noSubmit
      });
    }
  } catch (err) {
    console.error(`\n${getI18n(options.lang).t.cli.failed(err.message)}`);
    process.exit(1);
  }
}

main();
