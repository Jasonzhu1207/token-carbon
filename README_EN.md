# token-carbon

Turns the token usage of your local AI coding tools into kWh and CO2, and prints it as a thermal receipt.

[中文](./README.md)

```
.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.·°·.

             VIBE CODING CARBON FOOTPRINT
======================================================

ORDER #:                                   VC-EDF3D9A0
PERIOD:                                      Year 2026
------------------------------------------------------
ITEM                               TOKENS      ENERGY
------------------------------------------------------
Input                         322,922,428  161.46 kWh
Output                         22,291,553   66.87 kWh
Cache Hit                   3,646,967,171  291.76 kWh
Cache Write                     2,321,673    1.28 kWh
------------------------------------------------------
TOTAL EFFECTIVE COMPUTE TOKENS    3,992,181,152 TOKENS

                  --- POWER BILL ---
Facility Total Power                       625.644 kWh
Carbon Footprint                       256.514 kg CO2e
...
```

Needs Node.js 22 or newer. No npm dependencies.

```bash
npx token-carbon            # current year by default
npx token-carbon --web      # open the poster in a browser, save as PNG / SVG
npx token-carbon --all      # everything
npx token-carbon --days 30  # last 30 days
```

## What it reads

Session logs that already exist on your machine, opened read-only:

| Tool | Location |
| :-- | :-- |
| Codex CLI / IDE | `~/.codex/sessions`, `archived_sessions` |
| Claude Code | `~/.claude/projects` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Google Antigravity | `~/.gemini/antigravity/conversations` |
| CC-Switch | `~/.cc-switch/cc-switch.db` |
| Grok Build | `~/.grok` |

Messages recorded by more than one tool are de-duplicated.

## Options

| Option | Description |
| :-- | :-- |
| `-a, --all` | All history |
| `-d, --days <N>` | Last N days |
| `--since <date>` / `--until <date>` | Date range, YYYY-MM-DD |
| `-y, --year <YYYY>` | A specific year |
| `-w, --web` | Local web preview |
| `--export <file>` | Export SVG |
| `--json` | Print JSON |
| `-l, --lang <zh\|en>` | Language, follows the system by default |
| `--no-color` | Disable colors |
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

The board is at https://token-carbon.jasonzhu081207.workers.dev . It is **optional**, and nothing is uploaded by default.

In an interactive terminal, after the receipt you get two questions, and pressing Enter means yes: join the leaderboard, and open the web poster.

- The first time, you sign in with GitHub in the browser: the terminal opens a page, you click Authorize and go back. No code to copy. No permissions are requested; it only proves who you are. The GitHub token is used once on the server to look up your username, then discarded. It is never stored and never sent to your machine.
- Over SSH, in CI, on a machine without a display, or if the browser sign-in fails or times out, it falls back to device-code login automatically (enter the code shown in the terminal at github.com/login/device). `--device` forces it.
- The only file written locally is `~/.token-carbon/session.json`, a signed session issued by the service, valid for one year, good only for submitting your own numbers. `--logout` deletes it.
- Only aggregates are uploaded, in two groups (all time and last 30 days): input, output and cache read/write token counts, number of turns, active days. No conversation content, file paths, project names or model names. `--dry-run` prints exactly what would be sent, without sending it.
- One submission per account per UTC day. Resubmitting overwrites, it does not add up.
- The numbers are self-reported and the server cannot verify them. Obvious fakes are removed by hand and the account is banned.
- With pipes, CI, `--json` or `--export` it never asks and never uploads. `--no-submit` keeps everything local.

The backend is Cloudflare Workers + D1 + KV, in [leaderboard/](leaderboard/), and fits in the free tier. To run your own: create a GitHub OAuth App (callback URL `https://<your-domain>/api/auth/callback`, Enable Device Flow), put its client ID in [src/leaderboard/client.mjs](src/leaderboard/client.mjs) and [leaderboard/wrangler.jsonc](leaderboard/wrangler.jsonc), store the secrets with `wrangler secret put GITHUB_CLIENT_SECRET` and `wrangler secret put SESSION_SECRET`, and set the `TOKEN_CARBON_API` environment variable to point at your service.

## Privacy

- Your session data is only read, never modified or deleted.
- All counting and conversion happens locally.
- Apart from the leaderboard above (which needs your consent), there are no network requests.

## Development

```bash
npm test
```

## License

MIT
