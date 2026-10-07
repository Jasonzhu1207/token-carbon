# Vibe Carbon 🧾�?
> **A geeky carbon emission receipt & thermodynamics auditor for Vibe Coding**
> Accurately converts your AI token consumption into datacenter power (kWh), Joule heat (MJ), and CO2 equivalent emissions. Self-mockery, hard physics, and black humor.

[English](./README_EN.md) | [中文](./README.md)

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.0.0-green.svg)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0%20(Pure%20Native)-brightgreen.svg)]()

---

## 💡 Why Vibe Carbon?

In 2026, "Vibe Coding" took the software world by storm. We type prompt after prompt into the terminal, letting LLMs generate tens of thousands of lines of code.

Behind the scenes:
- **Datacenter fans scream for your off-by-one errors**;
- **Power plants burn coal just to produce syntax-broken JavaScript**;
- **Every time you click "Regenerate", pure Joule heat is vented into the atmosphere**.

`token-carbon` is a 100% local, zero-dependency, strictly read-only open-source CLI & Web utility. It inspects your local AI coding assistant logs, applies rigorous datacenter physics and the First Law of Thermodynamics, and prints a **Receiptify / GitHub-style retro thermal paper receipt**.

---

## �?Core Physics & Thermodynamic Model

Based on **EcoLogits v3** and the **IEA 2024 AI Energy Benchmark Report**, calibrated for modern AI inference clusters (NVIDIA H100/H200/B200):

1. **Per-Token Energy Constants**:
   - **Input Prompt ($k_{\text{in}}$)**: `0.50 Wh / 1k tokens` (Prefill matrix computation)
   - **Output Completion ($k_{\text{out}}$)**: `3.00 Wh / 1k tokens` (Autoregressive generation, limited by HBM memory bandwidth wall, ~6x higher than input)
   - **KV Cache Read Hit ($k_{\text{c\_read}}$)**: `0.08 Wh / 1k tokens` (Cache read dot-product only, zero re-computation)
   - **KV Cache Write ($k_{\text{c\_write}}$)**: `0.55 Wh / 1k tokens` (Cache serialization and state creation)
2. **Datacenter Cooling Overhead (PUE)**:
   - Modern hyperscale AI datacenter standard: $\text{PUE} = 1.20$.
   - Facility Total Power: $E_{\text{facility}} = E_{\text{it}} \times 1.20 \text{ (kWh)}$.
3. **Joule Heat Dissipation (1st Law of Thermodynamics)**:
   - $Q = E_{\text{facility}} \times 3,600,000\text{ J}$ ($1\text{ kWh} = 3.6\text{ MJ} = 860.42\text{ kcal}$).
4. **Carbon Footprint Equivalent**:
   - Global mixed grid carbon intensity: $410\text{ g CO}_2\text{e / kWh}$.
5. **Absurd Real-World Equivalencies**:
   - **Electric Kettles Boiled (1.5L)**: 20�?$\to$ 100�?at 90% thermal efficiency = $0.155\text{ kWh / kettle}$.
   - **Gasoline Car Road Trip**: 7.2 L/100km fuel consumption = $166.3\text{ g CO}_2\text{ / km}$.
   - **Airbus A320 Flight Distance**: Whole aircraft cruise burn = $9,040\text{ g CO}_2\text{ / km}$; Passenger share (150 seats) = $60.0\text{ g CO}_2\text{ / passenger-km}$.
   - **Mature Hardwood Tree Sequestration**: UN FAO baseline: $21.77\text{ kg CO}_2\text{ / tree-year}$ ($59.64\text{ g / day}$).
   - **Smartphone Full Charges**: 4500mAh battery at 3.85V and 80% charger efficiency = $0.0216\text{ kWh / charge}$.
   - **KV Cache VIP Discount**: Power and carbon saved compared to cold-start re-computation.

---

## 🛠�?Supported Data Sources

- 🟢 **Codex CLI / IDE**: `~/.codex/sessions/**` & `archived_sessions` (consecutive `last_token_usage` deduplication)
- 🟢 **Claude Code**: `~/.claude/projects/**` (strict deduplication by `message.id` to prevent thinking/text duplicates)
- 🟢 **OpenCode**: `~/.local/share/opencode/opencode.db` (parses assistant message token metrics)
- 🟢 **Google Antigravity**: `~/.gemini/antigravity/conversations/*.db` (zero-dependency native Protobuf step decoding)
- 🟢 **CC-Switch**: `~/.cc-switch/cc-switch.db` (SQLite sub-millisecond query with cross-collector deduplication)
- 🟢 **Grok Build**: `~/.grok` (safe fallback)

---

## 🚀 Quick Start

No installation or compilation needed. Zero npm dependencies (built on Node.js 22/25 native `node:sqlite` and `node:http`):

