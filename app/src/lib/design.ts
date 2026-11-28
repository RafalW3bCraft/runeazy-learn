import type { NodeType, SceneConfig } from '@runeazy/learn-engine/types'
import { plain } from '@runeazy/learn-engine/lib/text'

/**
 * The design canvas: a blank floor where a system is laid out with the same parts the topics use, beside the
 * three things a design starts from: what it must do, how well it must do it, and how big it is.
 *
 * This file is the design itself and its arithmetic (no 3D, no page): the parts and the links between them,
 * the two lists of requirements, and the back-of-the-envelope estimate. `ui/design/` draws it.
 */
export interface DesignPart {
  id: string
  type: NodeType
  /** Where it stands on the floor: across and away. */
  x: number
  z: number
  name: string
  /** The product it runs (a key of TECH in engine/tech.ts): its logo on the model and on the label. */
  tech?: string
  /** What it is, in a sentence: from the topic it was started from. Without it, the palette's line for its kind. */
  about?: string
}

/** A connection, from the part that asks to the part that answers. */
export interface DesignLink {
  from: string
  to: string
}

/** What the estimate is worked out from. Every figure is the designer's own guess. */
export interface Sizing {
  /** People who use it on a day. */
  dailyUsers: number
  /** Requests one of them makes on a day. */
  requestsPerUser: number
  /** Of a hundred requests, how many change something. */
  writePercent: number
  /** The size of what one write stores, in bytes. */
  recordBytes: number
  /** The size of an average answer, in bytes. */
  responseBytes: number
  /** How many times busier the busiest moment is than the average. */
  peakFactor: number
  /** How long what is stored is kept, in years. */
  years: number
  /** How many copies of the data are kept. */
  copies: number
}

/** The four requirements a design starts from (DESIGN 17): what the visitor says it must carry. */
export interface Needs {
  /** Reads a second, at the peak. */
  reads: number
  /** Writes a second. */
  writes: number
  /** All the data kept, in bytes. */
  dataBytes: number
  /** The slowest answer accepted (p99), in milliseconds. */
  p99: number
}

/** Where a design was started from: a topic and the step it was on ('sandbox' for the Sandbox). */
export interface DesignFrom {
  lessonId: string
  step: string
}

export interface Design {
  version: 1
  title: string
  /** What the system must do, one line each. */
  functional: string[]
  /** How well it must do it, one line each. */
  nonFunctional: string[]
  sizing: Sizing
  /** Requirements: reads and writes a second, data, slowest answer. */
  needs: Needs
  parts: DesignPart[]
  links: DesignLink[]
  from?: DesignFrom
}

export const DEFAULT_SIZING: Sizing = { dailyUsers: 1_000_000, requestsPerUser: 20, writePercent: 10, recordBytes: 1_000, responseBytes: 10_000, peakFactor: 3, years: 5, copies: 3 }

/** A read-heavy system, as the mock-ups draw it: 2,000 reads and 50 writes a second, 20 GB, 100 ms at p99. */
export const DEFAULT_NEEDS: Needs = { reads: 2_000, writes: 50, dataBytes: 20_000_000_000, p99: 100 }

export const emptyDesign = (): Design => ({ version: 1, title: 'Untitled design', functional: [], nonFunctional: [], sizing: { ...DEFAULT_SIZING }, needs: { ...DEFAULT_NEEDS }, parts: [], links: [] })

/**
 * The parts that can be put on the floor, the commonest first (the strip's palette, DESIGN 17), with what each is
 * for and the product its tile shows. Every part the stage can draw is here.
 */
/** The parts on the strip, in the order a request meets them: the front door first, then the back end. */
export const PALETTE: { type: NodeType; name: string; about: string; tech?: string }[] = [
  { type: 'client', name: 'Users', about: 'A browser or an app: where requests come from', tech: 'chrome' },
  { type: 'dns', name: 'DNS', about: 'Turns a name into the address of a server' },
  { type: 'cdn', name: 'CDN', about: 'Copies of files, close to the people asking' },
  { type: 'loadbalancer', name: 'Load balancer', about: 'Spreads requests over several servers', tech: 'nginx' },
  { type: 'gateway', name: 'API gateway', about: 'One front door for many services' },
  { type: 'ratelimiter', name: 'Rate limiter', about: 'Caps how often each client may ask' },
  { type: 'server', name: 'App server', about: 'Runs the application', tech: 'nodejs' },
  { type: 'service', name: 'Service', about: 'One part of the application, run by itself' },
  { type: 'worker', name: 'Worker', about: 'Does work later, off a queue' },
  { type: 'queue', name: 'Queue', about: 'Holds work until something takes it' },
  { type: 'cache', name: 'Cache', about: 'Keeps answers in memory: fast, but small', tech: 'redis' },
  { type: 'database', name: 'Database', about: 'Keeps the data', tech: 'postgresql' },
  { type: 'cloud', name: 'Outside service', about: 'Something run by someone else' },
]

