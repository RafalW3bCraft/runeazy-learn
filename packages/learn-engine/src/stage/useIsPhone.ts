import { useSyncExternalStore } from 'react'

/** The phone frame is drawn below this width (DESIGN.md 12.2: phone `@media (max-width: 600px)`). */
export const PHONE = '(max-width: 600px)'

const query = () => (typeof matchMedia === 'function' ? matchMedia(PHONE) : null)
const subscribe = (change: () => void) => {
  const q = query()
  q?.addEventListener('change', change)
  return () => q?.removeEventListener('change', change)
}

/** Whether the window is phone width now: the app draws PhoneFrame then. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(query()?.matches), () => false)
}
