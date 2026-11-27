// The playground's host for the engine (see @runeazy/learn-engine/host): a small store with the stage's state and
// what the playground lets you change, and plain answers to the engine's questions. No progress, no screens, no
// experiments: only the lesson on the stage.
import { create } from 'zustand'
import { provideStageHost, type StageHost, type StageState } from '@runeazy/learn-engine/host'
import { statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import { atOverview, atWalkStep, fitWalk, nextOf, WALK_START, type WalkState } from '@runeazy/learn-engine/lib/walkthrough'
import { controlDefaults, crowdSize } from '@runeazy/learn-engine/sceneData'
import type { EngineInput } from '@runeazy/learn-engine/sim/engine'
import type { Theme } from '@runeazy/learn-engine/theme'
import type { Params } from '@runeazy/learn-engine/types'
import { getLesson, loadLesson } from '@runeazy/learn-content/lessons'
import { createLabWorker, createSimWorker } from '@runeazy/learn-content/lessons/workers'

/** How long a live number's history runs, and how often it is sampled. */
const HISTORY_POINTS = 120
const HISTORY_EVERY = 0.5

export interface PlaygroundState extends StageState {
  /** The lesson is loaded and on the stage. */
  ready: boolean
  walk: WalkState
  simError: string | null
  open: (lessonId: string) => Promise<void>
  setMode: (mode: StageState['mode']) => void
  setTheme: (theme: Theme) => void
  setParam: (key: string, value: Params[string]) => void
  toggleFailed: (id: string) => void
  setPlaying: (playing: boolean) => void
  setSpeed: (speed: number) => void
  /** Start the live system again from its defaults. */
  reset: () => void
  pickExample: (example: number) => void
  next: () => void
  back: () => void
}

const walkthroughsOf = (s: Pick<StageState, 'lessonId'>) => getLesson(s.lessonId)?.walkthroughs ?? []
const fresh = (lessonId: string | null) => ({
  params: controlDefaults(getLesson(lessonId)?.scene.sim),
  failedNodes: [] as string[],
  cut: [] as [string, string][],
  stats: [],
  loads: {},
  history: {},
  historyAt: 0,
  simError: null,
})

export const usePlayground = create<PlaygroundState>((set) => ({
  theme: 'light',
  lessonId: null,
  ready: false,
  mode: 'walkthrough',
  autoFocus: true,
  selectedNodeId: null,
  spot: [],
  simEpoch: 0,
  deployedCode: null,
  playing: true,
  speed: 1,
  walk: WALK_START,
  ...fresh(null),

  open: async (lessonId) => {
    set({ ready: false })
    await loadLesson(lessonId)
    const lesson = getLesson(lessonId)
    set((s) => ({
      lessonId,
      ready: true,
      mode: lesson?.walkthroughs.length ? s.mode : 'playground',
      walk: WALK_START,
      selectedNodeId: null,
      simEpoch: s.simEpoch + 1,
      ...fresh(lessonId),
    }))
  },
  setMode: (mode) => set({ mode, walk: WALK_START, selectedNodeId: null }),
  setTheme: (theme) => {
    document.documentElement.dataset.theme = theme
    set({ theme })
  },
  setParam: (key, value) => set((s) => ({ params: { ...s.params, [key]: value } })),
  toggleFailed: (id) => set((s) => ({ failedNodes: s.failedNodes.includes(id) ? s.failedNodes.filter((n) => n !== id) : [...s.failedNodes, id] })),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  reset: () => set((s) => ({ ...fresh(s.lessonId), simEpoch: s.simEpoch + 1 })),
  pickExample: (example) => set({ walk: { ...WALK_START, example } }),
  next: () =>
    set((s) => {
      const walks = walkthroughsOf(s)
      const walk = fitWalk(s.walk, walks)
      return walks[walk.example] ? { walk: nextOf(walk, walks[walk.example]) } : {}
    }),
  back: () =>
    set((s) => {
      const walk = fitWalk(s.walk, walkthroughsOf(s))
      if (walk.overview) return {}
      return { walk: walk.step > 0 ? atWalkStep(walk, walk.step - 1) : atOverview(walk) }
    }),

  // What the engine calls.
  selectNode: (id) => set({ selectedNodeId: id }),
  setAutoFocus: (autoFocus) => set({ autoFocus }),
  walkArrived: () => set((s) => (s.walk.moving ? { walk: { ...s.walk, sent: s.walk.sent + 1, moving: false } } : {})),
  applyUi: (ui) =>
    set((s) => {
      const next: Partial<PlaygroundState> = { stats: ui.stats, loads: ui.loads }
      if (JSON.stringify(ui.cut) !== JSON.stringify(s.cut)) next.cut = ui.cut
      if (ui.time - s.historyAt >= HISTORY_EVERY || ui.time < s.historyAt) {
        const history = { ...s.history }
        for (const stat of ui.stats) {
          const n = statNumber(stat)
          if (n !== undefined) history[statKey(stat)] = [...(history[statKey(stat)] ?? []), n].slice(-HISTORY_POINTS)
        }
        next.history = history
        next.historyAt = ui.time
      }
      return next
    }),
  policyResult: () => {},
  setSimError: (simError) => set({ simError }),
}))

/** The same input object while nothing in it changed: the simulation reads it every frame. */
let lastInput: { key: unknown[]; input: EngineInput } | null = null
function engineInput(): EngineInput {
  const s = usePlayground.getState()
  const key = [s.params, s.failedNodes]
  if (lastInput && lastInput.key.every((k, i) => k === key[i])) return lastInput.input
  lastInput = { key, input: { params: s.params, failed: s.failedNodes, mission: null } }
  return lastInput.input
}

const NO_WATCH = {}

export const playgroundHost: StageHost<PlaygroundState> = {
  store: usePlayground,
  query: (s) => ({
    calm: () => false,
    walk: () => fitWalk(s.walk, walkthroughsOf(s)),
    screen: () => (s.mode === 'walkthrough' ? 'examples' : 'try'),
    crowd: (node) => (s.mode === 'playground' ? crowdSize(getLesson(s.lessonId)?.scene.sim, s.params, node) : 0),
    lastMove: () => undefined,
    watchKeys: () => NO_WATCH,
    liveNumbers: () => s.mode === 'playground',
    showDive: () => false,
  }),
  lesson: (id) => getLesson(id),
  engineInput,
  diveInside: () => {},
  simWorker: createSimWorker,
  labWorker: createLabWorker,
}

provideStageHost(playgroundHost)
