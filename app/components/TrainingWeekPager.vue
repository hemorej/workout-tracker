<script setup lang="ts">
/**
 * The phone (< sm) Training view: one week at a time. A pager card (‹ › or
 * swipe), the selected day's summary card, and the week's other days as a
 * list. Nothing is selected until a day is tapped, so the list
 * starts with all seven; tapping outside the card closes it again. The week and selection are owned by TrainingTab.
 */
import type { PlanEntry } from '#shared/types/training'

const props = defineProps<{
  weeks: TrainingWeek[]
  /** Monday of the week shown (v-model:monday). */
  monday: string
  /** Selected date (v-model:selected); null or outside the week → nothing selected. */
  selected: string | null
  draft?: Record<string, PlanEntry> | null
  /** TSB per date, draft-aware (falls back to each day's own metrics). */
  tsbByDate?: Record<string, { tsb: number }> | null
  suggestLabel: (monday: string) => string | null
  hasOlder: boolean
  loadingOlder: boolean
  /** Suggest-plan preview: browsing only. */
  readonly?: boolean
}>()

const emit = defineEmits<{
  'update:monday': [string]
  'update:selected': [string | null]
  'older': []
  'newer': []
  'details': [date: string]
  'action': [DayAction]
}>()

const index = computed(() => props.weeks.findIndex(w => w.monday === props.monday))
const week = computed(() => props.weeks[index.value])
const days = computed(() => (week.value ? withDraft(week.value.days, props.draft) : []))
const isCurrent = computed(() => days.value.some(d => d.isToday))
const isPast = computed(() => !isCurrent.value && !!days.value[6]?.isPast)
const weekNumber = computed(() => isoWeek(props.monday))
const totals = computed(() => weekTotals(days.value))
/** Against the original plan, not the projected total. */
const progress = computed(() => (totals.value.targetTss ? totals.value.doneTss / totals.value.targetTss : 0))

const selectedDay = computed(() => days.value.find(d => d.date === props.selected))

const otherDays = computed(() => days.value.filter(d => d.date !== selectedDay.value?.date))

const suggestion = computed(() => props.suggestLabel(props.monday))
const eyebrow = computed(() => {
  const current = props.weeks.find(w => w.days.some(d => d.isToday))?.monday
  if (!current) return null
  if (props.monday === addDaysIso(current, -7)) return 'Last week'
  return props.monday === addDaysIso(current, 7) ? 'Next week' : null
})

/** The current week splits TSS (done / projected total) from the other stats. */
const totalsLines = computed(() => {
  const { doneTss, plannedTss, doneMinutes, plannedMinutes, elevation } = totals.value
  const climbed = elevation > 0 ? ` · ${Math.round(elevation).toLocaleString('en-US')} m` : ''
  if (isCurrent.value) return [`${doneTss} / ${plannedTss} TSS`, `${formatMinutes(doneMinutes)} / ${formatMinutes(plannedMinutes)}${climbed}`]
  if (!isPast.value) return [`${plannedTss} TSS · ${formatMinutes(plannedMinutes)} planned`]
  return [`${doneTss} TSS · ${formatMinutes(doneMinutes)}${climbed}`]
})

// ── Week changes ─────────────────────────────────────────────────────────────

const prevDisabled = computed(() => index.value === 0 && (!props.hasOlder || props.loadingOlder))

/** Moves a week; only the ends of `weeks` need the parent to load or append one. */
function turn(delta: -1 | 1) {
  const target = props.weeks[index.value + delta]
  if (target) emit('update:monday', target.monday)
  else if (delta > 0) emit('newer')
  else if (props.hasOlder) emit('older')
}

function go(delta: -1 | 1) {
  if (delta < 0 && prevDisabled.value) return
  if (props.weeks[index.value + delta]) emit('update:selected', null)
  turn(delta)
}

// Swipe: a mostly horizontal drag across the pager card.
let start: { x: number, y: number } | null = null

