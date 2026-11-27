import type { StoryboardSpec } from './storyboardModel'

/*
 * THE EXPLAINER FORMAT (packages/learn-content/src/lessons/<NN-topic>/explain.json): one entry per idea that gets a picture of its own.
 * Authors pick the kind of picture the idea needs and write its steps; the renderers in ./kinds lay everything out,
 * so no entry ever gives a position. Every step says what to look at in `say`, and shows exactly that.
 *
 *   sequence  who sends what to whom, in order          protocols, request paths, handshakes, retries, sagas
 *   nodes     machines and their state, and arrows      replication, failover, elections, gossip, meshes
 *   slots     rows of slots that fill, shift and drop   queues, buffers, caches, windows, partitions, logs
 *   bars      a few numbers rising and falling          rates, latency, budgets, utilisation, cost
 *   grid      a table whose cells change                shards, isolation anomalies, schemas, comparisons
 *   timeline  events and spans along a time axis        clocks, timeouts, backoff, TTLs, deploys, windows
 *   tree      a tree whose nodes change                 B-trees, LSM levels, DNS hierarchy, routing tries
 *
 * In every kind, what a step does not mention stays as the step before left it ("cumulative"), except where noted.
 */

/** How a thing is marked: now (the highlighter), ok, slow (a miss, a wait), bad (failed, refused), off (down, unused), work (background), plain. */
export type Tone = 'now' | 'ok' | 'slow' | 'bad' | 'off' | 'work' | 'plain'
export const TONES: Tone[] = ['now', 'ok', 'slow', 'bad', 'off', 'work', 'plain']

/** A short text with a tone: "A", or { "t": "A", "tone": "ok" }. */
export type Mark = string | { t: string; tone?: Tone }

interface Base<K extends string, Setup, Step> {
  /** The idea's id (lib/ideas.ts): "lru-eviction". */
  idea: string
  kind: K
  /** What the picture shows, a few words: "An LRU cache with room for 4". */
  title: string
  /** Use a readable step-by-step layout on small screens. */
  mobileDetail?: boolean
  setup: Setup
  /** 4 to 9 steps. `say`: one to three plain sentences, at most 320 characters. */
  steps: (Step & { say: string })[]
}

export type SequenceSpec = Base<
  'sequence',
  /** 2 to 5 actors, left to right. Labels at most 14 characters. */
  { actors: { id: string; label: string }[] },
  {
    /** Messages sent in this step, added below the earlier ones (cumulative). Labels at most 26 characters. */
    msgs?: { from: string; to: string; label: string; tone?: Tone }[]
    /** A note beside an actor, for this step only. At most 40 characters. */
    note?: { at: string; text: string }
    /** Tones of actors (cumulative). */
    mark?: Record<string, Tone>
  }
>

export type NodesSpec = Base<
  'nodes',
  {
    /** 2 to 8 nodes. Labels at most 12 characters. `tier`: with layout "tiers", the row a node sits in (0 at the top). */
    nodes: { id: string; label: string; tier?: number }[]
    /** circle (peers, default), row (a chain or a line of peers), tiers (layers, e.g. clients, LB, servers, DB). */
    layout?: 'circle' | 'row' | 'tiers'
    /** Lines always drawn between nodes (the network). */
    links?: [string, string][]
  },
  {
    /** Tones of nodes (cumulative). */
    state?: Record<string, Tone>
    /** A small label under a node (cumulative; "" removes it). At most 16 characters. */
    badge?: Record<string, string>
    /** Arrows for this step only. Labels at most 18 characters. */
    arrows?: { from: string; to: string; label?: string; tone?: Tone }[]
  }
>

export type SlotsSpec = Base<
  'slots',
  /** 1 to 4 rows. `size`: how many slots (1 to 10). Labels at most 16 characters. */
  { rows: { id: string; label: string; size: number }[] },
  {
    /** Each row's items in order, from the left (cumulative per row). Items at most 8 characters. The same text is the same item: it slides. */
    rows?: Record<string, Mark[]>
    /** Rows that cannot accept items. Omit to keep the previous list. */
    unavailable?: string[]
    /** What just arrived or happened, shown above the rows for this step only: "GET A", "enqueue m5". At most 24 characters. */
    event?: Mark
  }
>

export type BarsSpec = Base<
  'bars',
  /** 1 to 5 bars. `max`: the full length. `unit`: shown after the value ("ms", "%", "req/s"). Labels at most 22 characters. */
  { bars: { id: string; label: string; max: number; unit?: string }[] },
  {
    /** Values (cumulative). */
    values?: Record<string, number>
    tones?: Record<string, Tone>
    /** One line under the bars for this step only. At most 70 characters. */
    note?: string
  }
>

export type GridSpec = Base<
  'grid',
  /** A semantic table can wrap detailed cells. Comparison tables show measured configurations and their results. */
  { cols: string[]; rows: string[]; rowHeading?: string; layout?: 'table' | 'comparison' },
  {
    /** The cells, row by row (rows x cols); a step without `cells` keeps the last. At most 14 characters a cell; "" is empty. */
    cells?: Mark[][]
    /** One line under the table for this step only. At most 70 characters. */
    note?: string
  }
>

export type TimelineSpec = Base<
  'timeline',
  /** 1 to 5 lanes. The axis runs from `from` to `to` in `unit`. Lane labels are at most 14 characters. */
  { lanes: { id: string; label: string }[]; from: number; to: number; unit: string; cursorLabel?: string },
  {
    /** Events added in this step (cumulative). A span has `to`; a point has not. Labels at most 16 characters. */
    events?: { lane: string; at: number; to?: number; label: string; tone?: Tone }[]
    /** The "now" line, at this time. */
    now?: number
  }
>

export interface TreeNode {
  /** At most 12 characters. */
  label: string
  tone?: Tone
  children?: TreeNode[]
}
export type TreeSpec = Base<
  'tree',
  Record<string, never>,
  {
    /** The whole tree (a step without `tree` keeps the last). At most 4 levels and 12 leaves. */
    tree?: TreeNode
    /** A line under the tree for this step only. At most 70 characters. */
    note?: string
  }
>

export type DiagramSpec = SequenceSpec | NodesSpec | SlotsSpec | BarsSpec | GridSpec | TimelineSpec | TreeSpec
export type ExplainSpec = DiagramSpec | StoryboardSpec
export type Kind = ExplainSpec['kind']
export const KINDS: Kind[] = ['sequence', 'nodes', 'slots', 'bars', 'grid', 'timeline', 'tree', 'storyboard']

/** The chip a kind shows on the board: the form itself is a cue. */
export const KIND_LABEL: Record<Kind, string> = {
  sequence: 'Sequence',
  nodes: 'Nodes',
  slots: 'Slots',
  bars: 'Numbers',
  grid: 'Table',
  timeline: 'Timeline',
  tree: 'Tree',
  storyboard: 'Interactive',
}

/** Text limits, for the tests and for authors. */
export const LIMITS = {
  say: 320,
  title: 60,
  actor: 14,
  msg: 26,
  note: 40,
  node: 12,
  badge: 16,
  arrow: 18,
  rowLabel: 16,
  item: 8,
  event: 24,
  barLabel: 22,
  line: 70,
  head: 14,
  cell: 14,
  lane: 14,
  span: 16,
  treeLabel: 12,
} as const

export const markText = (m: Mark): string => (typeof m === 'string' ? m : m.t)
export const markTone = (m: Mark): Tone | undefined => (typeof m === 'string' ? undefined : m.tone)