```bash
# Run directly via npx (defaults to current year receipt)
npx token-carbon

# Launch the interactive Web receipt poster in browser
npx token-carbon --web

# Export high-res vector SVG receipt
npx token-carbon --export ./receipt.svg
```

---

## ⏱️ Unified Time Range Filters

Applies consistently across all collectors:

```bash
# Default: Current year (Jan 1st to now)
npx token-carbon

# All time history
npx token-carbon --all
# or
npx token-carbon -a

# Last N days (e.g. last 7 days / 30 days)
npx token-carbon --days 7
npx token-carbon --days 30

# Custom date range
npx token-carbon --since 2026-06-01 --until 2026-09-01

# Specific calendar year
npx token-carbon --year 2026
```

---

## 🌐 CLI Options Reference

| Option | Shorthand | Description |
| :--- | :--- | :--- |
| `--web` | `-w` | Launch lightweight local HTTP server and open browser |
| `--export <file>` | `--svg` | Export receipt as vector SVG |
| `--json` | - | Output structured JSON data for scripting / piping |
| `--lang <zh\|en>` | `-l` | Set receipt language (defaults to system locale) |
| `--all` | `-a` | Collect all history |
| `--days <N>` | `-d` | Filter by last N days |
| `--since <date>` | - | Start date (YYYY-MM-DD) |
| `--until <date>` | - | End date (YYYY-MM-DD) |
| `--year <YYYY>` | `-y` | Specific year |
| `--no-color` | - | Disable ANSI escape codes in terminal |
| `--help` | `-h` | Show help manual |

---

## 🧾 Sample Receipt (English Terminal Output)

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

              VIBE CODING CARBON RECEIPT              
          Datacenter Karma Liquidation Dept.          
======================================================

ORDER #:                                   VC-9B7C1A69
PERIOD:                                      Year 2026
PRINTED AT:                        2026-10-07 13:30:46
OPERATOR:                   You, Staring at the Cursor
------------------------------------------------------
ITEM                               TOKENS      ENERGY
------------------------------------------------------
Input (Prefill)               318,219,567  159.11 kWh
Output (Completion)            21,698,138   65.09 kWh
Cache Read Hit              2,268,684,000  181.49 kWh
------------------------------------------------------
TOTAL EFFECTIVE COMPUTE TOKENS    2,608,601,705 TOKENS

         --- THERMODYNAMICS & POWER BILL ---          
Bare IT Compute Energy                     405.699 kWh
Facility Total Power (PUE 1.2)             486.839 kWh
Joule Heat Exhausted (1st Law)              1752.62 MJ
Equivalent Heat (Food Calories)          418886.2 kcal
Carbon Footprint (Grid 410g/kWh)       199.604 kg CO2e

       --- ABSURD REAL-WORLD EQUIVALENCIES ---        
· Electric Kettles Boiled (1.5L):          3140.9 pots
    (enough instant ramen for weeks)
· Gasoline Car Road Trip:                   1200.26 km
    (pure tailpipe emissions)
· Airbus A320 Full Aircraft Thrust:           22.08 km
    (fuel burn displacement)
· Airbus A320 Passenger Flight:             3326.73 km
    (shared across 150 seats)
· Mature Hardwood Tree Work:          9.169 tree-years
    (these trees died for your stack trace)
· Smartphone Full Charges:              22,539 charges
· KV Cache VIP Savings:                   1143.417 kWh
    (promptly incinerated by your retry button)

        --- EMISSION CONTRIBUTORS BY TOOL ---         
Codex CLI / IDE (18363 turns)    2,449,674,386 (93.9%)
Claude Code (23 turns)                   15,863 (0.0%)
OpenCode (13 turns)                      56,366 (0.0%)
Google Antigravity (14919 turns)    158,855,090 (6.1%)

------------------------------------------------------
                [ Human GPU Cremator ]                
  You don't breathe oxygen; you breathe Jensen Huang
  's laughter and polar bear tears. Please show merc
  y to the municipal power grid.
------------------------------------------------------

    ||| | | |||||| | ||| |||| | ||||| ||| | |||| |    
                     VC-9B7C1A69                      

* Numbers are estimates for self-mockery and sharing *
THANK YOU FOR VIBING WITH US · PLEASE RECYCLE THIS THERMAL PAPER

·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.
```

---

## 🔒 Privacy & Safety Guardrails

- **100% Read-Only**: Opens host system directories (`~/.codex`, `~/.claude`, `~/.gemini`, `~/.local`, `~/.cc-switch`) strictly with OS read-only handles. Never writes, modifies, deletes, or creates temporary files outside the repository.
- **Local Compute**: All token calculations and physics evaluations are done in local memory. Never uploads your session data to external servers.

---

## ⚖️ Disclaimer

> **Numbers are estimates for self-mockery and sharing.**
> Real-world datacenter energy consumption varies with geographic location, seasonal climate, cooling PUE, Power Purchase Agreements (PPA), and model quantization architectures. Keep calm and vibe on.
