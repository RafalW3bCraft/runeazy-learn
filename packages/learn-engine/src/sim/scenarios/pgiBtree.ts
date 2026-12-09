import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── B-tree page splits: key order, fillfactor and REINDEX ──
//
// PostgreSQL 18 docs 65.1.4 B-Tree Implementation (structure, page splits, bottom-up deletion, deduplication),
// CREATE INDEX (fillfactor: "leaf pages are filled to this percentage during initial index builds, and also when
// extending the index at the right"; default 90, 10 to 100; 100 only for static tables, or "a sudden flood of page
// splits"), 66.6 Database Page Layout (8 kB pages, 24-byte page header, 4-byte item identifiers), 19.5 WAL
// (full_page_writes: the whole page goes to WAL on its first change after a checkpoint), 9.14 UUID Functions
// (gen_random_uuid() and uuidv4() random, uuidv7() time-ordered, new in 18), F.33 pgstattuple (pgstatindex
// leaf_pages, avg_leaf_density, tree_level). REL_18_STABLE source: nbtsplitloc.c _bt_findsplitloc (a rightmost leaf
// page splits leaving the left page leaffillfactor% full; any other leaf page of a single-column index splits 50:50),
// nbtree.h (BTREE_DEFAULT_FILLFACTOR 90, BTREE_NONLEAF_FILLFACTOR 70, BTPageOpaqueData 16 bytes), itup.h
// (IndexTupleData 8 bytes), nbtinsert.c (_bt_search_insert: the rightmost-leaf fastpath cache), uuid.c (uuidv7 keeps
// a backend's values ascending with 12 bits of sub-millisecond time).
//
// The example: a table gets ROWS = 200000 rows one INSERT at a time, each with a new primary key from the chosen
// generator, while its single-column B-tree index exists. With `rebuilt`, REINDEX then rebuilds it from the sorted keys,
// filling each leaf to fillfactor. A checkpoint follows, then NEXT = 10000 more inserts with the same generator; the
// model counts the leaf pages they change (each existing one is a full-page image in WAL) and the page splits.
// The leaf level is simulated entry by entry with PostgreSQL's split rule and a fixed pseudo-random sequence.
// Simplifications: one backend inserts, so uuidv7() values arrive in order (several backends interleave a little);
// a page holds floor(8152 / entry size) entries, leaving out the high key and alignment details; the split point is
// counted in entries, not bytes; internal pages are estimated at 70% full; no deletes, updates, deduplication (the keys
// are unique) or bottom-up deletion; WAL records other than full-page images are not counted.

export type BtreeKey = 'bigserial' | 'uuidv7' | 'uuidv4'
export interface BtreeSetup { key: BtreeKey; fillfactor: number; rebuilt: boolean }

export const BTREE_ROWS = 200000
export const BTREE_NEXT = 10000
const PAGE = 8192
const USABLE = PAGE - 24 - 16 // page header, BTPageOpaqueData special space
const LINE_POINTER = 4
const TUPLE_HEADER = 8 // IndexTupleData: heap TID (6 bytes) + t_info (2 bytes)
const KEY_BYTES: Record<BtreeKey, number> = { bigserial: 8, uuidv7: 16, uuidv4: 16 }
const GENERATOR: Record<BtreeKey, string> = { bigserial: 'bigserial', uuidv7: 'uuidv7()', uuidv4: 'gen_random_uuid()' }
const NONLEAF_FILLFACTOR = 70

export function pgbtreeParams(params: Params): BtreeSetup {
  const ff = Number(p(params, 'fillfactor', 90))
  return { key: p(params, 'key', 'bigserial') as BtreeKey, fillfactor: Math.min(100, Math.max(10, ff)), rebuilt: Boolean(p(params, 'rebuilt', false)) }
}

