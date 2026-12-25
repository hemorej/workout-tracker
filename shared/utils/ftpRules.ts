/**
 * Pure FTP-on-a-date rule. Import-free so it runs under
 * `node --experimental-strip-types` for tests.
 *
 * `ftp_watts` is a sparse marker, so the FTP on a date is the latest marker on
 * or before it. A ride older than the first marker uses the earliest one.
 */

export interface FtpMarker {
  /** YYYY-MM-DD */
  date: string
  ftpWatts: number
}

/** Undefined only when there are no markers at all. `markers` may be in any order. */
export function ftpOnDate(markers: FtpMarker[], date: string): number | undefined {
  let onOrBefore: FtpMarker | undefined
  let earliest: FtpMarker | undefined
  for (const m of markers) {
    if (!earliest || m.date < earliest.date) earliest = m
    if (m.date <= date && (!onOrBefore || m.date > onOrBefore.date)) onOrBefore = m
  }
  return (onOrBefore ?? earliest)?.ftpWatts
}