/** What a part is, in a sentence: its own line, else its kind's. */
export const aboutPart = (part: Pick<DesignPart, 'type' | 'about'>) => part.about ?? PALETTE.find((p) => p.type === part.type)?.about ?? ''

const nameOf = (type: NodeType) => PALETTE.find((p) => p.type === type)?.name ?? type

/** How far apart parts stand, and the grid they snap to when moved. */
export const SPACING = 4
export const GRID = 0.5
// (Adding nothing turns a minus zero into zero.)
export const snap = (v: number) => Math.round(v / GRID) * GRID + 0

/** The free place nearest the middle of the floor, working outward ring by ring. */
export function freePlace(parts: Pick<DesignPart, 'x' | 'z'>[], centre: [x: number, z: number] = [0, 0]): [x: number, z: number] {
  const taken = (x: number, z: number) => parts.some((p) => Math.abs(p.x - x) < SPACING * 0.8 && Math.abs(p.z - z) < SPACING * 0.8)
  const [cx, cz] = [snap(centre[0]), snap(centre[1])]
  // Ring by ring; in a ring, the places nearer the viewer first (larger x + z), so a new part lands low on the screen.
  for (let ring = 0; ring < 30; ring++) {
    const places: [number, number][] = []
    for (let dz = -ring; dz <= ring; dz++) for (let dx = -ring; dx <= ring; dx++) if (Math.max(Math.abs(dx), Math.abs(dz)) === ring) places.push([dx, dz])
    places.sort((a, b) => b[0] + b[1] - (a[0] + a[1]) || b[1] - a[1])
    for (const [dx, dz] of places) {
      const [x, z] = [cx + dx * SPACING, cz + dz * SPACING]
      if (!taken(x, z)) return [x, z]
    }
  }
  return [cx, cz]
}

/** A new part of this kind, named after its kind (a second server is "Server 2"), at the nearest free place. */
/** `place`: exactly where (a part dropped on the floor); else the free place nearest `centre`. */
export function addPart(design: Design, type: NodeType, centre?: [number, number], place?: [x: number, z: number]): Design {
  const same = design.parts.filter((p) => p.type === type).length
  let n = 1
  while (design.parts.some((p) => p.id === `${type}-${n}`)) n++
  const [x, z] = place ?? freePlace(design.parts, centre)
  const tech = PALETTE.find((p) => p.type === type)?.tech
  const part: DesignPart = { id: `${type}-${n}`, type, x: snap(x), z: snap(z), name: same ? `${nameOf(type)} ${same + 1}` : nameOf(type) }
  if (tech) part.tech = tech
  return { ...design, parts: [...design.parts, part] }
}

/** A ready-made start for an empty canvas: its parts (kind and place, in steps of SPACING) and its links. */
export interface Starter {
  id: string
  name: string
  about: string
  parts: { type: NodeType; at: [x: number, z: number] }[]
  links: [from: number, to: number][]
}

export const STARTERS: Starter[] = [
  {
    id: 'web',
    name: 'Web app',
    about: 'Users, server, database',
    parts: [
      { type: 'client', at: [-1, 0] },
      { type: 'server', at: [0, 0] },
      { type: 'database', at: [1, 0] },
    ],
    links: [[0, 1], [1, 2]],
  },
  {
    id: 'read-heavy',
    name: 'Read-heavy app',
    about: 'With a load balancer and cache',
    parts: [
      { type: 'client', at: [-2, 0] },
      { type: 'loadbalancer', at: [-1, 0] },
      { type: 'server', at: [0, 0] },
      { type: 'cache', at: [1, -1] },
      { type: 'database', at: [1, 1] },
    ],
    links: [[0, 1], [1, 2], [2, 3], [2, 4]],
  },
  {
    id: 'jobs',
    name: 'Async jobs',
    about: 'Slow work waits on a queue',
    parts: [
      { type: 'client', at: [-2, 0] },
      { type: 'server', at: [-1, 0] },
      { type: 'queue', at: [0, 0] },
      { type: 'worker', at: [1, 0] },
      { type: 'database', at: [2, 0] },
    ],
    links: [[0, 1], [1, 2], [2, 3], [3, 4]],
  },
]

