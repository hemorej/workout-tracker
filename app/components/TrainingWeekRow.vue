<script setup lang="ts">
/**
 * One Monday–Sunday row of the Training grid: the week label (range, TSS,
 * progress, hours/km) followed by seven day cells. Desktop/tablet only —
 * phones show TrainingWeekPager instead.
 */
import type { PlanEntry } from '#shared/types/training'

const props = defineProps<{
  week: TrainingWeek
  /** Suggest-plan draft: replaces the plan on editable days. */
  draft?: Record<string, PlanEntry> | null
  /** TSB per date, draft-aware (falls back to each day's own metrics). */
  tsbByDate?: Record<string, { tsb: number }> | null
  /** Search: dates that match (null = no search running) and the text to highlight. */
  matches?: Set<string> | null
  query?: string
  openDate?: string | null
  dropDate?: string | null
  dragDate?: string | null
  /** Suggest-plan block-slot label for this week ("Build 2"), and whether it's still generating. */
  suggestLabel?: string | null
  generating?: boolean
}>()

const emit = defineEmits<{ action: [DayAction] }>()

const isCurrent = computed(() => props.week.days.some(d => d.isToday))
const isPast = computed(() => !isCurrent.value && props.week.days[6]!.isPast)
const weekNumber = computed(() => isoWeek(props.week.monday))

// Without a draft the store's own day objects are passed through, so a cell whose day didn't change doesn't re-render.
const shownDays = computed(() => withDraft(props.week.days, props.draft))
const totals = computed(() => weekTotals(shownDays.value))
const savedPlannedTss = computed(() => weekTotals(props.week.days).plannedTss)
// Uncapped % of the original plan (not of the projected total) for the label; the fill width is capped and the fill darkens once the target is passed.
const pct = computed(() => (totals.value.targetTss ? Math.round((totals.value.doneTss / totals.value.targetTss) * 100) : 0))
const hasBar = computed(() => isCurrent.value && totals.value.targetTss > 0)
const showRidden = computed(() => isCurrent.value || isPast.value)

const matchCount = computed(() => props.matches ? props.week.days.filter(d => props.matches!.has(d.date)).length : 0)
</script>

