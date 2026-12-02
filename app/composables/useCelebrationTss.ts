/** Set to a ride's TSS to ask WorkoutCelebration to play; it resets to null once handled. */
export const useCelebrationTss = () => useState<number | null>('celebration-tss', () => null)