function onPointerDown(e: PointerEvent) {
  start = e.isPrimary ? { x: e.clientX, y: e.clientY } : null
}

function onPointerUp(e: PointerEvent) {
  if (!start) return
  const dx = e.clientX - start.x
  const dy = e.clientY - start.y
  start = null
  if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1)
}

// ── Rest of the week ─────────────────────────────────────────────────────────

const summary = ref<HTMLElement | null>(null)
/** The week card pins under the search block; the selected-day scroll margin has to clear it too. */
const pinned = ref<HTMLElement | null>(null)
const pinnedH = ref(0)
onMounted(() => {
  if (!pinned.value) return
  const ro = new ResizeObserver(([e]) => { pinnedH.value = Math.round(e?.borderBoxSize[0]?.blockSize ?? 0) })
  ro.observe(pinned.value)
  onBeforeUnmount(() => ro.disconnect())
})

async function pick(date: string) {
  emit('update:selected', date)
  await nextTick()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  summary.value?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
}

/**
 * A click outside the open card closes it. The list picks its own day, and dialogs, sheets and menus (portalled outside the app root) act on
 * the card, so none of those count.
 */
function onOutsideClick(e: MouseEvent) {
  // No offsetParent: no card is open, or the pager is hidden (sm+).
  if (!summary.value?.offsetParent) return
  const target = e.target as Element
  if (summary.value.contains(target) || target.closest('[data-day-picker], [role="dialog"]')) return
  if (target.closest('#__nuxt') || target === document.body || target === document.documentElement) emit('update:selected', null)
}
// Capture phase: runs while the target is still in the DOM.
onMounted(() => document.addEventListener('click', onOutsideClick, true))
onBeforeUnmount(() => document.removeEventListener('click', onOutsideClick, true))

const shortDate = (date: string) => formatDayLong(date).split(' ').slice(0, 2).join(' ')
const rowTss = (d: TrainingWeek['days'][number]) => (dayState(d) === 'rest' ? null : d.ride?.tss ?? d.plan?.tss ?? null)
const NAME_CLASS = {
  ridden: 'font-semibold text-stone-800',
  planned: 'font-medium text-stone-700',
  missed: 'font-medium text-stone-700',
  rest: 'italic text-stone-500',
}
</script>