/** mulberry32: a fixed pseudo-random sequence, so every run gives the same numbers. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Leaf { id: number; keys: number[] }

const cache = new Map<string, ReturnType<typeof compute>>()

export function pgbtreeOutcome(s: BtreeSetup) {
  const sig = `${s.key}|${s.fillfactor}|${s.rebuilt}`
  let o = cache.get(sig)
  if (!o) { o = compute(s); cache.set(sig, o) }
  return o
}

function compute(s: BtreeSetup) {
  const tuple = TUPLE_HEADER + KEY_BYTES[s.key] // MAXALIGNed: 16 for bigint, 24 for uuid
  const entry = tuple + LINE_POINTER
  const cap = Math.floor(USABLE / entry)
  // rightmost split: the left page keeps fillfactor% of the entries, the rest and the new one go right
  const keepRight = Math.min(cap, Math.floor((cap + 1) * s.fillfactor / 100))
  const half = Math.floor((cap + 1) / 2)
  const random = s.key === 'uuidv4'
  const draw = rng(20261208)
  let seq = 0
  const nextKey = () => (random ? draw() : seq++)

  let leaves: Leaf[] = [{ id: 0, keys: [] }]
  let seps: number[] = [-Infinity]
  let nextId = 1
  let splits = 0
  let rightmostSplits = 0
  let touched: Set<number> | null = null
  let existing = new Set<number>()

  const insert = (k: number) => {
    // find the last leaf whose separator is <= k
    let lo = 0, hi = seps.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (seps[mid] <= k) lo = mid; else hi = mid - 1 }
    const leaf = leaves[lo]
    const ks = leaf.keys
    let a = 0, b = ks.length
    while (a < b) { const m = (a + b) >> 1; if (ks[m] < k) a = m + 1; else b = m }
    ks.splice(a, 0, k)
    if (touched) touched.add(leaf.id)
    if (ks.length > cap) {
      const rightmost = lo === leaves.length - 1
      const keep = rightmost ? keepRight : half
      const right: Leaf = { id: nextId++, keys: ks.slice(keep) }
      leaf.keys = ks.slice(0, keep)
      leaves.splice(lo + 1, 0, right)
      seps.splice(lo + 1, 0, right.keys[0])
      splits++
      if (rightmost) rightmostSplits++
      if (touched) touched.add(right.id)
    }
  }

  const all: number[] = []
  for (let i = 0; i < BTREE_ROWS; i++) { const k = nextKey(); all.push(k); if (!s.rebuilt) insert(k) }
  const loadSplits = splits
  if (s.rebuilt) {
    // REINDEX: sorted keys packed fillfactor% full, as nbtsort.c builds a new index
    all.sort((x, y) => x - y)
    const per = Math.max(1, Math.floor(cap * s.fillfactor / 100))
    leaves = []; seps = []
    for (let i = 0; i < all.length; i += per) {
      leaves.push({ id: nextId++, keys: all.slice(i, i + per) })
      seps.push(leaves.length === 1 ? -Infinity : all[i])
    }
  }
  const leafPages = leaves.length
  const entries = leaves.reduce((n, l) => n + l.keys.length, 0)
  const fill = Math.round(1000 * entries / (leafPages * cap)) / 10
  const halfFull = leaves.filter((l) => l.keys.length <= half + 1).length

  // a checkpoint, then the next inserts
  existing = new Set(leaves.map((l) => l.id))
  touched = new Set<number>()
  splits = 0
  rightmostSplits = 0
  for (let i = 0; i < BTREE_NEXT; i++) insert(nextKey())
  const dirtied = touched.size
  const fpi = [...touched].filter((id) => existing.has(id)).length
  const nextSplits = splits
  const afterPages = leaves.length
  const afterFill = Math.round(1000 * leaves.reduce((n, l) => n + l.keys.length, 0) / (afterPages * cap)) / 10

  // internal levels, estimated at BTREE_NONLEAF_FILLFACTOR
  const fanout = Math.floor(cap * NONLEAF_FILLFACTOR / 100)
  let n = leafPages, internal = 0, level = 0
  while (n > 1) { n = Math.ceil(n / fanout); internal += n; level++ }
  const sizeMb = Math.round(10 * (leafPages + internal + 1) * PAGE / 1048576) / 10

  return {
    generator: GENERATOR[s.key], random, tuple, entry, cap, keepRight, half,
    leafPages, fill, entries, halfFull, loadSplits,
    treeLevel: level, lookup: level + 1, internal, sizeMb,
    dirtied, fpi, nextSplits, rightmostSplits, afterPages, afterFill,
    fpiMb: Math.round(10 * fpi * PAGE / 1048576) / 10,
  }
}

type Step = (ctx: SimContext) => void

function pgbtreeSteps(s: BtreeSetup): Step[] {
  const o = pgbtreeOutcome(s)
  const steps: Step[] = [
    (ctx) => {
      ctx.emit({ hops: ['app', 'root', 'leaves'], color: COLORS.request, tag: `INSERT, ${o.generator}` })
      ctx.log('app', `INSERT INTO events (id, ...) VALUES (${o.generator}, ...)  x ${BTREE_ROWS}`, 'info')
      ctx.log('leaves', o.random
        ? `random keys land on any leaf: full ones split 50:50 (${o.half} entries stay left)`
        : `every key is the largest so far: it goes to the rightmost leaf, which splits leaving ${o.keepRight} of ${o.cap} entries`, o.random ? 'warn' : 'ok')
    },
  ]
  if (s.rebuilt) {
    steps.push((ctx) => {
      ctx.emit({ hops: ['root', 'leaves'], color: COLORS.sync, tag: `REINDEX, fillfactor ${s.fillfactor}` })
      ctx.log('leaves', `REINDEX INDEX events_pkey;  leaves rebuilt ${s.fillfactor}% full: ${o.leafPages} pages`, 'info')
    })
  }
  steps.push(
    (ctx) => {
      ctx.log('leaves', `pgstatindex: leaf_pages ${o.leafPages}, avg_leaf_density ${o.fill}, tree_level ${o.treeLevel}`, o.fill < 80 ? 'warn' : 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['leaves', 'wal'], color: COLORS.sync, tag: 'CHECKPOINT' })
      ctx.log('wal', 'CHECKPOINT;  the next change to each page writes a full-page image', 'info')
    },
    (ctx) => {
      const shown = o.random ? 5 : 3
      for (let i = 0; i < shown; i++) ctx.emit({ hops: ['app', 'root', 'leaves'], color: o.random ? COLORS.miss : COLORS.request, tag: i === 0 ? `${BTREE_NEXT} more INSERTs` : undefined, delay: i * 0.25 })
      ctx.log('app', `${BTREE_NEXT} more inserts change ${o.dirtied} leaf pages; ${o.nextSplits} split`, o.dirtied > 100 ? 'warn' : 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['leaves', 'wal'], color: o.fpi > 100 ? COLORS.miss : COLORS.sync, tag: `${o.fpi} full-page images` })
      ctx.log('wal', `${o.fpi} full-page images (${o.fpiMb} MB) and ${o.nextSplits} split records`, o.fpi > 100 ? 'warn' : 'ok')
      if (o.nextSplits > BTREE_NEXT / 10) ctx.log('leaves', `fillfactor ${s.fillfactor}: pages had no room left, so the first insert into each one split it`, 'err')
    },
    () => {},
  )
  return steps
}

/** One step per cycle: the load, REINDEX if set, the index's shape, a checkpoint, the next inserts and their WAL. */
export function pgbtreeCycle(round: number, ctx: SimContext) {
  const steps = pgbtreeSteps(pgbtreeParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgbtreeStats(ctx: SimContext): Stat[] {
  const o = pgbtreeOutcome(pgbtreeParams(ctx.params))
  return [
    { node: 'app', label: 'Key generator', value: o.generator },
    { node: 'app', label: 'Index entry size', value: `${o.entry} bytes`, num: o.entry },
    { node: 'root', label: 'Pages per lookup', value: String(o.lookup), num: o.lookup },
    { node: 'root', label: 'Internal pages', value: String(o.internal), num: o.internal },
    { node: 'leaves', label: 'Leaf pages', value: String(o.leafPages), num: o.leafPages },
    { node: 'leaves', label: 'Average leaf fill', value: `${o.fill}%`, num: o.fill, tone: o.fill < 80 ? 'bad' : 'good' },
    { node: 'leaves', label: 'Index size', value: `${o.sizeMb} MB`, num: o.sizeMb },
    { node: 'wal', label: 'Full-page images', value: String(o.fpi), num: o.fpi, tone: o.fpi > 100 ? 'bad' : 'good' },
    { node: 'wal', label: 'Page splits logged', value: String(o.nextSplits), num: o.nextSplits, tone: o.nextSplits > BTREE_NEXT / 10 ? 'bad' : 'neutral' },
  ]
}

export function pgbtreeConfig(ctx: SimContext): ConfigFile[] {
  const s = pgbtreeParams(ctx.params)
  const o = pgbtreeOutcome(s)
  const ddl = [
    'CREATE TABLE events (',
    `  id ${s.key === 'bigserial' ? 'bigserial' : `uuid DEFAULT ${o.generator}`} PRIMARY KEY,`,
    '  payload jsonb',
    ');',
    `ALTER INDEX events_pkey SET (fillfactor = ${s.fillfactor});`,
    ...(s.rebuilt ? ['-- after the load', 'REINDEX INDEX events_pkey;'] : []),
  ]
  const stat = [
    'SELECT tree_level, internal_pages, leaf_pages,',
    '       avg_leaf_density FROM pgstatindex(\'events_pkey\');',
    '',
    ' tree_level | internal_pages | leaf_pages | avg_leaf_density',
    `${String(o.treeLevel).padStart(11)} | ${String(o.internal).padStart(14)} | ${String(o.leafPages).padStart(10)} | ${String(o.fill).padStart(16)}`,
  ]
  return [
    { node: 'app', path: 'schema.sql', text: ddl.join('\n') },
    { node: 'leaves', path: 'pgstatindex (model)', text: stat.join('\n') },
  ]
}
