/**
 * GET /api/zwift/library
 *
 * The Workout builder's library panel: every live (not soft-deleted) mirrored
 * workout with the facts the list needs (duration, TSS, zone, thumbnail
 * segments).
 */

import { and, eq, isNull } from 'drizzle-orm'
import { useDB } from '../../../db'
import { zwiftWorkouts } from '../../../db/schema'
import { parseVersion, timelineOf } from '../../../utils/zwiftLibrary'

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const db = useDB()

  const rows = await db.select().from(zwiftWorkouts)
    .where(and(eq(zwiftWorkouts.userId, user.id), isNull(zwiftWorkouts.deletedAt)))

  const workouts = rows.flatMap((w) => {
    const shown = parseVersion(w.xml)
    if (!shown) return []
    return [{
      id: w.id,
      name: shown.meta.name || w.name,
      path: w.path,
      durationSec: shown.durationSec,
      tss: shown.tss,
      zone: w.zone,
      editable: w.editable,
      updatedAt: w.updatedAt.toISOString(),
      timeline: timelineOf(shown),
    }]
  })

  workouts.sort((a, b) => a.name.localeCompare(b.name))
  return { workouts }
})
