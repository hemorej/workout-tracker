# Sprocket

A personal cycling training tracker built on the modern Nuxt 4 + Vue 3.5 + TypeScript stack.

Track your daily sessions, visualise fitness and fatigue over time, and understand your "form" at a glance using industry-standard training load metrics. Also includes: a structured workout builder that exports Zwift `.zwo` files, a weekly training grid that merges plan and log, with search and live CTL/TSB projections, a single-user "mark planned workout as completed" flow that pulls the ride title from Strava and the real power/TSS numbers from a parsed FIT file (via Wahoo's Cloud API or manual upload), an AI coach that turns a written training plan into a structured workout (or a multi-week plan suggestion), a Wahoo webhook that auto-logs finished outdoor rides, a local daemon that auto-logs finished Zwift rides from their FIT files, a Strava-segment tracker, and a Zwift workout library that mirrors your local `.zwo` folder.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Nuxt 4 (`compatibilityVersion: 4`) |
| Frontend | Vue 3.5, TypeScript |
| State | Pinia (`@pinia/nuxt`) |
| UI | Nuxt UI v4 (Tailwind v4), Heroicons |
| Fonts | Self-hosted via `@fontsource` (no remote font requests) |
| Auth | `nuxt-auth-utils` (cookie sessions) + scrypt (`@adonisjs/hash`) |
| Database | PostgreSQL 18 |
| ORM | Drizzle ORM (`drizzle-orm/node-postgres`) |
| Migrations | Drizzle Kit |
| Logging | `tslog` (structured, per-domain; see CLAUDE.md → App logging) |
| AI | Anthropic Messages API via plain `fetch` (no SDK), `zod` for response validation |

---

## Project structure

```
sprocket/
├── app/                        ← Nuxt 4 source directory
│   ├── app.vue                 ← Root component (UApp wrapper)
│   ├── pages/
│   │   ├── [[tab]].vue         ← Dashboard shell; routes /, /builder, /history (protected; /planning and /log redirect to /)
│   │   ├── login.vue           ← Login page (registration disabled — no signup form)
│   │   ├── overlay/[activityId].vue ← Photo-overlay poster generator (Strava route + photo → PNG, drawn to <canvas>)
│   │   └── [...slug].vue       ← Catch-all 404
│   ├── components/
│   │   ├── TrainingTab.vue / PlanSuggest.vue ← Merged plan + log week grid; multi-week "Suggest plan" preview/apply/undo
│   │   ├── TrainingWeekRow / TrainingDayCell / TrainingDayDetail.vue ← Desktop week row, day cell, day card
│   │   ├── TrainingWeekPager / TrainingDaySummary.vue ← Phone one-week-at-a-time view
│   │   ├── TrainingToolbar / TrainingSearchList / TrainingSearchOverlay / TrainingFilterSheet.vue ← Search + filters
│   │   ├── FilterChip / RangeSliders / HighlightedText.vue ← Search UI building blocks
│   │   ├── TrainingMetricsStrip / TrainingNoteDialog.vue ← Headline metrics; day note editor
│   │   ├── WorkoutBuilderTab.vue ← Structured workout builder, exports Zwift .zwo files
│   │   ├── ZwiftLibraryPanel.vue ← Builder dialog: browse/preview the mirrored Zwift workouts
│   │   ├── WorkoutTimeline.vue ← Shared zone-coloured timeline (builder, library preview, thumbnails)
│   │   ├── HistoryTab.vue / HistorySegmentsPanel.vue ← Aggregated history + power bests; starred-segment top-5 efforts
│   │   ├── TodaysEventsDialog.vue ← Training tab: today's Zwift climbs + races
│   │   ├── MetricsHistoryChart.vue ← Inline-SVG CTL/TSB chart
│   │   ├── WorkoutFitOverlay.vue ← "Brief ride stats" popup (power, time-in-zone, laps) for workouts with FIT data
│   │   ├── AddWorkoutModal.vue ← Log/edit workout form; prefilled by the completed-workout picker
│   │   ├── UserSettingsModal.vue ← Edit weight + training plan
│   │   ├── BikeLogo / BikeSpinner.vue ← Brand mark / loading spinner (same road-bike geometry as public/favicon.svg)
│   │   └── Flame / Mountain / Intervals / FreeRide / TextEvent / ZoneIcon.vue ← Custom glyphs Heroicons lacks
│   ├── stores/
│   │   ├── auth.ts             ← Login, logout actions
│   │   ├── training.ts         ← Day list, plan/ride writes, live CTL/TSB projection, Suggest-plan draft
│   │   ├── trainingSearch.ts   ← Search query, filters (mirrored to the URL) and results
│   │   ├── coach.ts            ← Read-once hand-off of an AI-generated workout to the builder
│   │   └── zwiftLibrary.ts     ← Read-once hand-off of a library workout to the builder
│   ├── utils/
│   │   ├── training.ts / trainingFilters.ts ← Training-tab day/week helpers; filter presets
│   │   ├── trend.ts            ← Shared ▲/▼ trend-arrow helper
│   │   └── blockDetect.ts      ← Training-block position detection for Suggest plan
│   └── middleware/
│       ├── auth.ts             ← Redirects guests → /login
│       └── guest.ts            ← Redirects logged-in users → /
│
├── server/
│   ├── api/                    ← See the API reference below
│   │   ├── auth/ · training/ · workouts/ · planned-workouts/ · history/ · metrics/ · users/ · ftp/
│   │   ├── coach/              ← AI coach: generate, generate-plan, block-progression
│   │   ├── strava/ · wahoo/ · fit/ ← Completed-workout picker sources; Wahoo webhook (public, secret-authed)
│   │   ├── segments/           ← Tracked Strava segments (reconcile is public, secret-authed)
│   │   └── zwift/              ← today's events; library + drafts (session); sync + manifest (public, token-authed)
│   ├── db/
│   │   ├── index.ts            ← Drizzle client (singleton pool)
│   │   └── schema.ts           ← Table definitions + inferred types
│   ├── plugins/requestLogger.ts ← Nitro plugin: request IDs + one log line per /api/* call
│   └── utils/
│       ├── tss.ts              ← CTL / ATL / TSB formula engine
│       ├── metricsCache.ts     ← In-process series cache (TTL + write invalidation)
│       ├── fit.ts / fitWorkout.ts / fitStorage.ts ← FIT parsing (NP, TSS, bests, zones, laps); FIT→workout shaping; raw FIT persistence
│       ├── ftp.ts / powerBests.ts ← FTP-as-of lookups; power-curve storage and PR rows
│       ├── strava.ts / wahoo.ts ← Refresh-token exchange + activity/FIT fetching (single-user OAuth)
│       ├── wahooWebhook.ts / webhookUser.ts ← Webhook types + constant-time secret compare; sole-user resolver
│       ├── stravaSegments.ts / zwiftEvents.ts / zwiftEventsCache.ts ← Segment sync helpers; Zwift events scraping + cache
│       ├── zwiftSync.ts / zwiftLibrary.ts ← Sync-daemon receiver logic; library/draft shaping
│       ├── trainingDays.ts     ← Per-day view model (plan + ride + metrics) for /api/training/*
│       ├── ingestFitRide.ts / rideName.ts / zwiftActivity.ts ← Raw FIT → logged workout; ride titles; activity-upload auth
│       ├── anthropic.ts        ← Anthropic client (streamed, retried, structured output) + coach schemas
│       ├── polyline.ts         ← Google-encoded polyline decoder
│       └── logger.ts           ← getLogger(domain), tslog structured logging
│
├── shared/
│   ├── types/                  ← session.d.ts (UserSession augmentation), training.ts (Training tab + API types)
│   └── utils/                  ← zwo, rideMatch, powerBestRules, exactIds, elevation (+ tests), dates
├── scripts/
│   ├── reset-password.ts       ← CLI utility to reset a user's password (AdonisJS Scrypt)
│   ├── backfill-*.ts, gen-*-sql.ts ← One-off historical backfills / recovery SQL generators, kept for reference (`backfill-elevation.ts` fills `elevation_gain_m` from local FIT files, Strava opt-in)
│   ├── fix-segment-effort-ids.ts ← One-off cleanup of segment-effort ids stored with lost precision
│   └── check-new-publishers.mjs ← CI supply-chain check for newly published dependency versions
├── daemons/                    ← Go: Mac-side Zwift daemons (see Local Zwift daemons)
├── infra/                      ← deploy settings, secret key names, nginx/supervisor/psql/cron configs, zwift-workout-mirror / zwift-ride-uploader launchd plists
├── drizzle/                    ← Auto-generated migration SQL files
├── drizzle.config.ts
├── nuxt.config.ts
├── package.json
└── .env.example
```

---

## Getting started

### 1. Prerequisites

- Node.js 26.x
- pnpm 11+ (`npm install -g pnpm`)
- PostgreSQL 18+ running locally (or a hosted instance)

### 2. Install dependencies

```bash
pnpm install
```

### 3. Configure environment variables

```bash
cp .env.example .env
```

### 3.5 Install and configure the database server

```bash
brew install postgresql@18
brew services start postgresql@18
brew services stop postgresql@18
```

Edit `.env`:

```env
# Your PostgreSQL connection string
DATABASE_URL="postgresql://postgres:password@localhost:5432/workout_tracker"

# Session encryption secret (must be ≥ 32 characters)
# Generate one with: openssl rand -base64 32
NUXT_SESSION_PASSWORD="replace-this-with-a-long-random-secret!!"

# Optional — Strava integration (ride titles for the completed-workout picker,
# photo overlay, tracked segments). Single-user, no in-app OAuth flow. See
# "Strava integration" below for how to acquire these.
STRAVA_CLIENT_ID=
STRAVA_CLIENT_SECRET=
STRAVA_REFRESH_TOKEN=

# Optional — Wahoo Cloud API (fetches the actual recorded FIT file for the
# completed-workout flow; Strava's API has no FIT download). Single-user,
# out-of-band OAuth like Strava. Wahoo rotates the refresh token on every
# use — after the first refresh the live token lives in the wahoo_tokens
# table, and this value is only the bootstrap fallback. (.env.example spells
# these NUXT_WAHOO_*; both forms work.)
WAHOO_CLIENT_ID=
WAHOO_CLIENT_SECRET=
WAHOO_REFRESH_TOKEN=

# Shared secret for the public Wahoo webhook (must equal the subscription's
# webhook_token), and where raw FIT files it receives are stored (use an
# absolute path outside the release dir in production).
NUXT_WAHOO_WEBHOOK_TOKEN=
NUXT_FIT_STORAGE_DIR=

# Optional — pin the target user of the secret-authed endpoints by email.
# Unset ⇒ the sole row in `users`.
NUXT_WEBHOOK_USER_EMAIL=

# Optional — shared secrets for POST /api/segments/reconcile (nightly cron), the
# Zwift workout-library sync daemon (POST /api/zwift/sync + manifest) and the
# Zwift activity-upload daemon (POST /api/zwift/activity). Unset ⇒ not callable.
# Use a different value for each. Generate with: openssl rand -hex 32
NUXT_SEGMENTS_SYNC_TOKEN=
NUXT_ZWIFT_SYNC_TOKEN=
NUXT_ZWIFT_ACTIVITY_TOKEN=

# Optional — Anthropic API key for the AI coach (workout generation, plan
# suggestion, block-progression parsing). Static, no rotation.
ANTHROPIC_API_KEY=

# Optional — app log verbosity (silly|trace|debug|info|warn|error|fatal), default info
LOG_LEVEL=info

```

### 4. Create the database

```bash
# In psql or your preferred client:
psql postgres
CREATE DATABASE workout_tracker;
CREATE USER workout_tracker WITH PASSWORD '...';
GRANT ALL PRIVILEGES ON DATABASE workout_tracker TO workout_tracker;
CREATE USER postgres WITH SUPERUSER CREATEDB CREATEROLE LOGIN PASSWORD 'postgres';
```

### 5. Run migrations

```bash
# Generate the SQL from the schema (only needed after schema changes)
pnpm db:generate

# Apply migrations to the database
pnpm db:migrate
```

### 6. Start the dev server

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). You'll see the login page. Registration is disabled — create your account directly in the database:

