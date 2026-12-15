<script setup lang="ts">
/**
 * One calendar day in the Training grid — the plan before it is ridden, the
 * log entry after. Pure presentation: the grid (TrainingTab) owns hover, pin,
 * drag and keyboard handling through attributes/events on this root <button>
 * (found by `data-date`).
 *
 * A 128px open column (no card: a left divider separates days) with name + TSS stacked over
 * duration, and the TSB chip. Only the Today cell is a real card. Desktop/tablet only — phones show
 * TrainingWeekPager instead.
 */
import type { TrainingDay } from '#shared/types/training'

const props = defineProps<{
  day: TrainingDay
  /** TSB at the end of the day (projected when the draft is previewed). */
  tsb: number
  /** Active search text, for highlighting. */
  query?: string
  /** null = no search running; otherwise whether this day matches. */
  matched?: boolean | null
  /** The day's card is open (hovered or pinned). */
  open?: boolean
  dropTarget?: boolean
  dragging?: boolean
  /** The cell sits in the current week's band: taller on desktop to fit the Today card's buttons. */
  currentWeek?: boolean
}>()
const emit = defineEmits<{ action: [DayAction] }>()

const state = computed(() => dayState(props.day))
const zone = computed(() => dayZone(props.day))
const today = computed(() => props.day.isToday)
const draggable = computed(() => state.value === 'planned')

