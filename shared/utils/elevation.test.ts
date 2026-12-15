import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeElevationGain } from './elevation.ts'

test('no or single altitude sample: unknown', () => {
  assert.equal(computeElevationGain([]), null)
  assert.equal(computeElevationGain([100]), null)
  assert.equal(computeElevationGain([undefined, null, NaN]), null)
})

test('flat ride with sensor noise gains nothing', () => {
  const noisy = Array.from({ length: 600 }, (_, i) => 100 + (i % 2 ? 0.4 : -0.4))
  assert.equal(computeElevationGain(noisy), 0)
})

test('steady climb counts the full rise', () => {
  const climb = Array.from({ length: 301 }, (_, i) => 100 + i) // +300 m
  const gain = computeElevationGain(climb)!
  assert.ok(gain >= 295 && gain <= 300, `got ${gain}`)
})

test('descent adds nothing; up-down-up counts both climbs', () => {
  const down = Array.from({ length: 100 }, (_, i) => 500 - i)
  assert.equal(computeElevationGain(down), 0)
  const profile = [
    ...Array.from({ length: 101 }, (_, i) => 100 + i), // +100
    ...Array.from({ length: 101 }, (_, i) => 200 - i), // -100
    ...Array.from({ length: 101 }, (_, i) => 100 + i), // +100
  ]
  const gain = computeElevationGain(profile)!
  assert.ok(gain >= 195 && gain <= 200, `got ${gain}`)
})

test('missing samples are skipped', () => {
  const sparse = Array.from({ length: 201 }, (_, i) => (i % 3 === 1 ? undefined : 100 + i))
  const gain = computeElevationGain(sparse)!
  assert.ok(gain >= 190 && gain <= 200, `got ${gain}`)
})

test('very short series are not smoothed flat', () => {
  assert.equal(computeElevationGain([100, 200, 300]), 200)
  assert.equal(computeElevationGain([100, 101]), 1)
})
