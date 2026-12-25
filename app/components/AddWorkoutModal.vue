<script setup lang="ts">
/**
 * AddWorkoutModal — the form fields only, no modal wrapper.
 *
 * The modal wrapper lives in pages/[[tab]].vue (where the open state is owned).
 * This component just handles form state, validation, and submission.
 *
 * Emits:
 *   saved — workout was created successfully; parent should refresh and close
 *   close — user pressed Cancel; parent should close the modal
 */

import type { NewWorkoutPayload, PowerBestEntry, WorkoutFitData, WorkoutLap } from '#shared/types/training'
import { useTrainingStore } from '~/stores/training'

export interface WorkoutPrefill {
  date: string
  name?: string
  durationMinutes?: number
  /** Pre-filled from a matched Wahoo activity's distance, if any. */
  distanceKm?: number | null
  /** Total ascent in metres, from a parsed FIT file or the saved workout. */
  elevationGainM?: number | null
  /** Pre-filled from the day's planned workout TSS, or computed from a Wahoo FIT file. */
  tss?: number | null
  /** Pre-filled from a matched Wahoo activity's type, if any. */
  rideType?: 'trainer' | 'outdoor' | null
  /** The Strava activity this workout was created from, if picked via "Mark as completed". */
  stravaActivityId?: string | null
  /** Computed from a Wahoo FIT file's power-curve bests, if any. Still user-editable. */
  powerBests?: PowerBestEntry[] | null
  /** Full parsed power curve from a FIT file; carried through untouched to the save call. */
  powerCurve?: PowerBestEntry[] | null
  /** Only set by the "refresh ride data" flow, carrying the existing workout's notes/rpe/ftpWatts/fitData through. */
  notes?: string | null
  rpe?: number | null
  ftpWatts?: number | null
  fitData?: WorkoutFitData | null
  laps?: WorkoutLap[] | null
  /** The values came from a FIT file the user uploaded, so saving a new workout celebrates. */
  manualFit?: boolean
}

const props = defineProps<{
  /** Pre-fills date/name/duration/tss/powerBests, e.g. from a matched Wahoo activity. RPE is never pre-filled, except in edit mode. */
  prefill?: WorkoutPrefill | null
  /** When set, the form edits this existing workout (PATCH) instead of creating a new one (POST). */
  editWorkoutId?: number | null
}>()

const emit = defineEmits<{
  saved: []
  close: []
}>()

const training = useTrainingStore()

// ── Constants ────────────────────────────────────────────────────────────

const POWER_BEST_DURATIONS = [
  '5sec', '15sec', '30sec', '1min', '2min', '3min', '5min',
  '8min', '10min', '15min', '20min', '30min', '45min', '1h',
] as const

// ── Form state ───────────────────────────────────────────────────────────

function todayString(): string {
  return new Date().toISOString().slice(0, 10)
}

const form = reactive({
  date: props.prefill?.date ?? todayString(),
  name: props.prefill?.name ?? '',
  durationMinutes: props.prefill?.durationMinutes ?? null as number | null,
  distanceKm: props.prefill?.distanceKm ?? null as number | null,
  elevationGainM: props.prefill?.elevationGainM ?? null as number | null,
  tss: props.prefill?.tss ?? null as number | null,
  rpe: props.prefill?.rpe ?? null as number | null,
})

// Not user-editable — carried straight through from the matched Wahoo activity, if any.
const rideType = ref<'trainer' | 'outdoor' | null>(props.prefill?.rideType ?? null)

// Auto-expand so pre-filled power bests (from a parsed Wahoo FIT file) are visible immediately.
const optionalExpanded = ref((props.prefill?.powerBests?.length ?? 0) > 0)
const notes = ref(props.prefill?.notes ?? '')
const ftpWatts = ref<number | null>(props.prefill?.ftpWatts ?? null)
const powerBestRows = ref<{ duration: string; watts: number | null }[]>(
  (props.prefill?.powerBests ?? []).map((pb) => ({ duration: pb.duration, watts: pb.watts })),
)
// Carried through from props.prefill by default, and overwritten by a manual
// FIT upload below (see onFitFileSelected) — same fields the Strava/Wahoo
// "Mark as completed" flow prefills, just sourced from a locally-picked file.
const powerCurve = ref<PowerBestEntry[] | null>(props.prefill?.powerCurve ?? null)
const fitData = ref<WorkoutFitData | null>(props.prefill?.fitData ?? null)
const laps = ref<WorkoutLap[] | null>(props.prefill?.laps ?? null)

const manualFit = ref(props.prefill?.manualFit ?? false)
const celebrationTss = useCelebrationTss()

function addPowerBestRow() {
  // Find the first duration not yet used
  const usedDurations = new Set(powerBestRows.value.map((r) => r.duration))
  const next = POWER_BEST_DURATIONS.find((d) => !usedDurations.has(d)) ?? POWER_BEST_DURATIONS[0]
  powerBestRows.value.push({ duration: next, watts: null })
}

