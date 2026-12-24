<script setup lang="ts">
/**
 * Date picker + "Save to planned workout" button, with the replace confirmation.
 * Shared by the Workout builder and the workout library's preview pane.
 */
import { hasContent } from '~/stores/training'
import { zoneFromTags } from '#shared/utils/zwo'
import type { PlanEntry, TrainingDaysResponse } from '#shared/types/training'

const props = defineProps<{
  name: string
  /** `zone:` tag value; null or unknown keeps the day's existing type, unless it's `rest`. */
  zone: string | null
  tss: number
  durationSec: number
  /** Empty or omitted keeps the day's existing note. */
  notes?: string
  disabled?: boolean
  /** Date above the button instead of beside it. */
  stacked?: boolean
}>()
const emit = defineEmits<{ saved: [] }>()
const saveDate = defineModel<string>('date', { required: true })

const toast = useToast()
const training = useTrainingStore()
const isSaving = ref(false)

// Plans can't go in the past, or on today once its ride is logged.
function earliestPlanDate(todayRidden: boolean) {
  const today = localDateIso()
  return todayRidden ? addDaysIso(today, 1) : today
}
const minSaveDate = computed(() => earliestPlanDate(!!training.days.find(d => d.date === localDateIso())?.ride))
watch(minSaveDate, (min) => {
  if (saveDate.value < min) saveDate.value = min
}, { immediate: true })

interface Write { date: string, body: Record<string, unknown> }

/** Set while asking to overwrite: what's about to be written and what's already on that day. */
const overwrite = ref<Write & { plan: PlanEntry } | null>(null)

/** Saves straight to an empty day; a day with a plan or note asks first. */
async function save() {
  const date = saveDate.value
  const zone = zoneFromTags(props.zone ? [`zone:${props.zone}`] : [])
  // Captured now, so the library selection changing mid-save can't swap the workout.
  const write: Write = {
    date,
    body: {
      date,
      name: props.name || null,
      // Omitted when there's no zone, so the day's existing type is kept (except `rest`, cleared below).
      type: zone ? planZoneFor(zone) : undefined,
      tss: props.tss,
      durationMinutes: Math.round(props.durationSec / 60),
      // Omitted when empty, so an existing note on that day is kept.
      notes: props.notes || undefined,
    },
  }
  isSaving.value = true
  try {
    // Fetched fresh: the store may not cover this date, or be out of date.
    const { days } = await $fetch<TrainingDaysResponse>('/api/training/days', { query: { from: date, to: date } })
    const day = days.find(d => d.date === date)
    // The picker already blocks these; this catches a ride logged, or midnight passing, since the page loaded.
    if (date < earliestPlanDate(date === localDateIso() && !!day?.ride)) {
      toast.add({ title: 'Pick a later date: that day is past or already ridden', color: 'error' })
      isSaving.value = false
      return
    }
    const plan = day?.plan
    // A kept `rest` type would hide the workout and leave it out of the week's totals.
    if (!zone && plan?.type === 'rest') write.body.type = null
    if (hasContent(plan)) {
      overwrite.value = { ...write, plan }
      isSaving.value = false
      return
    }
  }
  catch {
    toast.add({ title: 'Could not save planned workout', color: 'error' })
    isSaving.value = false
    return
  }
  await put(write)
}

function confirmOverwrite() {
  const write = overwrite.value!
  overwrite.value = null
  return put(write)
}

async function put({ body }: Write) {
  isSaving.value = true
  try {
    await $fetch('/api/planned-workouts', { method: 'PUT', body })
    toast.add({ title: 'Saved to planned workout', color: 'success' })
    emit('saved')
  }
  catch {
    toast.add({ title: 'Could not save planned workout', color: 'error' })
  }
  finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="flex gap-2" :class="props.stacked ? 'flex-col' : 'items-end flex-wrap'">
    <div :class="{ 'flex-1 min-w-[110px]': !props.stacked }">
      <label class="block mb-[7px]" style="font: 600 12px 'Hanken Grotesk'; color: #78716c; letter-spacing: .04em; text-transform: uppercase;">
        Date
      </label>
      <!-- z-60: the library dialog this can sit in is z-50. -->
      <DateField
        v-model="saveDate"
        :min="minSaveDate"
        content-class="z-60"
        aria-label="Date"
        class="w-full outline-none"
        style="font: 600 14px 'Hanken Grotesk'; color: #1c1917; border: 1.5px solid #e7e5e4; border-radius: 10px; padding: 11px 12px; background: #fff;"
      />
    </div>

    <button
      type="button"
      :disabled="props.disabled || isSaving"
      class="inline-flex items-center justify-center"
      :class="[props.stacked ? 'w-full' : 'flex-1 min-w-[140px]', props.disabled || isSaving ? 'cursor-not-allowed' : 'cursor-pointer']"
      style="font: 600 14px 'Hanken Grotesk'; color: #fff; background: #7c3aed; border: none; border-radius: 10px; padding: 11px 14px;"
      :style="{ opacity: props.disabled || isSaving ? 0.5 : 1 }"
      @click="save"
    >
      {{ isSaving ? 'Saving…' : 'Save to planned workout' }}
    </button>

    <UModal
      :open="!!overwrite"
      title="Replace planned workout?"
      :description="overwrite ? `${formatDayLong(overwrite.date)} already has ${overwrite.plan.name ? `“${overwrite.plan.name}”` : overwrite.plan.type || overwrite.plan.tss != null ? 'a planned session' : 'a note'}.` : ''"
      :ui="{ overlay: 'z-60', content: 'z-60' }"
      @update:open="(open: boolean) => { if (!open) overwrite = null }"
    >
      <template #body>
        <p v-if="overwrite?.plan.notes" class="text-sm text-stone-600">
          {{ props.notes ? 'Its note will be replaced too.' : 'Its note will be kept.' }}
        </p>
        <div class="mt-3 flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="overwrite = null">Cancel</UButton>
          <UButton @click="confirmOverwrite">Replace</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
