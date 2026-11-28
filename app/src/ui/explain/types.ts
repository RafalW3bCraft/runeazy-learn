import type { FC } from 'react'

/*
 * An explainer: one idea taught with the picture that idea needs (a list for LRU, a ring for consistent hashing, a
 * bucket for a token bucket, nodes and terms for a Raft election), in numbered steps. The 3D stage stays the place
 * for the data flow and the whole system; an explainer is the close-up that makes one idea click.
 */

/** The kind of picture, named for the learner ("List", "Ring"): shown as a chip so the form itself is a cue. */
export type ExplainKind = 'List' | 'Tally' | 'Grid' | 'Ring' | 'Bucket' | 'Nodes' | 'Logs' | 'Sequence' | 'Slots' | 'Numbers' | 'Table' | 'Timeline' | 'Tree' | 'Interactive'

export interface Explainer {
  kind: ExplainKind
  /** Use the authored picture as the only visual for the idea. */
  singleView?: boolean
  /** What the picture shows, in a few words. */
  title: string
  /** One caption per step: what to look at, and why it matters. The picture at step i shows what caption i says. */
  steps: string[]
  /** The picture at a step. Drawn in a 800 x 400 box; moves between steps are CSS transitions. */
  View: FC<{ step: number }>
}
