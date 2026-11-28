import type { BarsSpec, GridSpec, Mark, NodesSpec, SequenceSpec, SlotsSpec, TimelineSpec, Tone, TreeNode, TreeSpec } from '@runeazy/learn-content/lessons/explain/spec'

/*
 * What a picture holds at step `i`: the steps add up (cumulative), as spec.ts says. Pure, so the tests can replay
 * every explainer and hold its captions to it.
 */

const upTo = <S>(steps: S[], i: number) => steps.slice(0, Math.max(0, Math.min(i, steps.length - 1)) + 1)

export function sequenceAt(spec: SequenceSpec, i: number) {
  const seen = upTo(spec.steps, i)
  const msgs = seen.flatMap((s, k) => (s.msgs ?? []).map((m) => ({ ...m, fresh: k === seen.length - 1 })))
  const mark: Record<string, Tone> = {}
  for (const s of seen) Object.assign(mark, s.mark)
  return { msgs, mark, note: seen[seen.length - 1]?.note }
}

export function nodesAt(spec: NodesSpec, i: number) {
  const seen = upTo(spec.steps, i)
  const state: Record<string, Tone> = {}
  const badge: Record<string, string> = {}
  for (const s of seen) {
    Object.assign(state, s.state)
    Object.assign(badge, s.badge)
  }
  return { state, badge, arrows: seen[seen.length - 1]?.arrows ?? [] }
}

export function slotsAt(spec: SlotsSpec, i: number) {
  const seen = upTo(spec.steps, i)
  const rows: Record<string, Mark[]> = {}
  let unavailable: string[] = []
  for (const s of seen) {
    Object.assign(rows, s.rows)
    unavailable = s.unavailable ?? unavailable
  }
  return { rows, unavailable, event: seen[seen.length - 1]?.event }
}

export function barsAt(spec: BarsSpec, i: number) {
  const seen = upTo(spec.steps, i)
  const values: Record<string, number> = {}
  const tones: Record<string, Tone> = {}
  for (const s of seen) {
    Object.assign(values, s.values)
    Object.assign(tones, s.tones)
  }
  return { values, tones, note: seen[seen.length - 1]?.note }
}

export function gridAt(spec: GridSpec, i: number) {
  const seen = upTo(spec.steps, i)
  let cells: Mark[][] = spec.setup.rows.map(() => spec.setup.cols.map(() => ''))
  for (const s of seen) if (s.cells) cells = s.cells
  return { cells, note: seen[seen.length - 1]?.note }
}

export function timelineAt(spec: TimelineSpec, i: number) {
  const seen = upTo(spec.steps, i)
  const events = seen.flatMap((s, k) => (s.events ?? []).map((e) => ({ ...e, fresh: k === seen.length - 1 })))
  let now: number | undefined
  for (const s of seen) if (s.now !== undefined) now = s.now
  return { events, now }
}

export function treeAt(spec: TreeSpec, i: number) {
  const seen = upTo(spec.steps, i)
  let tree: TreeNode | undefined
  for (const s of seen) if (s.tree) tree = s.tree
  return { tree, note: seen[seen.length - 1]?.note }
}
