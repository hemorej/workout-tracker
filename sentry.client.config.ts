import * as Sentry from '@sentry/nuxt'

const dsn = useRuntimeConfig().public.sentry?.dsn

// No DSN (dev, CI, forks) means the SDK never initialises and nothing is sent.
if (dsn) {
    Sentry.init({
        dsn,
        tracesSampleRate: 0,
        // Sentry collects cookies, headers, bodies and user info by default; keep it all off.
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    })
}
