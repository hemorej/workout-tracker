/**
 * FIT file parsing — normalized power, TSS, and power-curve bests straight
 * from the raw per-second record stream a head unit/trainer wrote, rather
 * than a third party's smoothed/compressed numbers.
 *
 * Used by server/utils/wahoo.ts (files downloaded from Wahoo's Cloud API),
 * POST /api/fit/upload (manual upload for indoor/Zwift rides), the Wahoo
 * webhook, and the one-off scripts under scripts/. Callers shape the result
 * into workout fields via `metricsToWorkoutFields` (./fitWorkout). Formerly a
 * standalone CLI (scripts/analyze-fit.ts) — folded in here once the app
 * started doing this parsing itself on every logged ride.
 */

import FitParser from 'fit-file-parser'
import { computeElevationGain } from '../../shared/utils/elevation'
import { POWER_BEST_DURATIONS, type PowerBestDuration, type WorkoutLap } from '../db/schema'

// duration label -> seconds, matches POWER_BEST_DURATIONS in server/db/schema.ts
const DURATION_SECONDS: Record<PowerBestDuration, number> = {
  '5sec': 5,
  '15sec': 15,
  '30sec': 30,
  '1min': 60,
  '2min': 120,
  '3min': 180,
  '5min': 300,
  '8min': 480,
  '10min': 600,
  '15min': 900,
  '20min': 1200,
  '30min': 1800,
  '45min': 2700,
  '1h': 3600,
}

interface FitRecord {
  timestamp?: Date
  power?: number
  /** Cumulative distance in meters (lengthUnit: 'm' below) */
  distance?: number
  /** Metres (lengthUnit: 'm'); `enhanced_altitude` is the higher-resolution field newer devices write. */
  altitude?: number
  enhanced_altitude?: number
  heart_rate?: number
  cadence?: number
}

interface FitEvent {
  event?: string
  event_type?: string
  timestamp?: Date
}

/**
 * Raw shape of a FIT `session` message (mesg_num 18). normalized_power,
 * training_stress_score and intensity_factor are all optional per the FIT
 * profile — populated only if the recording device computed them (which
 * itself requires an FTP/threshold configured on the device), so a native
 * head-unit file (e.g. Wahoo ELEMNT) usually has them, while many
 * Zwift/manual-upload files don't.
 */
interface FitSession {
  normalized_power?: number
  training_stress_score?: number
  intensity_factor?: number
  /** Metres — the device's own total ascent, when it recorded altitude. */
  total_ascent?: number
}

/** Raw shape of a FIT `lap` message, per the Garmin profile (mesg_num 19). */
interface FitLap {
  total_elapsed_time?: number
  total_timer_time?: number
  total_distance?: number
  avg_power?: number
  max_power?: number
  avg_heart_rate?: number
  max_heart_rate?: number
  avg_cadence?: number
  /** Already converted to km/h — FitParser is constructed with speedUnit: 'km/h' below. */
  avg_speed?: number
}

/** Maps raw FIT lap messages to our stored shape, numbering them 1-based in file order. */
function computeLaps(rawLaps: FitLap[]): WorkoutLap[] {
  return rawLaps.map((lap, i) => ({
    lapNumber: i + 1,
    durationSeconds: Math.round(lap.total_timer_time ?? lap.total_elapsed_time ?? 0),
    distanceMeters: Math.round(lap.total_distance ?? 0),
    avgPower: lap.avg_power ?? null,
    maxPower: lap.max_power ?? null,
    avgHr: lap.avg_heart_rate ?? null,
    maxHr: lap.max_heart_rate ?? null,
    avgCadence: lap.avg_cadence ?? null,
    avgSpeedKph: lap.avg_speed != null ? Math.round(lap.avg_speed * 10) / 10 : null,
  }))
}

/**
 * Pause windows derived from raw 'timer' events. fit-file-parser's own
 * `timer_time` field (elapsedRecordField option) only subtracts pauses whose
 * event_type is 'stop_all' (auto-pause) — it ignores 'stop', which is what
 * Wahoo's ELEMNT firmware tags *every* pause with, auto or manual, so
 * timer_time never actually got reduced. We compute pause windows ourselves
 * from all stop/stop_all → start pairs. Note the device already omits
 * records entirely during a pause (confirmed against a real ELEMNT ROAM
 * file — record count exactly matches the file's own total_timer_time in
 * seconds), so these windows aren't for filtering records; they're for
 * reconstructing moving-time-elapsed per record (see pausedSecondsBefore),
 * since consecutive kept records straddle the paused gap and a naive
 * timestamp-delta sum would silently re-add it.
 */
