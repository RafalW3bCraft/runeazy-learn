// Which live numbers the learner is watching now: it depends on where they are in the app (the experiment, the
// Sandbox, the quiz), so it is the app's. The engine asks for it through its host (src/lib/stageHost.ts).
import { getLesson } from '@runeazy/learn-content/lessons'
import { experimentWatch, quizWatch, type WatchKeys } from '@runeazy/learn-engine/lib/watch'
import { experimentNow, onScreen, pathNow, sandboxNow, type AppState } from '../store/useAppStore'

let last: WatchKeys = {}
/** The same object while the keys are the same, so a component can select it from the store directly. */
const same = (keys: WatchKeys): WatchKeys => (keys.A === last.A && keys.B === last.B ? last : (last = keys))

/**
 * The numbers marked A and B now: the open experiment's `watch` (its first two), or in the Sandbox the two the
 * visitor picked, or on the quiz the replay's number. Nothing on the other steps. The same object while they stay
 * the same: `useAppStore(watchKeysNow)` is safe.
 */
export function watchKeysNow(s: AppState): WatchKeys {
  return same(watchKeys(s))
}

/**
 * The quiz question on screen has no replay, so its idea plays instead (05 no replay): the stage is narrated then,
 * its parts named without live numbers.
 */
export function quizIdeaInstead(s: AppState): boolean {
  const lesson = getLesson(s.lessonId)
  if (!lesson || !onScreen(s) || s.outline || pathNow(s) !== 'quiz') return false
  const q = lesson.quiz[s.quizAttempt.at]
  return Boolean(q && !q.replay)
}

/** The landing page's live Caching (07): experiment 2 at Watch, A and B on the hit rate and the database's reads. */
export const LANDING_WATCH: WatchKeys = { A: 'cache|Cache hit rate', B: 'db|Database reads / s' }

function watchKeys(s: AppState): WatchKeys {
  const lesson = getLesson(s.lessonId)
  if (s.landing && s.lessonId === 'caching') return LANDING_WATCH
  if (!lesson || !onScreen(s) || s.outline) return {}
  const path = pathNow(s)
  if (path === 'quiz') return quizWatch(lesson.quiz[s.quizAttempt.at], s.stats)
  if (path !== 'try') return {}
  if (sandboxNow(s)) {
    const [A, B] = s.watchPick
    return { ...(A ? { A } : {}), ...(B ? { B } : {}) }
  }
  const at = experimentNow(s)
  const experiment = lesson.experiments?.[at]
  if (!experiment) return {}
  // Predict: nothing has moved, and the two numbers are not lit before the guess (they would give part of it away).
  const id = lesson.meta.id
  const open = lesson.guesses?.[at] && s.guesses[`${id}:${at}`] === undefined && !s.experiment.skipped.includes(at) && !s.progress[id]?.experiments.includes(at)
  if (open) return {}
  return experimentWatch(experiment, s.stats)
}
