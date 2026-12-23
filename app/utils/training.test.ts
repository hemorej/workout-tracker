import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planZoneFor, weekTotals } from './training.ts'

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

test('weekTotals: missed day counts as neither planned nor done', () => {
  const t = weekTotals([day({ plan: plan('zone4', 80, 75), isPast: true })])
  assert.deepEqual([t.plannedTss, t.plannedMinutes, t.doneTss, t.doneMinutes], [0, 0, 0, 0])
})

test('weekTotals: ridden day with a plan uses the logged values', () => {
  const t = weekTotals([day({ plan: plan('zone2', 50, 60), ride: ride(80, 100), isPast: true })])
  assert.deepEqual([t.plannedTss, t.plannedMinutes, t.doneTss, t.doneMinutes], [80, 100, 80, 100])
})

test('weekTotals: mid-week total is logged rides plus upcoming plans', () => {
  const week = (todayTss: number) => totals(
    day({ ride: ride(48, 68), isPast: true }),
    day({ plan: plan('zone5', 55, 60), ride: ride(todayTss, 54) }),
    day({ plan: plan('zone2', 40, 50) }),
    day({ plan: plan('zone2', 75, 90) }),
    day({ plan: plan('zone2', 55, 70) }),
  ).tss
  assert.equal(week(63), 281)
  assert.equal(week(50), 268)
})

test('weekTotals: unplanned ride counts the logged values', () => {
  assert.deepEqual(totals(day({ ride: ride(50, 60), isPast: true })), { tss: 50, min: 60 })
})

test('weekTotals: target stays the plan, so progress shows missed and over-target sessions', () => {
  const over = weekTotals([day({ plan: plan('zone2', 50, 60), ride: ride(80, 60), isPast: true })])
  assert.deepEqual([over.doneTss, over.targetTss], [80, 50])
  const missed = weekTotals([
    day({ plan: plan('zone2', 60, 60), ride: ride(60, 60), isPast: true }),
    day({ plan: plan('zone2', 60, 60), isPast: true }),
  ])
  assert.deepEqual([missed.doneTss, missed.targetTss, missed.plannedTss], [60, 120, 60])
  assert.equal(weekTotals([day({ ride: ride(50, 60), isPast: true })]).targetTss, 50)
  assert.equal(weekTotals([day({ plan: plan('rest', 80, 90), ride: ride(50, 60), isPast: true })]).targetTss, 50)
})

test('weekTotals: rest plan counts nothing', () => {
  assert.deepEqual(totals(day({ plan: plan('rest', 0, 0) })), { tss: 0, min: 0 })
})

test('weekTotals: ride on a rest day ignores the rest plan, even with stale targets', () => {
  assert.deepEqual(totals(day({ plan: plan('rest', 80, 90), ride: ride(50, 60), isPast: true })), { tss: 50, min: 60 })
  assert.deepEqual(totals(day({ plan: plan('rest', 0, 0), ride: ride(60, 60), isPast: true })), { tss: 60, min: 60 })
})

test('planZoneFor: builder types map onto planner zones', () => {
  assert.equal(planZoneFor('Endurance'), 'zone2')
  assert.equal(planZoneFor('Threshold'), 'zone4')
  assert.equal(planZoneFor('VO2Max'), 'zone5')
  assert.equal(planZoneFor('Sprint'), 'zone6')
})
