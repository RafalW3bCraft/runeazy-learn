import { getLesson } from '@runeazy/learn-content/lessons'
import { onScreen, useAppStore, type AppState } from '../store/useAppStore'

/** How often to sample readings while an experiment is open, in seconds of wall time. */
export const LOOK_EVERY = 0.25

/** Observe the simulation clock. Lesson advancement is handled only by the learner's navigation. */
export function runTopic(): () => void {
  const store = useAppStore
  let interval: ReturnType<typeof setInterval> | undefined
  let watchedLesson: string | undefined

  function watch(s: AppState) {
    const lesson = getLesson(s.lessonId)
    const id = lesson && onScreen(s) && !s.outline && s.step === 'explore' &&
      lesson.missions.length === 0 && lesson.tries?.length ? lesson.meta.id : undefined
    if (id === watchedLesson) return
    clearInterval(interval)
    watchedLesson = id
    if (!id) return

    let afresh = true
    let last = s.simTime
    interval = setInterval(() => {
      const now = store.getState().simTime
      const elapsed = now >= last ? now - last : 0
      last = now
      store.getState().watchExperiment(elapsed, afresh)
      afresh = false
    }, LOOK_EVERY * 1000)
  }

  const stop = store.subscribe((s, before) => {
    if (s.lessonId !== before.lessonId || s.step !== before.step || s.outline !== before.outline ||
        s.home !== before.home || s.landing !== before.landing) watch(s)
  })
  watch(store.getState())
  return () => {
    stop()
    clearInterval(interval)
  }
}
