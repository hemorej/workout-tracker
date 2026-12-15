/**
 * One-off backfill: fill `workouts.elevation_gain_m` for rides logged before
 * elevation tracking existed.
 *
 * Only rows where elevation_gain_m IS NULL are touched, so a value from a FIT
 * parse or typed in by hand is never overwritten, and re-running is safe.
 *
 * Source 1 (default, no network): LOCAL FIT files, parsed with the same
 * `parseFitFile` the app uses. Default dirs:
 *   - .data/fit-files                      (webhook / Zwift-daemon storage: <id>-<date>.fit, zwift-<hash>-<date>.fit)
 *   - ~/Documents/Zwift/Activities         (YYYY-MM-DD-HH-MM-SS.fit)
 * Override with FIT_DIRS=/a,/b. Files are matched to a workout by the
 * YYYY-MM-DD in their name, then confirmed by DURATION: every candidate file for
 * the day is parsed and the one whose rounded minutes equal the workout's
 * duration_minutes (the ingest's own rounding) is used. No match (e.g. duration
 * edited by hand, or two different rides that day) ⇒ skipped and listed, never
 * guessed — the same ride stored in two dirs is fine, both match.
 *
 * Source 2 (opt-in, STRAVA=1): for rides still null after the FIT pass that have
 * a `strava_activity_id`, read Strava's `total_elevation_gain` (one
 * GET /activities/:id per ride). Strava smooths differently from the FIT
 * parser, so numbers can differ by a few percent. Rate-limit friendly: at most
 * STRAVA_MAX calls (default 50) per run, ~1.5 s apart, and it stops on the first
 * 429. Needs STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET / STRAVA_REFRESH_TOKEN.
 * Under DRY_RUN=1 it makes NO Strava calls — it only reports how many rides
 * would be fetched.
 *
 * Usage:
 *   DRY_RUN=1 pnpm dlx dotenv-cli -e .env -- pnpm dlx tsx scripts/backfill-elevation.ts          # preview, local files only
 *   pnpm dlx dotenv-cli -e .env -- pnpm dlx tsx scripts/backfill-elevation.ts                     # write from local FIT files
 *   DRY_RUN=1 STRAVA=1 pnpm dlx dotenv-cli -e .env -- pnpm dlx tsx scripts/backfill-elevation.ts  # + how many Strava calls it would make
 *   STRAVA=1 STRAVA_MAX=20 pnpm dlx dotenv-cli -e .env -- pnpm dlx tsx scripts/backfill-elevation.ts
 *
 * Run `pnpm db:migrate` first (adds the elevation_gain_m column).
 */

import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Pool } from 'pg'
import { parseFitFile } from '../server/utils/fit.ts'

const EMAIL = 'jerome.arfouche@pm.me'
/** Elevation doesn't depend on FTP (only TSS/zones do), so any value works for parsing. */
const PARSE_FTP = 230
const DRY_RUN = process.env.DRY_RUN === '1'
const USE_STRAVA = process.env.STRAVA === '1'
const STRAVA_MAX = Number(process.env.STRAVA_MAX ?? 50)
const STRAVA_DELAY_MS = 1500
const FIT_DIRS = (process.env.FIT_DIRS
  ? process.env.FIT_DIRS.split(',').map((d) => d.trim()).filter(Boolean)
  : ['.data/fit-files', join(homedir(), 'Documents/Zwift/Activities')])

if (!process.env.DATABASE_URL) {
  console.error('Error: DATABASE_URL environment variable is not set.')
  process.exit(1)
}

/** date → candidate FIT paths (every file whose name carries that date). */
async function indexFitFiles(): Promise<Map<string, string[]>> {
  const byDate = new Map<string, string[]>()
  for (const dir of FIT_DIRS) {
    let names: string[]
    try {
      names = await readdir(dir)
    }
    catch {
      console.warn(`  (skipping unreadable dir: ${dir})`)
      continue
    }
    let n = 0
    for (const name of names) {
      // "<id>-2026-09-06.fit", "zwift-<hash>-2026-09-06.fit" or "2026-09-06-10-30-00.fit"
      const m = name.match(/(?:^|[-_])(\d{4}-\d{2}-\d{2})(?:-\d{2}-\d{2}-\d{2})?\.fit$/i)
      if (!m) continue
      const path = join(dir, name)
      const list = byDate.get(m[1]!) ?? []
      list.push(path)
      byDate.set(m[1]!, list)
      n++
    }
    console.log(`  ${dir}: ${n} FIT file(s)`)
  }
  return byDate
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function stravaAccessToken(): Promise<string> {
  const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env
  if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
    throw new Error('STRAVA=1 needs STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET and STRAVA_REFRESH_TOKEN')
  }
  const res = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: STRAVA_CLIENT_ID, client_secret: STRAVA_CLIENT_SECRET, refresh_token: STRAVA_REFRESH_TOKEN, grant_type: 'refresh_token' }),
  })
  if (!res.ok) throw new Error(`Strava token refresh failed: ${res.status}`)
  return ((await res.json()) as { access_token: string }).access_token
}

