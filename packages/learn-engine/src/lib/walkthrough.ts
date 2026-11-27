import type { MessageKind, WalkPacket, Walkthrough } from '../types'
import { MESSAGE, themeNow } from '../theme'

/** Where the learner is in a walkthrough. */
export interface WalkState {
  /** Which of the topic's examples. */
  example: number
  /** Showing the example's overview (the whole system, zoomed out) rather than a step. */
  overview: boolean
  step: number
  /** Messages of the current step that have already arrived. */
  sent: number
  /** A message is travelling right now. */
  moving: boolean
  /** Advancing by itself (Play) rather than on each press of Step. */
  playing: boolean
}

export const WALK_START: WalkState = { example: 0, overview: true, step: 0, sent: 0, moving: false, playing: false }

/** A place among `count` things: `at` when it is one of them, else the nearest that is (the first, when `at` is no number at all). */
export const within = (at: number, count: number) => (at >= 0 ? Math.max(0, Math.min(count - 1, Math.floor(at))) : 0)

const fitted = new WeakMap<WalkState, WeakMap<readonly Walkthrough[], WalkState>>()

/**
 * The same place, brought within what these examples have: an example that exists, a step of it that exists, no
 * more messages sent than the step has, and none on its way that is not there. Whoever reads where the learner
 * is reads it through this (see `walkNow` in the store), so no list is ever read past its end.
 *
 * A place that already fits comes back as the same object, and so does the answer to the same question asked
 * again: a component that selects it from the store is not drawn again for nothing.
 */
export function fitWalk(walk: WalkState, walkthroughs: readonly Walkthrough[]): WalkState {
  if (walkthroughs.length === 0) return walk
  const example = within(walk.example, walkthroughs.length)
  const steps = walkthroughs[example].steps
  const step = within(walk.step, steps.length)
  const packets = steps[step]?.packets?.length ?? 0
  const there = example === walk.example && step === walk.step
  // In another example or step than the one it was in, nothing has been sent yet.
  const sent = there ? within(walk.sent, packets + 1) : 0
  const moving = walk.moving && there && sent < packets
  if (there && sent === walk.sent && moving === walk.moving) return walk
  let known = fitted.get(walk)
  if (!known) fitted.set(walk, (known = new WeakMap()))
  let fit = known.get(walkthroughs)
  if (!fit) known.set(walkthroughs, (fit = { ...walk, example, step, sent, moving, playing: walk.playing && there }))
  return fit
}

/** A step of an example, of an idea's scene or of the real system, from its start: nothing of it sent yet. */
export const atWalkStep = (walk: WalkState, step: number): WalkState => ({ ...walk, overview: false, step, sent: 0, moving: false, playing: false })
/** The overview of an example or of the real system: the whole of it, before its first step. */
export const atOverview = (walk: WalkState): WalkState => ({ ...walk, overview: true, moving: false, playing: false })

/** One move on: the next message of the step, or the next step when it has none left. From the overview, step 1. */
export const nextOf = (walk: WalkState, walkthrough: Walkthrough): WalkState => {
  if (walk.moving) return walk
  // From the overview, the first press opens step 1.
  if (walk.overview) return { ...walk, overview: false, step: 0, sent: 0 }
  const packets = walkthrough.steps[walk.step]?.packets?.length ?? 0
  if (walk.sent < packets) return { ...walk, moving: true }
  if (walk.step < walkthrough.steps.length - 1) return { ...walk, step: walk.step + 1, sent: 0 }
  return walk.playing ? { ...walk, playing: false } : walk
}

/** Which of the five message kinds (DESIGN.md 5) each kind of walkthrough message is drawn as. */
export const KIND_OF: Record<WalkPacket['kind'], MessageKind> = {
  request: 'request',
  response: 'answer',
  retry: 'slow',
  internal: 'background',
  error: 'failed',
}

/** The kind a message is drawn as: its own override, failed when it is dropped, else the table above. */
export const kindOf = (packet: Pick<WalkPacket, 'kind' | 'drop' | 'as'>): MessageKind => packet.as ?? (packet.drop ? 'failed' : KIND_OF[packet.kind])

/**
 * Colour of each kind of message, in the 3D view, the sequence view and the request log: read from MESSAGE for the
 * sheet on screen each time it is asked.
 */
export const KIND_COLOR: Readonly<Record<WalkPacket['kind'], string>> = Object.defineProperties(
  {} as Record<WalkPacket['kind'], string>,
  Object.fromEntries(
    (Object.keys(KIND_OF) as WalkPacket['kind'][]).map((k) => [k, { enumerable: true, get: () => MESSAGE[themeNow()][KIND_OF[k]] }]),
  ),
)

export const KIND_LABEL: Record<WalkPacket['kind'], string> = {
  request: 'Request',
  response: 'Response',
  retry: 'Retry',
  error: 'Error',
  internal: 'Internal',
}

/** Ids of the parts on stage at a step: everything shown at or before it. */
export function visibleAt(walkthrough: Walkthrough, step: number): string[] {
  const ids: string[] = []
  for (let i = 0; i <= step; i++) for (const id of walkthrough.steps[i]?.show ?? []) if (!ids.includes(id)) ids.push(id)
  return ids
}

export interface LogRow {
  no: number
  step: number
  packet: WalkPacket
  /** The message that is travelling right now. */
  live: boolean
}

/** Every message sent so far, in order, for the request log and the sequence view. */
export function logRows(walkthrough: Walkthrough, state: WalkState): LogRow[] {
  const rows: LogRow[] = []
  if (state.overview) return rows
  for (let s = 0; s <= state.step; s++) {
    const packets = walkthrough.steps[s]?.packets ?? []
    const upTo = s < state.step ? packets.length : state.sent + (state.moving ? 1 : 0)
    for (let i = 0; i < Math.min(upTo, packets.length); i++) {
      rows.push({ no: rows.length + 1, step: s, packet: packets[i], live: s === state.step && state.moving && i === state.sent })
    }
  }
  return rows
}

/** Is there anything left to do: another message in this step, or another step? */
export function atEnd(walkthrough: Walkthrough, state: WalkState): boolean {
  if (state.overview) return false
  const packets = walkthrough.steps[state.step]?.packets?.length ?? 0
  return state.step >= walkthrough.steps.length - 1 && state.sent >= packets && !state.moving
}
