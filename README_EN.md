<p align="center">
  <img src="./assets/logo-128.png" width="84" height="84" alt="token-carbon logo" />
</p>

<h1 align="center">token-carbon</h1>

<p align="center">
  Turns the token usage of your local AI coding tools into kWh and CO2, and prints it as a thermal receipt.
</p>

<p align="center">
  <a href="./README.md">中文</a> ·
  <a href="https://tokencarbon.si">Live Leaderboard (tokencarbon.si)</a> ·
  <a href="https://www.npmjs.com/package/token-carbon">npm</a>
</p>

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

             VIBE CODING CARBON FOOTPRINT
======================================================

ORDER #:                                   VC-EEAEF347
PERIOD:                                      Year 2026
PRINTED:                           2026-10-11 18:58:17
CASHIER:                                your Enter key
------------------------------------------------------
ITEM                               TOKENS      ENERGY
------------------------------------------------------
Input                         324,799,226  162.40 kWh
Output                         22,423,993   67.27 kWh
Cache read                  3,651,444,694  292.12 kWh
Cache write                     5,775,038    3.18 kWh
------------------------------------------------------
TOTAL                             4,004,442,951 TOKENS

                  --- POWER BILL ---
IT load                                    524.963 kWh
Facility total (incl. cooling)             629.956 kWh
Waste heat                                  2267.84 MJ
In food calories                         542027.5 kcal
Carbon                                 258.282 kg CO2e

                --- IN OTHER UNITS ---
· Water boiled (1.5 L):                 4064.2 kettles
...
```

Requires **Node.js 22.15 or newer** (for built-in unflagged `node:sqlite` and `.zst` log decompression). Zero npm dependencies.

```bash
npx token-carbon
```

Run directly: prints the thermal receipt in your terminal, then prompts whether to join the leaderboard and open the browser poster workbench (press Enter to confirm). The local web workbench includes both the thermal receipt and a shareable ranking card with PNG / SVG download and clipboard copy.

## What it reads

Pure standalone local collection across 7 tools. Opens original session logs that already exist on your machine, read-only:

| Tool | Local Log Location |
| :-- | :-- |
| Codex CLI / IDE | `~/.codex/sessions`, `archived_sessions` |
| Claude Code | `~/.claude/projects` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Google Antigravity | `~/.gemini/antigravity/conversations`, `antigravity-ide/conversations` |
| Grok Build | `~/.grok/sessions`, `archived_sessions` (or `$GROK_HOME`) |
| DeepSeek Harness | `~/.dsh/sessions` (or `$DSH_HOME`) |
| Devin | `~/.local/share/devin/cli/sessions.db` (or `$DEVIN_HOME`) |

## Options

| Option | Description |
| :-- | :-- |
| `-a, --all` | All history |
| `-d, --days <N>` | Last N days |
| `--since <date>` / `--until <date>` | Date range, YYYY-MM-DD |
| `-y, --year <YYYY>` | A specific year |
| `-w, --web` | Open the poster workbench in a browser (`127.0.0.1` only), save PNG / SVG |
| `-p, --port <port>` | Port for `--web` preview (default `4321`) |
| `--export <file>` | Export SVG |
| `--json` | Print JSON |
| `-l, --lang <zh\|en>` | Language, follows the system by default |
| `--no-color` | Disable colors |
| `-v, --version` | Print version |
| `-h, --help` | Show help |
| `--submit` / `--no-submit` / `--dry-run` / `--device` / `--logout` | Leaderboard, see below |

## How the numbers are computed

A rough estimate. The coefficients come from public inference-energy studies (EcoLogits, the IEA AI energy report) and assume modern GPU clusters. See [src/engine/physics.mjs](src/engine/physics.mjs).

| Item | Coefficient |
| :-- | :-- |
| Uncached input | 0.50 Wh / 1k tokens |
| Output | 3.00 Wh / 1k tokens |
| Cache read | 0.08 Wh / 1k tokens |
| Cache write | 0.55 Wh / 1k tokens |
| PUE | 1.20 |
| Grid carbon intensity | 410 g CO2e / kWh |

IT energy times PUE gives facility energy; times 410 g/kWh gives emissions. The kettle, car and airliner conversions live in [src/engine/equivalents.mjs](src/engine/equivalents.mjs).

The real figure depends on the model, the data center and its power mix, and can be off by an order of magnitude. Treat it as a toy.

## Leaderboard

The board is at https://tokencarbon.si (featuring 2026 annual & 30-day boards, 7-tool popularity tiers, and shareable ranking tickets). It's **optional**, and nothing is uploaded without asking first.

In an interactive terminal the receipt is followed by two prompts: join the leaderboard, and open the poster in a browser. Enter means yes to both.

- The first time, you sign in with GitHub in the browser: the terminal opens a page, you click Authorize and go back. No code to copy. No permissions are requested; it only checks who you are. The GitHub token is used once on the server to look up your username, then thrown away. It's never stored and never sent to your machine.
- Over SSH, on a machine without a display, or if browser sign-in fails or times out, it falls back to a device code automatically (open github.com/login/device and enter the code shown in the terminal). `--device` forces it. In this mode the GitHub token passes through your machine on its way to the service and is not saved locally.
- The only file written locally is `~/.token-carbon/session.json`, a signed session issued by the service, valid for one year, good only for submitting your own numbers. `--logout` deletes it; numbers already on the board stay there.
- Only a few totals are uploaded, in two groups (the year 2026 and the last 30 days): input, output and cache read/write token counts, number of turns, active days, plus token and turn counts per tool (Codex, Claude Code, etc.). No conversations, file paths, project names or model names. `--dry-run` prints exactly what would be sent, without sending it.
- One submission per account per UTC day. A later one replaces your previous numbers instead of adding to them.
- The numbers are self-reported and the server can't verify them. Obvious fakes get removed by hand and the account banned.
- In non-interactive environments (pipes, CI, `--json`, `--export`), it will not prompt. Use `--no-submit` to skip prompts and guarantee strictly offline local execution.

## Privacy

- Your session data is only read, never modified or deleted.
- All counting and conversion happens locally.
- The `--web` preview server binds strictly to `127.0.0.1` loopback and never exposes session tokens on local endpoints.
- Terminal receipts and `--no-submit` make zero network requests. Opening `--web` without submitting does not auto-fetch remote leaderboard data or remote avatars; network calls to `tokencarbon.si` happen only if you choose to submit or click to load the live Top 10 preview.

## Development

```bash
npm test
npm run diagnose
```

## License

MIT
