/**
 * Total ascent from a ride's altitude samples (metres, one per FIT record).
 *
 * Raw barometric/GPS altitude is noisy, so summing every positive delta
 * inflates the total badly on a flat ride. Two guards: a centred moving
 * average over `SMOOTHING_WINDOW` samples (skipped for series shorter than the
 * window, where every window would span the whole series and flatten it), then a hysteresis threshold — a
 * climb only counts once altitude has risen `MIN_RISE_M` above the last
 * confirmed low point. Samples may be sparse (`undefined`/NaN are skipped).
 *
 * Erasable TS only, no imports (unit-tested under --experimental-strip-types).
 */

const SMOOTHING_WINDOW = 5
const MIN_RISE_M = 1

export function computeElevationGain(altitudes: (number | undefined | null)[]): number | null {
  const samples = altitudes.filter((a): a is number => typeof a === 'number' && Number.isFinite(a))
  if (samples.length < 2) return null

  const half = Math.floor(SMOOTHING_WINDOW / 2)
  const smooth: number[] = samples.length < SMOOTHING_WINDOW ? [...samples] : []
  for (let i = 0; smooth.length < samples.length; i++) {
    const lo = Math.max(0, i - half)
    const hi = Math.min(samples.length - 1, i + half)
    let sum = 0
    for (let j = lo; j <= hi; j++) sum += samples[j]!
    smooth.push(sum / (hi - lo + 1))
  }

  let gain = 0
  let floor = smooth[0]!
  for (const alt of smooth) {
    if (alt < floor) floor = alt
    else if (alt - floor >= MIN_RISE_M) {
      gain += alt - floor
      floor = alt
    }
  }
  return Math.round(gain)
}
