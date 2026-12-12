# Leaderboard operations

The public site and API share one Worker. The npm package contains only the CLI, not this directory. Changes to the public site or API do not publish the npm package.

## Release verification

Run `npm run verify` from the repository root. This runs the Node suite, regenerates sample receipts in memory for comparison and exercises an offline installation of a new archive. To check an already packed file use `npm run check:package -- ./token-carbon-1.3.0.tgz`. Keep the exact archive in the repository root, outside Git. For this release the maintainer publishes that file manually. After publishing, run `npm run check:site -- --published`. It compares the public `latest` version, SHA-512 integrity and actual downloaded bytes with the local archive. If the registry is slow to update, recheck without republishing.

Use a new throwaway directory to test the Worker. Copy `leaderboard/{src,public,schema.sql,wrangler.jsonc}` plus the shared repository `src/` to matching paths. In the **copy** only, write `leaderboard/.dev.vars` with local test values for `SESSION_SECRET`, `GITHUB_CLIENT_ID=fake-client-id`, `GITHUB_CLIENT_SECRET=fake-client-secret`, `PUBLIC_ORIGIN=http://127.0.0.1:18982` and both `GITHUB_OAUTH_BASE` and `GITHUB_API_BASE` set to `http://127.0.0.1:8799`. Set `TOP_MIN_REFRESH_SEC` and `TIERS_MIN_REFRESH_SEC` to 0 there. Never reuse production secrets.

From the throwaway leaderboard directory, use Wrangler 4 with local bindings.

```sh
wrangler d1 execute token-carbon --local --file=./schema.sql
wrangler dev --local --ip 127.0.0.1 --port 18982 --no-infer-origin-from-routes
```

From the original repository in a second terminal, replace `LOCAL_TEST_SECRET` with the throwaway value. The E2E suite starts a fake GitHub service on loopback and expects an empty local database. Run it once per new database.

```sh
node tests/e2e-local.mjs http://127.0.0.1:18982 LOCAL_TEST_SECRET
npm run check:site -- http://127.0.0.1:18982
```

## Production changes

- Check the active deployment, D1 schema, D1 Time Travel bookmark, bindings and existing routes before changes. The required secrets are `GITHUB_CLIENT_SECRET` and `SESSION_SECRET`. Use the secret store and keep the existing values. Rotating the session key invalidates all existing sessions.
- A new database uses `schema.sql`. For an existing 1.2.1 database with `users.agents`, apply `migrations/0002_seasons.sql` exactly once, before the 1.3.0 Worker. If `users.season` exists, inspect the rest of that migration before rerunning any statement. Compare count totals with the old users table.
- The migration keeps the 2026 rows and old columns. Counters now follow inserts, updates and deletes via triggers. Do not manually decrement the legacy `meta.total_users` value. New code ignores it. A new season begins at January 1 UTC. Each account still has one row.
- In `leaderboard/` run `wrangler deploy --dry-run`, then deploy the tested commit with `wrangler deploy --keep-vars --message "token-carbon VERSION COMMIT"`. Neither the CLI release nor a GitHub push deploys the Worker automatically.
- In the repository root run `npm run check:site`. It checks the assets, browser script tags, HTTPS, sign-in and cancel redirects without authorizing, both time windows and the freshness of the snapshot. Check the scheduled event and repeat after a subsequent five-minute cron boundary.
- Cloudflare zone settings outside Wrangler include Always Use HTTPS and a proxied redirect-only www host. The single redirect preserves the path and query string and sends www to `https://tokencarbon.si`. A Configuration Rule disables automatic Web Analytics injection (`disable_rum`) on the apex and board hosts to keep the site compatible with its self-only script policy.

## Data and incidents

Public snapshots are versioned by UTC day. A D1 lease limits writes to once every three minutes. The scheduled event runs every five minutes and clears expired ticket and withdrawal digests and 90-day-old feedback. Public HTTP caches may hold a snapshot for two minutes, never past UTC midnight. Repeated submission replaces the prior row once per UTC day, up to 3,000 successful submissions daily across the service. The cap leaves room for index, session and counter writes. It is not a traffic guarantee.

Inspect Cloudflare Workers Issues and sampled logs for `api_failed`, `api_rejected` and `snapshot_failed`. Track 5xx rates and the age of `/api/top`. A rejection may be an expected same-day limit or invalid login. Keep query string redaction on. Do not share OAuth callback URLs, request bodies, access tokens, session files, database exports or feedback in issues.

Feedback is private. Check its volume with `SELECT COUNT(*) AS messages, MAX(updated_at) AS latest FROM feedback`. Use the authenticated D1 dashboard to review messages when needed. Never expose messages through public endpoints. Users can update or erase their own messages independently from their board entry.

For an issue introduced by a deployment, roll back the Worker to the last verified version and verify bindings and custom domains again. Leave additive columns and tables in place. A return to 1.2.1 would reintroduce legacy counters and window semantics and is unsuitable after 2026. Prefer rolling forward with a fix. D1 restoration affects entries created since the bookmark and is a separate recovery decision.
