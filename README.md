# Vibe Carbon 🧾⚡

> **程序员 Vibe Coding 碳足迹结算与年度热敏小票**
> 将你的 AI Token 消耗，精确折算为智算中心电量、焦耳热与碳排放当量。自嘲、硬核物理学、黑色幽默。

[中文](./README.md) | [English](./README_EN.md)

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.0.0-green.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0%20(Pure%20Native)-brightgreen.svg)]()

---

## 💡 为什么需要 Vibe Carbon？

2026 年，"Vibe Coding" 席卷全球开发者生态。我们在终端里敲下一个又一个 Prompt，让大语言模型生成几万行代码。
但在狂欢的背后：
- **智算中心的风扇在为你尖叫**；
- **发电厂的煤被烧成了带有语法错误的 JavaScript**；
- **每一次「请重试」，都在向大气中喷射真实的焦耳热**。

`vibe-carbon` 是一款完全本地运行、零外部依赖、100% 只读探测的开源 CLI 与 Web 工具。它深入你本机的 AI 编程助手历史记录，以严格的数据中心物理模型和热力学第一定律，生成一张像 **Receiptify / GitHub 年度账单** 风格的复古热敏纸小票。

---

## ⚡ 核心物理与热力学模型

参考 **EcoLogits v3** 与 **IEA 2024 AI 能耗基准报告**，以现代大模型推理集群（H100/H200/B200 等）混合能效建模：

1. **单 Token 能耗常数**:
   - **输入 Prompt ($k_{\text{in}}$)**: `0.50 Wh / 1k tokens` (Prefill 矩阵计算)
   - **输出 Completion ($k_{\text{out}}$)**: `3.00 Wh / 1k tokens` (逐字生成，受限于 HBM 访存带宽墙，约为输入的 6 倍)
   - **KV Cache 命中读取 ($k_{\text{c\_read}}$)**: `0.08 Wh / 1k tokens` (仅有点积无重算)
   - **KV Cache 写入创建 ($k_{\text{c\_write}}$)**: `0.55 Wh / 1k tokens` (序列化与状态创建)
2. **智算中心制冷开销 (PUE)**:
   - 标称超大规模绿色智算中心 $\text{PUE} = 1.20$。
   - 设施总能耗: $E_{\text{facility}} = E_{\text{it}} \times 1.20 \text{ (kWh)}$。
3. **焦耳热耗散 (热力学第一定律)**:
   - $Q = E_{\text{facility}} \times 3,600,000\text{ J}$ ($1\text{ kWh} = 3.6\text{ MJ} = 860.42\text{ kcal}$)。
4. **碳排放当量**:
   - 全球混合电网碳排因子: $410\text{ g CO}_2\text{e / kWh}$。
5. **现实生活荒谬等价物**:
   - **电水壶烧水 (1.5L)**: 水温 20℃ $\to$ 100℃，效率 90%，耗电 $0.155\text{ kWh / 壶}$。
   - **燃油车狂飙里程**: 标称油耗 7.2 L/100km，每公里碳排 $166.3\text{ g CO}_2$。
   - **空客 A320 航程**: 整机巡航碳排 $9,040\text{ g CO}_2\text{/km}$；单客均摊 $60.0\text{ g CO}_2\text{/人·公里}$。
   - **成年阔叶树固碳**: 联合国粮农组织基准，一棵成年阔叶树年净固碳 $21.77\text{ kg CO}_2$。
   - **手机充满电**: 4500mAh 电池折算 $0.0216\text{ kWh / 次}$。
   - **KV Cache VIP 羊毛**: 相比冷启动重算节省的电力与碳排放。

---

## 🛠️ 支持的工具数据源

- 🟢 **Codex CLI / IDE**: `~/.codex/sessions/**` 与 `archived_sessions` (智能去重 `last_token_usage`)
- 🟢 **Claude Code**: `~/.claude/projects/**` (基于 `message.id` 严密排重)
- 🟢 **OpenCode**: `~/.local/share/opencode/opencode.db` (解析 assistant 消息)
- 🟢 **Google Antigravity**: `~/.gemini/antigravity/conversations/*.db` (原生 Protobuf 步骤解码)
- 🟢 **CC-Switch**: `~/.cc-switch/cc-switch.db` (SQLite 毫秒直取与跨源协同排重)
- 🟢 **Grok Build**: `~/.grok` (安全回退兼容)

---

## 🚀 快速上手 (Quick Start)

运行无需预先编译，零外部 npm 依赖（基于 Node.js 22/25 原生自带的 `node:sqlite` 与 `node:http`）：

```bash
# 直接通过 npx 运行 (默认打印当前年度小票)
npx vibe-carbon

# 启动 Web 预览海报并在浏览器中打开
npx vibe-carbon --web

# 导出高清矢量 SVG 图片
npx vibe-carbon --export ./receipt.svg
```

---

## ⏱️ 统一时间范围过滤 (Time Range Filters)

对所有已接入的 Collector 统一生效：

