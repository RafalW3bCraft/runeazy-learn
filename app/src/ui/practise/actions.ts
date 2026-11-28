import { getLesson } from '@runeazy/learn-content/lessons'
import { resetIsTask } from '@runeazy/learn-engine/lib/loop'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore } from '../../store/useAppStore'
import { usePractise } from './state'

/**
 * What the Try it screen's buttons and keys do, out of the views: each is one write to the app's store (and a note of
 * the screen's own where the run log or the Do stop needs one).
 */

/** Pick option `option` as the guess of experiment `index`; the run log keeps it. */
export function pickGuess(index: number, option: number) {
  const s = useAppStore.getState()
  const lesson = getLesson(s.lessonId)
  const guess = lesson?.guesses?.[index]
  if (!lesson || !guess || option < 0 || option >= guess.options.length) return
  s.setGuess(lesson.meta.id, index, option)
  usePractise.getState().note(lesson.meta.id, s.simTime, `Prediction kept: ${guess.options[option].charAt(0).toLowerCase()}${guess.options[option].slice(1)}`)
}

/** "Do it again for me" (and "Do it for me"): set the live system up as experiment `index` asks, noting when. */
export function setUp(index: number) {
  const s = useAppStore.getState()
  if (!s.lessonId) return
  const lesson = getLesson(s.lessonId)
  if (!resetIsTask(lesson?.experiments?.[index]?.do)) {
    usePractise.getState().noteSetup(`${s.lessonId}:${index}`, s.simTime, s.params)
  }
  s.setUpExperiment(index)
}

/** Replay the idea an experiment shows (See), by its name. One move. */
export function replayIdea(name: string | undefined) {
  const s = useAppStore.getState()
  const lesson = getLesson(s.lessonId)
  if (!lesson || !name) return
  const idea = ideasOf(lesson).find((i) => i.term.toLowerCase() === name.toLowerCase())
  s.navigate({ lessonId: lesson.meta.id, path: 'learn', example: idea?.id })
}

/** Open a result after the readings are ready. */
export const askWhy = (key: string) => usePractise.getState().askWhy(key)

/** Open the Sandbox: every control, no task. */
export function openSandbox() {
  usePractise.getState().setLatch(null)
  useAppStore.getState().openSandbox()
}
