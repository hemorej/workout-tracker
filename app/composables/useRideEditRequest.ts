/** An auto-synced ride waiting for the page to open its edit form; reset to null once handled. */
export const useRideEditRequest = () => useState<{ id: number, date: string, tss: number } | null>('ride-edit-request', () => null)