<template>
  <div v-if="week" class="flex flex-col gap-3">
    <span class="sr-only" aria-live="polite">{{ formatWeekRange(monday) }}, week {{ weekNumber }}</span>

    <!-- Week pager: pins under the search block, the day rows scroll behind it -->
    <div
      ref="pinned"
      class="sticky z-[4] -mx-1 -mb-3 bg-[#fafaf9] px-1 pb-3"
      style="top: calc(var(--app-sticky-h, 0px) + var(--training-search-h, 0px))"
    >
    <div
      class="flex touch-pan-y flex-col gap-2.5 rounded-[14px] px-2.5 py-3"
      :class="[
        isCurrent ? 'bg-orange-100' : 'border border-[#f0eeec] bg-white',
        suggestion && '!border-[1.5px] !border-dashed !border-orange-400',
      ]"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointercancel="start = null"
    >
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-stone-200 bg-white text-stone-700 disabled:opacity-35"
          aria-label="Previous week"
          :disabled="prevDisabled"
          @click="go(-1)"
        >
          <BikeSpinner v-if="loadingOlder" :size="16" />
          <UIcon v-else name="i-heroicons-chevron-left" class="size-[18px]" />
        </button>
        <div class="flex min-w-0 flex-1 flex-col items-center gap-px text-center">
          <span v-if="suggestion" class="rounded-md bg-orange-100 px-[7px] py-0.5 text-[10.5px] font-semibold text-orange-700">{{ suggestion }}</span>
          <span v-else-if="eyebrow" class="text-[11px] font-extrabold uppercase tracking-[.1em] text-stone-600">{{ eyebrow }}</span>
          <span class="flex items-baseline justify-center gap-[7px]">
            <span class="text-[15px] font-bold uppercase tracking-[.06em] text-stone-800">{{ formatWeekRange(monday) }}</span>
            <span class="tabular text-[11px] font-medium tracking-[.04em]" :class="isCurrent ? 'text-orange-700' : 'text-stone-500'" aria-hidden="true">W{{ weekNumber }}</span>
          </span>
          <span v-for="line in totalsLines" :key="line" class="text-[13px] text-stone-600 tabular">{{ line }}</span>
        </div>
        <button
          type="button"
          class="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-stone-200 bg-white text-stone-700"
          aria-label="Next week"
          @click="go(1)"
        >
          <UIcon name="i-heroicons-chevron-right" class="size-[18px]" />
        </button>
      </div>

      <span v-if="isCurrent" class="block h-[5px] overflow-hidden rounded-[3px] bg-orange-200" role="progressbar" aria-label="Progress against the week's plan" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" :aria-valuemax="Math.max(100, Math.round(progress * 100))">
        <span class="block h-full" :class="progress > 1 ? 'bg-orange-800' : 'bg-orange-600'" :style="{ width: `${Math.min(1, progress) * 100}%` }" />
      </span>
    </div>
    </div>

    <!-- Selected day -->
    <div v-if="selectedDay" ref="summary" :style="{ scrollMarginTop: `calc(var(--app-sticky-h, 0px) + var(--training-search-h, 0px) + ${pinnedH}px)` }">
      <TrainingDaySummary
        :key="selectedDay.date"
        :day="selectedDay"
        :tsb="tsbByDate?.[selectedDay.date]?.tsb ?? selectedDay.metrics.tsb"
        :readonly="readonly"
        @details="date => emit('details', date)"
        @action="a => emit('action', a)"
      />
    </div>

    <!-- The week's unselected days -->
    <div class="flex flex-col gap-1.5">
      <ul data-day-picker class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-[#f0eeec] bg-white">
        <li v-for="day in otherDays" :key="day.date">
          <button
            type="button"
            class="relative grid min-h-[52px] w-full grid-cols-[48px_30px_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2 text-left"
            :class="[dayState(day) === 'missed' && 'rounded-xl border-[1.5px] border-dashed border-rose-300', day.isToday && 'bg-orange-100']"
            @click="pick(day.date)"
          >
            <span v-if="dayState(day) === 'ridden'" class="absolute inset-y-2.5 left-0 w-[3px] rounded-r bg-orange-600" />
            <span class="text-[13px] font-semibold text-stone-600 tabular">{{ day.isToday ? 'Today' : shortDate(day.date) }}</span>
            <span
              v-if="dayState(day) === 'rest'"
              class="inline-flex h-5 w-7 items-center justify-center rounded-[5px] border border-pink-200 bg-pink-100 text-pink-700 opacity-60"
              aria-hidden="true"
            ><ZoneIcon type="rest" class="size-3.5" /></span>
            <span
              v-else
              class="inline-flex h-5 w-7 items-center justify-center rounded-[5px] border text-xs font-bold"
              :class="[zoneClass(dayZone(day)), dayState(day) === 'missed' && 'opacity-55']"
              :aria-label="zoneLabel(dayZone(day))"
              role="img"
            ><ZoneIcon :type="dayZone(day)" class="size-3.5 text-xs" /></span>
            <span class="truncate text-[14.5px]" :class="NAME_CLASS[dayState(day)]">{{ dayName(day) }}</span>
            <span class="text-sm font-bold tabular" :class="dayState(day) === 'missed' ? 'text-stone-400 line-through' : dayState(day) === 'ridden' ? 'text-stone-800' : 'text-stone-600'">
              {{ rowTss(day) }}<span v-if="dayState(day) === 'missed'" class="sr-only"> missed</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
