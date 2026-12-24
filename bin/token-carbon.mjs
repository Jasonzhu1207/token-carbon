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
  const options = { port: 4321 };
  const switches = new Map(Object.entries({
    '-h': 'help', '--help': 'help', '-v': 'version', '--version': 'version',
    '-a': 'all', '--all': 'all', '-w': 'web', '--web': 'web', '--json': 'json',
    '--no-color': 'noColor', '--submit': 'submit', '--no-submit': 'noSubmit',
    '--dry-run': 'dryRun', '--logout': 'logout', '--device': 'device'
  }));
  const fields = new Map(Object.entries({
    '-d': 'days', '--days': 'days', '-y': 'year', '--year': 'year',
    '--since': 'since', '--from': 'since', '--until': 'until', '--to': 'until',
    '-p': 'port', '--port': 'port', '-l': 'lang', '--lang': 'lang',
    '--export': 'exportPath', '--svg': 'exportPath'
  }));
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (switches.has(arg)) {
      options[switches.get(arg)] = true;
      continue;
    }
    const flag = arg.split('=', 1)[0];
    const key = fields.get(flag);
    if (!key) throw Error(`Unknown option / 未知参数 ${flag}  (--help)`);
    const value = arg === flag ? args[++i] : arg.slice(flag.length + 1);
    if (!value || value.startsWith('-')) throw Error(`Missing or invalid value / 缺少有效参数 ${flag}`);
    if (['days', 'year', 'port'].includes(key)) {
      if (!/^\d+$/.test(value)) throw Error(`Expected an integer / 需要整数 ${flag}`);
      options[key] = Number(value);
    } else {
      if ((key === 'since' || key === 'until') && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw Error(`${flag} YYYY-MM-DD`);
      }
      if (key === 'lang' && !/^(zh|en)(-CN|-US)?$/i.test(value)) throw Error('--lang zh | en');
      options[key] = value;
    }
  }
  if (options.port < 0 || options.port > 65535) throw Error('--port 0–65535');
  if ((options.submit && (options.noSubmit || options.dryRun)) ||
      (options.json && (options.submit || options.dryRun || options.web || options.exportPath)) ||
      (options.logout && (options.submit || options.dryRun || options.web || options.json || options.exportPath))) {
    throw Error('Conflicting options / 选项冲突 (--help)');
  }
  return options;
}

