<script setup lang="ts">
/**
 * Confetti + encouraging message for a new ride. For an auto-uploaded one, on
 * mount, whenever the tab becomes visible again and
 * every minute while it stays visible, we claim pending rides from the server
 * (atomic, so it plays once) and ask the page to open the latest one's edit
 * form, for notes and RPE; the page plays it once that form closes, via
 * useCelebrationTss(). Confetti is
 * pure CSS: pieces are generated client-side only (after the claim), so there
 * is no SSR/hydration mismatch. The training days are then refreshed so the
 * new ride's card shows without a reload. Saving a new workout from a manually
 * uploaded FIT file plays it the same way.
 */
import { useTrainingStore } from '~/stores/training'
import { pickCelebrationMessage } from '../../shared/utils/celebrationMessage'

interface Piece { style: Record<string, string>, round: boolean }

// App-orange dominant, plus a handful of accents.
const PALETTE = [
  '#ea580c', '#ea580c', '#ea580c', '#f97316', '#f97316', '#fb923c',
  '#facc15', '#38bdf8', '#34d399', '#f472b6', '#a78bfa',
]
const DISPLAY_MS = 6500
const CHECK_MS = 60_000

const training = useTrainingStore()
const message = ref('')
const pieces = ref<Piece[]>([])
let hideTimer: ReturnType<typeof setTimeout> | undefined
let busy = false
let checkTimer: ReturnType<typeof setInterval> | undefined
const editRequest = useRideEditRequest()
const route = useRoute()
// The claim is one-shot, so keep the ride here until it's celebrated, to survive a reload.
const STORAGE_KEY = 'pending-celebration'

function celebrate(tss: number) {
  const rand = (min: number, max: number) => min + Math.random() * (max - min)
  pieces.value = Array.from({ length: 90 }, () => ({
    round: Math.random() < 0.3,
    style: {
      '--x': `${rand(0, 100).toFixed(1)}vw`,
      '--drift': `${rand(-12, 12).toFixed(1)}vw`,
      '--spin': `${Math.round(rand(360, 1080))}deg`,
      '--dur': `${rand(2.8, 5).toFixed(2)}s`,
      '--delay': `${rand(0, 1.6).toFixed(2)}s`,
      '--w': `${Math.round(rand(6, 12))}px`,
      '--h': `${Math.round(rand(8, 16))}px`,
      '--c': PALETTE[Math.floor(Math.random() * PALETTE.length)]!,
    },
  }))
  message.value = pickCelebrationMessage(tss)
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    message.value = ''
    pieces.value = []
  }, DISPLAY_MS)
}

async function check() {
  // Only the [[tab]] page can open the edit form; elsewhere, leave the ride unclaimed.
  if (route.name !== 'tab') return
  // Don't claim while hidden: the display timer would expire unseen.
  if (busy || message.value || document.visibilityState !== 'visible') return
  busy = true
  try {
    const { workouts } = await $fetch<{ workouts: { id: number, date: string, name: string, tss: number }[] }>(
      '/api/workouts/celebrate',
      { method: 'POST' },
    )
    if (workouts.length) {
      const latest = [...workouts].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).at(-1)!
      // Several rides landed while away: celebrate the biggest effort, including
      // one whose form is still waiting to open.
      const tss = Math.max(editRequest.value?.tss ?? 0, ...workouts.map(w => w.tss))
      editRequest.value = { id: latest.id, date: latest.date, tss }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(editRequest.value))
      // The loaded days predate the upload: re-fetch from the earliest new ride.
      await training.refreshFrom(workouts.map(w => w.date).sort()[0]!)
    }
  }
  catch { /* purely decorative — never surface errors */ }
  finally { busy = false }
}

const requestedTss = useCelebrationTss()
watch(requestedTss, (tss) => {
  if (tss === null) return
  celebrate(tss)
  requestedTss.value = null
  // A newer ride still waiting for its form stays stored.
  if (!editRequest.value) localStorage.removeItem(STORAGE_KEY)
})

watch(() => route.name, check)

function onVisible() {
  if (document.visibilityState === 'visible') check()
}

onMounted(() => {
  try { editRequest.value ??= JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') }
  catch { /* storage blocked: nothing to restore */ }
  check()
  checkTimer = setInterval(check, CHECK_MS)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  clearTimeout(hideTimer)
  clearInterval(checkTimer)
})
</script>

<template>
  <div v-if="message" class="celebration" aria-live="polite" @click="message = ''; pieces = []">
    <span
      v-for="(p, i) in pieces"
      :key="i"
      class="confetti"
      :class="{ 'confetti-round': p.round }"
      :style="p.style"
      aria-hidden="true"
    />
    <div class="celebration-msg" role="status">
      {{ message }}
    </div>
  </div>
</template>

<style scoped>
.celebration {
  position: fixed;
  inset: 0;
  z-index: 100;
  overflow: hidden;
  pointer-events: none;
}
.celebration-msg {
  pointer-events: auto;
  position: absolute;
  top: 18vh;
  left: 50%;
  transform: translateX(-50%);
  max-width: min(90vw, 28rem);
  padding: 0.9rem 1.4rem;
  border-radius: 1rem;
  background: #fff;
  border: 1px solid #fed7aa;
  box-shadow: 0 10px 30px rgb(234 88 12 / 0.25);
  color: #1c1917;
  font-weight: 600;
  text-align: center;
  animation: msg-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both, msg-out 0.6s ease 5.7s forwards;
}
.confetti {
  position: absolute;
  top: -20px;
  left: var(--x);
  width: var(--w);
  height: var(--h);
  background: var(--c);
  border-radius: 2px;
  opacity: 0;
  animation: confetti-fall var(--dur) linear var(--delay) forwards;
}
.confetti-round {
  border-radius: 50%;
  height: var(--w);
}
@keyframes confetti-fall {
  0% { opacity: 1; transform: translate3d(0, 0, 0) rotate(0); }
  85% { opacity: 1; }
  100% { opacity: 0; transform: translate3d(var(--drift), 110vh, 0) rotate(var(--spin)); }
}
@keyframes msg-in {
  from { opacity: 0; transform: translateX(-50%) translateY(-12px) scale(0.85); }
  to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
}
@keyframes msg-out {
  to { opacity: 0; transform: translateX(-50%) translateY(-8px); }
}
@media (prefers-reduced-motion: reduce) {
  .confetti { display: none; }
  .celebration-msg { animation: none; }
}
</style>
