/**
 * GET /api/history
 *
 * Returns the training history aggregated by week, month and year (all three at
 * once, so switching views needs no refetch) plus the current FTP. The
 * power-bests panel has its own endpoint, power-bests.get.ts.
 *
 * Response shape:
 * {
 *   periods:     Record<'week' | 'month' | 'year', PeriodEntry[]>  — newest first; PeriodEntry =
 *                { key, label, tssTotal, hoursTotal, kmTotal, elevationTotal,
 *                  workoutCount, hasFtp, ftpWatts, hasPowerBests }
 *   currentFtp:  number | null
 * }
 */

import { eq, asc, sql } from 'drizzle-orm'
import { workouts } from '../../db/schema'
import { useDB } from '../../db'

type GroupBy = 'week' | 'month' | 'year'

function getWeekMonday(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00')
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return d.toISOString().slice(0, 10)
}

function getPeriodKey(dateStr: string, groupBy: GroupBy): string {
  if (groupBy === 'year') return dateStr.slice(0, 4)
  if (groupBy === 'month') return dateStr.slice(0, 7)
  return getWeekMonday(dateStr)
}

function formatLabel(key: string, groupBy: GroupBy): string {
  if (groupBy === 'year') return key
  if (groupBy === 'month') {
    const parts = key.split('-')
    const year = Number(parts[0] ?? 0)
    const month = Number(parts[1] ?? 1)
    const d = new Date(year, month - 1, 1)
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  }
  // week: key is the Monday date
  const monday = new Date(key + 'T00:00')
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${fmt(monday)} – ${fmt(sunday)}`
}

interface HistoryRow {
  date: string
  tss: number
  durationMinutes: number
  distanceKm: number | null
  elevationGainM: number | null
  ftpWatts: number | null
  hasPowerBests: boolean
}

/** Totals per period, newest first. `rows` must be sorted by date ascending. */
function groupPeriods(rows: HistoryRow[], groupBy: GroupBy) {
  const periodMap = new Map<string, {
    tssTotal: number
    minutesTotal: number
    kmTotal: number
    elevationTotal: number
    workoutCount: number
    hasFtp: boolean
    hasPowerBests: boolean
    ftpWatts: number | null
  }>()

  for (const w of rows) {
    const key = getPeriodKey(w.date, groupBy)
    if (!periodMap.has(key)) {
      periodMap.set(key, {
        tssTotal: 0,
        minutesTotal: 0,
        kmTotal: 0,
        elevationTotal: 0,
        workoutCount: 0,
        hasFtp: false,
        hasPowerBests: false,
        ftpWatts: null,
      })
    }
    const p = periodMap.get(key)!
    p.tssTotal += w.tss
    p.minutesTotal += w.durationMinutes
    p.kmTotal += w.distanceKm ?? 0
    p.elevationTotal += w.elevationGainM ?? 0
    p.workoutCount += 1
    if (w.ftpWatts != null) {
      p.hasFtp = true
      p.ftpWatts = w.ftpWatts
    }
    if (w.hasPowerBests) {
      p.hasPowerBests = true
    }
  }

  return [...periodMap.keys()]
    .sort()
    .reverse()
    .map((key) => {
      const p = periodMap.get(key)!
      return {
        key,
        label: formatLabel(key, groupBy),
        tssTotal: p.tssTotal,
        hoursTotal: p.minutesTotal / 60,
        kmTotal: Math.round(p.kmTotal),
        elevationTotal: p.elevationTotal,
        workoutCount: p.workoutCount,
        hasFtp: p.hasFtp,
        hasPowerBests: p.hasPowerBests,
        ftpWatts: p.ftpWatts,
      }
    })
}

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)

  // `hasPowerBests` is an EXISTS subquery rather than a second query with every
  // workout id in an IN list. Table names are written out in the subquery on
  // purpose: Drizzle drops qualifiers in single-table selects, which would bind
  // `id` to pb.id.
  const rows = await useDB()
    .select({
      date: workouts.date,
      tss: workouts.tss,
      durationMinutes: workouts.durationMinutes,
      distanceKm: workouts.distanceKm,
      elevationGainM: workouts.elevationGainM,
      ftpWatts: workouts.ftpWatts,
      hasPowerBests: sql<boolean>`exists (select 1 from power_bests pb where pb.workout_id = workouts.id)`,
    })
    .from(workouts)
    .where(eq(workouts.userId, user.id))
    .orderBy(asc(workouts.date))

  return {
    periods: {
      week: groupPeriods(rows, 'week'),
      month: groupPeriods(rows, 'month'),
      year: groupPeriods(rows, 'year'),
    },
    // The latest marker (rows are sorted by date ascending)
    currentFtp: rows.findLast(w => w.ftpWatts != null)?.ftpWatts ?? null,
  }
})
