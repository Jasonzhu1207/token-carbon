# Token Carbon

How much electricity did your AI coding tools use this year? Print a receipt with your local token counts, estimated energy, emissions and favorite tools.

[Website](https://tokencarbon.si/?lang=en) · [Sample receipt](https://tokencarbon.si/sample-en.svg) · [Privacy and withdrawal](https://tokencarbon.si/?lang=en#privacy) · [Feedback](https://tokencarbon.si/?lang=en#feedback) · [中文说明](https://tokencarbon.si/?lang=zh#guide)

## Start locally

On the computer where you use your coding tools, install [Node.js](https://nodejs.org/en/download) **22.15.0 or newer**. Open a terminal and run the following command.

```sh
npx token-carbon@latest --no-submit --web
```

npx may contact npm to download the package and ask you to confirm the install. The CLI has no runtime npm dependencies. This command needs no sign-in and does not upload usage. Save a PNG, download an SVG or copy the image from your local preview. Press `Ctrl+C` in the terminal when finished.

## What gets counted

The default period is your current local calendar year. Only readable local logs with token counts contribute. Deleted or cloud-only history, changes to file formats and custom data paths can leave gaps. Cursor and GitHub Copilot are currently unsupported.

| Tool | Default location or root override |
| --- | --- |
| Codex CLI / IDE | `~/.codex/sessions` and `archived_sessions`, or `CODEX_HOME` |
| Claude Code | `~/.claude/projects` and `~/.claude/sessions` |
| OpenCode | `~/.local/share/opencode/opencode.db` |
| Antigravity | `~/.gemini/antigravity/conversations` and `~/.gemini/antigravity-ide/conversations` |
| Grok Build | `~/.grok/sessions` and `archived_sessions`, or `GROK_HOME` |
| DeepSeek Harness | `~/.dsh/sessions`, or `DSH_HOME` |
| Devin | `~/.local/share/devin/cli/sessions.db`, Windows AppData or `DEVIN_HOME` |

If the result is empty, check the computer, OS account and data directories. Try all dates. A warning about an unreadable source means the result may be incomplete.

```sh
npx token-carbon@latest --all --no-submit --web
npx token-carbon@latest --days 7 --no-submit --web
npx token-carbon@latest --since 2026-03-01 --until 2026-03-31 --export march.svg
```

| Option | Effect |
| --- | --- |
| `--year YYYY`, `--all`, `--days N`, `--since` / `--until` | Choose one period. Dates use YYYY-MM-DD and include the end date. `--days` covers N × 24 hours. Active days count distinct local dates |
| `--web`, `--port N` | Serve the local workbench on 127.0.0.1. The default port is 4321, with an automatic fallback if busy |
| `--export FILE` | Write an SVG, overwriting an existing file with the same name |
| `--json`, `--no-color` | Print local JSON or turn off terminal colors. JSON may include model names. Review it before sharing |
| `--lang zh`, `--lang en` | Choose Chinese or English. Defaults to system language |
| `--help`, `--version` | Print help or version |

## Optional public board

Starting with version 1.3.0, pressing Enter skips the submission prompt. Submitting requires an explicit yes or `--submit`. Piped input, CI, `--json` and ordinary SVG exports skip the prompt. `--no-submit` also disables board requests in the preview.

The first command below previews your payload locally. The second submits it.

```sh
npx token-carbon@latest --dry-run
npx token-carbon@latest --submit --web
```

- **Periods.** Receipt filters do not affect board submissions. The board year changes on January 1 UTC. The CLI counts from the start of that local calendar year through submission. A second summary covers the preceding 30 days, capped at the start of that year. The short-term board shows positive usage from entries submitted in the last 30 UTC dates. Each entry reflects its own submission date.
- **Sign-in.** First use requires an interactive terminal and GitHub. Browser sign-in requests no repository access. Use `--device` over SSH or without a graphical desktop. In device mode the CLI forwards the GitHub access token to the board service to verify identity. Neither stores that token.
- **Submission.** Both summaries include input, output, cache read and write tokens, turns, active days and per-tool tokens and turns. No conversations, paths, project names or model names are sent. The service recalculates energy from these self-reported numbers.
- **Public fields.** The public API can show your GitHub username and numeric ID, submission date, token total, estimated energy, turns, active days and rank. The site also displays estimated emissions and aggregate tool use. Small samples can reveal individual tool use. Equal values share a rank. Lists show at most 100 entries. Above 1,000 participants, exact positions may be unavailable beyond the top 100.
- **Updates and removal.** Each GitHub account can submit once per UTC day. Updates replace the previous record, including from another machine. Previous years disappear from the public board. Your latest record stays until replaced or withdrawn. Sign in to [My receipt](https://tokencarbon.si/?lang=en#account) to remove it. Public caches may need a few minutes to refresh. Previously shared copies cannot be recalled.

## Privacy and feedback

The CLI reads local logs without editing session records. Opening a SQLite database in read-only mode may create `-wal` and `-shm` sidecar files. Check your images before sharing, particularly ranking receipts that show your GitHub handle.

The CLI keeps a signed board session in `~/.token-carbon/session.json`. The website stores a separate session in your browser. Sessions last up to one year. `npx token-carbon@latest --logout` removes the CLI session only. Sign out separately on the website. Signing out leaves your entry on the board.

[Send feedback](https://tokencarbon.si/?lang=en#feedback) after signing in with GitHub. No board entry is required. The maintainer can see your message, GitHub username, ID and timestamp. Each account can update or delete one message. It expires 90 days after the last update. Include OS, versions and reproduction steps. Please omit logs, credentials and private paths.

## How estimates work

The project uses **fixed assumptions** for illustration. Model, task, hardware and data center all affect actual energy use. These estimates are unsuitable for billing or carbon accounting.

| Per 1,000 tokens | Uncached input | Output | Cache read | Cache write |
| --- | ---: | ---: | ---: | ---: |
| IT energy | 0.50 Wh | 3.00 Wh | 0.08 Wh | 0.55 Wh |

Input already includes cache reads. Subtract reads to get uncached input. Total tokens equal input plus output plus cache writes. Multiply combined IT energy by 1.20 for facility energy and apply 410 g CO₂e per kWh. A 1.5 L kettle uses an assumed 0.155 kWh.

## Source and license

MIT. To inspect the CLI before running it, download the archive and read `bin`, `src` and `LICENSE`.

```sh
npm pack token-carbon@latest --ignore-scripts
```