function removePowerBestRow(index: number) {
  powerBestRows.value.splice(index, 1)
}

/** Available durations for a given row (not yet used in other rows) */
function availableDurations(rowIndex: number) {
  const usedElsewhere = new Set(
    powerBestRows.value
      .filter((_, i) => i !== rowIndex)
      .map((r) => r.duration),
  )
  return POWER_BEST_DURATIONS.filter((d) => !usedElsewhere.has(d))
}

/** Called by the parent whenever the modal opens */
function reset() {
  form.date = todayString()
  form.name = ''
  form.durationMinutes = null
  form.distanceKm = null
  form.elevationGainM = null
  form.tss = null
  form.rpe = null
  notes.value = ''
  ftpWatts.value = null
  rideType.value = null
  powerBestRows.value = []
  powerCurve.value = null
  uploadedFit = null
  parseRun++
  isUploadingFit.value = false
  optionalExpanded.value = false
  validationError.value = null
  fitData.value = null
  laps.value = null
  uploadError.value = null
  manualFit.value = false
}

defineExpose({ reset })

// ── Submission ───────────────────────────────────────────────────────────

const toast = useToast()
const isLoading = ref(false)
const validationError = ref<string | null>(null)

// ── Manual FIT file upload (optional) ───────────────────────────────────
// Reuses POST /api/fit/upload — the same endpoint and response shape the
// "Mark as completed" indoor/virtual upload flow uses (see [[tab]].vue) —
// to auto-fill duration/distance/elevation/TSS/power bests from a locally-picked FIT
// file, without needing a matched Strava/Wahoo activity.
interface ParsedFitUpload {
  tss: number
  powerBests: { duration: string; watts: number }[]
  powerCurve: { duration: string; watts: number }[]
  durationSeconds: number
  distanceMeters: number
  elevationGainM?: number | null
  fitData: WorkoutFitData
  laps: WorkoutLap[] | null
}

const fitFileInput = ref<HTMLInputElement | null>(null)
const isUploadingFit = ref(false)
const uploadError = ref<string | null>(null)

/** The file behind the current values, re-parsed if the date changes. */
let uploadedFit: File | null = null
let parseRun = 0

function onFitFileSelected(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) return parseFit(file)
}

// TSS, time-in-zone and PRs all depend on the ride's date.
watch(() => form.date, (date) => {
  if (uploadedFit && /^\d{4}-\d{2}-\d{2}$/.test(date)) parseFit(uploadedFit)
})

async function parseFit(file: File) {
  const run = ++parseRun
  uploadedFit = file
  isUploadingFit.value = true
  uploadError.value = null

  try {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('date', form.date)
    const parsed = await $fetch<ParsedFitUpload>('/api/fit/upload', { method: 'POST', body: formData })
    // A newer file or date replaced this request.
    if (run !== parseRun) return

    form.durationMinutes = Math.round(parsed.durationSeconds / 60)
    form.distanceKm = parsed.distanceMeters > 0 ? Math.round((parsed.distanceMeters / 1000) * 10) / 10 : null
    form.elevationGainM = parsed.elevationGainM ?? null
    form.tss = parsed.tss
    powerBestRows.value = parsed.powerBests.map((pb) => ({ duration: pb.duration, watts: pb.watts }))
    powerCurve.value = parsed.powerCurve
    fitData.value = parsed.fitData
    laps.value = parsed.laps
    manualFit.value = true
    if (powerBestRows.value.length > 0) optionalExpanded.value = true

    toast.add({
      title: 'FIT file parsed',
      description: 'Duration, distance, elevation, TSS, and power bests were filled in — review before saving.',
      color: 'success',
    })
  }
  catch (err: unknown) {
    if (run !== parseRun) return
    uploadedFit = null
    uploadError.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? "Couldn't parse that FIT file."
  }
  finally {
    if (run === parseRun) {
      isUploadingFit.value = false
      // Reset so picking the same file again still fires a change event.
      if (fitFileInput.value) fitFileInput.value.value = ''
    }
  }
}

