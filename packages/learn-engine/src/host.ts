import type { WatchKeys } from './lib/watch'
import type { WalkState } from './lib/walkthrough'
import type { EngineInput, UiUpdate } from './sim/engine'
import type { Stat } from './sim/types'
import type { Theme } from './theme'
import type { Lesson, Params, SceneNode } from './types'

/**
 * What the engine needs from the app around it, in one place. The engine never imports the app: the app hands it a
 * StageHost at start (provideStageHost), and the engine reads its state, asks its questions and makes its workers
 * through that. Anything that runs the engine (the app, a test, a small viewer) provides one.
 */

/** The state the stage reads and the few things it changes, as the host's store holds them. */
export interface StageState {
  theme: Theme
  /** The open lesson. */
  lessonId: string | null
  /** A walkthrough plays a prepared example; the playground runs the live system with its controls. */
  mode: 'walkthrough' | 'playground'
  params: Params
  /** Connections that are cut, as [from, to]. */
  cut: [string, string][]
  /** Whether the camera follows what the walkthrough points at. */
  autoFocus: boolean
  selectedNodeId: string | null
  failedNodes: string[]
  /** Load on each part (0 to 1 and over). */
  loads: Record<string, number>
  /** Parts to draw attention to. */
  spot: string[]
  stats: Stat[]
  /** Recent values of each live number, by statKey, and the live clock of the last sample. */
  history: Record<string, number[]>
  historyAt: number
  /** Bumped when the live system must start again. */
  simEpoch: number
  /** Learner code running in the live system, if any. */
  deployedCode: string | null
  playing: boolean
  speed: number
  selectNode: (id: string | null) => void
  setAutoFocus: (on: boolean) => void
  /** A walkthrough's packet reached where it was going. */
  walkArrived: () => void
  /** The live system's numbers, logs and status, as its worker sent them. */
  applyUi: (ui: UiUpdate) => void
  /** Whether the learner's code was accepted by the live system. */
  policyResult: (ok: boolean, error: string | null) => void
  setSimError: (message: string | null) => void
}

/** Something that happened to the live system: a control set, a preset, a failure, a reset, a number crossing. */
export interface RunEvent {
  t: number
  kind: 'set' | 'preset' | 'fail' | 'restore' | 'reset' | 'cross'
  key?: string
  from?: Params[string]
  to?: Params[string]
  text: string
}

/** The questions only the host can answer about its state now: they depend on where the learner is in the app. */
export interface StageQueries {
  /** A reading step: the stage stays calm (no live numbers, slow motion). */
  calm(): boolean
  /** Where the walkthrough on the stage is. */
  walk(): WalkState
  /** Which screen the page shows: the stage fits itself to it. */
  screen(): string
  /** People to draw at a part (the crowd in front of a client). */
  crowd(node: SceneNode): number
  /** The last move the learner made on the live system, of one control when `key` is given. */
  lastMove(key?: string): RunEvent | undefined
  /** The two live numbers the learner is watching now. */
  watchKeys(): WatchKeys
  /** The live system's numbers are on show (the playground, outside the reading steps and a quiz question's idea). */
  liveNumbers(): boolean
  /** Parts can be opened to see inside them. */
  showDive(): boolean
}

/** A store as zustand makes one: call it with a selector in a component, or read it outside React. */
export interface StageStore<S extends StageState = StageState> {
  <T>(selector: (s: S) => T): T
  getState(): S
  subscribe(listener: (s: S) => void): () => void
}

export interface StageHost<S extends StageState = StageState> {
  store: StageStore<S>
  query(s: S): StageQueries
  /** A lesson by id, once loaded. */
  lesson(id: string | null): Lesson | undefined
  /** The live system's input now: its parameters, failures and mission. */
  engineInput(): EngineInput
  /** Open a part to see inside it (the camera dives, then the inside view opens). */
  diveInside(part?: string, code?: boolean): void
  /** The workers that run the live system and the code labs, with the host's lessons in them. */
  simWorker(): Worker
  labWorker(): Worker
}

let host: StageHost | undefined

/** Hand the engine its host. Call once, before the stage renders. */
export function provideStageHost<S extends StageState>(given: StageHost<S>) {
  host = given as unknown as StageHost
}

export function stageHost(): StageHost {
  if (!host) throw new Error('The engine has no host: call provideStageHost first.')
  return host
}

/** Read the host's state in a component, with its questions at hand: `useStage((s, q) => q.walk().step)`. */
export function useStage<T>(select: (s: StageState, q: StageQueries) => T): T {
  const h = stageHost()
  return h.store((s) => select(s, h.query(s)))
}
