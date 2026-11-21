<p align="center">
  <img src="./assets/logo-128.png" width="84" height="84" alt="token-carbon logo" />
</p>

<h1 align="center">token-carbon</h1>

<p align="center">
  把本机 AI 编程工具的 token 用量折成电和碳，打成一张热敏小票。
</p>

<p align="center">
  <a href="./README_EN.md">English</a> ·
  <a href="https://tokencarbon.si">在线榜单 (tokencarbon.si)</a> ·
  <a href="https://www.npmjs.com/package/token-carbon">npm</a>
</p>

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

                VIBE CODING 碳足迹结算
======================================================

单号:                                      VC-EEAEF347
统计区间:                                    2026 年度
打印时间:                          2026-10-11 18:58:13
收银员:                                     你的回车键
------------------------------------------------------
项目                                 用量        耗电
------------------------------------------------------
输入                          324,799,226  162.40 kWh
输出                           22,423,993   67.27 kWh
缓存命中                    3,651,444,694  292.12 kWh
缓存写入                        5,775,038    3.18 kWh
------------------------------------------------------
合计                              4,004,442,951 TOKENS

                    --- 电费单 ---
IT 设备耗电                                524.963 kWh
机房总耗电 (含制冷)                        629.956 kWh
最后都变成了热                              2267.84 MJ
折合食物热量                             542027.5 kcal
碳排放                                 258.282 kg CO2e

                   --- 换算一下 ---
· 烧开 1.5L 的水:                            4064.2 壶
...
```

推荐 **Node.js 22.15 或更新版本**（完整支持内置 `node:sqlite` 与 `.zst` 压缩日志解压；零 npm 依赖）。

```bash
npx token-carbon
```

直接运行即可：在终端打印小票后，会交互询问是否加入排行榜，以及是否在浏览器里打开海报工作台（默认直接回车确认）。浏览器工作台提供热敏小票与排位战报卡，支持一键保存 PNG / SVG 或复制图片。

## 读取哪些数据

纯本地独立采集，以只读方式读取 7 款工具在本机生成的原始会话记录，不会写入这些目录：

| 工具 | 本地日志位置 |
| :-- | :-- |
| Codex CLI / IDE | `~/.codex/sessions`、`archived_sessions` |
| Claude Code | `~/.claude/projects` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Google Antigravity | `~/.gemini/antigravity/conversations`、`antigravity-ide/conversations` |
| Grok Build | `~/.grok/sessions`、`archived_sessions`（或 `$GROK_HOME`） |
| DeepSeek Harness | `~/.dsh/sessions`（或 `$DSH_HOME`） |
| Devin | `~/.local/share/devin/cli/sessions.db`（或 `$DEVIN_HOME`） |

## 参数

| 参数 | 说明 |
| :-- | :-- |
| `-a, --all` | 全部历史 |
| `-d, --days <N>` | 最近 N 天 |
| `--since <日期>` / `--until <日期>` | 指定区间，格式 YYYY-MM-DD |
| `-y, --year <YYYY>` | 指定年份 |
| `-w, --web` | 在浏览器里打开海报工作台，可存 PNG / SVG（仅监听 `127.0.0.1`） |
| `-p, --port <端口>` | 指定 `--web` 预览端口（默认 `4321`） |
| `--export <文件>` | 导出 SVG |
| `--json` | 输出 JSON |
| `-l, --lang <zh\|en>` | 语言，默认跟随系统 |
| `--no-color` | 关闭颜色 |
| `-v, --version` | 显示版本号 |
| `-h, --help` | 显示帮助 |
| `--submit` / `--no-submit` / `--dry-run` / `--device` / `--logout` | 排行榜相关，见下文 |

## 怎么折算的

粗略估算。系数取自公开的推理能耗研究（EcoLogits、IEA 的 AI 能耗报告），假设是现代 GPU 集群。代码在 [src/engine/physics.mjs](src/engine/physics.mjs)。

| 项 | 系数 |
| :-- | :-- |
| 未命中缓存的输入 | 0.50 Wh / 千 token |
| 输出 | 3.00 Wh / 千 token |
| 缓存命中读取 | 0.08 Wh / 千 token |
| 缓存写入 | 0.55 Wh / 千 token |
| PUE | 1.20 |
| 电网碳强度 | 410 g CO2e / kWh |

IT 耗电乘以 PUE 得到设施总耗电，再乘 410 g/kWh 得到碳排放。小票里“烧水壶”“开车”“坐飞机”这些换算的系数在 [src/engine/equivalents.mjs](src/engine/equivalents.mjs)。

实际数字取决于模型、机房位置和电力来源，差一个数量级也不奇怪，当玩具看就行。

## 排行榜

榜单在 https://tokencarbon.si （含 2026 年度榜、近 30 天榜、7 款工具人气榜与个人战报小票），**可选**，不问过你就不会上传任何东西。

在交互终端里，小票打印完会问两句：上不上榜，要不要在浏览器里看海报。直接回车就是同意。

- 第一次上榜要用 GitHub 登录：终端会打开浏览器，点 Authorize 就回到终端，不用抄验证码。不申请任何权限，只确认你是谁。GitHub 令牌只在榜单服务端用一次，查完用户名就丢，不保存，也不会发到你本机。
- 在 SSH、没有图形界面的环境，或者网页登录失败、超时，会自动改用验证码登录（打开 github.com/login/device，输入终端显示的验证码），也可以用 `--device` 直接指定。这种方式下 GitHub 令牌会经过本机转交给榜单服务，用完就丢，本地不保存。
- 本地只会写一个文件：`~/.token-carbon/session.json`，里面是榜单服务签发的会话，有效期一年，只能用来提交你自己的数字。`--logout` 会删掉它，榜上已有的数字不受影响。
- 只上传几个总数，分“2026 年度”和“最近 30 天”两组：输入、输出、缓存读写的 token 数，对话轮数，活跃天数，再加上每个工具（Codex、Claude Code 等）各自的 token 数和轮数。对话内容、文件路径、项目名、模型名都不传。`--dry-run` 会把要上传的内容原样打印出来，不发送。
- 每个账号每天 (UTC) 能交一次，之后再交会覆盖旧的，不累加。
- 数字由本机上报，服务端核实不了。明显造假的会被手动删掉并封号。
- 管道、CI、`--json`、`--export` 等非交互环境下不会主动询问；如果想直接跳过询问并保持完全离线，使用 `--no-submit`。

## 隐私

- 对你的会话数据只读，不会修改或删除。
- 统计和换算都在本机完成。
- `--web` 本地预览服务仅监听 `127.0.0.1` 回环地址，不对外网或局域网暴露，也不会通过本地接口泄露会话令牌。
- 命令行打印小票与 `--no-submit` 模式不会发起任何网络请求；未上榜时打开 `--web` 也不会自动拉取线上榜单或远程头像，仅在你主动点击加载或同意上榜后才会访问 `tokencarbon.si`。

## 开发

```bash
npm test
npm run diagnose
```

## 许可

MIT
