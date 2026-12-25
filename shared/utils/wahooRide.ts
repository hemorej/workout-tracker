/**
 * Pure rules for reading a Wahoo Cloud API workout. Import-free so it runs under
 * `node --experimental-strip-types` for tests.
 *
 * Type ids are from the Workout Types table at cloud-api.wahooligan.com. Id 0 is
 * also used by never-ridden plan entries, so callers must check `plan_id` too.
 */

const OUTDOOR_BIKING_WORKOUT_TYPE_IDS = new Set([
  0, // BIKING
  11, // BIKING_CYCLECROSS
  13, // BIKING_MOUNTAIN
  14, // BIKING_RECUMBENT
  15, // BIKING_ROAD
  16, // BIKING_TRACK
  17, // BIKING_MOTOCYCLING
  64, // EBIKING
  70, // HANDCYCLING
])

const INDOOR_WORKOUT_TYPE_IDS = new Set([
  12, // BIKING_INDOOR
  21, // FE_BIKE (fitness-equipment bike)
  49, // BIKING_INDOOR_CYCLING_CLASS
  61, // BIKING_INDOOR_TRAINER
  68, // BIKING_INDOOR_VIRTUAL (Zwift)
])

/** `undefined` means the workout is not a bike ride. */
export function rideTypeForWorkoutType(workoutTypeId: number): 'trainer' | 'outdoor' | undefined {
  if (INDOOR_WORKOUT_TYPE_IDS.has(workoutTypeId)) return 'trainer'
  if (OUTDOOR_BIKING_WORKOUT_TYPE_IDS.has(workoutTypeId)) return 'outdoor'
  return undefined
}

/**
 * The ride's local calendar day. Wahoo's `starts` is UTC, so slicing it puts an
 * evening ride on the next day west of Greenwich. Uses the workout's IANA
 * `time_zone` when Wahoo sends one, else the server's own timezone.
 */
export function wahooLocalDate(starts: string, timeZone?: string | null): string {
  const instant = new Date(starts)
  if (Number.isNaN(instant.getTime())) return String(starts).slice(0, 10)

  const format = (zone?: string) => new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(instant)

  try {
    return format(timeZone || undefined)
  }
  catch {
    return format() // unrecognised zone name
  }
}