<template>
  <div
    :data-week="week.monday"
    class="grid grid-cols-[196px_repeat(7,minmax(0,1fr))] gap-0 px-2.5 transition-opacity"
    :class="[
      'py-3.5',
      isCurrent && 'bg-orange-100 shadow-[inset_4px_0_0_#ea580c]',
      suggestLabel && 'rounded-xl border-[1.5px] border-dashed border-orange-400',
      generating && suggestLabel && 'opacity-60',
    ]"
  >
    <!-- Week label -->
    <div class="flex flex-col items-stretch justify-start py-1.5 pl-1.5 pr-3">
      <span v-if="isCurrent" class="sr-only">This week</span>
      <!-- Row 1: dates + week pill -->
      <span class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium" :class="isCurrent ? 'text-orange-800' : 'text-stone-500'">{{ formatWeekRange(week.monday) }}</span>
        <span
          class="tabular rounded-full px-1.5 py-0.5 text-[10px] font-bold"
          :class="isCurrent ? 'bg-orange-600 text-white' : isPast ? 'bg-stone-100 text-stone-600' : 'border border-dashed border-stone-300 bg-white text-stone-600'"
        ><span aria-hidden="true">W{{ weekNumber }}</span><span class="sr-only">Week {{ weekNumber }}</span></span>
      </span>
      <span v-if="suggestLabel" class="mt-1 self-start">
        <span v-if="generating" class="inline-flex items-center gap-1 rounded-md bg-orange-100 px-[7px] py-0.5 text-[10.5px] font-semibold text-orange-700">
          <UIcon name="i-heroicons-arrow-path" class="size-2.5 animate-spin" />Generating…
        </span>
        <span v-else class="inline-block rounded-md bg-orange-100 px-[7px] py-0.5 text-[10.5px] font-semibold text-orange-700">{{ suggestLabel }}</span>
      </span>
      <span v-if="matches" class="mt-1 text-xs font-semibold text-amber-700">{{ matchCount }} match{{ matchCount === 1 ? '' : 'es' }}</span>
      <!-- Row 2: TSS block + stats stack -->
      <span class="mt-2 flex items-end justify-between gap-2.5">
        <span class="flex flex-col gap-1">
          <span class="tabular text-[32px] font-extrabold leading-none tracking-[-0.03em]" :class="showRidden ? 'text-stone-900' : 'text-stone-500'">{{ showRidden ? totals.doneTss : totals.plannedTss }}</span>
          <span class="text-[10px] font-bold tracking-[.06em] text-stone-500">
            {{ isCurrent ? `OF ${totals.plannedTss} TSS` : isPast ? 'TSS' : 'TSS PLANNED' }}
          </span>
          <span
            v-if="draft && suggestLabel && savedPlannedTss !== totals.plannedTss"
            class="tabular text-[11px] text-stone-400"
          >was {{ savedPlannedTss }}</span>
        </span>
        <span class="tabular flex flex-col items-end gap-[3px] text-[13px] font-medium text-stone-700">
          <span class="flex items-center gap-[7px]">
            <span class="flex w-4 justify-center text-stone-400" aria-hidden="true"><UIcon name="i-heroicons-clock" class="size-3.5" /></span>
            <span class="min-w-[48px] text-right"><span class="sr-only">Duration </span>{{ formatMinutes(showRidden ? totals.doneMinutes : totals.plannedMinutes) }}</span>
          </span>
          <template v-if="showRidden">
            <span class="flex items-center gap-[7px]">
              <span class="flex w-4 justify-center text-stone-400" aria-hidden="true"><BikeLogo :size="17" :stroke-width="30" simple /></span>
              <span class="min-w-[48px] text-right"><span class="sr-only">Distance </span>{{ Math.round(totals.km) }} km</span>
            </span>
            <span v-if="totals.elevation > 0" class="flex items-center gap-[7px]">
              <span class="flex w-4 justify-center text-stone-400" aria-hidden="true"><MountainIcon class="size-3.5" /></span>
              <span class="min-w-[48px] text-right"><span class="sr-only">Elevation </span>{{ Math.round(totals.elevation).toLocaleString('en-US') }} m</span>
            </span>
          </template>
        </span>
      </span>
      <!-- Row 3: progress (current week). Other rows keep an invisible spacer so every row is the same height. -->
      <span
        class="mt-2.5 flex items-center gap-2"
        :class="!hasBar && 'invisible'"
        :aria-hidden="!hasBar || undefined"
        :title="`${pct}% of the ${totals.targetTss} TSS planned`"
      >
        <span
          class="block h-1.5 flex-1 overflow-hidden rounded-[3px] bg-orange-200"
          role="progressbar"
          aria-label="Progress against the week's plan"
          :aria-valuenow="pct"
          aria-valuemin="0"
          :aria-valuemax="Math.max(100, pct)"
        >
          <span class="block h-full rounded-[3px]" :class="pct > 100 ? 'bg-orange-800' : 'bg-orange-600'" :style="{ width: `${Math.min(100, pct)}%` }" />
        </span>
        <span class="tabular text-[11px] font-bold text-orange-800">{{ pct }}%</span>
      </span>
    </div>
    <!-- Days -->
    <TrainingDayCell
      v-for="day in shownDays"
      :key="day.date"
      :day="day"
      :tsb="tsbByDate?.[day.date]?.tsb ?? day.metrics.tsb"
      :query="query"
      :matched="matches ? matches.has(day.date) : null"
      :open="openDate === day.date"
      :drop-target="dropDate === day.date"
      :dragging="dragDate === day.date"
      :current-week="isCurrent"
      @action="a => emit('action', a)"
    />
  </div>
</template>
