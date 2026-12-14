/** Calendar-date helpers for YYYY-MM-DD strings (shared by the Training tab and its API). */

/** `date` shifted by `days` calendar days. */
export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The Monday of `date`'s week. */
export function mondayOf(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDaysIso(date, dow === 0 ? -6 : 1 - dow)
}

/** Today in the runtime's local calendar (browser on the client, server TZ in the API). */
export function localDateIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** ISO 8601 week number (1–53) of `date` (YYYY-MM-DD). */
export function isoWeek(date: string): number {
  const d = new Date(`${date}T00:00:00Z`)
  const dow = d.getUTCDay() || 7 // Mon=1 … Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dow) // Thursday of this week decides the year
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1)
  return Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7)
}