/** A starter laid onto a design (an empty one, in practice): its parts where it puts them, linked. */
export function addStarter(design: Design, starter: Starter): Design {
  let d = design
  const ids: string[] = []
  for (const p of starter.parts) {
    d = addPart(d, p.type, undefined, [p.at[0] * SPACING, p.at[1] * SPACING])
    ids.push(d.parts[d.parts.length - 1].id)
  }
  for (const [a, b] of starter.links) d = toggleLink(d, ids[a], ids[b])
  return d
}

export const movePart = (design: Design, id: string, x: number, z: number): Design => ({ ...design, parts: design.parts.map((p) => (p.id === id ? { ...p, x: snap(x), z: snap(z) } : p)) })

/** A name is kept short enough to stand under its part; an empty one goes back to the part's kind. */
export const renamePart = (design: Design, id: string, name: string): Design => ({ ...design, parts: design.parts.map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 40) || nameOf(p.type) } : p)) })

/** Taking a part away takes its connections with it. */
export const removePart = (design: Design, id: string): Design => ({ ...design, parts: design.parts.filter((p) => p.id !== id), links: design.links.filter((l) => l.from !== id && l.to !== id) })

export const linked = (design: Design, a: string, b: string) => design.links.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))

/** Connect two parts, or take the connection away if there is one. A part is never connected to itself. */
export function toggleLink(design: Design, from: string, to: string): Design {
  if (from === to || !design.parts.some((p) => p.id === from) || !design.parts.some((p) => p.id === to)) return design
  if (linked(design, from, to)) return { ...design, links: design.links.filter((l) => !((l.from === from && l.to === to) || (l.from === to && l.to === from))) }
  return { ...design, links: [...design.links, { from, to }] }
}

// ───────────────────────────────────────────────────────────── the estimate ──

const DAY = 86_400

export interface Estimate {
  requestsPerDay: number
  /** Requests a second, on average and at the busiest moment. */
  average: number
  peak: number
  /** Of the peak: how many read and how many write. */
  peakReads: number
  peakWrites: number
  /** Reads for every write. Infinity when nothing writes. */
  readsPerWrite: number
  /** Bytes stored on a day, and over the whole time kept, in every copy. */
  storedPerDay: number
  storedInAll: number
  /** Bytes sent out a second, on average and at the busiest moment. */
  sentAverage: number
  sentPeak: number
}

const positive = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0)

/** The back-of-the-envelope estimate: plain multiplication, from the sizing. Bad input counts as nothing. */
export function estimate(s: Sizing): Estimate {
  const requestsPerDay = positive(s.dailyUsers) * positive(s.requestsPerUser)
  const average = requestsPerDay / DAY
  const peak = average * Math.max(1, positive(s.peakFactor))
  const writing = Math.min(100, positive(s.writePercent)) / 100
  const writesPerDay = requestsPerDay * writing
  const storedPerDay = writesPerDay * positive(s.recordBytes)
  return {
    requestsPerDay,
    average,
    peak,
    peakReads: peak * (1 - writing),
    peakWrites: peak * writing,
    readsPerWrite: writing > 0 ? (1 - writing) / writing : Infinity,
    storedPerDay,
    storedInAll: storedPerDay * 365 * positive(s.years) * Math.max(1, positive(s.copies)),
    sentAverage: average * positive(s.responseBytes),
    sentPeak: peak * positive(s.responseBytes),
  }
}

const round = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : String(Number(v.toPrecision(2))))

/** A count the way a person would say it: 20 million, 1.2 billion, 230. */
export function formatCount(v: number) {
  if (!Number.isFinite(v)) return 'no limit'
  const steps: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']]
  for (const [size, name] of steps) if (v >= size) return `${round(v / size)} ${name}`
  return round(v)
}

/** A size in the units of a thousand that disks and networks are sold in: KB, MB, GB, TB, PB. */
export function formatBytes(v: number) {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB']
  let i = 0
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000
    i++
  }
  return `${round(v)} ${units[i]}`
}

