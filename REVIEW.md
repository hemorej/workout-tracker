# Review guide

Sprocket is a single-user cycling training tracker: Nuxt 4 (client in `app/`, Nitro server in `server/`, shared code in `shared/`), Go daemons in `daemons/`, PostgreSQL with Drizzle, pnpm. It runs as a single process. **Merging to `main` deploys to production and runs migrations.** Reviews are run locally with Claude.

## What to report

Report **medium severity and above**.

| Severity | Meaning | Examples here |
|---|---|---|
| High | Security, data loss, broken deploy | A query or mutation not scoped to the user; a new route reachable without a session or secret check; a re-ingest or full-replace save that wipes stored ride data or the training plan; a migration that fails on existing data or isn't backward compatible; a new required env var that the deploy doesn't supply; a build that succeeds but cannot render a page |
| Medium | User-visible wrong behaviour in realistic use | A ride logged on the wrong day or titled with another ride; CTL/ATL/TSB, TSS, PRs or week totals computed wrongly; a failed save that can't be retried; a daemon that re-uploads, skips or deletes files; a feature that works in dev but is blocked by the production CSP |

- **No nits.** Skip formatting, naming taste, speculative refactors and code the change doesn't touch or affect.
- Put style, lint and comment or doc-wording problems together in **one short lower-priority note at the end**.
- Report an issue only if you can name the concrete trigger (input or sequence of events) and the wrong result. State the impact, a concrete fix, and anything you assumed but couldn't verify.
- Priority within a severity: security and data loss, correctness and races, regressions (callers, API shapes, stored data), performance (N+1, unbounded loops or memory, repeated hot-path work).
- Finding nothing is an acceptable result.

## Docs

A behaviour change updates the affected docs (`README.md`, `infra/` docs, `REVIEW.md`) in the same PR, and the local `CLAUDE.md` too. Check comments and `.env.example` / `infra/env.example` as well: new env vars, routes, tables, scripts and scheduled jobs are documented, and renamed or removed things are not referenced by their old name.

## Security rules

- Every query on user data is scoped to the user. Workout mutations filter by both `id` and `userId`. `power_bests` / `power_curve` have no `user_id`: scope through a `workouts` join or an already-verified workout id.
- `/api` is default-deny (`server/middleware/auth.ts`, `shared/utils/authRules.ts`). Secret-authed routes compare in constant time (`secretMatches`) before any database, filesystem or outbound work.
- FIT and `.zwo` uploads and third-party responses are untrusted. Keep size, duration, depth and repeat limits.
- Never log secrets, tokens, cookies, request bodies or personal data.
- Registration stays disabled. Login runs the password hash even for unknown emails.
- The production CSP (`server/plugins/securityPolicy.ts`) only allows same-origin resources and is off in dev. A new external fetch, image, font or inline script in the browser works locally and breaks in production.
- `pnpm-workspace.yaml` enforces a minimum release age; exceptions and overrides carry an advisory id and a removal condition. Question new dependencies a small helper could replace.

## Data rules

- **CTL/ATL:** `CTL += (TSS − CTL)/42`, `ATL += (TSS − ATL)/7` (not `2/(N+1)`); `TSB = CTL − ATL` after that day's TSS. The constants are duplicated in `server/utils/tss.ts`, `server/utils/trainingDays.ts` and `app/stores/training.ts`.
- **Metrics cache:** read through `getMetricsSeries`. Any write changing a workout's date, TSS, duration or distance calls `invalidateMetrics`.
- One workout and one planned workout per user per day.
- `PATCH /api/workouts/:id` replaces the editable columns, so edit prefills echo them; omitted `fitData`/`laps` are kept. `PUT /api/planned-workouts` writes only the keys sent; the batch route replaces whole rows.
- Strava activity and segment-effort ids are strings end to end. Use `id_str`, or `parseJsonExactIds` for segment efforts.
- `ftp_watts` is a sparse marker: FTP on a date is the latest marker on or before it (the earliest one for older rides). FIT-derived TSS and zones use the ride date's FTP, not today's.
- Logged TSS, power, duration and distance come from parsed FIT files, not Strava.
- `power_curve` holds every ride's full curve; `power_bests` only PRs against the previous 56 days. Write both with `recordRidePowerBests` in the same transaction as the workout.
- Unknown elevation or distance is null, never 0.
- Power zone thresholds in `server/utils/fit.ts` match `ZONES` in `WorkoutBuilderTab.vue`.
- A ride belongs to its local calendar day. Check every `toISOString().slice(0, 10)` and server-side "today" for timezone shifts.
- Wahoo refresh tokens rotate on every use and must be persisted.

## Operations rules

- Schema changes need a generated migration in `drizzle/`, safe on existing data and backward compatible: migrations run before the new release goes live and a rollback doesn't undo them.
- The production build sees no secrets. A new `runtimeConfig` value is supplied at runtime under its `NUXT_` name and added to `infra/secrets.list` and `infra/env.example`. A listed key with no value fails the deploy.
- Files that must survive a deploy can't be written inside the release directory.
- `shared/utils/zwo.ts` has no imports and only erasable TypeScript; the mirror daemon duplicates its path rules and size cap.
- `pnpm test` lists test files explicitly; a new test file must be added to `package.json`.

## Past incidents

Each of these happened here. Check that a change doesn't bring one back.

- A ride was saved without its power data and couldn't be retried: check related writes share one transaction.
- The settings dialog failed to load and Save would have erased the training plan: check a full-replace form can't be submitted before its values load.
- Editing a ride wiped its parsed FIT data: check updates don't null columns the client never received.
- Saving from the workout builder dropped the planned day's type: check partial writes omit keys instead of sending null.
- "Save to planned" used the wrong date: check the date carries through hand-offs and an existing plan isn't silently overwritten.
- CTL/ATL used the `2/(N+1)` EMA and TSB was off by a day: check formula changes against the data rules.
- Week totals counted missed sessions or planned values on ridden days: check the cases in `app/utils/training.test.ts`.
- PR badges included non-PRs, and an unsaved ride was judged against itself: check every ingest path filters with the shared rule and excludes the ride being scored.
- Tied all-time bests filled the top three with duplicates: check rankings use distinct values.
- Zone bands drifted after an FTP change: check they use the FTP stored with the split.
- The Wahoo refresh token was lost on restart: check rotated tokens are persisted.
- Ride times rendered in the wrong timezone because Strava's `start_date_local` carries a false `Z`: use it for the calendar day only, and `start_date` for time of day.
- 64-bit segment-effort ids were rounded by `JSON.parse`: check large ids stay strings.
- Unfinished Zwift files were uploaded and rejected: check the daemon waits for a completed ride.
- Editing an earlier block left text cues at the wrong time in Zwift: check timing edits move cues with their blocks.
- A non-cycling Wahoo workout could overwrite the day's ride: check each ingest path filters by sport before writing.
- Evening Wahoo rides got the next day's date because Wahoo's `starts` is UTC: check external timestamps are converted to the local day, not sliced.
- Re-parsing an old ride scored it against today's FTP: check anything computing TSS or time-in-zone from a FIT file uses `getFtpAsOf` with the ride's date, and sends that date.
- Every page returned 500 although the build passed: keep CI's smoke test and check dependency upgrades render a page.