```sql
-- Password hash must be generated with the app's scrypt hasher, not by hand.
-- Easiest path: insert a placeholder row, then set a real password with:
--   pnpm reset-password   (edit EMAIL / NEW_PASSWORD in scripts/reset-password.ts first)
INSERT INTO users (email, username, password_hash) VALUES ('you@example.com', 'you', 'placeholder');
```

---

## Database schema

### `users`

| Column | Type | Notes |
|---|---|---|
| `id` | serial PK | Auto-increment |
| `email` | text | Unique |
| `username` | text | Unique |
| `password_hash` | text | scrypt hash |
| `initial_ctl` | integer | Seed CTL before first workout (default 0) |
| `initial_atl` | integer | Seed ATL before first workout (default 0) |
| `training_plan` | text | Optional free-text plan, context for the AI coach |
| `weight_kg` | real | Optional current weight, used by the AI coach and History |
| `created_at` | timestamptz | Default: now() |

Set `initial_ctl` and `initial_atl` to seed the rolling averages from a realistic baseline rather than zero:

```sql
UPDATE users SET initial_ctl = 44, initial_atl = 44 WHERE email = 'you@example.com';
```

### `workouts`

| Column | Type | Notes |
|---|---|---|
| `id` | serial PK | Auto-increment |
| `user_id` | integer FK | → users.id (cascade delete) |
| `date` | date | One workout per user per day (unique index) |
| `name` | text | Required |
| `duration_minutes` | integer | > 0 |
| `distance_km` | real | Optional, ≥ 0 (null for rows logged before this field existed) |
| `elevation_gain_m` | integer | Optional total ascent in metres, ≥ 0. From the FIT file (device `total_ascent`, else computed from smoothed altitude records) or entered manually; null = unknown (older rows until `backfill-elevation.ts`, FIT files with no altitude) |
| `tss` | integer | ≥ 0 |
| `rpe` | integer | Optional, 1–10 |
| `notes` | text | Optional |
| `ftp_watts` | integer | Optional **sparse FTP marker** — set only on the day FTP changed; the FTP on a date is the latest marker ≤ that date |
| `ride_type` | text | Optional `trainer` \| `outdoor` |
| `strava_activity_id` | bigint | Optional Strava activity the workout was created from |
| `fit_data` | jsonb | Optional parsed-FIT stats (avg/max/NP/IF power, HR, cadence, time-in-zone buckets + the FTP they used) |
| `laps` | jsonb | Optional per-lap splits (only stored when the file has 2+ laps) |
| `created_at` | timestamptz | Default: now() |

