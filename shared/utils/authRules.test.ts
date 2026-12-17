import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRateLimiter, isSameOrigin, needsSameOrigin, needsSession } from './authRules.ts'

test('API routes are protected unless listed', () => {
  for (const path of ['/api/workouts', '/api', '//api/workouts', '/API/workouts', '/api/auth/other', '/api/wahoo/webhook/x', '/api/zwift/library']) {
    assert.equal(needsSession(path), true, path)
  }
  for (const path of ['/api/auth/login', '/api/wahoo/webhook', '/api/zwift/sync/manifest?x=1', '/api/_auth/session', '/login', '/']) {
    assert.equal(needsSession(path), false, path)
  }
})

test('cross-site check covers cookie-authed writes only', () => {
  assert.equal(needsSameOrigin('/api/workouts', 'POST'), true)
  assert.equal(needsSameOrigin('/api/auth/login', 'POST'), true)
  assert.equal(needsSameOrigin('/api/workouts', 'GET'), false)
  assert.equal(needsSameOrigin('/api/wahoo/webhook', 'POST'), false)
})

test('same-origin rule', () => {
  assert.equal(isSameOrigin(undefined, 'a.example'), true)
  assert.equal(isSameOrigin('https://a.example', 'a.example'), true)
  assert.equal(isSameOrigin('https://evil.example', 'a.example'), false)
  assert.equal(isSameOrigin('null', 'a.example'), false)
  assert.equal(isSameOrigin(undefined, 'a.example', 'cross-site'), false)
})

test('rate limiter blocks past the limit and resets after the window', () => {
  const allow = createRateLimiter(2, 1000)
  assert.deepEqual([allow('a', 0), allow('a', 1), allow('a', 2), allow('b', 2), allow('a', 1000)], [true, true, false, true, true])
})

test('every public route exists, and every other API route is behind the session gate', async () => {
  const { readdirSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const routes: string[] = []
  const walk = (dir: string, prefix: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) { walk(full, `${prefix}/${name}`); continue }
      const m = name.match(/^(.*?)(?:\.(?:get|post|put|patch|delete))?\.ts$/)
      if (!m) continue
      routes.push(m[1] === 'index' ? prefix : `${prefix}/${m[1]}`)
    }
  }
  walk(new URL('../../server/api', import.meta.url).pathname, '/api')
  const open = routes.filter(r => !r.includes('[') && !needsSession(r))
  assert.deepEqual(open.sort(), [
    '/api/auth/login', '/api/auth/logout', '/api/auth/register', '/api/segments/reconcile',
    '/api/wahoo/webhook', '/api/zwift/activity', '/api/zwift/sync', '/api/zwift/sync/manifest',
  ])
})
