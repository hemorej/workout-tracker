<script setup lang="ts">
/**
 * BikeSpinner — loading indicator using the Sprocket bike mark.
 *
 * Wheels and crank/pedals spin in place while the frame stays static.
 * Sized to match the `i-heroicons-arrow-path` spinner it replaces
 * (use the same `text-*` color class as before).
 */
withDefaults(defineProps<{ size?: number }>(), { size: 24 })
</script>

<template>
  <svg
    :width.attr="size"
    :height.attr="size * 0.66"
    viewBox="0 104 496 312"
    fill="none"
    stroke="currentColor"
    stroke-width="16"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M139 104H199C210 104 212 120 202 123L165 135C153 139 142 135 135 128L131 124C123 116 128 104 139 104Z" fill="currentColor" stroke="none" />
    <path d="M232 336L104 312L177 176H328M334 186L232 328M392 308L314 133Q310 128 316 128H372A20 20 0 0 1 372 168H352" />
    <path d="M171 147L232 336" />

    <g transform="translate(104 312)">
      <g class="bike-spinner-rotor">
        <circle r="92" stroke-width="24" />
        <path d="M0 -92V92M-92 0H92M-65 -65L65 65M65 -65L-65 65" stroke-width="10" />
      </g>
    </g>

    <g transform="translate(392 312)">
      <g class="bike-spinner-rotor">
        <circle r="92" stroke-width="24" />
        <path d="M0 -92V92M-92 0H92M-65 -65L65 65M65 -65L-65 65" stroke-width="10" />
      </g>
    </g>

    <g transform="translate(232 336)">
      <g class="bike-spinner-rotor">
        <circle r="24" fill="currentColor" stroke="none" />
        <path d="M0 0L10 47L40 48" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.bike-spinner-rotor {
  animation: bike-spinner-rotate 0.9s linear infinite;
}

@keyframes bike-spinner-rotate {
  to {
    transform: rotate(360deg);
  }
}
</style>