### `power_bests`

| Column | Type | Notes |
|---|---|---|
| `id` | serial PK | Auto-increment |
| `workout_id` | integer FK | → workouts.id (cascade delete) |
| `duration` | text | One of the 14 standard durations (5sec … 1h) |
| `watts` | integer | Best power in watts for this duration |

One row per duration per workout, unique on `(workout_id, duration)`. Holds only the durations that were PRs when the ride was logged (strictly above the max over the 8 weeks before it); these drive the workout badges.

### `power_curve`

Every ride's full power curve (all 14 durations), with the same columns and unique index as `power_bests`. It is the data source for History.

### `planned_workouts`

| Column | Type | Notes |
|---|---|---|
| `id` | serial PK | Auto-increment |
| `user_id` | integer FK | → users.id (cascade delete) |
| `date` | date | One plan per user per day (unique index) |
| `name` | text | Optional workout name |
| `type` | text | Training zone: `zone2`, `zone4`, `zone5`, `zone6`, `rest`, `outdoor` |
| `tss` | integer | Optional planned TSS |
| `duration_minutes` | integer | Optional planned duration |
| `notes` | text | Optional note |
| `created_at` | timestamptz | Default: now() |

### `tracked_segments` / `segment_efforts`

Starred Strava segments (un-starring sets `starred = false`, never deletes) and their per-effort history, keyed on Strava ids so every write is an upsert. Shown in History → Segments. See CLAUDE.md → "Tracked segments".

### `zwift_workouts` / `zwift_workout_drafts`

Server-side mirror of the local Zwift `.zwo` folder (written only by the sync daemon; soft-deleted when a file disappears) and the web edits made to those workouts (one draft per workout, cleared when the edit is saved back into the folder). See CLAUDE.md → "Zwift workout library sync".

### `wahoo_tokens`

`wahoo_tokens` holds the single connected account's rotating OAuth refresh token — Wahoo issues a new one on every refresh, so it must be persisted rather than read from `.env` after the first exchange (see `server/utils/wahoo.ts`).

---

## Training load metrics

The app computes three derived metrics from your TSS history. These are the same formulas used by TrainingPeaks and most endurance coaching software.

### TSS — Training Stress Score