function computePausedIntervals(events: FitEvent[]): { start: number, end: number }[] {
  const pauses: { start: number, end: number }[] = []
  let openStart: number | null = null
  for (const e of events) {
    if (e.event !== 'timer' || !e.timestamp) continue
    if ((e.event_type === 'stop' || e.event_type === 'stop_all') && openStart === null) {
      openStart = e.timestamp.getTime()
    }
    else if (e.event_type === 'start' && openStart !== null) {
      pauses.push({ start: openStart, end: e.timestamp.getTime() })
      openStart = null
    }
  }
  return pauses
}

export interface ParsedFitMetrics {
  durationSeconds: number
  avgPower: number
  maxPower: number
  normalizedPower: number
  intensityFactor: number
  tss: number
  /** Best rolling-average power per duration bucket the ride was long enough to fill. */
  bests: Partial<Record<PowerBestDuration, number>>
  /** Total distance recorded, if the device provided it (0 for trainer rides with no distance data). */
  distanceMeters: number
  /** Total ascent in metres; null if the file carries no altitude data at all. */
  elevationGainM: number | null
  /** Null if the file has no heart-rate readings (not every ride uses a HR strap). */
  avgHr: number | null
  maxHr: number | null
  /** Null if the file has no cadence readings (not every sensor reports it). */
  avgCadence: number | null
  maxCadence: number | null
  /** Per-lap splits, in file order. Empty if the file has no lap messages at all. */
  laps: WorkoutLap[]
  /** Seconds in each of the six power zones [Z1..Z6], bucketed against `ftp`. */
  zoneBuckets: number[]
}

/**
 * Upper FTP-fraction bound of Z1…Z5 (Z6 is the open-ended tail). Mirrors
 * `ZONES` in app/components/WorkoutBuilderTab.vue and `zoneFor`'s `pct <= z.max`
 * (upper bound inclusive) — keep the three in sync.
 */
const ZONE_UPPER_PCT = [0.55, 0.75, 0.90, 1.05, 1.20]

/**
 * Seconds in each of the six power zones, one sample per second, no smoothing.
 * Zero-power (coasting) seconds fall in Z1. Returns a fixed 6-element array
 * [Z1..Z6]; the sum equals `w.length` (≈ moving-time seconds).
 */
function computeZoneBuckets(w: number[], ftp: number): number[] {
  const buckets = [0, 0, 0, 0, 0, 0]
  for (const watts of w) {
    const pct = watts / ftp
    let zi = ZONE_UPPER_PCT.findIndex((max) => pct <= max)
    if (zi === -1) zi = 5
    buckets[zi]!++
  }
  return buckets
}

/** Arithmetic mean; 0 for an empty array. */
function mean(arr: number[] | Float64Array): number {
  if (arr.length === 0) return 0
  let sum = 0
  for (const v of arr) sum += v
  return sum / arr.length
}

/** Normalized Power: 30s rolling average, raised to the 4th power, averaged, 4th root. */
function normalizedPower(w: number[]): number {
  const window = 30
  if (w.length < window) return mean(w)
  const rolling: number[] = []
  const prefix = new Float64Array(w.length + 1)
  for (let i = 0; i < w.length; i++) prefix[i + 1] = prefix[i]! + w[i]!
  for (let i = 0; i + window <= w.length; i++) {
    rolling.push((prefix[i + window]! - prefix[i]!) / window)
  }
  const fourthPowerAvg = mean(rolling.map((v) => v ** 4))
  return fourthPowerAvg ** 0.25
}

/** Sliding-window max average per duration bucket, via prefix sums. */
function computeBests(w: number[]): Partial<Record<PowerBestDuration, number>> {
  const prefix = new Float64Array(w.length + 1)
  for (let i = 0; i < w.length; i++) prefix[i + 1] = prefix[i]! + w[i]!

  const bests: Partial<Record<PowerBestDuration, number>> = {}
  for (const label of POWER_BEST_DURATIONS) {
    const seconds = DURATION_SECONDS[label]
    if (seconds > w.length) continue
    let best = 0
    for (let s = 0; s + seconds <= w.length; s++) {
      const avg = (prefix[s + seconds]! - prefix[s]!) / seconds
      if (avg > best) best = avg
    }
    if (best > 0) bests[label] = Math.round(best)
  }
  return bests
}

/** Longest ride we'll parse (48 h of moving time) — bounds the per-second power array. */
const MAX_RIDE_SECONDS = 48 * 3600

/**
 * Parses a raw FIT file buffer and computes power metrics against the given
 * FTP. Throws if the file has no record data or no power data at all (e.g. a
 * run, or a ride with no power meter/trainer).
 */
/** FIT header sanity: size byte 12 or 14 and the ".FIT" signature at bytes 8–11. */
export function looksLikeFit(buf: Buffer): boolean {
  return buf.length >= 14 && (buf[0] === 12 || buf[0] === 14) && buf.toString('latin1', 8, 12) === '.FIT'
}

