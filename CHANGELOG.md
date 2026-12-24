# Changelog

## 1.4.0

- Start both guides with `npx token-carbon@latest` and link directly to the public leaderboard.
- **Changed default.** At the interactive prompt for the current board year's annual receipt, press Enter to publish or type `n` to skip. A valid GitHub session allows immediate submission after confirmation. Other receipt periods still require a yes.
- Keep `--no-submit` and `--dry-run` local. Piped input, CI and standalone exports still skip submission by default.

## 1.3.0

- Count the current local year, honor local date boundaries and use one source scan for the receipt and both leaderboard summaries.
- Reduce Codex memory use, deduplicate archive and fork replays, stream DeepSeek Harness frames and identify unreadable sources.
- Require affirmative consent before upload. Keep `--no-submit` and `--dry-run` local. Show empty-history guidance and disclose the assumptions behind every receipt.
- Keep the local receipt on the selected period. Generate ranking cards from submitted totals, including a previous submission from another device.
- Reset boards by UTC year, expire outdated short-term entries and rank ties consistently. Clients that omit a season can only submit to the 2026 board.
- Add a bilingual landing page, example receipts, authenticated withdrawal and private feedback.
- Make OAuth exchange tickets single-use, limit request sizes and frequency, and coordinate snapshot writes across Worker instances.
- Add release checks covering the installed npm archive, SQLite migration, local Worker flow, web assets and production redirects.

## 1.2.1

Previous npm release. The matching source commit is `ca4b2bc`.
