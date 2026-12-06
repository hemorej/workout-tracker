<script setup lang="ts">
/** Phone-only tap-to-search bar + add button,. */
defineProps<{
  query: string
  /** A search or filter is applied. */
  active: boolean
}>()

const emit = defineEmits<{ search: [], add: [] }>()
</script>

<template>
  <div class="flex items-center gap-2">
    <button
      type="button"
      class="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl border-[1.5px] bg-stone-50 px-3.5 text-left text-sm"
      :class="active ? 'border-orange-300 text-stone-900' : 'border-stone-200 text-stone-400'"
      @click="emit('search')"
    >
      <span class="text-sm">⌕</span>
      <span class="truncate">{{ query || 'Search workouts and plans…' }}</span>
    </button>
    <button
      type="button"
      class="flex size-9 shrink-0 items-center justify-center rounded-full bg-orange-600 text-white shadow-sm shadow-orange-600/20"
      aria-label="Add workout"
      @click="emit('add')"
    >
      <UIcon name="i-heroicons-plus" class="size-5" />
    </button>
  </div>
</template>
