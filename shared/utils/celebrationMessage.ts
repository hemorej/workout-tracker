/**
 * Picks an encouraging message for a just-completed ride, tuned by TSS.
 * Pure (rng injectable) so it's unit-testable.
 */

export type Effort = 'easy' | 'steady' | 'solid' | 'hard' | 'epic'

export function effortForTss(tss: number): Effort {
  if (tss < 40) return 'easy'
  if (tss < 70) return 'steady'
  if (tss < 100) return 'solid'
  if (tss < 150) return 'hard'
  return 'epic'
}

const MESSAGES: Record<Effort, string[]> = {
  easy: [
    'Easy spin in the bank 🚲 Recovery is training too!',
    'Light legs, happy heart 💛 Nicely done.',
    'Showing up counts, and you showed up 🙌',
    'Gentle miles, big payoff later 🌱',
  ],
  steady: [
    'Steady work, steady gains 💪 Great ride!',
    'Another solid brick in the fitness wall 🧱',
    'Consistency looks good on you 🔥',
    'Nice one! The engine is humming 🚴',
  ],
  solid: [
    'Now that was a proper session 🔥 Well earned!',
    'Strong ride! Your future self says thanks 🙏',
    'You put in the work today 💥 Proud of that one.',
    'Quality miles, quality legs 🚀',
  ],
  hard: [
    'Wow, that was a hard one! 🥵 Go refuel, you earned it.',
    'Big effort! 💥 Legs of steel, snacks of gold 🍝',
    'Absolutely crushed it 🏆 Rest well tonight.',
    'That one hurt in the best way 🔥 Seriously impressive!',
  ],
  epic: [
    'WOW! 🤯 That was a monster ride. Legend behavior.',
    'Epic day in the saddle 🏔️ Go eat everything.',
    'That is a LOT of work. Take a bow 🙇 and a nap 😴',
    'Beast mode: unlocked 🦁 What a ride!',
  ],
}

export function pickCelebrationMessage(tss: number, rng: () => number = Math.random): string {
  const pool = MESSAGES[effortForTss(tss)]
  return pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))]!
}
