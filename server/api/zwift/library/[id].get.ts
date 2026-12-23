/**
 * GET /api/zwift/library/:id
 *
 * Everything the builder needs to open one library workout.
 */

import { and, eq, isNull } from 'drizzle-orm'
import { useDB } from '../../../db'
import { zwiftWorkouts } from '../../../db/schema'
import { parseVersion } from '../../../utils/zwiftLibrary'

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, message: 'invalid id' })

  const db = useDB()
  const [workout] = await db.select().from(zwiftWorkouts)
    .where(and(eq(zwiftWorkouts.id, id), eq(zwiftWorkouts.userId, user.id), isNull(zwiftWorkouts.deletedAt)))
    .limit(1)
  if (!workout) throw createError({ statusCode: 404, message: 'Workout not found' })

  const version = parseVersion(workout.xml)
  if (!version) throw createError({ statusCode: 422, message: 'Stored workout could not be parsed' })

  return {
    id: workout.id,
    path: workout.path,
    editable: workout.editable,
    unsupported: workout.unsupported,
    version,
  }
})