async function handleSubmit() {
  // Values for the old date may still be in the form.
  if (isUploadingFit.value) return
  if (!form.name.trim()) {
    validationError.value = 'Workout name is required.'
    return
  }
  if (!form.durationMinutes || form.durationMinutes <= 0) {
    validationError.value = 'Duration must be a positive number.'
    return
  }
  if (form.tss === null || form.tss < 0) {
    validationError.value = 'TSS must be 0 or greater.'
    return
  }
  if (form.distanceKm !== null && form.distanceKm < 0) {
    validationError.value = 'Distance must be 0 or greater.'
    return
  }

  // Validate power best rows
  for (const row of powerBestRows.value) {
    if (!row.watts || row.watts <= 0) {
      validationError.value = 'All power best entries must have a positive wattage.'
      return
    }
  }

  validationError.value = null
  isLoading.value = true

  const validPowerBests: PowerBestEntry[] = powerBestRows.value
    .filter((r) => r.watts && r.watts > 0)
    .map((r) => ({ duration: r.duration, watts: Math.round(r.watts!) }))

  const payload: NewWorkoutPayload = {
    date: form.date,
    name: form.name.trim(),
    durationMinutes: Math.round(form.durationMinutes),
    // v-model.number leaves '' when a number input is cleared — that must save as null (unknown), not 0.
    distanceKm: typeof form.distanceKm === 'number' ? Math.round(form.distanceKm * 10) / 10 : null,
    elevationGainM: typeof form.elevationGainM === 'number' ? Math.round(form.elevationGainM) : null,
    tss: Math.round(form.tss),
    rpe: form.rpe,
    notes: notes.value.trim() || null,
    ftpWatts: ftpWatts.value ? Math.round(ftpWatts.value) : null,
    rideType: rideType.value,
    powerBests: validPowerBests.length > 0 ? validPowerBests : undefined,
    powerCurve: powerCurve.value ?? undefined,
    fitData: fitData.value ?? undefined,
    laps: laps.value ?? undefined,
    stravaActivityId: props.prefill?.stravaActivityId ?? undefined,
  }

  try {
    if (props.editWorkoutId) {
      await training.updateWorkout(props.editWorkoutId, payload)
      toast.add({ title: 'Workout updated', color: 'success' })
    }
    else {
      await training.addWorkout(payload)
      toast.add({ title: 'Workout logged!', color: 'success' })
      if (manualFit.value) celebrationTss.value = payload.tss
    }
    emit('saved')
  }
  catch (err: unknown) {
    const message = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? 'Failed to save workout.'
    toast.add({ title: 'Error', description: message, color: 'error' })
  }
  finally {
    isLoading.value = false
  }
}
</script>

