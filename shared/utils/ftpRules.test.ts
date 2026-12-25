import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ftpOnDate } from './ftpRules.ts'

const markers = [
  { date: '2026-06-01', ftpWatts: 260 },
  { date: '2026-01-10', ftpWatts: 220 },
  { date: '2026-03-15', ftpWatts: 240 },
]

test('a ride uses the latest marker on or before its date', () => {
  assert.equal(ftpOnDate(markers, '2026-02-01'), 220)
  assert.equal(ftpOnDate(markers, '2026-03-14'), 220)
  assert.equal(ftpOnDate(markers, '2026-03-15'), 240)
  assert.equal(ftpOnDate(markers, '2026-12-01'), 260)
})

test('a ride older than the first marker uses the earliest one', () => {
  assert.equal(ftpOnDate(markers, '2025-05-05'), 220)
})

test('no markers means no FTP', () => {
  assert.equal(ftpOnDate([], '2026-05-05'), undefined)
})
