# Token Carbon

今年写代码，AI 用了多少电？用本机的 token 记录打一张年度小票，看看估算用电、碳排、常用工具，以及大约能烧开几壶水。

[公开榜单](https://tokencarbon.si/#board) · [示例小票](https://tokencarbon.si/sample-zh.svg) · [隐私与撤榜](https://tokencarbon.si/#privacy) · [反馈问题](https://tokencarbon.si/#feedback) · [English](https://github.com/Jasonzhu1207/token-carbon/blob/main/README_EN.md)

## 打印小票，看看你排第几

在平时写代码的电脑上打开终端，需要 [Node.js](https://nodejs.org/en/download) **22.15.0 或更高版本**。

```sh
npx token-carbon@latest
```

1. 终端会先打印年度小票。看到「公开上榜」时，**按回车提交，输入 `n` 跳过**（从 1.4.0 开始，1.3.0 需输入 `y`）。
2. 首次上榜用 GitHub 登录，已登录则确认后直接提交。榜单公开 GitHub 用户名、数字 ID、用量汇总和提交日期。对话、路径、项目名和模型名留在本机。
3. 看到「在浏览器里看海报」时按回车，就能保存 PNG、下载 SVG 或复制图片。按 `Ctrl+C` 停止预览。

只想在本机看小票？运行 `npx token-carbon@latest --no-submit --web`，无需登录或上传。npx 可能联网下载包并询问是否安装。CLI 没有运行时 npm 依赖。

![Token Carbon 样票，3462 万 token 折合约 19.78 度电，数字为示例](https://tokencarbon.si/share.png)

## 可以读取哪些记录

默认统计当前本地年份。只统计实际能读到、且带用量的本机记录。云端会话、清理过的历史、版本差异和自定义路径都可能造成缺失。暂不支持 Cursor 和 GitHub Copilot。

| 工具 | 默认位置或可设置的根目录 |
| --- | --- |
| Codex CLI / IDE | `~/.codex/sessions` 和 `archived_sessions`，支持 `CODEX_HOME` |
| Claude Code | `~/.claude/projects` 和 `~/.claude/sessions` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Antigravity | `~/.gemini/antigravity/conversations` 和 `~/.gemini/antigravity-ide/conversations` |
| Grok Build | `~/.grok/sessions` 和 `archived_sessions`，支持 `GROK_HOME` |
| DeepSeek Harness | `~/.dsh/sessions`，支持 `DSH_HOME` |
| Devin | `~/.local/share/devin/cli/sessions.db`、Windows AppData 或 `DEVIN_HOME` |

如果小票为空，先确认系统账号和数据目录，再试试下面的全部历史命令。遇到部分记录读取失败的提示，请留意工具名称，结果可能偏低。

```sh
npx token-carbon@latest --all --no-submit --web
npx token-carbon@latest --days 7 --no-submit --web
npx token-carbon@latest --since 2026-03-01 --until 2026-03-31 --export march.svg
```

| 参数 | 用法 |
| --- | --- |
| `--year YYYY`、`--all`、`--days N`、`--since` / `--until` | 四种范围选一种。日期格式为 YYYY-MM-DD，含截止日。`--days` 按连续 N × 24 小时统计，活跃天数按本地日期去重 |
| `--web`、`--port N` | 本地预览只监听 127.0.0.1，端口默认 4321，被占用时自动换端口 |
| `--export FILE` | 导出 SVG，会覆盖同名文件 |
| `--json`、`--no-color` | 输出本地 JSON，或关闭终端颜色。JSON 可能含本地模型名称，请勿直接公开 |
| `--lang zh`、`--lang en` | 选择中文或英文，默认跟随系统 |
| `--help`、`--version` | 查看帮助或版本 |

## 上榜与撤榜

只有与榜单同年的年度小票默认选中上榜。如果你选了最近 7 天、全部历史或其他年份，榜单仍会收到本年度汇总，因此需要输入 `y` 确认。管道、CI、`--json` 和单独的 `--export` 默认不询问、不提交。`--no-submit` 也会关闭本地预览的榜单联网功能。

可以用 `--dry-run` 在本机核对将要上传的数字，或用 `--submit` 跳过上榜询问并提交。

```sh
npx token-carbon@latest --dry-run
npx token-carbon@latest --submit --web
```

- **范围**　与普通小票的筛选无关。榜单按 UTC 年份切换，客户端按该年的本地日历从年初统计至提交时。另一组为提交前 30 天，最早从年初开始。短期榜只展示最近 30 个 UTC 日期内提交且有相应用量的账号，显示各自提交时的汇总。
- **登录**　首次上榜需要交互终端和 GitHub 身份验证。浏览器授权不会请求仓库权限。SSH 或无图形环境可以加 `--device`。设备码流程会把 GitHub 访问令牌从客户端传到榜单服务，仅用于验证身份，双方不保存该令牌。
- **上传**　两组输入、输出、缓存读写 token，轮数、活跃天数，各工具的 token 和轮数。不发送对话、路径、项目名或模型名。服务端用统一系数重算用电量，无法核验自报用量。
- **公开**　公开接口可显示 GitHub 用户名和数字 ID、提交日期、总 token、估算用电、轮数、活跃天数和名次。网站还展示估算碳排和工具汇总。样本少时可能推断个人的工具用量。榜单展示前 100 条，同量并列。超过千人时，榜外用户可能没有精确名次。
- **保存和删除**　每个 GitHub 账号每个 UTC 日可提交一次，更新会覆盖上次记录，换机器也不会合并。跨年后旧记录退出榜单，保留至更新或撤榜。用同一账号在[我的战报](https://tokencarbon.si/#account)确认撤榜即可删除，缓存可能需要几分钟更新。已被他人保存的副本无法收回。

## 隐私与反馈

CLI 读取本地日志，不改写会话内容。SQLite 以只读模式打开数据库时可能创建 `-wal` 和 `-shm` 辅助文件。分享前请检查图片，尤其是带用户名的战报。

CLI 把榜单签名会话存到 `~/.token-carbon/session.json`，网页另存于当前浏览器。两者最长有效期一年。`npx token-carbon@latest --logout` 只清除本机 CLI 会话，网页退出需在网页操作。退出后榜单记录仍保留。

[反馈入口](https://tokencarbon.si/#feedback)只需 GitHub 登录，不必上榜。留言附带 GitHub 用户名、ID 和时间，仅维护者可见。每个账号保存一条，可更新或删除，最后更新 90 天后自动清理。请只提供版本、系统、工具名称和必要的复现步骤，不要粘贴日志、密钥或私人路径。

## 估算方法

下表为项目采用的**固定假设**。实际推理用电随模型、任务、硬件和机房变化。小票只适合趣味对比，不能用于精确计费或碳核算。

| 每千 token | 未缓存输入 | 输出 | 缓存读 | 缓存写 |
| --- | ---: | ---: | ---: | ---: |
| 设备用电 | 0.50 Wh | 3.00 Wh | 0.08 Wh | 0.55 Wh |

未缓存输入等于总输入减缓存读。总 token 等于输入加输出加缓存写，缓存读不重复计数。四项设备用电相加后乘 1.20 折算机房用电，每 kWh 按 410 g CO₂e 估算。烧开一壶 1.5 升水按 0.155 kWh 折算。

## 代码与许可

[GitHub 源码](https://github.com/Jasonzhu1207/token-carbon)采用 MIT 许可。想检查实际运行的 CLI，可以只下载 npm 压缩包，解压后查看 `bin`、`src` 和 `LICENSE`。

```sh
npm pack token-carbon@latest --ignore-scripts
```