export async function parseFitFile(content: Buffer, ftp: number): Promise<ParsedFitMetrics> {
  const parser = new FitParser({
    mode: 'list',
    lengthUnit: 'm',
    speedUnit: 'km/h',
  })

  const data = await parser.parseAsync(content as unknown as ArrayBuffer) as { records?: FitRecord[], events?: FitEvent[], laps?: FitLap[], sessions?: FitSession[] }
  const records: FitRecord[] = data.records ?? []
  const session = data.sessions?.[0]

  if (records.length === 0) {
    throw new Error('No record data found in FIT file.')
  }

  const pauses = computePausedIntervals(data.events ?? [])
  /** Total paused seconds fully elapsed before `ts` — pauses straddling `ts` don't occur since the device emits no records mid-pause. */
  function pausedSecondsBefore(ts: number): number {
    let sum = 0
    for (const p of pauses) if (p.end <= ts) sum += (p.end - p.start) / 1000
    return sum
  }

  const startTs = records[0]!.timestamp?.getTime() ?? 0
  let totalSeconds = 0
  const watts: number[] = []
  for (const r of records) {
    if (!r.timestamp) continue
    const ts = r.timestamp.getTime()
    const movingTime = Math.round((ts - startTs) / 1000 - pausedSecondsBefore(ts))
    if (movingTime < 0) continue
    // Untrusted input: FIT timestamps are uint32 seconds, so two records can
    // sit ~136 years apart and the `watts` fill below would allocate billions
    // of entries (a 42-byte file OOM-crashes the process). Refuse instead.
    if (movingTime > MAX_RIDE_SECONDS) {
      throw new Error('FIT file spans an implausible duration — corrupt or malformed.')
    }
    if (movingTime > totalSeconds) totalSeconds = movingTime
    while (watts.length <= movingTime) watts.push(0)
    if (r.power !== undefined) watts[movingTime] = r.power
  }
  totalSeconds = Math.max(1, totalSeconds)

  if (!watts.some((w) => w > 0)) {
    throw new Error('No power data found in FIT file — not a power-meter/trainer ride?')
  }

  // distance is cumulative — the last record with a value holds the ride total.
  let distanceMeters = 0
  for (const r of records) {
    if (r.distance !== undefined) distanceMeters = r.distance
  }

  // Ascent: the device's own session total when it's positive (same "prefer the
  // recording device" rule as NP/TSS), else computed from the altitude records.
  // A device 0 with real altitude data (some trainer files) falls through to the
  // computed value; null only when neither source exists.
  const computedAscent = computeElevationGain(records.map((r) => r.enhanced_altitude ?? r.altitude))
  const deviceAscent = typeof session?.total_ascent === 'number' && Number.isFinite(session.total_ascent) ? session.total_ascent : null
  const elevationGainM = deviceAscent && deviceAscent > 0
    ? Math.round(deviceAscent)
    : (computedAscent ?? (deviceAscent !== null ? 0 : null))

  const heartRates = records.map((r) => r.heart_rate).filter((v): v is number => v !== undefined)
  const cadences = records.map((r) => r.cadence).filter((v): v is number => v !== undefined)

  // Average power display convention (matches Wahoo/Garmin head units):
  // exclude zero-power (freewheeling/coasting) seconds.
  const nonZeroWatts = watts.filter((w) => w > 0)
  const avgPower = mean(nonZeroWatts.length > 0 ? nonZeroWatts : watts)
  const maxPower = Math.max(...watts)

  // Prefer the recording device's own NP/TSS/IF (session message) when
  // present — it's computed from the device's native sample rate, which
  // tracks noticeably closer to what the head unit displayed than a recompute
  // from the FIT file's 1Hz records can. Recompute per-field (our own 4th-power
  // rolling average over the full watts array, zeros included — that's the
  // whole point of the formula) only where the device didn't provide it.
  const np = session?.normalized_power || normalizedPower(watts)
  const intensityFactor = session?.intensity_factor || np / ftp
  // TSS = (duration_sec * NP * IF) / (FTP * 3600) * 100
  const tss = session?.training_stress_score || (totalSeconds * np * intensityFactor) / (ftp * 3600) * 100

  return {
    durationSeconds: totalSeconds,
    avgPower: Math.round(avgPower),
    maxPower: Math.round(maxPower),
    normalizedPower: Math.round(np),
    intensityFactor: Math.round(intensityFactor * 100) / 100,
    tss: Math.round(tss),
    bests: computeBests(watts),
    distanceMeters: Math.round(distanceMeters),
    elevationGainM,
    avgHr: heartRates.length > 0 ? Math.round(mean(heartRates)) : null,
    maxHr: heartRates.length > 0 ? Math.round(Math.max(...heartRates)) : null,
    avgCadence: cadences.length > 0 ? Math.round(mean(cadences)) : null,
    maxCadence: cadences.length > 0 ? Math.round(Math.max(...cadences)) : null,
    laps: computeLaps(data.laps ?? []),
    zoneBuckets: computeZoneBuckets(watts, ftp),
  }
}
