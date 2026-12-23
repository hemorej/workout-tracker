<script setup lang="ts">
/**
 * Date picker with weeks starting on Monday. Replaces `<input type="date">`,
 * whose popup follows the browser's locale and can't be told otherwise.
 * The value is a `YYYY-MM-DD` string, '' when empty. Classes and styles fall
 * through to the trigger button.
 */
import { parseDate, type DateValue } from '@internationalized/date'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  clearable?: boolean
  /** Earliest selectable day, `YYYY-MM-DD`. */
  min?: string
  /** Extra classes for the popup, e.g. to lift it above a dialog. */
  contentClass?: string
}>()
const model = defineModel<string>({ required: true })

const open = ref(false)
const date = computed(() => (model.value ? parseDate(model.value) : undefined))

function select(value: unknown) {
  if (!value) return
  model.value = (value as DateValue).toString()
  open.value = false
}

function clear() {
  model.value = ''
  open.value = false
}
</script>

<template>
  <UPopover v-model:open="open" :ui="{ content: props.contentClass }">
    <button v-bind="$attrs" type="button" class="flex items-center justify-between gap-2 text-left">
      <span :class="{ 'text-stone-400': !model }">{{ model || 'yyyy-mm-dd' }}</span>
      <UIcon name="i-heroicons-calendar" class="size-4 shrink-0 text-stone-500" />
    </button>

    <template #content>
      <div class="p-2">
        <UCalendar :model-value="date" :min-value="props.min ? parseDate(props.min) : undefined" :week-starts-on="1" prevent-deselect @update:model-value="select" />
        <button v-if="props.clearable && model" type="button" class="mt-1 text-[13px] font-semibold text-stone-500" @click="clear">
          Clear
        </button>
      </div>
    </template>
  </UPopover>
</template>
