import type { SceneConfig } from '../types'
import type { EngineInput, Frame, UiUpdate } from './engine'

/** Messages from the page to the simulation worker. */
export type ToWorker =
  | { type: 'init'; lessonId: string; scene: SceneConfig; seed: number; input: EngineInput }
  /** Advance by `dt` seconds (0 while paused) and send back a frame. */
  | { type: 'step'; dt: number; input: EngineInput }
  | { type: 'reset'; input: EngineInput }
  | { type: 'command'; id: string }
  | { type: 'spike' }
  /** Deploy the learner's code, or null to return to the built-in behaviour. */
  | { type: 'policy'; code: string | null }

/** Messages from the simulation worker to the page. */
export type FromWorker =
  | { type: 'frame'; frame: Frame; ui?: UiUpdate }
  | { type: 'policy'; ok: boolean; error: string | null }
  /** A bug in a lesson's scenario (not learner code). The simulation stops. */
  | { type: 'crash'; message: string }