interface Row { id: number, date: string, name: string, durationMinutes: number, stravaId: string | null }

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })

  const { rows: users } = await pool.query('SELECT id FROM users WHERE email = $1', [EMAIL])
  const userId = users[0]?.id
  if (!userId) {
    console.error(`No user found with email: ${EMAIL}`)
    await pool.end()
    process.exit(1)
  }

  const { rows: todo } = await pool.query<{ id: number, date: string, name: string, duration_minutes: number, strava_activity_id: string | null }>(
    `SELECT id, date::text AS date, name, duration_minutes, strava_activity_id::text AS strava_activity_id
     FROM workouts WHERE user_id = $1 AND elevation_gain_m IS NULL ORDER BY date ASC`,
    [userId],
  )
  const rows: Row[] = todo.map((r) => ({ id: r.id, date: r.date, name: r.name, durationMinutes: r.duration_minutes, stravaId: r.strava_activity_id }))
  console.log(`${rows.length} workout(s) without elevation. Indexing FIT files:`)
  const filesByDate = await indexFitFiles()

  const found = new Map<number, { m: number, source: string }>()
  const noFile: Row[] = []
  const noAltitude: string[] = []
  const failed: string[] = []
  const label = (w: Row) => `${w.date}  ${w.name.slice(0, 30).padEnd(30)}`

  // ── Pass 1: local FIT files ─────────────────────────────────────────────
  for (const w of rows) {
    const paths = filesByDate.get(w.date)
    if (!paths?.length) {
      noFile.push(w)
      continue
    }
    try {
      // Pick the file that is THIS workout (duration match), not just the biggest one that day.
      let match: Awaited<ReturnType<typeof parseFitFile>> | null = null
      for (const path of paths) {
        try {
          const metrics = await parseFitFile(await readFile(path), PARSE_FTP)
          if (Math.max(1, Math.round(metrics.durationSeconds / 60)) === w.durationMinutes) {
            match = metrics
            break
          }
        }
        catch { /* unparseable candidate (e.g. an unfinished ride) — try the next */ }
      }
      if (!match) {
        failed.push(`${label(w)}  no FIT file for that day matches ${w.durationMinutes} min — skipped`)
        continue
      }
      if (match.elevationGainM == null) {
        noAltitude.push(`${label(w)}  FIT has no altitude data`)
        continue
      }
      found.set(w.id, { m: match.elevationGainM, source: 'fit' })
      console.log(`  ${DRY_RUN ? '·' : '✓'} ${label(w)}  ${String(match.elevationGainM).padStart(5)} m  (fit)`)
    }
    catch (err) {
      failed.push(`${label(w)}  parse failed: ${(err as Error).message}`)
    }
  }

  // ── Pass 2 (opt-in): Strava, for rides with no usable FIT ───────────────
  const stravaCandidates = rows.filter((w) => !found.has(w.id) && w.stravaId)
  if (USE_STRAVA) {
    const batch = stravaCandidates.slice(0, STRAVA_MAX)
    console.log(`\nStrava fallback: ${stravaCandidates.length} candidate ride(s), ${batch.length} within STRAVA_MAX=${STRAVA_MAX}.`)
    if (DRY_RUN) {
      console.log('  [dry run] no Strava calls made.')
    }
    else if (batch.length > 0) {
      const token = await stravaAccessToken()
      for (const w of batch) {
        const res = await fetch(`https://www.strava.com/api/v3/activities/${w.stravaId}`, { headers: { Authorization: `Bearer ${token}` } })
        if (res.status === 429) {
          console.warn('  Strava rate limit hit (429) — stopping. Re-run later to continue.')
          break
        }
        if (!res.ok) {
          failed.push(`${label(w)}  Strava ${res.status}`)
        }
        else {
          const gain = ((await res.json()) as { total_elevation_gain?: number | null }).total_elevation_gain
          if (gain == null) failed.push(`${label(w)}  Strava has no elevation`)
          else {
            found.set(w.id, { m: Math.round(gain), source: 'strava' })
            console.log(`  ✓ ${label(w)}  ${String(Math.round(gain)).padStart(5)} m  (strava)`)
          }
        }
        await sleep(STRAVA_DELAY_MS)
      }
    }
  }

  // ── Write ───────────────────────────────────────────────────────────────
  if (!DRY_RUN && found.size > 0) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      for (const [id, { m }] of found) {
        // elevation_gain_m IS NULL again: never clobber a value saved since we read.
        await client.query('UPDATE workouts SET elevation_gain_m = $1 WHERE id = $2 AND user_id = $3 AND elevation_gain_m IS NULL', [m, id, userId])
      }
      await client.query('COMMIT')
    }
    catch (err) {
      await client.query('ROLLBACK')
      throw err
    }
    finally {
      client.release()
    }
  }

  const stillMissing = rows.filter((w) => !found.has(w.id))
  console.log(`\n${DRY_RUN ? '[dry run] would set' : 'Set'} elevation on ${found.size} of ${rows.length} workout(s) `
    + `(${[...found.values()].filter((f) => f.source === 'fit').length} from FIT, ${[...found.values()].filter((f) => f.source === 'strava').length} from Strava).`)
  console.log(`${stillMissing.length} left null; ${noFile.length} had no local FIT file (${stravaCandidates.length} of those can use Strava via STRAVA=1).`)
  for (const line of [...noAltitude, ...failed]) console.log(`  ! ${line}`)

  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
