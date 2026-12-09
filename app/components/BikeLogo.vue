<script setup lang="ts">
/**
 * BikeLogo — the Sprocket brand mark.
 *
 * The road bike from the app icon, drawn as a CSS mask over
 * `public/logo-mark.png`. It's filled with `currentColor`, so colour it via a
 * text-* class on this component or a parent (e.g. `class="text-orange-600"`).
 */
withDefaults(defineProps<{ size?: number }>(), { size: 28 })
</script>

<template>
  <span
    class="bike-logo"
    :style="{ width: `${size}px`, height: `${size * 0.66}px` }"
    aria-hidden="true"
  />
</template>

<style scoped>
.bike-logo {
  display: inline-block;
  background-color: currentColor;
  mask: url('/logo-mark.png') center / contain no-repeat;
}
</style>
