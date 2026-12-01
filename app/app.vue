<script setup lang="ts">
// Per-page titles (set via useHead({ title: ... }) in each page) are
// injected into this template as "Sprocket — <page title>".
useHead({
  titleTemplate: (titleChunk) => titleChunk ? `Sprocket — ${titleChunk}` : 'Sprocket',
})

const { loggedIn } = useUserSession()
</script>

<template>
  <!--
    Root application shell.
    NuxtPage renders the active route's page component.
    UApp is the Nuxt UI root wrapper that provides toast/modal context.
  -->
  <UApp>
    <!-- Safari 26+ browser bar tint (see .safari-tint below) -->
    <div class="safari-tint" aria-hidden="true" />
    <NuxtPage />
    <ClientOnly>
      <WorkoutCelebration v-if="loggedIn" />
    </ClientOnly>
  </UApp>
</template>

<style>
/*
 * Global base styles — unscoped so they apply to the whole document.
 *
 * Putting these here (rather than relying solely on assets/css/main.css)
 * guarantees they are always bundled, regardless of how the `css` array
 * in nuxt.config.ts resolves paths.
 */

html {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

body {
  font-family: 'Hanken Grotesk', system-ui, -apple-system, sans-serif;
  background-color: #fafaf9; /* warm off-white */
  color: #1c1917;            /* stone-900 */
}

/*
 * Safari 26+ ignores `theme-color` and tints its top bar from a fixed element
 * touching the top edge, otherwise from the page background. This orange strip
 * is that element. It is 12px tall so Safari samples it, with 8px parked
 * off-screen so only a 4px accent line shows. Other browsers use the
 * `theme-color` meta tag in nuxt.config.ts.
 */
.safari-tint {
  position: fixed;
  top: -8px;
  left: 0;
  right: 0;
  height: 12px;
  z-index: 2147483647;
  background-color: #ea580c; /* orange-600 */
}

/* Tabular figures for metric numbers — prevents layout shift as values update */
.tabular {
  font-variant-numeric: tabular-nums;
}

/* Hairline border utility */
.border-hairline {
  border: 1px solid #e7e5e4;
}

/* Page transition */
.page-enter-active,
.page-leave-active {
  transition: opacity 0.15s ease;
}
.page-enter-from,
.page-leave-to {
  opacity: 0;
}
</style>
