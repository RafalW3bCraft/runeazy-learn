import type { Level } from '@runeazy/learn-engine/types'

/** Choices the learner made, remembered between visits. */
export interface Prefs {
  /** Who the learner says they are: every topic lists the examples for this level first. */
  level: Level
  /** Where they last were, as an address (see lib/route.ts), for "Continue" on the home page. */
  last: string
  /** They have been past the landing page into the world, so a visit starts in the world. */
  entered?: boolean
  /** The voice used by Teacher mode. Unset uses the default voice profile. */
  teacherVoice?: string
}

const DEFAULTS: Prefs = { level: 'beginner', last: '' }

/** Choices of the old layout, no longer made: an old saved prefs object loads without them. */
const RETIRED = ['navPinned', 'panelHidden', 'logPanelOpen', 'dockOpen', 'homeView', 'workbench'] as const

export function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem('layout') ?? '{}')
    // "Intermediate" is called "Associate" now.
    if (saved.level === 'intermediate') saved.level = 'associate'
    // The old layout's choices (a pinned topic list, a hidden panel, the log, the dock, the 3D roadmap) are gone.
    for (const key of RETIRED) delete saved[key]
    return { ...DEFAULTS, ...saved }
  } catch {
    return DEFAULTS
  }
}

export function savePrefs(change: Partial<Prefs>) {
  try {
    localStorage.setItem('layout', JSON.stringify({ ...loadPrefs(), ...change }))
  } catch {
    // No storage (tests, private mode): the choice lasts for this visit only.
  }
}
