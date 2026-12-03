/**
 * One-off: copy legacy `wahoo_power_bests` rows into `power_bests`, ahead of
 * dropping the legacy table. Safe to re-run. Must run BEFORE migration 0021,
 * which drops the table.
 *
 * Rows are matched to a workout by date. Per (date, duration) only the highest
 * value is taken; an existing `power_bests` row is only replaced by a higher
 * one. Rows on a day with no workout can't be imported (`power_bests` needs a
 * workout) and are listed so you can decide before dropping the table.
 *
 *   DRY_RUN=1 pnpm dlx dotenv-cli -e .env -- node --experimental-strip-types scripts/import-wahoo-power-bests.ts
 *
 * Uses the sole user; set EMAIL=... if there is more than one.
 */

import { Pool } from 'pg'

const DRY_RUN = process.env.DRY_RUN === '1'

const LEGACY = `
  SELECT achieved_at AS date, duration, max(watts) AS watts
  FROM wahoo_power_bests GROUP BY achieved_at, duration`

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL })
  const client = await pool.connect()
  try {
    const email = process.env.EMAIL
    const { rows: users } = await client.query(
      'SELECT id FROM users WHERE $1::text IS NULL OR email = $1', [email ?? null])
    if (users.length !== 1) throw new Error(`Expected exactly one user, found ${users.length} (set EMAIL=...)`)
    const userId = users[0].id

    await client.query('BEGIN')

    const { rows: orphans } = await client.query(
      `SELECT l.date::text AS date, l.duration, l.watts FROM (${LEGACY}) l
       WHERE NOT EXISTS (SELECT 1 FROM workouts w WHERE w.user_id = $1 AND w.date = l.date)
       ORDER BY l.date, l.duration`, [userId])

    const { rows: written } = await client.query(
      `INSERT INTO power_bests (workout_id, duration, watts)
       SELECT w.id, l.duration, l.watts FROM (${LEGACY}) l
       JOIN workouts w ON w.date = l.date AND w.user_id = $1
       ON CONFLICT (workout_id, duration) DO UPDATE SET watts = excluded.watts
         WHERE excluded.watts > power_bests.watts
       RETURNING workout_id, duration, watts`, [userId])

    const { rows: [total] } = await client.query(`SELECT count(*)::int AS n FROM (${LEGACY}) l`)

    await client.query(DRY_RUN ? 'ROLLBACK' : 'COMMIT')

    console.log(`${total.n} legacy best(s) by day and duration.`)
    console.log(`${DRY_RUN ? '[dry run] would write' : 'Wrote'} ${written.length} to power_bests.`)
    console.log(`${total.n - written.length - orphans.length} already covered.`)
    console.log(`${orphans.length} with no workout that day (NOT imported):`)
    for (const o of orphans) console.log(`  ${o.date}  ${o.duration}  ${o.watts} W`)
  }
  catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
  finally {
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
