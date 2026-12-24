/**
 * GET /api/history/power-bests
 *
 * The History tab's PBs panel (last 8 weeks vs all time). Ranks every known
 * effort — each ride's FULL power curve (`power_curve`) plus PR rows
 * (`power_bests`). "Last 8 Weeks" is the true rolling max over the trailing 56
 * days; "All Time" is the top 3 DISTINCT values (ties skipped, the next-highest
 * fills the slot).
 *
 * Response shape:
 * {
 *   last8Weeks: Record<duration, watts>,     // single best value
 *   allTime:    Record<duration, watts[]>,   // top 3, descending
 *   durations:  duration[],                  // those with any data
 *   bestMeta:   Record<duration, { date: string, isFresh: boolean }>,
 *   weightKg:   number | null
 * }
 */

import { eq } from 'drizzle-orm'
import { users, POWER_BEST_DURATIONS } from '../../db/schema'
import { useDB } from '../../db'
import { getPowerBestCandidates } from '../../utils/powerBests'
import { EIGHT_WEEKS_MS, topDistinctWatts } from '../../../shared/utils/powerBestRules'

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const db = useDB()

  const [candidates, [userRow]] = await Promise.all([
    getPowerBestCandidates(db, user.id),
    db.select({ weightKg: users.weightKg }).from(users).where(eq(users.id, user.id)),
  ])

  const cutoffStr = new Date(Date.now() - EIGHT_WEEKS_MS).toISOString().slice(0, 10)

  // Merge candidates from both sources — saved workout bests (tied to a workout date)
  // and Wahoo-derived bests (tied to an activity date) — before ranking. Shared
  // with the write-time best-effort filter (server/utils/powerBests.ts) so the
  // "Last 8 Weeks"/"All Time" columns here and what gets saved as a best effort
  // on a workout can never drift apart.
  const candidatesByDuration = new Map<string, { watts: number; date: string }[]>()
  for (const c of candidates) {
    const list = candidatesByDuration.get(c.duration)
    if (list) list.push({ watts: c.watts, date: c.date })
    else candidatesByDuration.set(c.duration, [{ watts: c.watts, date: c.date }])
  }

  const last8wBests: Record<string, number> = {}
  const allTimeTop3: Record<string, number[]> = {}
  const bestMeta: Record<string, { date: string; isFresh: boolean }> = {}

  for (const [duration, candidates] of candidatesByDuration) {
    const sorted = [...candidates].sort((a, b) => b.watts - a.watts)
    allTimeTop3[duration] = topDistinctWatts(sorted.map((c) => c.watts))

    const best8w = sorted.find((c) => c.date >= cutoffStr)
    if (best8w) last8wBests[duration] = best8w.watts

    const top = sorted[0]!
    bestMeta[duration] = {
      date: top.date,
      isFresh: best8w != null && best8w.watts === top.watts,
    }
  }

  return {
    last8Weeks: last8wBests,
    allTime: allTimeTop3,
    durations: POWER_BEST_DURATIONS.filter((d) => allTimeTop3[d]?.length),
    bestMeta,
    weightKg: userRow?.weightKg ?? null,
  }
})
