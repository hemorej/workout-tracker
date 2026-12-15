<script setup lang="ts">
/**
 * BikeLogo — the Sprocket brand mark.
 *
 * The road bike from the app icon, as inline SVG with the same geometry as
 * `public/favicon.svg` (BikeSpinner shares it too). It's drawn in
 * `currentColor`, so colour it via a text-* class on this component or a parent
 * (e.g. `class="text-orange-600"`).
 */
withDefaults(defineProps<{
  size?: number
  /** Line weight in viewBox units; wheels draw at 1.5×. Raise it for small renders (≤20px), where 16 vanishes. */
  strokeWidth?: number
  /** Drops the seat-post/crank detail and chainring dot, which turn to mush at small sizes. */
  simple?: boolean
}>(), { size: 28, strokeWidth: 16, simple: false })
</script>

<template>
  <svg
    :width.attr="size"
    :height.attr="size * 0.66"
    viewBox="0 104 496 312"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <circle cx="104" cy="312" r="92" :stroke-width="strokeWidth * 1.5" />
    <circle cx="392" cy="312" r="92" :stroke-width="strokeWidth * 1.5" />
    <path d="M139 104H199C210 104 212 120 202 123L165 135C153 139 142 135 135 128L131 124C123 116 128 104 139 104Z" fill="currentColor" stroke="none" />
    <path d="M232 336L104 312L177 176H328M334 186L232 328M392 308L314 133Q310 128 316 128H372A20 20 0 0 1 372 168H352" />
    <path :d="simple ? 'M171 147L232 336' : 'M171 147L232 336L242 383L272 384'" />
    <circle v-if="!simple" cx="232" cy="336" r="24" fill="currentColor" stroke="none" />
  </svg>
</template>
