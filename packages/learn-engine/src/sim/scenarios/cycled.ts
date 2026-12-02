import type { ConfigFile, Scenario, SimContext, Stat } from '../types'

/**
 * A scenario told as a repeating cycle: `cycle` emits one round of traffic and returns the seconds until the next
 * round; `stats` and `config` are pure functions of the controls. Changing any control restarts the cycle.
 */
export type Cycled = {
  cycle: (round: number, ctx: SimContext) => number
  stats: (ctx: SimContext) => Stat[]
  config: (ctx: SimContext) => ConfigFile[]
  /** Runs a terminal command declared in scene.json `sim.commands`, printing with ctx.print. */
  command?: (id: string, ctx: SimContext) => void
}
interface CycledState { signature: string; cursor: number; elapsed: number; next: number }

export function cycledScenario(cycled: Cycled): Scenario<CycledState> {
  return {
    init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
      state.elapsed += dt
      if (state.elapsed >= state.next) state.next = state.elapsed + cycled.cycle(state.cursor++, ctx)
    },
    stats: (_state, ctx) => cycled.stats(ctx),
    config: (_state, ctx) => cycled.config(ctx),
    ...(cycled.command ? { onCommand: (_state: CycledState, id: string, ctx: SimContext) => cycled.command!(id, ctx) } : {}),
  }
}
