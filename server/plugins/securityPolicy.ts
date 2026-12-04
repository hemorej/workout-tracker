import { randomBytes } from 'node:crypto'

/**
 * Sends a Content-Security-Policy with every server-rendered page, and stamps a
 * per-request nonce on the scripts Nuxt emits. `body` (the rendered app) is
 * deliberately left alone, so markup injected there never receives the nonce.
 */
export default defineNitroPlugin((nitroApp) => {
    // The browser SDK posts errors to the DSN's host.
    const dsn = process.env.NUXT_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN
    const errorHost = dsn && URL.canParse(dsn) ? ` ${new URL(dsn).origin}` : ''

    // The Vite dev server needs inline scripts, eval and websockets.
    if (import.meta.dev) return

    nitroApp.hooks.hook('render:html', (html, { event }) => {
        const nonce = randomBytes(16).toString('base64')
        const addNonce = (chunk: string) => chunk.replace(/<script\b/g, `<script nonce="${nonce}"`)

        html.head = html.head.map(addNonce)
        html.bodyPrepend = html.bodyPrepend.map(addNonce)
        html.bodyAppend = html.bodyAppend.map(addNonce)

        setResponseHeader(event, 'Content-Security-Policy', [
            "default-src 'self'",
            `script-src 'self' 'nonce-${nonce}'`,
            // 'unsafe-inline': Nuxt UI's injected theme <style> tags and bound style attributes.
            "style-src 'self' 'unsafe-inline'",
            // blob:: photo overlay previews of a locally chosen file.
            "img-src 'self' data: blob:",
            "font-src 'self'",
            `connect-src 'self'${errorHost}`,
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'self'",
        ].join('; '))
    })
})