A single number representing the load of one workout session. A 1-hour ride at your functional threshold power = 100 TSS. Easy workouts are lower; very long or hard sessions can exceed 200.

### CTL — Chronic Training Load ("Fitness")

```
CTL(today) = CTL(yesterday) + (TSS(today) − CTL(yesterday)) / 42
```

An exponentially-weighted moving average of daily TSS over a ~42-day window. It rises slowly as you train consistently and falls when you rest. A higher CTL generally means higher fitness.

### ATL — Acute Training Load ("Fatigue")

```
ATL(today) = ATL(yesterday) + (TSS(today) − ATL(yesterday)) / 7
```

Same formula with a 7-day window. ATL reacts quickly to recent training — a hard week spikes it; a few easy days bring it down fast.

### TSB — Training Stress Balance ("Form")

```
TSB(today) = CTL(today) − ATL(today)
```

Measures form at the end of the day, once today's load has been absorbed (the same-day convention Strava's Fitness/Freshness uses; some PMC tools instead use yesterday's CTL − ATL). Positive values mean you're rested; negative values mean you're carrying fatigue.

CTL and ATL are seeded from `users.initial_ctl` / `initial_atl` on the day before the first logged workout.

**Form zone guide:**

| TSB range | Zone | Meaning |
|---|---|---|
| > 25 | Very fresh | May be detrained; too much rest |
| 10 – 25 | Fresh | Good race/peak condition |
| −10 – 10 | Neutral | Moderate readiness |
| −30 – −10 | Tired | Productive training zone |
| < −30 | Very fatigued | Overreaching risk |

---

## API reference

All routes require a valid session cookie except `/api/auth/login`, `/api/auth/register`, and the machine endpoints that authenticate with a shared secret instead (`/api/wahoo/webhook`, `/api/segments/reconcile`, `/api/zwift/sync`, `/api/zwift/sync/manifest`, `/api/zwift/activity`).

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register` | Create account + auto-login *(currently disabled — returns 403)* |
| POST | `/api/auth/login` | Login with email + password |
| POST | `/api/auth/logout` | Clear session cookie |
| GET | `/api/training/days?from=&to=` | Whole Monday–Sunday weeks of plan + ride + CTL/ATL/TSB, plus summary |
| GET | `/api/training/search` | Search rides and plans (`q`, `scope`, `io`, `tss`, `dur`, `dist`, `elev`, `date`, `types`) |
| POST | `/api/workouts` | Log a new workout |
| GET | `/api/workouts/:id` | One workout's FIT-derived `fitData` + `laps` (omitted from the day payloads) |
| PATCH | `/api/workouts/:id` | Edit a logged workout (full replace of the editable columns) |
| DELETE | `/api/workouts/:id` | Delete a workout |
| PUT | `/api/planned-workouts` | Upsert one planned workout (only the fields sent are overwritten) |
| PUT | `/api/planned-workouts/batch` | Transactional multi-upsert/delete (Suggest plan Apply / Undo) |
| DELETE | `/api/planned-workouts/:date` | Delete a planned workout by date |
| GET | `/api/history?groupBy=week\|month\|year` | Aggregated history periods (TSS, hours, km, elevation) + power bests panel |
| GET | `/api/metrics/series?weeks=8` | Daily CTL/TSB series for charting |
| GET | `/api/users/me` · PUT `/api/users/me` | Read / update weight, training plan |
| GET | `/api/ftp/current` | Current FTP (latest `ftp_watts` marker, fallback 230) |
| GET | `/api/strava/recent-rides` | Last 3 Strava rides for the completed-workout picker |
| GET | `/api/strava/activity/:id` | One Strava activity's detail (route, streams, NP) for the photo overlay |
| GET | `/api/wahoo/by-date?date=YYYY-MM-DD` | Wahoo workout for that day + parsed FIT metrics |
| POST | `/api/fit/upload` | Manual FIT upload (multipart), indoor/Zwift branch |
| POST | `/api/wahoo/webhook` | Wahoo workout-summary webhook — **public**, shared-secret auth (`NUXT_WAHOO_WEBHOOK_TOKEN`) |
| POST | `/api/coach/generate` | AI coach: structured workout for a planned day (`?date=`) |
| POST | `/api/coach/generate-plan` | AI coach: suggest 1–4 weeks of planned workouts (writes nothing) |
| GET | `/api/coach/block-progression` | Weekly TSS progression of the training block, parsed from the stored plan |
| GET | `/api/segments` | Starred segments with their top-5 efforts |
| POST | `/api/segments/sync` | Manual "Sync segments" (session auth) |
| POST | `/api/segments/reconcile` | Nightly reconcile — **public**, shared-secret auth (`NUXT_SEGMENTS_SYNC_TOKEN`) |
| GET | `/api/zwift/today?date=YYYY-MM-DD` | Today's climb portals + upcoming races |
| GET | `/api/zwift/library` · GET `/api/zwift/library/:id` | Mirrored Zwift workouts (list with thumbnails / one workout with draft state) |
| PUT | `/api/zwift/drafts` | Save the builder's edit of a library workout as its draft |
| DELETE | `/api/zwift/drafts/:workoutId` · POST `.../rebase` | Discard a draft / keep it on top of the changed disk file |
| POST | `/api/zwift/sync` · GET `/api/zwift/sync/manifest` | Sync daemon receiver + hash manifest — **public**, Bearer-token auth (`NUXT_ZWIFT_SYNC_TOKEN`) |
| POST | `/api/zwift/activity` | Activity-upload daemon receiver (raw FIT body + `X-Ride-Date`) — **public**, Bearer-token auth (`NUXT_ZWIFT_ACTIVITY_TOKEN`) |

### GET /api/training/days response shape

```json
{
  "days": [
    {
      "date": "2026-05-25",
      "plan": { "id": 1, "name": "Long ride", "type": "zone2", "tss": 120, "durationMinutes": 180, "notes": null },
      "ride": {
        "id": 42,
        "name": "Morning Ride",
        "durationMinutes": 60,
        "distanceKm": 32.4,
        "elevationGainM": 412,
        "tss": 80,
        "rpe": 7,
        "notes": "Felt strong in the second half.",
        "ftpWatts": null,
        "rideType": "outdoor",
        "hasFitData": true,
        "stravaActivityId": "123456789",
        "powerBests": [{ "duration": "20min", "watts": 245 }]
      },
      "metrics": { "ctl": 65.3, "atl": 72.1, "tsb": -6.8 },
      "isToday": false,
      "isPast": true
    }
  ],
  "summary": {
    "today": { "ctl": 65.3, "atl": 72.1, "tsb": -6.8 },
    "weekAgo": { "ctl": 63.1, "atl": 68.4, "tsb": -5.3 },
    "ctlRange": { "min": 41.2, "max": 70.5 }
  },
  "hasOlder": true
}
```

Without `from`, the window is last week, the current week and the next two, extended through the last planned week. A `from`/`to` range covers at most 53 weeks. Days with a ride, and past days, carry actual CTL/ATL/TSB; today (until ridden) and future days are projected from planned TSS. `GET /api/training/search` returns `{ days, matches, truncated }`. Types are in `shared/types/training.ts`.

---

## Strava integration

Single-user flow — there's no in-app OAuth flow. `server/utils/strava.ts` exchanges a long-lived `STRAVA_REFRESH_TOKEN` for a short-lived access token (cached in-process, refreshed as needed) and exposes `fetchRecentStravaRides()`. `GET /api/strava/recent-rides` returns the last 3 `Ride`/`VirtualRide` activities for the completed-workout picker, supplying the ride *title* and outdoor/trainer classification. TSS, duration, distance, elevation and power bests always come from a parsed FIT file (Wahoo API or manual upload) since Strava's own NP/TSS formula doesn't match the user's bike computer. Strava also powers the tracked-segments feature (needs a Strava subscription for effort history).

To (re)acquire a refresh token: register an app at [strava.com/settings/api](https://www.strava.com/settings/api) with Authorization Callback Domain `localhost`, visit the OAuth authorize URL with `scope=activity:read_all`, approve, copy the `code` param from the (failed-to-load) `localhost` redirect, then `POST https://www.strava.com/oauth/token` with `client_id`, `client_secret`, `code`, `grant_type=authorization_code` to get the initial token pair.