function showHelp(lang) {
  if (getI18n(lang).lang === 'en') {
    console.log(`
token-carbon - estimate energy and carbon from local AI coding logs

Usage
  token-carbon [options]                 Current local year by default

Choose a period
  -a, --all                              All available history
  -d, --days <N>                         Last N × 24 hours
  -y, --year <YYYY>                      Local calendar year
  --since <YYYY-MM-DD>                   From local midnight
  --until <YYYY-MM-DD>                   Through the end of this local day

Output
  -w, --web                              Open a 127.0.0.1 preview with PNG and SVG
  -p, --port <port>                      Preferred preview port (default 4321)
  --export, --svg <path>                 Write an SVG file
  --json                                 Print the local result as JSON
  -l, --lang <zh|en>                     Override the system language
  --no-color                             Disable terminal colors
  -v, --version                          Print the version
  -h, --help                             Show this help

Optional public board
  --no-submit                            Stay local and skip the upload prompt
  --dry-run                              Show the submission payload without sending it
  --submit                               Submit this year and the prior 30 days within it
  --device                               Use GitHub device sign-in for the first submission
  --logout                               Clear the CLI session only

For the current board year's annual receipt, press Enter at the prompt to
publish usage totals or type n to skip. For other periods, type y to publish.
Public fields and withdrawal
  https://tokencarbon.si/#privacy

Examples
  npx token-carbon@latest
  npx token-carbon@latest --no-submit --web
  npx token-carbon@latest --days 7 --no-submit
  npx token-carbon@latest --export ./carbon-receipt.svg
`);
    return;
  }
  console.log(`
token-carbon - 把 AI 编程工具的 token 用量折成电和碳，打成一张小票

用法 (Usage):
  token-carbon [选项]

时间范围 (Period):
  (默认)                 当前本地年份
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

公开榜单 (Leaderboard)
  当前榜单年份的年度小票在上榜提示处按回车提交，输入 n 跳过。
  其他统计区间需输入 y，提交范围仍按榜单年份计算。
  公开字段与撤榜说明 https://tokencarbon.si/#privacy
  --submit               上传本年度和提交前 30 天的汇总，首次需要 GitHub 登录
  --no-submit            不问，也不上传 (统计在本机完成)
  --dry-run              只看会上传什么，不发送
  --device               用验证码登录 (SSH、无图形界面时默认就是这个)
  --logout               退出登录，删掉本地会话 (榜上的数字不受影响)
  (管道、--json、--export 等非交互环境默认不询问)

示例 (Examples):
  npx token-carbon@latest
  npx token-carbon@latest --no-submit --web
  npx token-carbon@latest --days 7
  npx token-carbon@latest --all --web
  npx token-carbon@latest --export ./carbon-receipt.svg
`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
    return;
  }

  if (options.version) {
    console.log(getPackageVersion());
    process.exit(0);
  }

  if (options.help) {
    showHelp(options.lang);
    process.exit(0);
  }

  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 15)) {
    console.error('Requires Node.js ≥ 22.15.0 / 请升级 Node.js 至 22.15.0 或更高版本');
    process.exitCode = 1;
    return;
  }

  if (options.logout) {
    logout(getI18n(options.lang).t.leaderboard);
    process.exit(0);
  }

  try {
    const interactive = isInteractive();
    const ask = interactive && !options.noSubmit && !options.submit && !options.dryRun &&
      !options.json && !options.exportPath;
    const showProgress = process.stderr.isTTY && !options.json;
    const zh = getI18n(options.lang).lang === 'zh';
    const progress = n => {
      if (showProgress) process.stderr.write(`\r${zh ? '正在统计本机日志' : 'Reading local logs'}… ${n}/7`);
    };
    let completed = 0, data;
    progress(0);
    try {
      data = await runVibeCarbon({
        ...options, includeLeaderboard: ask || options.submit || options.dryRun,
        onProgress: () => progress(++completed)
      });
    } finally {
      if (showProgress) process.stderr.write('\r\x1b[2K');
    }
    const warnings = Object.entries(data.registry.collectors)
      .filter(([key, c]) => c.warning || data.windows?.annual.collectors[key]?.warning).map(([key]) => key);
    if (warnings.length && !options.json) {
      console.error(zh ? '部分日志无法读取，结果可能偏低' : 'Some logs could not be read. Totals may be low.', warnings.join(', '));
    }

    // 1. JSON 模式
    if (options.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }

    // 2. 导出 SVG 模式
    if (options.exportPath) {
      const svg = renderSvgReceipt(data);
      const absPath = path.resolve(process.cwd(), options.exportPath);
      fs.writeFileSync(absPath, svg, 'utf8');
      console.log(`\n${data.i18n.t.cli.exported(absPath)}`);
      if (!options.web && !options.submit && !options.dryRun) return;
    }

    // 3/4. 终端小票 (--web 时随后进入 Web 预览)
    const receipt = renderAsciiReceipt(data, { noColor: options.noColor });
    console.log(receipt);

    const t = data.i18n.t.leaderboard;
    const canSubmit = data.windows?.annual.tokens.total > 0;
    let lastSubmission = null;
    let wantWeb = options.web;

    if (options.dryRun) {
      await joinLeaderboard(data, { dryRun: true });
    } else if (options.submit) {
      if (!canSubmit) console.log(t.empty);
      else if (!interactive && !loadSession()) console.log(t.nonInteractive);
      else {
        console.log(t.disclosure(data.windows.season));
        lastSubmission = await joinLeaderboard(data, { device: options.device });
      }
      if (!lastSubmission) process.exitCode = 1;
    } else if (ask) {
      const prompter = createPrompter();
      try {
        if (canSubmit && data.registry.tokens.total > 0) {
          console.log(`\n${t.disclosure(data.windows.season)}`);
          // A filtered receipt may show much less than the public annual totals.
          const defaultJoin = data.timeFilter.year === data.windows.season;
          if (await prompter.confirm(t.askJoin(defaultJoin), defaultJoin)) {
            lastSubmission = await joinLeaderboard(data, { device: options.device });
          }
        }
        if (!wantWeb) wantWeb = await prompter.confirm(t.askWeb, true);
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
        offline: options.noSubmit || options.dryRun
      });
    }
  } catch (err) {
    console.error(`\n${getI18n(options.lang).t.cli.failed(err.message)}`);
    process.exit(1);
  }
}

main();
