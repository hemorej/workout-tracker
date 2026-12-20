import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weekTotals } from './training.ts'

const plan = (type: string, tss: number | null, durationMinutes: number | null) => ({ type, tss, durationMinutes }) as any
const ride = (tss: number, durationMinutes: number) => ({ tss, durationMinutes, distanceKm: null, elevationGainM: null }) as any
const day = (o: { plan?: any, ride?: any, isPast?: boolean }) =>
  ({ date: '2026-12-14', plan: o.plan ?? null, ride: o.ride ?? null, isPast: o.isPast ?? false }) as any

const totals = (...days: any[]) => {
  const t = weekTotals(days)
  return { tss: t.plannedTss, min: t.plannedMinutes }
}

test('weekTotals: upcoming planned day counts its plan', () => {
  assert.deepEqual(totals(day({ plan: plan('zone2', 60, 90) })), { tss: 60, min: 90 })
})

test('weekTotals: missed day still counts as planned, but not as done', () => {
  const t = weekTotals([day({ plan: plan('zone4', 80, 75), isPast: true })])
  assert.deepEqual([t.plannedTss, t.plannedMinutes, t.doneTss, t.doneMinutes], [80, 75, 0, 0])
})

test('weekTotals: ridden day with a plan uses the plan, done uses the ride', () => {
  const t = weekTotals([day({ plan: plan('zone2', 50, 60), ride: ride(80, 100), isPast: true })])
  assert.deepEqual([t.plannedTss, t.plannedMinutes, t.doneTss, t.doneMinutes], [50, 60, 80, 100])
})

test('weekTotals: unplanned ride falls back to the logged values', () => {
  assert.deepEqual(totals(day({ ride: ride(50, 60), isPast: true })), { tss: 50, min: 60 })
})

test('weekTotals: rest plan counts nothing', () => {
  assert.deepEqual(totals(day({ plan: plan('rest', 0, 0) })), { tss: 0, min: 0 })
})

test('weekTotals: ride on a rest day ignores the rest plan, even with stale targets', () => {
  assert.deepEqual(totals(day({ plan: plan('rest', 80, 90), ride: ride(50, 60), isPast: true })), { tss: 50, min: 60 })
  assert.deepEqual(totals(day({ plan: plan('rest', 0, 0), ride: ride(60, 60), isPast: true })), { tss: 60, min: 60 })
})
