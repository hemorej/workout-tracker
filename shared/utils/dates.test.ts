import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isoWeek } from './dates.ts'

test('isoWeek', () => {
  const cases: Array<[string, number]> = [
    ['2026-12-14', 51],
    ['2026-12-20', 51],
    ['2026-12-28', 53],
    ['2027-01-03', 53],
    ['2027-01-04', 1],
    ['2025-12-29', 1],
    ['2026-01-01', 1],
    ['2021-01-03', 53],
  ]
  for (const [date, week] of cases) assert.equal(isoWeek(date), week, date)
})
