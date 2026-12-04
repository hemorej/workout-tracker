import * as Sentry from '@sentry/nuxt'

// Bundled into the Nitro server build by @sentry/nuxt. No DSN means the SDK never initialises.
if (process.env.SENTRY_DSN) {
    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        environment: process.env.NODE_ENV,
        // Traces time each request and its database queries.
        tracesSampleRate: 1.0,
        // Sentry collects cookies, headers, bodies and user info by default; keep it all off.
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        // Failed database queries put their values in the message ("params: ..."), and failed
        // downloads quote the URL, whose query string can carry a signature.
        beforeSend(event) {
            for (const e of event.exception?.values ?? []) {
                e.value = e.value
                    ?.replace(/\nparams:[\s\S]*/, '\nparams: [redacted]')
                    .replace(/(https?:\/\/[^\s"?]+)\?[^\s"]*/g, '$1?[redacted]')
            }
            return event
        },
    })
}
