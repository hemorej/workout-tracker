# infra — sprocket.jerome-arfouche.ca

Production runs on the shared DigitalOcean droplet described in
`~/Code/util/infra/` (OS, nginx globals, backups, restore). This directory is
everything specific to this app. Facts as of 2026-10-23.

## Where it lives

| | |
|---|---|
| Domain | `sprocket.jerome-arfouche.ca` (`www.` → apex, port 80 → https) |
| Stack | Nuxt 4 / Nitro (`node server/index.mjs`) behind nginx, PostgreSQL (`sprocketdb`) |
| Process | supervisor program `daemon-912439`, `user=forge`, **port 8000**, log `/home/forge/.forge/daemon-912439.log` |
| Site root | `/home/forge/sprocket/current/` → `releases/<id>/`, 4 releases kept; nginx serves `current/.output/public` and proxies the rest to `0.0.0.0:8000` |
| TLS | Let's Encrypt via Forge, renewed Sat 11:44 (`/root/.letsencrypt-renew/3562617`) — moves to certbot in the next step |
| Node | 26.x (`package.json` engines, CI, and the server's v26.12.1) |

## Files here

| File | Purpose | Applied how |
|---|---|---|
| `deploy.conf`, `secrets.list` | Settings for `/usr/local/bin/deploy` (`/etc/deploy/apps/sprocket.conf`), including the migration step; the keys of the DO secret `sprocket` | By hand (root); `./snapshot.sh` flags drift |
| `nginx.conf` | The vhost (`/etc/nginx/sites-available/sprocket.jerome-arfouche.ca`) | By hand; `./snapshot.sh` flags drift |
| `supervisord.conf` | The Nitro daemon (`/etc/supervisor/conf.d/daemon-912439.conf`) | By hand (`supervisorctl reread && update`); `./snapshot.sh` flags drift |
| `postgres.sql` | One-time role/database grants (run as `postgres`; set the password) | By hand |
| `forge-conf/` | Forge-generated includes, read-only reference. `site.conf` holds the `proxy_pass http://0.0.0.0:8000`, headers and the `.`-file deny rule | Refreshed by `./snapshot.sh` — except `before/ssl_redirect.conf`, hand-edited to `include snippets/http-redirect.conf` (bot rules before the 80 → 443 redirect), so it is a `check` file: Forge may regenerate it, re-apply if `./snapshot.sh` shows DRIFT |
| `zwift-workout-mirror.plist.example`, `zwift-ride-uploader.plist.example` | launchd agents for the two **Mac-side** Zwift daemons that call this server | Copied to `~/Library/LaunchAgents/` (not on the droplet) |
| `crontab` | The nightly segment reconcile job | `crontab -e` as `forge` (keep the other lines) |
| `env.example` | Names of the variables in the server-side `.env` | — |
| `manifest`, `snapshot.sh` | What to compare with the server, and the script | `./snapshot.sh` |

## Server layout

```
/home/forge/sprocket/
  .env                       rendered by the deploy from the DO secret `sprocket` (0600)
  storage/
    fit-files/               raw FIT files (NUXT_FIT_STORAGE_DIR, absolute path)
    zwift-archive/
  current -> releases/<id>
  releases/<id>/
    .env -> ../../.env
    .output/                 self-contained Nitro bundle, built on the CI runner
    drizzle/, migrate.cjs    migrations and their single-file runner
```

Nothing from the volume is used. **`storage/` exists only on this droplet** (and its backups).

Change a secret with `doctl secrets set sprocket --region tor1 --value KEY=value` (never `update --replace`, it drops
the other keys), then run the CI workflow on `main` (Actions → CI → Run workflow).

**The build sees no secrets.** `nuxt.config.ts` reads names such as `DATABASE_URL` while building; on the server the
app gets them only through their `NUXT_` names, so a new `runtimeConfig` value needs its `NUXT_` key in the secret and in
`secrets.list`. The manual scripts in `scripts/` expect `DATABASE_URL`: pass `DATABASE_URL="$NUXT_DATABASE_URL"`.

## Deploy

1. Push to `main` → `.github/workflows/ci.yml`: `checks` (typecheck, tests, build, smoke test, bundle the migrator,
   upload the release), then `deploy` (environment `production`): fetch the DO secret, check it against `secrets.list`,
   render `.env`, pipe the release over SSH to the forced command `deploy sprocket` (`DEPLOY_SSH_KEY`,
   `DEPLOY_KNOWN_HOSTS`, variable `DEPLOY_HOST`, token `DO_SECRETS_TOKEN`).
2. `/usr/local/bin/deploy` (source `util/infra/deploy/`, settings `deploy.conf`): unpacks into `releases/<ts>`,
   **runs the migrations** (a failure aborts, the old release keeps running), swaps `current`, restarts the daemon,
   checks `/login` locally and rolls back if that fails. A rollback does not undo migrations.

`forge` may run `supervisorctl restart|start|stop|status|update` without a password (`util/infra/droplet.md`).

## nginx

`nginx.conf` sets `client_max_body_size 8m` (Zwift FIT uploads), serves `/_nuxt/` with `gzip_static` and
`expires 1y; immutable`, and includes `forge-conf/3264841/site.conf` for the proxy. Shared pieces come from
`~/Code/util/infra/nginx/` (`snippets/bot-mitigation.conf`, the `sprocket_api` zone — commented out).

## Scheduled jobs

`segment reconcile`, daily at 04:00 from the `forge` crontab (see `crontab`): POSTs to `/api/segments/reconcile` with
`NUXT_SEGMENTS_SYNC_TOKEN` from `.env`, then pings the Better Stack heartbeat (`SEGMENTS_HEARTBEAT_URL`).

## Things to check

- The Mac-side Zwift daemons need the tokens in their plists to equal `NUXT_ZWIFT_SYNC_TOKEN` /
  `NUXT_ZWIFT_ACTIVITY_TOKEN` in the server `.env`.

## Leaving Forge — what is left

- **vhost includes** — inline `forge-conf/3264841/site.conf` and the redirects, drop the `# FORGE …` lines.
- **TLS** — Forge-managed `ssl_certificate` paths (`/etc/nginx/ssl/domains/1764571/<cert-id>/`), rewritten on every
  renewal; keep `/.well-known/acme-challenge/` served from `/home/forge/.letsencrypt/`.
