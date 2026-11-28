import { create } from 'zustand'
import type { Level } from '@runeazy/learn-engine/types'
import { useAppStore } from '../../store/useAppStore'

/** How the home contents are browsed: by part of a system, or the real systems by company (#/real). */
export type Browse = 'parts' | 'company'

/** What the Map highlights: a level's road (`mine` is the visitor's own), or nothing. */
export type MapMark = 'none' | 'mine' | Level

/**
 * The home page's own view state: the Map toggle (no longer shown). By company is the address #/real. On the
 * Map: the topic pointed at (its card fills the top of the You column), what is highlighted (unset: your road under By
 * level road, nothing otherwise) and the company picked under By company.
 */
export const useHomeView = create<{ road: boolean; map: boolean; pointed: string | null; mark: MapMark | null; company: string | null }>(() => ({
  road: false,
  map: false,
  pointed: null,
  mark: null,
  company: null,
}))

/** Which browse mode is on: By company follows the address, the others the view state. */
export function useBrowse(): Browse {
  const real = useAppStore((s) => s.realm === 'real')
  return real ? 'company' : 'parts'
}

/** Pick a browse mode: one move of the store when the address changes (to or from #/real), none otherwise. */
export function setBrowse(to: Browse) {
  const s = useAppStore.getState()
  if (to === 'company' && s.realm !== 'real') s.navigate({ realm: 'real' })
  else if (to !== 'company' && s.realm === 'real') s.navigate({})
}

export const setMap = (map: boolean) => useHomeView.setState({ map, pointed: null })
export const setPointed = (pointed: string | null) => useHomeView.setState({ pointed })