---

## Wahoo webhook and FIT storage

Besides the on-demand lookup, the app receives Wahoo's workout-summary webhook at `POST /api/wahoo/webhook` (shared-secret auth — `NUXT_WAHOO_WEBHOOK_TOKEN` must equal the subscription's `webhook_token`). For a finished outdoor ride with a FIT file it stores the raw file under `NUXT_FIT_STORAGE_DIR` (default `.data/fit-files`; in production use an absolute path outside the release dir), parses it, and upserts that day's `workouts` row (FIT-derived fields refresh; a manual name/notes/RPE/FTP are kept). Zwift rides never carry a FIT file in Wahoo's API, hence the manual-upload branch and the local activity-upload daemon (see "Local Zwift daemons"). Both ingest paths share one Strava title-matching rule: same calendar day only, never the newest ride. Details: CLAUDE.md → "Wahoo webhook + FIT file storage".

---

## Local Zwift daemons

Two small Go programs run on the Mac that runs Zwift and push to the server. Both are one-way (disk → server), authenticate with their own shared secret, and are meant to run at login as launchd agents.

| Daemon | Watches | Sends to | Purpose |
|---|---|---|---|
| `pnpm zwift-workout-mirror` | `~/Documents/Zwift/Workouts` (`*.zwo`) | `POST /api/zwift/sync` | Mirrors your custom workouts so the builder's library panel can preview/tweak them |
| `pnpm zwift-ride-uploader` | `~/Documents/Zwift/Activities` (`YYYY-MM-DD-HH-MM-SS.fit`) | `POST /api/zwift/activity` | Logs each finished Zwift ride automatically |

### How the Go daemons are structured

```
daemons/
├── go.mod, go.sum              ← own Go module; one dependency (golang.org/x/text)
├── internal/daemon/            ← shared: logging, env config, User-Agent, cancellable sleep, failure notifier
└── cmd/
    ├── zwift-workout-mirror/   ← main.go + tests
    └── zwift-ride-uploader/    ← main.go + tests
```

Each `cmd/` folder builds one static binary. Both follow the same shape:

1. **Config** comes from environment variables and flags.
2. **Startup** runs a full reconcile.
3. **Main loop** is a single goroutine `select`ing on a 2 s poll, the periodic reconcile ticker and SIGINT/SIGTERM. Work never overlaps, so there are no locks.
4. **Polling** compares file size and mtime between snapshots (no file-watching library). The mirror waits for one quiet poll; the uploader waits 5 s, then checks the size is stable.
5. **Requests** retry network errors and 5xx with backoff; 4xx are not retried. They send `User-Agent: sprocket-daemon` because nginx drops Go's default one.
6. **Failures** are logged and passed to `NOTIFY_CMD` (once per distinct message until a reconcile succeeds).

The mirror's path rules (`syncPath`) and size cap mirror `shared/utils/zwo.ts`: change them together.

```bash
pnpm daemons:test      # go test
pnpm daemons:install   # build into ~/.local/bin
launchctl kickstart -k gui/$(id -u)/ca.jerome-arfouche.sprocket-zwift-workout-mirror   # restart onto the new build
```