<template>
  <form method="post" @submit.prevent="handleSubmit" class="space-y-5">

    <!-- Date -->
    <UFormField name="date">
      <template #label>
        <span class="text-xs font-semibold text-stone-500 uppercase tracking-wide">Date</span>
      </template>
      <DateField v-model="form.date" class="h-8 w-full rounded-md bg-white px-2.5 text-sm text-stone-900 ring ring-inset ring-stone-300" />
    </UFormField>

    <!-- Name -->
    <UFormField name="name">
      <template #label>
        <span class="text-xs font-semibold text-stone-500 uppercase tracking-wide">Workout name</span>
      </template>
      <UInput
        v-model="form.name"
        placeholder="e.g. Morning run, Tempo ride…"
        required
        class="w-full"
      />
    </UFormField>

    <!-- FIT file upload (optional) — auto-fills duration/distance/elevation/TSS/power
         bests below, same parser and response shape as the "Mark as
         completed" upload flow (see onFitFileSelected). -->
    <div class="rounded-lg border border-dashed border-stone-200 bg-stone-50 px-4 py-3">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold text-stone-500 uppercase tracking-wide">FIT file (optional)</p>
          <p class="text-xs text-stone-400 mt-0.5">Auto-fills duration, distance, elevation, TSS, and power bests.</p>
        </div>
        <button
          type="button"
          class="shrink-0 inline-flex items-center gap-1.5 text-sm font-semibold text-orange-600 hover:text-orange-700 transition-colors disabled:opacity-50"
          :disabled="isUploadingFit"
          @click="fitFileInput?.click()"
        >
          <BikeSpinner v-if="isUploadingFit" :size="14" />
          {{ isUploadingFit ? 'Parsing…' : 'Upload' }}
        </button>
      </div>
      <input
        ref="fitFileInput"
        type="file"
        accept=".fit"
        class="hidden"
        @change="onFitFileSelected"
      >
      <p v-if="uploadError" class="text-xs text-rose-400 mt-2">{{ uploadError }}</p>
    </div>

    <!-- Duration + Distance + Elevation + TSS + RPE — every value is at most
         3–4 digits, so each field gets a fixed narrow width (labels are kept
         short to fit) and the row wraps only on very narrow screens. -->
    <div class="flex flex-wrap gap-x-2.5 gap-y-3">
      <UFormField name="durationMinutes" class="w-20">
        <template #label>
          <span class="text-[10px] font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">Time (min)</span>
        </template>
        <UInput
          v-model.number="form.durationMinutes"
          type="number" inputmode="numeric" min="1" step="1" placeholder="60"
          required class="w-full"
        />
      </UFormField>

      <UFormField name="distanceKm" class="w-20">
        <template #label>
          <span class="text-[10px] font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">Dist. (km)</span>
        </template>
        <UInput
          v-model.number="form.distanceKm"
          type="number" inputmode="decimal" min="0" step="0.1" placeholder="32.4"
          class="w-full"
        />
      </UFormField>

      <UFormField name="elevationGainM" class="w-20">
        <template #label>
          <span class="text-[10px] font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">Elev. (m)</span>
        </template>
        <UInput
          v-model.number="form.elevationGainM"
          type="number" inputmode="numeric" min="0" step="1" placeholder="450"
          class="w-full"
        />
      </UFormField>

      <UFormField name="tss" class="w-16">
        <template #label>
          <span class="text-[10px] font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">TSS</span>
        </template>
        <UInput
          v-model.number="form.tss"
          type="number" inputmode="numeric" min="0" step="1" placeholder="75"
          required class="w-full"
        />
      </UFormField>

      <!-- RPE (optional) — number input avoids dropdown z-index issues in modals -->
      <UFormField name="rpe" class="w-16">
        <template #label>
          <span class="text-[10px] font-semibold text-stone-500 uppercase tracking-wide whitespace-nowrap">
            RPE <span class="normal-case font-normal text-stone-300">1–10</span>
          </span>
        </template>
        <UInput
          v-model.number="form.rpe"
          type="number"
          inputmode="numeric"
          min="1"
          max="10"
          step="1"
          placeholder="—"
          class="w-full"
        />
      </UFormField>
    </div>

    <!-- Optional section (expandable) -->
    <div class="border border-stone-200 rounded-lg overflow-hidden">
      <button
        type="button"
        class="w-full flex items-center justify-between px-4 py-2.5 text-left bg-stone-50 hover:bg-stone-100 transition-colors"
        @click="optionalExpanded = !optionalExpanded"
      >
        <span class="text-xs font-semibold text-stone-500 uppercase tracking-wide">Optional details</span>
        <svg
          class="w-4 h-4 text-stone-400 transition-transform duration-200"
          :class="optionalExpanded ? 'rotate-180' : ''"
          fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"
        >
          <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div v-if="optionalExpanded" class="px-4 pt-4 pb-5 space-y-5">

        <!-- Notes -->
        <UFormField name="notes">
          <template #label>
            <span class="text-xs font-semibold text-stone-500 uppercase tracking-wide">Notes</span>
          </template>
          <UTextarea
            v-model="notes"
            placeholder="How did it feel?"
            :rows="3"
            class="w-full"
          />
        </UFormField>

        <!-- FTP -->
        <UFormField name="ftpWatts">
          <template #label>
            <span class="text-xs font-semibold text-stone-500 uppercase tracking-wide">
              FTP update <span class="normal-case font-normal text-stone-300">watts</span>
            </span>
          </template>
          <UInput
            v-model.number="ftpWatts"
            type="number"
            inputmode="numeric"
            min="1"
            step="1"
            placeholder="e.g. 280"
            class="w-40"
          />
        </UFormField>

        <!-- Power bests -->
        <div>
          <p class="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-2">Power bests</p>
          <div class="space-y-2">
            <div
              v-for="(row, i) in powerBestRows"
              :key="i"
              class="flex items-center gap-2"
            >
              <select
                v-model="row.duration"
                class="text-sm border border-stone-200 rounded-md px-2 py-1.5 bg-white text-stone-700 focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                <option v-for="d in availableDurations(i)" :key="d" :value="d">{{ d }}</option>
              </select>
              <UInput
                v-model.number="row.watts"
                type="number"
                inputmode="numeric"
                min="1"
                step="1"
                placeholder="watts"
                class="w-28"
              />
              <button
                type="button"
                class="inline-flex items-center text-stone-300 hover:text-rose-400 transition-colors px-1"
                @click="removePowerBestRow(i)"
              >
                <UIcon name="i-heroicons-x-mark" class="h-4 w-4" />
              </button>
            </div>
          </div>
          <button
            v-if="powerBestRows.length < POWER_BEST_DURATIONS.length"
            type="button"
            class="mt-2 text-xs text-orange-500 hover:text-orange-700 font-medium transition-colors"
            @click="addPowerBestRow"
          >
            + Add power best
          </button>
        </div>

      </div>
    </div>

    <!-- Validation error -->
    <p v-if="validationError" class="text-xs text-rose-400">{{ validationError }}</p>

    <!-- Actions -->
    <div class="flex justify-end items-center gap-4 pt-2">
      <button
        type="button"
        class="text-sm font-medium text-stone-500 hover:text-stone-700 transition-colors"
        @click="emit('close')"
      >
        Cancel
      </button>
      <UButton type="submit" :loading="isLoading" size="md" class="rounded-lg font-semibold">
        {{ editWorkoutId ? 'Save changes' : 'Log workout' }}
      </UButton>
    </div>

  </form>
</template>
