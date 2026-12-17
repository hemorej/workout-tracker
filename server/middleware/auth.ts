import { createRateLimiter, isSameOrigin, needsSameOrigin, needsSession } from '../../shared/utils/authRules'

const allowLoginAttempt = createRateLimiter(10, 15 * 60_000)

/**
 * Default-deny gate for /api: every route needs a user session unless shared/utils/authRules.ts lists it.
 * Handlers keep their own requireUserSession call as a second check.
 */
export default defineEventHandler(async (event) => {
  const path = event.path

  if (needsSameOrigin(path, event.method)) {
    const ok = isSameOrigin(
      getRequestHeader(event, 'origin'),
      getRequestHeader(event, 'x-forwarded-host') ?? getRequestHeader(event, 'host'),
      getRequestHeader(event, 'sec-fetch-site'),
    )
    if (!ok) {
      getLogger('auth').warn('auth.cross_site_rejected', { requestId: event.context.requestId })
      throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
    }
  }

  if (path.split('?')[0] === '/api/auth/login' && event.method === 'POST') {
    // X-Real-IP is set by nginx; the app listens on loopback only
    const ip = getRequestHeader(event, 'x-real-ip') ?? event.node.req.socket.remoteAddress ?? 'unknown'
    if (!allowLoginAttempt(ip)) throw createError({ statusCode: 429, statusMessage: 'Too many attempts. Try again later.' })
  }

  if (needsSession(path)) await requireUserSession(event)
})