```bash
# 默认：当前年度 (当年 1月1日至今)
npx vibe-carbon

# 统计全部历史会话
npx vibe-carbon --all
# 或
npx vibe-carbon -a

# 统计最近 N 天 (如最近 7 天 / 30 天)
npx vibe-carbon --days 7
npx vibe-carbon --days 30

# 指定时间区间
npx vibe-carbon --since 2026-06-01 --until 2026-09-01

# 指定特定年份
npx vibe-carbon --year 2026
```

---

## 🌐 命令行选项一览 (CLI Options)

| 参数 | 缩写 | 说明 |
| :--- | :--- | :--- |
| `--web` | `-w` | 启动本地极轻量 Web 服务并在浏览器中展示高清海报 |
| `--export <file>` | `--svg` | 将小票无损导出为 SVG 矢量图 |
| `--json` | - | 输出原始聚合 JSON 数据，方便脚本管道二次消费 |
| `--lang <zh\|en>` | `-l` | 切换文案语言（默认自动匹配操作系统语言） |
| `--all` | `-a` | 统计所有历史记录 |
| `--days <N>` | `-d` | 统计最近 N 天 |
| `--since <date>` | - | 起始日期 (YYYY-MM-DD) |
| `--until <date>` | - | 截止日期 (YYYY-MM-DD) |
| `--year <YYYY>` | `-y` | 指定年份 |
| `--no-color` | - | 禁用终端 ANSI 彩色转义码 |
| `--help` | `-h` | 查看帮助手册 |

---

## 🧾 小票预览示例 (ASCII Thermal Receipt)

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

              VIBE CODING 碳足迹结算小票              
                智算中心电子功德结算处                
======================================================

结算单号:                                  VC-9B7BDDC0
统计周期:                                    2026 年度
打印时间:                          2026-10-07 13:30:02
操作员:                                 键盘前发呆的你
------------------------------------------------------
项目                                 用量    能耗折算
------------------------------------------------------
输入 (Prefill冷启动)          318,206,521  159.10 kWh
输出 (Completion生成)          21,695,655   65.09 kWh
Cache命中 (VIP折扣)         2,268,684,000  181.49 kWh
------------------------------------------------------
合计有效消耗 Tokens               2,608,586,176 TOKENS

             --- 物理热力学与电网账单 ---             
IT 芯片纯耗电                              405.685 kWh
设施总耗电 (含散热 PUE 1.2)                486.822 kWh
释放焦耳热 (热力学第一定律)                 1752.56 MJ
等效热量消耗                             418871.8 kcal
碳排放当量 (混合电网 410g/kWh)         199.597 kg CO2e

             --- 现实生活荒谬等价换算 ---             
· 烧开 1.5L 电水壶:                          3140.8 壶
    (够全工位吃几箱老坛酸菜泡面)
· 家用燃油车自驾:                           1200.22 km
    (纯正尾气排放距离)
· 空客 A320 整机推进:                         22.08 km
    (航油燃烧等价位移)
· 空客 A320 单客出行:                       3326.62 km
    (150人均摊等价飞行里程)
· 成年阔叶树固碳工时:                      9.168 棵·年
    (这几棵树今年算是白长了)
· 手机从零充满电:                            22,538 次
· KV Cache VIP 羊毛省电:                  1143.417 kWh
    (省下的电又被重试给倒扣回去了)

                --- 工具排碳贡献榜 ---                
Codex CLI / IDE (18363 turns)    2,449,674,386 (93.9%)
Claude Code (23 turns)                   15,863 (0.0%)
OpenCode (13 turns)                      56,366 (0.0%)
Google Antigravity (14916 turns)    158,839,561 (6.1%)

------------------------------------------------------
            [ 人形显卡粉碎机 & 暖化推手 ]             
  你呼出的不是二氧化碳，是黄仁勋的笑声和北极熊绝望的
  叹息。放过电网吧，它快要承受不起你的 Vibe 了。
------------------------------------------------------

    ||| | | |||||| | ||| |||| | ||||| ||| | |||| |    
                     VC-9B7BDDC0                      

            * 数字为估算，仅供自嘲与传播 *            
      感谢光临赛博炼铁厂 · 请随手保存并嘲笑队友       

·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.
```

---

## 🔒 隐私与安全承诺 (Safety Guardrails)

- **100% 只读**: 本工具对宿主机目录（`~/.codex`、`~/.claude`、`~/.gemini`、`~/.local`、`~/.cc-switch` 等）均使用操作系统只读模式打开，绝不产生写入、修改、删除或临时文件。
- **本地纯算**: 所有 Token 统计与物理换算均在本地内存完成，绝不向任何第三方服务器上传您的会话内容或统计结果。

---

## ⚖️ 免责声明

> **数字为估算，仅供自嘲与传播。**
> 实际能耗受数据中心地理位置、实时气温、PUE、PPA 绿电采购协议及各家模型架构量化精度等因素影响。请放平心态，继续快乐 Vibe Coding。