Installing does not restart a running agent; kickstart each one you rebuilt. Dependabot watches the module weekly, and `.github/workflows/daemons.yml` verifies modules, vets, tests and builds it on PRs; `daemons-audit.yml` runs `govulncheck` on PRs and weekly.

### Workout library sync (`zwift-workout-mirror`)

The folder is the source of truth. The daemon polls it every 2 s, does a full reconcile at startup and every 10 minutes (to catch anything missed), and refuses to send deletes if the local scan is empty or would remove over half the mirror. Edits made in the builder are saved as server-side drafts and reach the real file only when you download the `.zwo` and save it back into the folder. Details: CLAUDE.md → "Zwift workout library sync".

### Activity upload (`zwift-ride-uploader`)

When Zwift finishes writing a ride's FIT file the daemon uploads it once; the server parses it and upserts that day's workout row (FIT-derived fields refresh; a manual name/notes/RPE/FTP are kept). Worth knowing:

- **Title** — FIT files carry no activity name. The server uses the Strava ride from the **same day** (retrying a few times, Strava lags), else that day's planned workout, else "Zwift ride". It never borrows another day's ride, and the name is not refreshed on re-upload.
- **Date** — taken from Zwift's local-time filename; the FIT only has UTC timestamps.
- **First run** — uploads only the last couple of days and marks the hundreds of older files as seen. Use `--baseline` (below) to upload nothing historical at all.
- **Once only** — a state file (`~/.sprocket-zwift-activities.json`, filename → sha256) records what was sent. The server is idempotent too, so a lost state file only re-sends recent rides.
- **Input is untrusted** — the server checks the `.FIT` header before writing anything to disk, caps the body at 8 MB, and refuses files spanning over 48 h. Details: CLAUDE.md → "Zwift activity upload".

---

## Setting up the daemons (launchd)

Do the server steps once, then repeat the local steps per daemon. Replace the placeholders; run everything from the repo root on the machine that runs Zwift.

### 1. Server

```bash
openssl rand -hex 32      # run twice: one token per daemon
```

Add to the server's `.env` and restart the app:

```bash
NUXT_ZWIFT_SYNC_TOKEN=<token A>
NUXT_ZWIFT_ACTIVITY_TOKEN=<token B>
```

The activity upload needs `client_max_body_size 8m` (already in `infra/nginx.conf`; install it on the server).

### 2. Local prerequisites

```bash
brew install go
pnpm daemons:install      # builds both binaries into ~/.local/bin
mkdir -p ~/Library/Logs
```

Failure notifications call `NOTIFY_CMD "<job>" <exit code> <log file>`. The plists point it at `~/Code/util/notify_fail.sh` (outside this repo); change or delete that key as needed.

### 3. Try each daemon by hand first

```bash
export SPROCKET_URL=https://sprocket.jerome-arfouche.ca

ZWIFT_SYNC_TOKEN=<token A> pnpm zwift-workout-mirror --dry-run
ZWIFT_ACTIVITY_TOKEN=<token B> pnpm zwift-ride-uploader --dry-run
```

`--dry-run` logs what would be sent and sends nothing.

### 4. Activity daemon: skip history

If your Activities folder already holds rides you don't want re-matched, mark everything as seen **before** the first real run. This uploads nothing:

```bash
ZWIFT_ACTIVITY_TOKEN=<token B> pnpm zwift-ride-uploader --baseline
```

Only rides finished from now on will be uploaded.

### 5. Install the launchd agents

```bash
# Workout library sync
cp infra/zwift-workout-mirror.plist.example \
   ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-workout-mirror.plist
chmod 600 ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-workout-mirror.plist

# Activity upload
cp infra/zwift-ride-uploader.plist.example \
   ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-ride-uploader.plist
chmod 600 ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-ride-uploader.plist
```

Edit each copied plist (they hold a secret — hence `chmod 600`):

- the token (`ZWIFT_SYNC_TOKEN` / `ZWIFT_ACTIVITY_TOKEN`) → must equal the server's value
- the paths under `/Users/jerome` (binary, log file, `NOTIFY_CMD`) if yours differ
- optionally `SPROCKET_URL`, and the watched folder (`ZWIFT_WORKOUTS_DIR` / `ZWIFT_ACTIVITIES_DIR`)

Validate and load:

```bash
plutil -lint ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-*.plist

launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-workout-mirror.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-ride-uploader.plist

tail -f ~/Library/Logs/sprocket-zwift-workout-mirror.log ~/Library/Logs/sprocket-zwift-ride-uploader.log
```

You should see `watching … → https://…` and then `in sync` / `nothing new`. Both agents start at login and restart on crash (30 s throttle).

macOS may prompt to let the daemon binary read `~/Documents`; if a daemon logs `EPERM`, allow it under System Settings → Privacy & Security → Files and Folders.

### 6. Verify end to end

Finish a ride (or drop a `.fit` in the folder and wait ~10 s). The activities log should show something like:

```
2026-10-16T… 2026-10-16-17-35-41.fit: created workout #482 "Zwift - 3x4" (strava), TSS 71
```

`(strava)` / `(planned)` / `(fallback)` says where the title came from. The server may take up to ~40 s on that request while it waits for Strava to receive the ride.

---

## Daemon operations cheat sheet

Practical commands to keep handy. Examples use the activities daemon; for the workout-library one, swap `sprocket-zwift-ride-uploader` for `sprocket-zwift-workout-mirror`.

**Status and logs**

```bash
launchctl list | grep sprocket                                   # PID + last exit status (0 = fine)
launchctl print gui/$(id -u)/ca.jerome-arfouche.sprocket-zwift-ride-uploader | head -30
tail -f  ~/Library/Logs/sprocket-zwift-ride-uploader.log
tail -200 ~/Library/Logs/sprocket-zwift-workout-mirror.log
```

