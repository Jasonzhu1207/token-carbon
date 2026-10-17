# token-carbon

把本机 AI 编程工具的 token 用量折成电和碳，打成一张热敏小票。

[English](./README_EN.md)

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

                VIBE CODING 碳足迹结算
======================================================

单号:                                      VC-EE56D489
统计区间:                                    2026 年度
打印时间:                          2026-10-11 10:58:13
收银员:                                     你的回车键
------------------------------------------------------
项目                                 用量        耗电
------------------------------------------------------
输入                          324,799,226  162.40 kWh
输出                           22,423,993   67.27 kWh
缓存命中                    3,651,444,694  292.12 kWh
缓存写入                        5,775,038    3.18 kWh
------------------------------------------------------
合计                              3,998,667,913 TOKENS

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

需要 Node.js 22 或更新版本，没有 npm 依赖。

```bash
npx token-carbon            # 默认统计 2026 全年
npx token-carbon --web      # 在浏览器里打开海报，可存 PNG / SVG
npx token-carbon --all      # 全部历史
npx token-carbon --days 30  # 最近 30 天
```

## 读取哪些数据

只读本机已有的会话记录，不会写入这些目录：

| 工具 | 位置 |
| :-- | :-- |
| Codex CLI / IDE | `~/.codex/sessions`、`archived_sessions` |
| Claude Code | `~/.claude/projects` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Google Antigravity | `~/.gemini/antigravity/conversations` |
| CC-Switch | `~/.cc-switch/cc-switch.db` |
| Grok Build | `~/.grok/sessions`、`archived_sessions`（或 `$GROK_HOME`） |
| DeepSeek Harness | `~/.dsh/sessions`（或 `$DSH_HOME`） |

同一条消息被多个工具记录时会去重。

## 参数

| 参数 | 说明 |
| :-- | :-- |
| `-a, --all` | 全部历史 |
| `-d, --days <N>` | 最近 N 天 |
| `--since <日期>` / `--until <日期>` | 指定区间，格式 YYYY-MM-DD |
| `-y, --year <YYYY>` | 指定年份 |
| `-w, --web` | 在浏览器里看海报，可存 PNG / SVG |
| `--export <文件>` | 导出 SVG |
| `--json` | 输出 JSON |
| `-l, --lang <zh\|en>` | 语言，默认跟随系统 |
| `--no-color` | 关闭颜色 |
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

IT 耗电乘以 PUE 得到设施总耗电，再乘 410 g/kWh 得到碳排放。小票里"烧水壶""开车""坐飞机"这些换算的系数在 [src/engine/equivalents.mjs](src/engine/equivalents.mjs)。

实际数字取决于模型、机房位置和电力来源，差一个数量级也不奇怪，当玩具看就行。

## 排行榜

榜单在 https://tokencarbon.si ，**可选**，不问过你就不会上传任何东西。

在交互终端里，小票打印完会问两句：上不上榜，要不要在浏览器里看海报。直接回车就是同意。

- 第一次上榜要用 GitHub 登录：终端会打开浏览器，点 Authorize 就回到终端，不用抄验证码。不申请任何权限，只确认你是谁。GitHub 令牌只在榜单服务端用一次，查完用户名就丢，不保存，也不会发到你本机。
- 在 SSH、没有图形界面的环境，或者网页登录失败、超时，会自动改用验证码登录（打开 github.com/login/device，输入终端显示的验证码），也可以用 `--device` 直接指定。这种方式下 GitHub 令牌会经过本机转交给榜单服务，用完就丢，本地不保存。
- 本地只会写一个文件：`~/.token-carbon/session.json`，里面是榜单服务签发的会话，有效期一年，只能用来提交你自己的数字。`--logout` 会删掉它，榜上已有的数字不受影响。
- 只上传几个总数，分“2026 年度”和“最近 30 天”两组：输入、输出、缓存读写的 token 数，对话轮数，活跃天数，再加上每个工具（Codex、Claude Code 等）各自的 token 数和轮数。对话内容、文件路径、项目名、模型名都不传。`--dry-run` 会把要上传的内容原样打印出来，不发送。
- 每个账号每天 (UTC) 能交一次，之后再交会覆盖旧的，不累加。
- 数字由本机上报，服务端核实不了。明显造假的会被手动删掉并封号。
- 管道、CI、`--json`、`--export` 下不会问；不加 `--submit` 就不会上传。`--no-submit` 保证完全本地。

榜单后端是 Cloudflare Workers + D1 + KV，代码在 [leaderboard/](leaderboard/)，跑在免费额度内。想自建的话：创建一个 GitHub OAuth App（Callback URL 填 `https://<你的域名>/api/auth/callback`，勾选 Enable Device Flow），把 Client ID 填进 [src/leaderboard/client.mjs](src/leaderboard/client.mjs) 和 [leaderboard/wrangler.jsonc](leaderboard/wrangler.jsonc)，用 `wrangler secret put GITHUB_CLIENT_SECRET` 和 `wrangler secret put SESSION_SECRET` 写入密钥，再设置环境变量 `TOKEN_CARBON_API` 指向你自己的服务。

## 隐私

- 对你的会话数据只读，不会修改或删除。
- 统计和换算都在本机完成。
- 除了上面说的排行榜（需要你同意），没有任何网络请求。

## 开发

```bash
npm test
```

## 许可

MIT
