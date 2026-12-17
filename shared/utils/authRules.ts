// The only API routes reachable without a user session. Everything else under /api is denied by
// server/middleware/auth.ts. The webhook and daemon routes authenticate with their own shared secret.
const PUBLIC_API = new Set([
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/register', // always answers 403
  '/api/_auth/session', // reading or clearing your own cookie
  '/api/wahoo/webhook',
  '/api/segments/reconcile',
  '/api/zwift/activity',
  '/api/zwift/sync',
  '/api/zwift/sync/manifest',
])

/** Routes that take no browser cookie, so the cross-site check does not apply to them. */
const SECRET_AUTHED_API = new Set([
  '/api/wahoo/webhook',
  '/api/segments/reconcile',
  '/api/zwift/activity',
  '/api/zwift/sync',
  '/api/zwift/sync/manifest',
])

function normalise(requestPath: string) {
  const path = requestPath.split('?')[0]!
  // match loosely when deciding what is protected, exactly when deciding what is public
  return { path, loose: path.replace(/\/{2,}/g, '/').toLowerCase() }
}

export function needsSession(requestPath: string): boolean {
  const { path, loose } = normalise(requestPath)
  const isApi = loose === '/api' || loose.startsWith('/api/')
  return isApi && !PUBLIC_API.has(path)
}

/** True for cookie-authed writes, which must come from our own origin. */
export function needsSameOrigin(requestPath: string, method: string): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return false
  const { path, loose } = normalise(requestPath)
  const isApi = loose === '/api' || loose.startsWith('/api/')
  return isApi && !SECRET_AUTHED_API.has(path)
}

/**
 * Browsers always send Origin on cross-site writes. Allow a missing Origin (non-browser clients carry
 * no cookie to abuse) and an Origin whose host matches the one the request was made to.
 */
export function isSameOrigin(origin: string | undefined, host: string | undefined, secFetchSite?: string): boolean {
  if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') return false
  if (!origin) return true
  try { return new URL(origin).host === host } catch { return false }
}

/**
 * Fixed-window counter: true while `key` has made at most `limit` calls in the window.
 * Past `maxKeys` keys, expired ones are dropped; if that is not enough, new keys are refused until
 * some expire. Counts are never reset early, so many addresses cannot wipe each other's limits.
 */
export function createRateLimiter(limit: number, windowMs: number, maxKeys = 10_000) {
  const hits = new Map<string, { count: number, resetAt: number }>()
  return (key: string, now = Date.now()): boolean => {
    const hit = hits.get(key)
    if (hit && now < hit.resetAt) return ++hit.count <= limit
    if (!hit && hits.size >= maxKeys) {
      for (const [k, h] of hits) if (now >= h.resetAt) hits.delete(k)
      if (hits.size >= maxKeys) return false
    }
    hits.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
}
