/**
 * The narration of the message in flight, from the stage to the message strip (DESIGN.md 8, the fold): when the
 * narration card finds no free side of its message it folds to a numbered balloon, and its sentence moves to the
 * strip's in-flight cell. The stage engine writes this; the strip reads it. A tiny store of its own, no React.
 */
export interface Narration {
  /** The card folded into a balloon: the strip shows its sentence. */
  folded: boolean
  /** The number of the message in flight in its scene (from 1), or null when none is in flight. */
  message: number | null
  /** The message's sentence. */
  sentence: string
}

const EMPTY: Narration = { folded: false, message: null, sentence: '' }
let current: Narration = EMPTY
const listeners = new Set<() => void>()

/** What the stage says now. The same object until it changes (safe for useSyncExternalStore). */
export const narrationNow = (): Narration => current

/** The stage says something new. Nothing happens when it is what it already says. */
export function setNarration(change: Partial<Narration> | null) {
  const next = change === null ? EMPTY : { ...current, ...change }
  if (next.folded === current.folded && next.message === current.message && next.sentence === current.sentence) return
  current = next
  listeners.forEach((l) => l())
}

/** Calls `listener` whenever the narration changes; returns the unsubscribe. */
export function subscribeNarration(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