/** A flow of data the way networks are sold: bits a second. */
export function formatBits(bytesPerSecond: number) {
  const units = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s', 'Tbit/s']
  let v = bytesPerSecond * 8
  let i = 0
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000
    i++
  }
  return `${round(v)} ${units[i]}`
}

/** The estimate as lines to read: the result, and how it was reached. */
export function working(s: Sizing): { name: string; value: string; how: string }[] {
  const e = estimate(s)
  const percent = Math.min(100, positive(s.writePercent))
  return [
    { name: 'Requests a day', value: formatCount(e.requestsPerDay), how: `${formatCount(positive(s.dailyUsers))} users × ${formatCount(positive(s.requestsPerUser))} requests each` },
    { name: 'Requests a second, on average', value: formatCount(e.average), how: `${formatCount(e.requestsPerDay)} a day ÷ 86,400 seconds in a day` },
    { name: 'Requests a second, at the peak', value: formatCount(e.peak), how: `${formatCount(e.average)} × ${round(Math.max(1, positive(s.peakFactor)))}` },
    { name: 'Reads and writes, at the peak', value: `${formatCount(e.peakReads)} reads, ${formatCount(e.peakWrites)} writes a second`, how: percent > 0 ? `${round(percent)} in 100 requests write: ${round(e.readsPerWrite)} reads for every write` : 'Nothing writes' },
    { name: 'Stored a day', value: formatBytes(e.storedPerDay), how: `${formatCount(e.requestsPerDay * (percent / 100))} writes × ${formatBytes(positive(s.recordBytes))} each` },
    { name: `Stored in ${round(positive(s.years))} years`, value: formatBytes(e.storedInAll), how: `${formatBytes(e.storedPerDay)} × 365 days × ${round(positive(s.years))} years × ${round(Math.max(1, positive(s.copies)))} copies` },
    { name: 'Sent out, at the peak', value: formatBits(e.sentPeak), how: `${formatCount(e.peak)} answers a second × ${formatBytes(positive(s.responseBytes))} each × 8 bits in a byte` },
  ]
}

// ─────────────────────────────────────────────────────── keeping a design ──

const TYPES = new Set<string>(PALETTE.map((p) => p.type))
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const lines = (v: unknown) => (Array.isArray(v) ? v.map((l) => text(l, 300).trim()).filter(Boolean).slice(0, 60) : [])
const number = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback)
/** A place on the floor: a number, kept within reach. */
const place = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? snap(Math.max(-500, Math.min(500, v))) : 0)

/**
 * A design read back from a file or from the browser's storage. Anything that is not a design is turned away;
 * anything missing or wrong inside one is dropped or set to its default, so an old or edited file still opens.
 */
export function readDesign(raw: unknown): Design | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const d = raw as Record<string, unknown>
  if (!Array.isArray(d.parts)) return undefined
  const parts: DesignPart[] = []
  for (const p of d.parts as Record<string, unknown>[]) {
    if (!p || typeof p.id !== 'string' || !TYPES.has(p.type as string) || parts.some((q) => q.id === p.id) || parts.length >= 200) continue
    const part: DesignPart = { id: p.id.slice(0, 60), type: p.type as NodeType, x: place(p.x), z: place(p.z), name: text(p.name, 40) || nameOf(p.type as NodeType) }
    if (typeof p.tech === 'string' && p.tech) part.tech = p.tech.slice(0, 40)
    if (typeof p.about === 'string' && p.about.trim()) part.about = p.about.trim().slice(0, 200)
    parts.push(part)
  }
  const ids = new Set(parts.map((p) => p.id))
  let design: Design = { ...emptyDesign(), title: text(d.title, 80).trim() || 'Untitled design', functional: lines(d.functional), nonFunctional: lines(d.nonFunctional), parts }
  const sizing = (d.sizing ?? {}) as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SIZING) as (keyof Sizing)[]) design.sizing[key] = number(sizing[key], DEFAULT_SIZING[key])
  const needs = (d.needs ?? {}) as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_NEEDS) as (keyof Needs)[]) design.needs[key] = number(needs[key], DEFAULT_NEEDS[key])
  const from = d.from as Record<string, unknown> | undefined
  if (from && typeof from.lessonId === 'string' && typeof from.step === 'string') design.from = { lessonId: from.lessonId.slice(0, 80), step: from.step.slice(0, 20) }
  for (const l of Array.isArray(d.links) ? (d.links as Record<string, unknown>[]) : []) {
    if (l && typeof l.from === 'string' && typeof l.to === 'string' && ids.has(l.from) && ids.has(l.to) && !linked(design, l.from, l.to)) design = toggleLink(design, l.from, l.to)
  }
  return design
}

