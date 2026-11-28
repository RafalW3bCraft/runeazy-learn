// The app's side of the engine's contract (packages/learn-engine/src/host.ts): its store, the questions about where the learner is,
// its lessons and the workers built with them. Imported once at start (bootstrap.tsx and the test setup),
// before anything draws the stage.
import { provideStageHost, type StageHost, type StageState } from '@runeazy/learn-engine/host'
import { showsNumbers } from '@runeazy/learn-engine/lib/metrics'
import { getLesson } from '@runeazy/learn-content/lessons'
import { createLabWorker, createSimWorker } from '@runeazy/learn-content/lessons/workers'
import { crowdFor, engineInput, isCalm, lastMoveNow, screenNow, useAppStore, walkNow, type AppState } from '../store/useAppStore'
import { diveInside } from './dive'
import { quizIdeaInstead, watchKeysNow } from './watchNow'

/** The app's state carries everything the stage reads: a change that breaks this fails here, at compile time. */
const _fits: StageState = {} as AppState
void _fits

export const appStageHost: StageHost<AppState> = {
  store: useAppStore,
  query: (s) => ({
    calm: () => isCalm(s.step),
    walk: () => walkNow(s),
    screen: () => screenNow(s),
    crowd: (node) => crowdFor(node)(s),
    lastMove: (key) => lastMoveNow(s, key),
    watchKeys: () => watchKeysNow(s),
    liveNumbers: () => showsNumbers(s) && !quizIdeaInstead(s),
    showDive: () => !s.home && (s.mode === 'walkthrough' ? s.step !== 'real' : s.step === 'learn' || s.step === 'quiz'),
  }),
  lesson: (id) => getLesson(id),
  engineInput,
  diveInside,
  simWorker: createSimWorker,
  labWorker: createLabWorker,
}

provideStageHost(appStageHost)
