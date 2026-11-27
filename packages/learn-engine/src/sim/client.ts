import { stageHost } from '../host'
import type { SceneConfig } from '../types'
import type { EngineInput, Frame, UiUpdate } from './engine'
import type { FromWorker, ToWorker } from './protocol'

/** A step that has had no reply for this long means the worker is stuck (learner code in an endless loop). */
const STUCK_AFTER_MS = 2500
/** Never ask the worker to simulate more than this much time in one step. */
const MAX_STEP_SECONDS = 0.25

export interface SimHandlers {
  onUi(ui: UiUpdate): void
  /** Result of deploying the learner's code. */
  onPolicy(ok: boolean, error: string | null): void
  /** The worker stopped answering and was replaced. The learner's code is no longer deployed. */
  onStuck(): void
  /** A lesson bug stopped the simulation. */
  onCrash(message: string): void
}

/**
 * The page's handle on the simulation worker.
 *
 * The page drives time: it calls step() once per animation frame and at most
 * one step is in flight, so a hidden tab pauses the simulation and messages
 * can never pile up. If a step gets no reply, the worker is terminated and a
 * fresh one started: learner code can hang the worker, never the page.
 */
export class SimClient {
  /** Most recent packets to draw. */
  frame: Frame | null = null

  private worker!: Worker
  private inFlightSince = 0
  private pendingDt = 0
  private watchdog: ReturnType<typeof setInterval>
  private hasPolicy = false
  private disposed = false

  constructor(
    private readonly lessonId: string,
    private readonly scene: SceneConfig,
    private input: EngineInput,
    private readonly handlers: SimHandlers,
  ) {
    this.start()
    this.watchdog = setInterval(() => this.checkStuck(), 500)
  }

  /** Advance by `dt` seconds (pass 0 while paused: the frame and settings still refresh). */
  step(dt: number, input: EngineInput) {
    this.input = input
    this.pendingDt = Math.min(this.pendingDt + dt, MAX_STEP_SECONDS)
    if (this.inFlightSince) return
    this.inFlightSince = performance.now()
    this.send({ type: 'step', dt: this.pendingDt, input })
    this.pendingDt = 0
  }

  reset(input: EngineInput) {
    this.input = input
    this.frame = null
    this.send({ type: 'reset', input })
  }

  command(id: string) {
    this.send({ type: 'command', id })
  }

  spike() {
    this.send({ type: 'spike' })
  }

  /** Deploy the learner's code, or null to return to the built-in behaviour. */
  setPolicy(code: string | null) {
    this.hasPolicy = code !== null
    this.send({ type: 'policy', code })
  }

  dispose() {
    this.disposed = true
    clearInterval(this.watchdog)
    this.worker.terminate()
  }

  private start() {
    this.worker = stageHost().simWorker()
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data)
    this.worker.onerror = (e) => this.handlers.onCrash(e.message || 'The simulation worker failed to start.')
    this.inFlightSince = 0
    this.pendingDt = 0
    this.send({ type: 'init', lessonId: this.lessonId, scene: this.scene, seed: (Math.random() * 2 ** 32) >>> 0, input: this.input })
  }

  private send(message: ToWorker) {
    if (!this.disposed) this.worker.postMessage(message)
  }

  private receive(message: FromWorker) {
    if (this.disposed) return
    switch (message.type) {
      case 'frame':
        this.inFlightSince = 0
        this.frame = message.frame
        if (message.ui) {
          if (message.ui.policyError) this.hasPolicy = false
          this.handlers.onUi(message.ui)
        }
        break
      case 'policy':
        if (!message.ok) this.hasPolicy = false
        this.handlers.onPolicy(message.ok, message.error)
        break
      case 'crash':
        this.handlers.onCrash(message.message)
        break
    }
  }

  private checkStuck() {
    if (this.disposed || !this.inFlightSince) return
    // A hidden tab throttles timers and frames; only a visible page can judge the worker.
    if (document.visibilityState !== 'visible') {
      this.inFlightSince = performance.now()
      return
    }
    if (performance.now() - this.inFlightSince < STUCK_AFTER_MS) return
    const hadPolicy = this.hasPolicy
    this.worker.terminate()
    this.hasPolicy = false
    this.start()
    if (hadPolicy) this.handlers.onStuck()
    else this.handlers.onCrash('The simulation stopped responding and was restarted.')
  }
}