const KEY = 'learn-runeazy:design:v1'

/** The design kept in this browser, if there is one. */
export function savedDesign(): Design | undefined {
  try {
    return readDesign(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return undefined
  }
}

/** The design being worked on, kept in the browser between visits. */
export const loadDesign = (): Design => savedDesign() ?? emptyDesign()

export function saveDesign(design: Design) {
  try {
    localStorage.setItem(KEY, JSON.stringify(design))
  } catch {
    // No storage (private mode): the design lasts for this visit only.
  }
}

/** The design as text to hand to someone: its title, both lists, the estimate, and what is connected to what. */
export function designAsText(design: Design): string {
  const list = (items: string[]) => (items.length ? items.map((l) => `- ${l}`) : ['- (none yet)'])
  const name = (id: string) => design.parts.find((p) => p.id === id)?.name ?? id
  return [
    `# ${design.title}`,
    '',
    '## Functional requirements',
    ...list(design.functional),
    '',
    '## Non-functional requirements',
    ...list(design.nonFunctional),
    '',
    '## Requirements',
    `- Reads a second, at peak: ${formatWhole(design.needs.reads)}`,
    `- Writes a second: ${formatWhole(design.needs.writes)}`,
    `- Data: ${formatBytes(design.needs.dataBytes)}`,
    `- Slowest answer you accept (p99): ${formatWhole(design.needs.p99)} ms`,
    '',
    '## Estimates from the requirements',
    ...needsEstimate(design.needs).map((e) => `- ${e.name}: ${e.value}`),
    '',
    '## Estimates from users a day',
    ...working(design.sizing).map((w) => `- ${w.name}: ${w.value} (${w.how})`),
    '',
    '## Parts',
    ...list(design.parts.map((p) => (p.name === nameOf(p.type) ? p.name : `${p.name} (${nameOf(p.type)})`))),
    '',
    '## Connections',
    ...list(design.links.map((l) => `${name(l.from)} → ${name(l.to)}`)),
    '',
  ].join('\n')
}

// ─────────────────────────────────────────────── requirements and estimates ──

/** The hit rate the estimates assume, and the share of the data that is hot (DESIGN 12.4: reads × (1 − hit rate)). */
export const HIT_RATE = 0.9
export const HOT_SHARE = 0.1

/**
 * The Caching simulation's own numbers (engine/sim/scenarios/caching.ts): 60 items, asked for on a Zipf-like curve
 * (item k is asked for in proportion to 1 / (k + 1)), and a Cache size control of 0 to 40 in steps of 5.
 */
export const SIM_ITEMS = 60
export const SIM_CACHE = { max: 40, step: 5 }

/**
 * The cache size, in items of the simulation, that holds enough of the most asked-for items to answer `hitRate` of
 * the reads: the smallest n whose share of the asking reaches it, rounded up to the control's step, at most its top.
 */
export function simCacheItems(hitRate: number, items = SIM_ITEMS, cache = SIM_CACHE): number {
  const weight = (k: number) => 1 / (k + 1)
  let total = 0
  for (let k = 0; k < items; k++) total += weight(k)
  let held = 0
  let n = 0
  while (n < items && held / total < Math.min(1, Math.max(0, hitRate)) - 1e-9) held += weight(n++)
  return Math.min(cache.max, Math.ceil(n / cache.step) * cache.step)
}

/** A whole number with thousands marked: 2,000. Smaller than 10 keeps one decimal: 0.8. */
export function formatWhole(v: number) {
  if (!Number.isFinite(v)) return '0'
  return v < 10 && v !== Math.round(v) ? String(Number(v.toFixed(1))) : Math.round(v).toLocaleString('en-US')
}

/** What the requirements work out to (the margin's Estimates): one line each, the figure in words a person says. */
/** Requests a second one app server is taken to handle: the usual round number for back-of-the-envelope sums. */
export const PER_SERVER = 1000

/**
 * The estimates an interview works out from the requirements: what reaches the database (reads past the cache, and
 * every write), how many app servers the peak needs (one spare), and the cache memory for the hottest data.
 */
export function needsEstimate(n: Needs): { name: string; value: string; how: string }[] {
  const reads = positive(n.reads)
  const writes = positive(n.writes)
  const hot = positive(n.dataBytes) * HOT_SHARE
  const servers = Math.max(1, Math.ceil((reads + writes) / PER_SERVER)) + 1
  return [
    {
      name: `Database reads a second, at a ${Math.round(HIT_RATE * 100)}% hit rate`,
      value: formatWhole(reads * (1 - HIT_RATE)),
      how: `${formatWhole(reads)} reads × (1 − ${HIT_RATE})`,
    },
    {
      name: 'Database writes a second',
      value: formatWhole(writes),
      how: 'every write reaches the primary: a cache does not help',
    },
    {
      name: 'App servers at the peak',
      value: `${servers}`,
      how: `(${formatWhole(reads)} + ${formatWhole(writes)}) ÷ ${formatWhole(PER_SERVER)} a server, plus one spare`,
    },
    {
      name: `Cache memory for the hottest ${Math.round(HOT_SHARE * 100)}% of data`,
      value: `about ${formatBytes(hot)}`,
      how: `${formatBytes(positive(n.dataBytes))} × ${HOT_SHARE}`,
    },
  ]
}

/** A number as typed in a requirement: "2,000", "2k", "1.5 million". Anything that is not one gives undefined. */
export function parseCount(text: string): number | undefined {
  const m = /^\s*([\d.,]+)\s*(k|thousand|m|million|b|billion)?\s*[a-z/ ]*$/i.exec(text)
  if (!m) return undefined
  const v = Number(m[1].replace(/,/g, ''))
  if (!Number.isFinite(v) || v < 0) return undefined
  const unit = (m[2] ?? '').toLowerCase()
  const k = unit.startsWith('k') || unit === 'thousand' ? 1e3 : unit === 'm' || unit === 'million' ? 1e6 : unit === 'b' || unit === 'billion' ? 1e9 : 1
  return v * k
}

const BYTE_UNITS: Record<string, number> = { b: 1, byte: 1, bytes: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15 }

/** A size as typed: "20 GB", "512 MB", "3TB". A bare number is in GB. */
export function parseBytes(text: string): number | undefined {
  const m = /^\s*([\d.,]+)\s*([a-z]*)\s*$/i.exec(text)
  if (!m) return undefined
  const v = Number(m[1].replace(/,/g, ''))
  const unit = m[2].toLowerCase() || 'gb'
  if (!Number.isFinite(v) || v < 0 || !(unit in BYTE_UNITS)) return undefined
  return v * BYTE_UNITS[unit]
}

/** A time as typed: "100 ms", "0.2 s", "250". A bare number is in milliseconds. */
export function parseMs(text: string): number | undefined {
  const m = /^\s*([\d.,]+)\s*(ms|s|sec|seconds?)?\s*$/i.exec(text)
  if (!m) return undefined
  const v = Number(m[1].replace(/,/g, ''))
  if (!Number.isFinite(v) || v < 0) return undefined
  return (m[2] ?? 'ms').toLowerCase() === 'ms' ? v : v * 1000
}

/** The four requirements as the margin shows them, and how each is read back. */
export const NEED_FIELDS: { key: keyof Needs; label: string; show: (v: number) => string; read: (text: string) => number | undefined }[] = [
  { key: 'reads', label: 'Reads a second, at peak', show: formatWhole, read: parseCount },
  { key: 'writes', label: 'Writes a second', show: formatWhole, read: parseCount },
  { key: 'dataBytes', label: 'Data', show: formatBytes, read: parseBytes },
  { key: 'p99', label: 'Slowest answer you accept (p99)', show: (v) => `${formatWhole(v)} ms`, read: parseMs },
]

// ─────────────────────────────────────────────── a design from a topic ──

/**
 * A design started from a topic's live system: its parts where the topic puts them (only those the live system
 * runs), their products and what each is, and its wires as links. Named after the topic.
 */
export function designFromScene(title: string, scene: Pick<SceneConfig, 'nodes' | 'edges'>, from?: DesignFrom): Design {
  const types = new Set<string>(PALETTE.map((p) => p.type))
  const nodes = scene.nodes.filter((n) => !n.walkOnly && !n.when && types.has(n.type))
  let design: Design = { ...emptyDesign(), title: `My ${title} design`.slice(0, 80) }
  design.parts = nodes.map((n) => {
    const part: DesignPart = { id: n.id, type: n.type, x: snap(n.pos[0]), z: snap(n.pos[2]), name: plain(n.label ?? nameOf(n.type)).slice(0, 40) }
    if (n.tech) part.tech = n.tech
    const first = n.info?.match(/^[^.]*\./)?.[0]
    if (first) part.about = first
    return part
  })
  for (const [a, b] of scene.edges) design = linked(design, a, b) ? design : toggleLink(design, a, b)
  if (from) design.from = from
  return design
}

// ─────────────────────────────────────────────── a link to a design ──

const toBase64Url = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const fromBase64Url = (code: string) => {
  const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

/** A link that opens this design on the canvas: the design in the query string, before the canvas's address. */
export function designLink(design: Design, base: string): string {
  return `${base.replace(/\/+$/, '')}/design-canvas?design=${toBase64Url(JSON.stringify(design))}`
}

/** The design a link carries (`?design=...`), read back as any saved design is; undefined when there is none. */
export function designFromQuery(search: string): Design | undefined {
  const code = new URLSearchParams(search).get('design')
  if (!code) return undefined
  try {
    return readDesign(JSON.parse(fromBase64Url(code)))
  } catch {
    return undefined
  }
}

/** The design's state in a few words, for the flag line: "4 parts, 3 links". */
export const designCount = (d: Pick<Design, 'parts' | 'links'>) =>
  `${d.parts.length} ${d.parts.length === 1 ? 'part' : 'parts'}, ${d.links.length} ${d.links.length === 1 ? 'link' : 'links'}`

/**
 * Where Run it takes the design: the topic it was started from, else Caching when it has a cache, else the first
 * topic whose live system has a part of each kind the design has; with the set-up that matches the requirements
 * (the Caching simulation's cache at the size the estimate aims for, the traffic at its top).
 */
export function runPlan(design: Design, topics: { id: string; scene: SceneConfig }[]): { lessonId: string; set: Record<string, number> } | undefined {
  const kinds = new Set(design.parts.map((p) => p.type))
  const pick =
    topics.find((t) => t.id === design.from?.lessonId) ??
    (kinds.has('cache') ? topics.find((t) => t.id === 'caching') : undefined) ??
    topics.find((t) => kinds.size > 0 && [...kinds].every((k) => t.scene.nodes.some((n) => n.type === k)))
  if (!pick) return undefined
  const set: Record<string, number> = {}
  for (const c of pick.scene.sim?.controls ?? []) {
    if (c.type !== 'slider') continue
    if (c.key === 'cacheSize') set[c.key] = Math.min(c.max, simCacheItems(HIT_RATE, SIM_ITEMS, { max: c.max, step: c.step ?? SIM_CACHE.step }))
    if (c.key === 'rps') set[c.key] = c.max
  }
  return { lessonId: pick.id, set }
}

// ───────────────────────────────────────────────────────────── practice ──

/** The canvas is for brainstorming and interview practice: the steps a design is worked through, in order. */
export type PracticeStep = 'features' | 'draw' | 'link' | 'talk'

export const PRACTICE: Record<PracticeStep, { n: number; small: string; large: string }> = {
  features: { n: 1, small: 'What it must do', large: 'Write the first feature' },
  draw: { n: 2, small: 'Draw it', large: 'Add parts, or start from a shape' },
  link: { n: 3, small: 'Link the parts', large: 'Show how a request travels' },
  talk: { n: 4, small: 'Talk it through', large: 'What breaks first, and what would you change?' },
}

export const PRACTICE_ORDER: PracticeStep[] = ['features', 'draw', 'link', 'talk']

/** Which steps are done. Talking it through is never ticked: it is what the rest leads to. */
export function practiceDone(design: Pick<Design, 'functional' | 'parts' | 'links'>): Record<PracticeStep, boolean> {
  return {
    features: design.functional.some((l) => l.trim()),
    draw: design.parts.length > 0,
    link: design.links.length > 0,
    talk: false,
  }
}

/** The first step not done yet. */
export function practiceStep(design: Pick<Design, 'functional' | 'parts' | 'links'>): PracticeStep {
  const done = practiceDone(design)
  return PRACTICE_ORDER.find((k) => !done[k]) ?? 'talk'
}