**Is it healthy?** Read the three columns of `launchctl list | grep sprocket` (PID, last exit status, label):

- PID number + status `0` → running.
- PID `-` + non-zero status → crash-looping. `78` (`EX_CONFIG`) means launchd couldn't even start the program — a bad binary path in the plist (a stray leading space in a `<string>` is enough) — so the **log stays empty**; `127`/`126` is a bad binary path; `1` is a daemon error (read the log).
- Check what launchd thinks: `launchctl print gui/$(id -u)/<label> | grep -E "state|last exit|program"`. `state = spawn scheduled` with a non-zero exit code means it is failing to start.
- Rule of thumb: a healthy daemon always logs `watching …` and `reconcile (startup)…` within a second of starting. An empty log file means it never ran.

**Reload after editing a plist or rotating a token**

```bash
launchctl bootout   gui/$(id -u)/ca.jerome-arfouche.sprocket-zwift-ride-uploader
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/ca.jerome-arfouche.sprocket-zwift-ride-uploader.plist
```

**Restart or stop without unloading the plist**

```bash
launchctl kickstart -k gui/$(id -u)/ca.jerome-arfouche.sprocket-zwift-ride-uploader   # kill + restart now
launchctl bootout   gui/$(id -u)/ca.jerome-arfouche.sprocket-zwift-ride-uploader      # stop (until next bootstrap/login)
```

**Rotate a token** — update the server `.env` and restart the app, update the plist, then bootout/bootstrap as above. A leaked sync token only reaches the mirror tables; the activity token can create workouts, so rotate that one promptly if it leaks.

**Run a daemon manually (stop the agent first, or you'll have two)**

```bash
pnpm zwift-workout-mirror --once                 # one reconcile, then exit
pnpm zwift-workout-mirror --dry-run              # show what would be sent
pnpm zwift-workout-mirror --force-deletes        # allow deleting >50% of the mirror (after a deliberate cleanup)
pnpm zwift-ride-uploader --once           # upload anything new, then exit
pnpm zwift-ride-uploader --dry-run        # show what would be uploaded
pnpm zwift-ride-uploader --baseline       # mark every existing file as seen, upload nothing
```

Both read `SPROCKET_URL` and their token from the environment, e.g. `SPROCKET_URL=… ZWIFT_ACTIVITY_TOKEN=… pnpm zwift-ride-uploader --once`.

**Inspect and edit the activity state**

```bash
jq '.files | length' ~/.sprocket-zwift-activities.json                       # files tracked
jq '.files | to_entries | map(select(.value.outcome=="rejected"))' ~/.sprocket-zwift-activities.json
jq '.files | to_entries | sort_by(.key) | .[-5:]' ~/.sprocket-zwift-activities.json   # most recent

# Re-send one ride: drop its entry, then wait for the next reconcile (or kickstart)
jq 'del(.files["2026-10-16-17-35-41.fit"])' ~/.sprocket-zwift-activities.json > /tmp/s.json \
  && mv /tmp/s.json ~/.sprocket-zwift-activities.json

# Start over (then re-run --baseline unless you want recent rides re-sent)
rm ~/.sprocket-zwift-activities.json
```

Outcomes: `uploaded`, `baseline` (skipped on purpose), `rejected` (server said 422 — corrupt or no power data; never retried). A file the daemon couldn't read or the server errored on has **no** entry, so it retries on the next scan.

**Check the server and token from the shell**

```bash
URL=https://sprocket.jerome-arfouche.ca

# Activity endpoint: 401 = wrong/missing token; 400 "X-Ride-Date … required" = token is good
curl -i -X POST $URL/api/zwift/activity -H "Authorization: Bearer $ZWIFT_ACTIVITY_TOKEN"

# Sync manifest: 401 = wrong token; 200 = good (lists mirrored files)
curl -i $URL/api/zwift/sync/manifest -H "Authorization: Bearer $ZWIFT_SYNC_TOKEN"
```

**Common problems**

| Symptom | Likely cause / fix |
|---|---|
| Log: `server rejected the token (401)` | Token in the plist ≠ server `.env`, or the app wasn't restarted after setting it |
| Log: `→ 413` / nginx 413 | Body over nginx's limit — deploy `client_max_body_size 8m` |
| Log: `server rejected the file (422 …)` | Not a valid FIT, or no power data. Marked `rejected`; fix the cause and delete its state entry to retry |
| Log: `not readable/settled yet` | Zwift is still writing the file; it's retried on the next scan |
| Ride titled "Zwift ride" or the planned name | Strava hadn't received the ride within the retry window. Rename it in the app (a re-upload won't change it) |
| Ride logged on the wrong day | Check the filename's date — the daemon uses it as the local day |
| Nothing happens after a ride | `launchctl list \| grep sprocket` (running?), check the log, then `pnpm zwift-ride-uploader --once --dry-run` |
| `EPERM` reading the folder | Grant the daemon binary access to Documents (System Settings → Privacy & Security → Files and Folders) |
| Daemon won't start, exit status 78/126/127 | Bad binary path in the plist (did you run `pnpm daemons:install`?); `plutil -lint` it |
| `REFUSING n delete(s)` (sync) | Safety stop: folder empty/unmounted or would drop >50% of the mirror. Fix the folder, or `--force-deletes` if intended |

**Server-side checks**

```bash
# Raw FIT files received (dir = NUXT_FIT_STORAGE_DIR)
ls -lt /home/forge/sprocket/storage/fit-files | head

# App logs for these events (structured JSON in production)
grep -E 'zwift\.activity_|workouts\.ingest_' <app log> | tail -50
```

