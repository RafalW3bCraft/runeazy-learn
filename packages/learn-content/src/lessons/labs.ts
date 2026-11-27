import type { Lab } from '@runeazy/learn-engine/lab/types'
import type { LessonMeta } from '@runeazy/learn-engine/types'

/**
 * Lab registry, keyed by lesson id. Any `packages/learn-content/src/lessons/NN-slug/lab.ts` that
 * default-exports a Lab is picked up automatically.
 *
 * Imported by the page (to show the brief and starter code) and by both
 * workers (to run tests and to build the simulation policy).
 */
const modules = import.meta.glob<Lab>('./*/lab.ts', { eager: true, import: 'default' })
const metas = import.meta.glob<LessonMeta>('./*/meta.json', { eager: true, import: 'default' })

export const labs: Record<string, Lab> = Object.fromEntries(
  Object.entries(modules).map(([path, lab]) => [metas[path.replace('/lab.ts', '/meta.json')].id, lab]),
)

/**
 * Hands-on labs (the code lab and the recovery lab) come later: until then no page offers them. The lab files and
 * runtime stay, and the workers still read `labs` directly.
 */
export const LABS_SHOWN = false

/** The lab a page may offer for a topic: none while labs are not shown. */
export const getLab = (lessonId: string | null | undefined): Lab | undefined =>
  lessonId && LABS_SHOWN ? labs[lessonId] : undefined

export const RECOVERY_LESSON = 'pg-use-backups-and-point-in-time-recovery'
