/**
 * Shared shaping for the Workout builder's Zwift library (session-authed
 * endpoints under server/api/zwift/library and server/api/zwift/drafts).
 *
 * The mirror rows (`zwift_workouts`) are written only by the sync daemon; what
 * the web UI adds is `zwift_workout_drafts`. A draft is *stale* when the file
 * on disk changed after the draft was started (`baseHash` ≠ `contentHash`)
 * AND the two describe different workouts (`draftModelHash` ≠ `modelHash`) — if only the
 * bytes differ the model is the same and there is nothing to resolve.
 */

import {
  flattenTextEvents,
  parseZwo,
  zwoSegments,
  type ZwoBlock,
  type ZwoMeta,
  type ZwoTimelineEvent,
} from '../../shared/utils/zwo'
import type { ZwiftWorkout, ZwiftWorkoutDraft } from '../db/schema'
import { draftModelHash } from './zwiftSync'

/** One version (disk or draft) of a workout, in the builder's absolute-time event model. */
export interface LibraryVersion {
  meta: ZwoMeta
  /** Blocks with `textEvents` stripped — they live in `events` as absolute times. */
  blocks: ZwoBlock[]
  events: ZwoTimelineEvent[]
  durationSec: number
  tss: number
  editable: boolean
}

/** Parses a stored/draft `.zwo` into the builder's model; null if it no longer parses. */
export function parseVersion(xml: string): LibraryVersion | null {
  const parsed = parseZwo(xml)
  if (!parsed.ok) return null
  const { workout } = parsed
  const flat = flattenTextEvents(workout.blocks)
  return {
    meta: workout.meta,
    blocks: flat.blocks,
    events: flat.events,
    durationSec: Math.round(workout.durationSec),
    tss: workout.tss,
    editable: workout.editable,
  }
}

/** True when a draft's base file changed on disk *and* describes a different workout than the draft. */
export function isStaleDraft(workout: Pick<ZwiftWorkout, 'contentHash' | 'modelHash'>, draft: Pick<ZwiftWorkoutDraft, 'baseHash' | 'xml'> | null | undefined): boolean {
  return !!draft && draft.baseHash !== workout.contentHash && draftModelHash(draft.xml) !== workout.modelHash
}

/**
 * Compact drawable form used by the list thumbnails / preview: `segs` are
 * {d: seconds, a/b: start/end power as fraction of FTP, t: 'f' freeride | 's'},
 * `tot` the total seconds, `ev` the text-cue events.
 */
export function timelineOf(version: LibraryVersion) {
  const segs = zwoSegments(version.blocks).map(s => ({
    d: s.duration,
    a: s.powerStart,
    b: s.powerEnd,
    t: s.free ? 'f' as const : 's' as const,
  }))
  return {
    segs,
    tot: Math.max(1, segs.reduce((sum, s) => sum + s.d, 0)),
    ev: version.events.map(e => ({ at: e.at, text: e.text })),
  }
}
