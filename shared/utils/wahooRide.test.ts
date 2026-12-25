import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rideTypeForWorkoutType, wahooLocalDate } from './wahooRide.ts'

process.env.TZ = 'America/Toronto'

test('cycling workout types map to a ride type', () => {
  for (const id of [0, 11, 13, 14, 15, 16, 17, 64, 70]) assert.equal(rideTypeForWorkoutType(id), 'outdoor', `id ${id}`)
  for (const id of [12, 21, 49, 61, 68]) assert.equal(rideTypeForWorkoutType(id), 'trainer', `id ${id}`)
})

test('non-cycling and unknown workout types are not rides', () => {
  // running, walking, hiking, swimming, gym, treadmill, virtual run, unknown
  for (const id of [1, 6, 9, 25, 42, 56, 71, 255, 999]) assert.equal(rideTypeForWorkoutType(id), undefined, `id ${id}`)
})

test('an evening ride stays on its local day', () => {
  assert.equal(wahooLocalDate('2026-06-11T00:30:00.000Z', 'America/Toronto'), '2026-06-10')
  assert.equal(wahooLocalDate('2026-06-10T14:00:00.000Z', 'America/Toronto'), '2026-06-10')
})

test('the workout time zone wins over the server time zone', () => {
  assert.equal(wahooLocalDate('2026-06-11T00:30:00.000Z', 'Europe/Paris'), '2026-06-11')
})

test('a missing or unknown time zone falls back to the server one', () => {
  for (const zone of [undefined, null, '', 'Not/AZone']) {
    assert.equal(wahooLocalDate('2026-01-11T03:00:00.000Z', zone), '2026-01-10')
  }
})

test('an unparseable start keeps its date prefix', () => {
  assert.equal(wahooLocalDate('2026-06-10Tgarbage'), '2026-06-10')
})
