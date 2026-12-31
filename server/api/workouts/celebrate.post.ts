/**
 * POST /api/workouts/celebrate
 *
 * Atomically claims every auto-ingested workout the user hasn't been
 * congratulated for yet (`celebrate_pending`), flips the flag off and returns
 * them. A single UPDATE … RETURNING means two tabs/devices can't both get the
 * same ride. The celebration plays later, once the ride's edit form closes.
 *
 * Returns 200 { workouts: [{ id, date, name, tss }] } (empty when nothing is pending).
 */

import { and, eq } from 'drizzle-orm'
import { workouts } from '../../db/schema'
import { useDB } from '../../db'

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)

  const claimed = await useDB()
    .update(workouts)
    .set({ celebratePending: false })
    .where(and(eq(workouts.userId, user.id), eq(workouts.celebratePending, true)))
    .returning({ id: workouts.id, date: workouts.date, name: workouts.name, tss: workouts.tss })

  if (claimed.length > 0) {
    getLogger('workouts').info('workouts.celebration_claimed', {
      requestId: event.context.requestId,
      count: claimed.length,
    })
  }
  return { workouts: claimed }
})
