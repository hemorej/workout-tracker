/**
 * Shared FTP lookups. `workouts.ftp_watts` is a *sparse marker* column — a
 * row carries a value only on the day the athlete's FTP changed to it (see
 * HistoryTab's "FTP updated to X" markers), so the effective FTP on any given
 * day is the most recent marker on or before that day.
 *
 * - `getCurrentFtpWatts` — the latest marker overall, for work about the
 *   athlete today (the AI coach, the builder).
 * - `getFtpAsOf` — the marker in effect on a date. Anything that computes TSS
 *   or time-in-zone from a FIT file uses this with the ride's date, so a
 *   re-parse of an old ride isn't scored against today's FTP.
 *
 * A date before the first marker uses the earliest one; 230 if the athlete has
 * never logged an FTP (see shared/utils/ftpRules.ts).
 */

import { desc, isNotNull, eq, and } from 'drizzle-orm'
import { workouts } from '../db/schema'
import { useDB } from '../db'
import { ftpOnDate, type FtpMarker } from '../../shared/utils/ftpRules'

/** Used when the athlete has never logged an FTP marker. */
const FALLBACK_FTP = 230

/** The most recent `ftp_watts` marker for `userId`, or 230 if none exists. */
export async function getCurrentFtpWatts(userId: number): Promise<number> {
  const db = useDB()

  const [mostRecentFtp] = await db
    .select({ ftpWatts: workouts.ftpWatts })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), isNotNull(workouts.ftpWatts)))
    .orderBy(desc(workouts.date))
    .limit(1)

  return mostRecentFtp?.ftpWatts ?? FALLBACK_FTP
}

/** The FTP in effect on `date` ("YYYY-MM-DD"); see `ftpOnDate`. */
export async function getFtpAsOf(userId: number, date: string): Promise<number> {
  const markers = await useDB()
    .select({ date: workouts.date, ftpWatts: workouts.ftpWatts })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), isNotNull(workouts.ftpWatts)))

  return ftpOnDate(markers as FtpMarker[], date) ?? FALLBACK_FTP
}
