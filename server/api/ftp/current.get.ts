/**
 * GET /api/ftp/current
 *
 * The athlete's current FTP in watts — the most recently logged workout's
 * `ftp_watts`, or the fixed fallback (230) if none has ever been set. Thin
 * wrapper over the shared `getCurrentFtpWatts`. Parsing a FIT file uses the FTP
 * on the ride's date instead (`getFtpAsOf`).
 */

import { getCurrentFtpWatts } from '../../utils/ftp'

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const currentFtp = await getCurrentFtpWatts(user.id)
  return { currentFtp }
})