Events: `zwift.activity_received`, `zwift.activity_unauthorized`, `zwift.activity_not_fit`, `zwift.activity_process_failed`, `workouts.ingest_created`, `workouts.ingest_updated`, `workouts.strava_lookup_failed`.

---

## Resetting a password

Edit the email and new password at the top of `scripts/reset-password.ts`, then run:

```bash
pnpm reset-password
```

---

## Useful commands

```bash
pnpm dev             # Start dev server with hot reload (also starts PostgreSQL via brew services)
pnpm stop            # Stop the brew PostgreSQL service
pnpm build           # Build for production
pnpm start           # Run the production build (.output/server/index.mjs)
pnpm daemons:test    # Go daemon tests
pnpm daemons:install # Build the Go daemons into ~/.local/bin
pnpm test            # Unit tests: .zwo parser, ride matching, PR rule, exact ids (node:test, no test dependency)
pnpm zwift-workout-mirror # Run the workout mirror from source (--once, --dry-run, --force-deletes)
pnpm zwift-ride-uploader  # Run the ride uploader from source (--once, --dry-run, --baseline)

pnpm db:generate     # Generate migration files after schema changes
pnpm db:migrate      # Apply pending migrations
pnpm typecheck       # Type-check the whole app (nuxt typecheck / vue-tsc)
pnpm reset-password  # Reset a user's password (edit EMAIL/NEW_PASSWORD in the script first)
```

---

## Training tab

One Monday–Sunday week grid shows each day's plan until it is ridden, then the log entry. Phones get a one-week-at-a-time pager.

- **Day card** — hover or tap a day to edit its plan (name, zone, TSS, duration, note) or act on its ride. Plan edits save on blur.
- **Rearranging** — drag one planned day onto another to swap them; "Add week" appends blank weeks.
- **Live projections** — CTL and TSB are recomputed locally from planned TSS, without waiting for a reload.
- **Past and ridden days** — plans are read-only; the logged ride shows actual TSS, duration and historical metrics.
- **Search** — text and filters over the whole history, mirrored to the URL, with grid or list results.
- **AI actions** — build a complete workout for a day (hands off to the Workout builder).
- **Suggest plan** — generate 1–4 weeks as a preview overlay (block position detected from `w1:`-style names or weekly TSS), then Apply (with an overwrite prompt) or Undo.
- **Today's events** — a link opens today's Zwift climb-portal rotation and upcoming TT/crit races.

Planned workouts are stored in the `planned_workouts` table, separately from logged workouts.

---

## Design conventions

- **Fonts are self-hosted.** Hanken Grotesk, Archivo and Instrument Serif are vendored via `@fontsource` packages and declared with `@font-face` in `app/assets/css/main.css`; `nuxt.config.ts` disables `@nuxt/fonts` remote providers for them. No request ever goes to Google Fonts or another font CDN.
- **Icons are Heroicons** (`i-heroicons-*`). Nuxt UI's built-in component icons are remapped from Lucide to Heroicons via `appConfig.ui.icons`. A few custom SVG components cover glyphs Heroicons lacks (flame, mountain, intervals, bike logo). The app icons in `public/` are the same orange road bike: `favicon.svg` (transparent) plus `apple-touch-icon.png` / `icon-192.png` / `icon-512.png` (off-white background for home screens). After changing the artwork, bump the `?v=` query on their links in `nuxt.config.ts` and `public/site.webmanifest`. Some older components still hand-inline SVGs — prefer `<UIcon>` for new work.
- **Theme:** orange primary, stone neutral. See `CLAUDE.md` for the full conventions.

---

## Key patterns to study

This codebase is intentionally annotated to be a learning reference. A few patterns worth noting:

**Singleton DB pool** (`server/db/index.ts`) — One `pg.Pool` is created for the whole server process. Drizzle wraps it but the pool handles connection reuse transparently.

**Row-level security in routes** — Every workout mutation filters by both `id` AND `userId`. This is the simplest safeguard against insecure direct object reference (IDOR) bugs.

**Timing-safe login** (`server/api/auth/login.post.ts`) — scrypt is run even when the email isn't found, so response times don't reveal whether an email address is registered.

**Server-side metrics with in-process cache** (`server/utils/tss.ts`, `server/utils/metricsCache.ts`) — CTL/ATL/TSB are computed from the full workout history and cached per user in a module-level Map. The cache is invalidated on every workout write (create/edit/delete and the Wahoo webhook upsert) and has a 5-minute TTL as a safety net to roll forward across midnight. For multi-instance deployments, replace the Map with a shared store such as Redis.

**Live projections without a round-trip** (`app/stores/training.ts`) — The store recomputes projected CTL/TSB locally using the same EMA constants as the server, including Suggest-plan draft values that aren't saved yet.

**Structured workout builder** (`WorkoutBuilderTab.vue`) — Composes warmup/cooldown ramps, steady-power blocks, on/off intervals, free rides and text cues on a zone-colored timeline, then exports a Zwift `.zwo` file (parsed/serialized by `shared/utils/zwo.ts`, which treats its input as untrusted). State is local to the component; the only things crossing in are the AI-coach hand-off (`coach` store) and library workouts (`zwiftLibrary` store), whose edits persist only as server-side drafts.

**Secret-authed machine endpoints** — the Wahoo webhook, segments reconcile and Zwift sync routes sit outside session auth by design (`server/middleware/auth.ts` denies every /api route not listed in `shared/utils/authRules.ts`): each checks a constant-time shared-secret match as the very first thing it does.

**Right-sized LLM integration** (`server/utils/anthropic.ts`) — a single streamed, structured-output `fetch` call instead of the SDK; the stream only exists so the timeout bounds time-to-first-token, and the zod schema is the real gate on the response.