const dayNumber = computed(() => Number(props.day.date.slice(8)))
const dateLabel = computed(() =>
  dayNumber.value === 1
    ? new Date(`${props.day.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
    : String(dayNumber.value),
)

const name = computed(() => dayName(props.day))
const notes = computed(() => dayNotes(props.day))
const snippet = computed(() => notesSnippet(notes.value, props.query ?? ''))

const plannedTss = computed(() => props.day.plan?.tss ?? null)
const rideTss = computed(() => props.day.ride?.tss ?? null)
/** "56/75" when the ride's TSS differs from the plan's; amber when it fell short by more than 10 %. */
const tssText = computed(() => {
  if (state.value === 'ridden') {
    const done = rideTss.value!
    return plannedTss.value != null && plannedTss.value !== done ? `${done}/${plannedTss.value}` : String(done)
  }
  return plannedTss.value != null ? String(plannedTss.value) : null
})
const short = computed(() => fellShort(props.day))
/** "1h 28m" for ridden and planned days alike; it sits under the TSS, so it has the width. */
const minutesText = computed(() => {
  if (state.value === 'ridden') return formatMinutes(props.day.ride!.durationMinutes)
  const planned = props.day.plan?.durationMinutes
  return planned ? formatMinutes(planned) : null
})

const hasPowerBest = computed(() => (props.day.ride?.powerBests.length ?? 0) > 0)
const tsbText = computed(() => `${props.tsb > 0 ? '+' : ''}${Math.round(props.tsb)}`)

const todayName = computed(() => {
  if (state.value === 'rest') return props.day.plan ? 'Rest day' : 'Nothing planned'
  return name.value
})

const ariaLabel = computed(() => dayAriaLabel(props.day, formatDayLong(props.day.date)))
</script>

<template>
  <button
    type="button"
    :data-date="day.date"
    :draggable="draggable"
    :aria-label="ariaLabel"
    :aria-current="today ? 'date' : undefined"
    :aria-expanded="open"
    class="cell relative flex w-full flex-col overflow-hidden border-l text-left outline-none transition-[box-shadow,background-color,opacity]"
    :class="[
      'h-[128px]',
      today
        ? 'z-[1] gap-1 rounded-[11px] border-l-transparent bg-stone-900 px-2.5 py-2 shadow-[0_10px_24px_rgba(28,25,23,.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400'
        : [
          'gap-[5px] pb-2 pl-3.5 pr-3 pt-1.5 focus-visible:rounded-[9px] focus-visible:bg-orange-50/70 focus-visible:shadow-[inset_0_0_0_1.5px_#fdba74]',
          currentWeek ? 'border-orange-200' : 'border-stone-200',
        ],
      draggable && !today && 'cursor-grab',
      matched && (today ? 'ring-[1.5px] ring-amber-300' : 'rounded-[9px] shadow-[inset_0_0_0_1.5px_#fcd34d]'),
      matched === false && 'opacity-25',
      !today && (open ? 'rounded-[9px] bg-orange-50/70 shadow-[inset_0_0_0_1.5px_#fdba74]' : 'hover:rounded-[9px] hover:bg-orange-50/70 hover:shadow-[inset_0_0_0_1.5px_#fdba74]'),
      dropTarget && (today ? 'ring-[1.5px] ring-[var(--ui-primary)]' : 'rounded-[9px] !bg-orange-50 !shadow-[inset_0_0_0_1.5px_var(--ui-primary)]'),
      dragging && 'opacity-40',
    ]"
  >
    <!-- Ridden accent (the Today card draws its own) -->
    <span v-if="state === 'ridden' && !today" class="absolute bottom-2 left-0 top-2 w-[3px] rounded-r bg-orange-600" />

    <!-- Top line: date · markers · zone badge -->
    <span v-if="!today" class="flex items-center gap-1">
      <span class="text-xs font-bold tabular text-stone-600">{{ dateLabel }}</span>
      <span class="flex-1" />
      <UIcon v-if="notes" name="i-heroicons-bars-3-bottom-left" class="size-3 text-amber-600" />
      <span v-if="hasPowerBest" class="text-[11px] font-bold text-[#3F6212]" aria-hidden="true">★</span>
      <span
        v-if="state !== 'rest'"
        class="inline-flex h-[17px] w-[22px] shrink-0 items-center justify-center rounded border text-[10.5px] font-bold"
        :class="state === 'missed' ? 'border-stone-300 bg-stone-100 text-stone-600' : zoneClass(zone)"
      ><ZoneIcon :type="zone" class="size-3 text-[10.5px]" /></span>
    </span>

    <!-- Today card (dark) -->
    <template v-if="today">
      <span class="flex items-center gap-1">
        <span class="text-[11px] font-extrabold uppercase tracking-[.1em] text-orange-400">Today</span>
        <span class="flex-1" />
        <UIcon v-if="notes" name="i-heroicons-bars-3-bottom-left" class="size-3 text-amber-600" />
        <UIcon v-if="state === 'rest' && day.plan" name="i-heroicons-moon" class="size-3.5 text-pink-300" />
        <span
          v-else-if="state !== 'rest'"
          class="inline-flex h-[17px] w-[22px] shrink-0 items-center justify-center rounded border text-[10.5px] font-bold"
          :class="zoneClass(zone)"
        ><ZoneIcon :type="zone" class="size-3 text-[10.5px]" /></span>
      </span>
      <span
        class="line-clamp-2 shrink-0 text-[14px] leading-[1.25]"
        :class="state === 'rest' ? (day.plan ? 'italic text-stone-300' : 'text-stone-400') : 'font-bold text-white'"
      >{{ todayName }}</span>
      <span v-if="state !== 'rest'" class="flex items-center gap-1.5 whitespace-nowrap">
        <span v-if="tssText" class="text-[12px] font-semibold tabular" :class="short ? 'text-amber-300' : 'text-stone-200'">{{ tssText }}</span>
        <span v-if="minutesText" class="text-[11px] text-stone-400 tabular">{{ minutesText }}</span>
        <span class="flex-1" />
        <span
          v-if="state === 'planned'"
          class="rounded px-[5px] py-px text-[10.5px] font-bold tabular"
          :class="tsb > 0 ? 'bg-[rgba(74,222,128,.16)] text-green-300' : tsb < 0 ? 'bg-[rgba(248,113,113,.18)] text-red-300' : 'bg-white/10 text-stone-300'"
        >{{ tsbText }}</span>
      </span>
      <span v-if="state === 'ridden'" class="block absolute bottom-2 left-0 top-2 w-[3px] rounded-r bg-orange-500" />
      <span v-if="state === 'ridden' && day.ride?.rpe != null" class="block mt-auto text-[11px] text-stone-400">RPE {{ day.ride.rpe }}</span>
      <!-- Actions are spans, not nested <button>s; click.stop keeps them from pinning the hover card -->
      <span v-if="state === 'planned'" class="flex mt-auto gap-1">
        <span
          role="button"
          tabindex="0"
          class="inline-flex h-[26px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-[7px] bg-orange-600 text-[12px] font-semibold text-white hover:bg-orange-700"
          @click.stop="emit('action', { type: 'build-workout', date: day.date })"
          @keydown.enter.stop.prevent="emit('action', { type: 'build-workout', date: day.date })"
        ><IntervalsIcon class="size-3" />Build</span>
      </span>
      <!-- Plan a session: click bubbles so the hover card pins (where planning lives) -->
      <span
        v-else-if="state === 'rest' && !day.plan"
        class="flex mt-auto h-[26px] items-center justify-center rounded-[7px] border border-stone-700 text-[12px] font-semibold text-stone-200"
      >Plan a session</span>
    </template>

    <!-- Name -->
    <span
      v-if="!today"
      class="text-[13px] leading-[1.3]"
      :class="[
        snippet ? 'line-clamp-1' : 'line-clamp-3',
        state === 'ridden' && 'font-semibold text-stone-800',
        state === 'planned' && 'font-medium text-stone-600',
        state === 'missed' && 'font-medium text-stone-500',
        state === 'rest' && 'italic text-stone-400',
      ]"
    ><HighlightedText :text="name" :query="query" /></span>
    <span v-if="snippet && !today" class="line-clamp-1 text-[11.5px] leading-[1.3] text-stone-600"><HighlightedText :text="snippet" :query="query" /></span>

    <!-- Bottom block: TSS stacked over duration, TSB chip pushed right -->
    <span v-if="state !== 'rest' && !today" class="mt-auto flex items-end gap-1.5 whitespace-nowrap">
      <span class="flex flex-col">
        <span
          v-if="tssText"
          class="text-[20px] font-extrabold leading-none tracking-[-0.02em] tabular"
          :class="[
            state === 'missed' ? 'text-stone-500 line-through' : short ? 'text-amber-700' : state === 'planned' ? 'text-stone-600' : 'text-stone-900',
          ]"
        >{{ tssText }}</span>
        <span v-if="state === 'missed'" class="text-[10.5px] font-bold uppercase tracking-[.06em] text-rose-600" :class="tssText && 'mt-px'">Missed</span>
        <span v-else-if="minutesText" class="mt-px text-[11.5px] tabular text-stone-500">{{ minutesText }}</span>
      </span>
      <span class="flex-1" />
      <span
        v-if="state === 'planned'"
        class="rounded bg-stone-100 px-[5px] py-px text-[10.5px] font-semibold tabular text-stone-600"
        :style="tsbHeat(tsb)"
      >{{ tsbText }}</span>
    </span>
  </button>
</template>
