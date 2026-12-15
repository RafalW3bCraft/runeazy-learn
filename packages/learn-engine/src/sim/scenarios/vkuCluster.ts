import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cluster mode for clients: the client's slot map, MOVED, CROSSSLOT and hash tags ──
//
// Valkey Cluster specification (valkey.io/topics/cluster-spec): every key maps to one of 16384 hash slots,
// CRC16 (XMODEM) of the key mod 16384; if the key holds a "{...}" with at least one character inside, only that
// substring is hashed (hash tags), so {user:42}:cart and {user:42}:profile share a slot. Nodes do not proxy: a node
// asked about a slot it does not serve answers -MOVED <slot> <endpoint>:<port>. Clients keep a map of slots to
// nodes; it need not be up to date. A client "may handle the MOVED redirection by updating just the moved slot in
// its table; however this is usually not efficient because often the configuration of multiple slots will be
// modified at once", so it is "much simpler" to fetch the full map again, with CLUSTER SHARDS (since 7.0.0) or the
// deprecated CLUSTER SLOTS. Multi-key commands work only when every key hashes to the same slot.
// Cluster tutorial: valkey-cli -c "always uses the fact that Valkey Cluster nodes are able to redirect a client";
// a serious client caches the map and refreshes it only when the configuration changed.
// Source, valkey-io/valkey 9.2.2 src/cluster.c: keyHashSlot (crc16 & 0x3FFF, the first { and the first } after it);
// clusterSlotByCommand flags READ_FLAGS_CROSSSLOT when two keys of a command have different slots; getNodeByQuery
// returns CLUSTER_REDIR_CROSS_SLOT before it looks up the slot's owner, so a cross-slot command gets
// "-CROSSSLOT Keys in request don't hash to the same slot" and never a MOVED; otherwise a slot owned elsewhere gives
// CLUSTER_REDIR_MOVED and clusterRedirectClient writes "-MOVED <slot> <endpoint>:<port>".
//
// The story, all this example's: a shop API serves 30000 requests a second; each one reads one user's cart and
// profile with a single MGET; users have ids 1 to 10000 and are picked evenly. The cluster had 3 primaries (A 0-5460,
// B 5461-10922, C 10923-16383, the layout valkey-cli --cluster create makes) when the client loaded its map. Then it
// grew to N primaries: each old primary gave the top part of its range to the new ones, so each keeps
// ceil(16384 / N) slots. The model hashes every real key name with CRC16 to count slots and per-shard load.
// Simplifications: the client loads its map before the scale-out and the scale-out is finished (no slot is moving,
// so no ASK or TRYAGAIN: lesson 273 covers those); the "full reload" client counts only the first MOVED, not the few
// requests already in flight while CLUSTER SHARDS runs; in the first minute every user is read many times, so every
// slot in use is touched; the "no map" client sends every command to primary A (the address it was given) and follows
// each MOVED for that one command; load counts the one command that runs (or fails with CROSSSLOT) on the slot's
// owner, not the MOVED replies; CROSSSLOT is the server's answer here, although some client libraries refuse such a
// command before sending it.

export type VkclusClient = 'none' | 'slot' | 'full'
export type VkclusKeys = 'plain' | 'tag' | 'hot'
export interface VkclusSetup { client: VkclusClient; keys: VkclusKeys; shards: number }

export const VKCLUS_RATE = 30000
export const VKCLUS_USERS = 10000
export const VKCLUS_SLOTS = 16384
export const VKCLUS_MINUTE = 60
const OLD: [number, number][] = [[0, 5460], [5461, 10922], [10923, 16383]]
const NAMES = ['A', 'B', 'C', 'D', 'E', 'F']

export function vkclusCrc16(key: string): number {
  const bytes = new TextEncoder().encode(key)
  let crc = 0
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

/** keyHashSlot from src/cluster.c: the first '{', the first '}' after it, at least one byte between. */
export function vkclusSlot(key: string): number {
  const s = key.indexOf('{')
  if (s >= 0) {
    const e = key.indexOf('}', s + 1)
    if (e > s + 1) return vkclusCrc16(key.slice(s + 1, e)) & 0x3fff
  }
  return vkclusCrc16(key) & 0x3fff
}

export function vkclusKeys(keys: VkclusKeys, user: number): [string, string] {
  if (keys === 'tag') return [`{user:${user}}:cart`, `{user:${user}}:profile`]
  if (keys === 'hot') return [`{shop}:cart:${user}`, `{shop}:profile:${user}`]
  return [`user:${user}:cart`, `user:${user}:profile`]
}

const oldOwner = (slot: number) => (slot <= 5460 ? 0 : slot <= 10922 ? 1 : 2)

/** Owner of every slot after growing from 3 to n primaries, and how many slots changed owner. */
export function vkclusLayout(n: number) {
  const keep = Math.ceil(VKCLUS_SLOTS / n)
  const owner = new Array<number>(VKCLUS_SLOTS)
  const given: number[] = []
  OLD.forEach(([a, b], i) => {
    for (let s = a; s <= b; s++) {
      if (s - a < keep) owner[s] = i
      else given.push(s)
    }
  })
  const fresh = n - 3
  given.forEach((s, j) => { owner[s] = 3 + Math.min(Math.floor((j * fresh) / given.length), fresh - 1) })
  return { owner, moved: given.length, keep }
}

export function vkclusParams(params: Params): VkclusSetup {
  const c = String(p(params, 'client', 'full'))
  const k = String(p(params, 'keys', 'tag'))
  const n = Math.round(Number(p(params, 'shards', 4)))
  return {
    client: (c === 'none' || c === 'slot' ? c : 'full') as VkclusClient,
    keys: (k === 'plain' || k === 'hot' ? k : 'tag') as VkclusKeys,
    shards: Math.min(6, Math.max(3, Number.isFinite(n) ? n : 4)),
  }
}

const cache = new Map<string, ReturnType<typeof compute>>()

function compute(s: VkclusSetup) {
  const { owner, moved, keep } = vkclusLayout(s.shards)
  const perShard = new Array<number>(s.shards).fill(0)
  const used = new Set<number>()
  let crossUsers = 0
  let offA = 0
  for (let u = 1; u <= VKCLUS_USERS; u++) {
    const [a, b] = vkclusKeys(s.keys, u)
    const sa = vkclusSlot(a)
    const sb = vkclusSlot(b)
    if (sa !== sb) crossUsers++
    used.add(sa)
    // With no map every command reaches primary A first; a cross-slot one is refused right there.
    perShard[s.client === 'none' && sa !== sb ? 0 : owner[sa]]++
    if (owner[sa] !== 0) offA++
  }
  const cross = crossUsers > 0 && s.keys === 'plain'
  const crossRate = Math.round((VKCLUS_RATE * crossUsers) / VKCLUS_USERS)
  let movedUsed = 0
  for (const sl of used) if (owner[sl] !== oldOwner(sl)) movedUsed++
  // A cross-slot command is refused before the owner is looked up: it never earns a MOVED.
  const redirectable = s.keys === 'plain' ? 0 : 1
  const offAShare = offA / VKCLUS_USERS
  let movedFirst: number
  let movedAfter: number
  let reloads: number
  let wrong: number | null
  if (s.client === 'none') {
    movedAfter = Math.round(VKCLUS_RATE * offAShare * redirectable)
    movedFirst = movedAfter * VKCLUS_MINUTE
    reloads = 0
    wrong = null
  } else if (s.client === 'slot') {
    movedFirst = movedUsed * redirectable
    movedAfter = 0
    reloads = 0
    wrong = moved - movedFirst
  } else {
    movedFirst = movedUsed > 0 && redirectable ? 1 : 0
    movedAfter = 0
    reloads = movedFirst
    wrong = movedFirst ? 0 : moved
  }
  const total = VKCLUS_RATE * VKCLUS_MINUTE
  const roundTrips = 1 + movedFirst / total
  const busiestIdx = perShard.indexOf(Math.max(...perShard))
  const busiestLoad = Math.round((VKCLUS_RATE * perShard[busiestIdx]) / VKCLUS_USERS)
  const busiestShare = Math.round((1000 * perShard[busiestIdx]) / VKCLUS_USERS) / 10
  const [k1, k2] = vkclusKeys(s.keys, 42)
  return {
    ...s,
    moved,
    keep,
    newPrimaries: s.shards - 3,
    cross,
    crossRate: s.keys === 'plain' ? crossRate : 0,
    served: s.keys === 'plain' ? VKCLUS_RATE - crossRate : VKCLUS_RATE,
    slotsInUse: used.size,
    movedUsed,
    movedFirst,
    movedAfter,
    reloads,
    wrong,
    redirectedPct: Math.round((1000 * movedFirst) / total) / 10,
    roundTrips: Math.round(roundTrips * 1000) / 1000,
    busiest: NAMES[busiestIdx],
    busiestLoad,
    busiestShare,
    perShard: perShard.map((c) => Math.round((VKCLUS_RATE * c) / VKCLUS_USERS)),
    example: { keys: [k1, k2], slots: [vkclusSlot(k1), vkclusSlot(k2)], owner: NAMES[owner[vkclusSlot(k1)]], oldOwner: NAMES[oldOwner(vkclusSlot(k1))] },
  }
}

export function vkclusOutcome(s: VkclusSetup) {
  const key = `${s.client}|${s.keys}|${s.shards}`
  let o = cache.get(key)
  if (!o) { o = compute(s); cache.set(key, o) }
  return o
}

const clientName: Record<VkclusClient, string> = {
  none: 'no slot map: follows each MOVED',
  slot: 'updates one slot per MOVED',
  full: 'reloads the map with CLUSTER SHARDS on MOVED',
}

type Step = (ctx: SimContext) => void

function vkclusSteps(s: VkclusSetup): Step[] {
  const o = vkclusOutcome(s)
  const [k1, k2] = o.example.keys
  const mget = `MGET ${k1} ${k2}`
  const tagged = s.keys !== 'plain'
  const dest = o.example.owner === 'A' || o.example.owner === 'B' || o.example.owner === 'C' ? 'old' : 'new'
  const load: Step = (ctx) => {
    ctx.emit({ hops: ['map', 'old'], color: COLORS.sync, tag: 'CLUSTER SHARDS', back: true, backColor: COLORS.hit, backTag: '3 shards, 16384 slots' })
    ctx.log('map', 'startup: CLUSTER SHARDS -> A 0-5460, B 5461-10922, C 10923-16383', 'info')
    if (s.shards > 3) {
      ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: `${o.moved} slots move`, delay: 0.5 })
      ctx.log('new', `the cluster grows to ${s.shards} primaries: ${o.moved} slots change owner; the client's map still says 3`, 'warn')
    } else ctx.log('new', 'no new primary: the map the client loaded is still right', 'ok')
  }
  const send: Step = (ctx) => {
    ctx.log('app', `${VKCLUS_RATE} requests a second, each: ${mget}`, 'info')
    if (!tagged || o.cross) {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: mget, back: true, backColor: COLORS.error, backTag: 'CROSSSLOT' })
      ctx.log('old', `slots ${o.example.slots[0]} and ${o.example.slots[1]}: -CROSSSLOT Keys in request don't hash to the same slot`, 'err')
      ctx.log('app', `${o.crossRate} requests a second fail; no MOVED is ever sent for them`, 'err')
      return
    }
    ctx.log('map', `both keys hash to slot ${o.example.slots[0]}${s.keys === 'hot' ? ', the slot of {shop}' : ''}`, 'info')
    if (s.client === 'none') {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: mget, back: true, backColor: COLORS.miss, backTag: o.example.owner === 'A' ? 'OK from A' : `MOVED ${o.example.slots[0]}` })
      ctx.log('map', `no map: every command goes to primary A first; ${o.movedAfter} a second come back MOVED`, o.movedAfter ? 'warn' : 'ok')
    } else if (o.example.owner !== o.example.oldOwner) {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: mget, back: true, backColor: COLORS.miss, backTag: `MOVED ${o.example.slots[0]}` })
      ctx.log('old', `primary ${o.example.oldOwner}: -MOVED ${o.example.slots[0]} to primary ${o.example.owner}`, 'warn')
    } else {
      ctx.emit({ hops: ['app', 'map', dest], color: COLORS.request, tag: mget, back: true, backColor: COLORS.hit, backTag: 'cart, profile' })
      ctx.log('map', `slot ${o.example.slots[0]} is still on primary ${o.example.owner}`, 'ok')
    }
  }
  const learn: Step = (ctx) => {
    if (!tagged || s.shards === 3) {
      ctx.log('map', o.moved ? `no MOVED reaches the client, so its map keeps ${o.wrong ?? o.moved} wrong slots` : 'nothing to learn: no slot changed owner', o.moved ? 'warn' : 'ok')
      return
    }
    if (s.client === 'full') {
      ctx.emit({ hops: ['map', 'new'], color: COLORS.sync, tag: 'CLUSTER SHARDS', back: true, backColor: COLORS.hit, backTag: `${s.shards} shards` })
      ctx.log('map', `first MOVED -> reload the whole map: ${o.moved} slots fixed at once`, 'ok')
    } else if (s.client === 'slot') {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: 'GET another moved slot', back: true, backColor: COLORS.miss, backTag: 'MOVED' })
      ctx.log('map', `one entry fixed per MOVED: ${o.movedFirst} MOVED replies in the first minute, ${o.wrong} entries still wrong`, 'warn')
    } else {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: mget, back: true, backColor: COLORS.miss, backTag: 'MOVED again' })
      ctx.log('map', `nothing remembered: ${o.movedAfter} MOVED replies every second, ${o.roundTrips} round trips per request`, 'err')
    }
  }
  const steady: Step = (ctx) => {
    if (!tagged) {
      ctx.emit({ hops: ['app', 'map', 'old'], color: COLORS.request, tag: mget, back: true, backColor: COLORS.error, backTag: 'CROSSSLOT' })
      ctx.log('app', 'fix: put {user:42} in both key names, or send two GETs', 'info')
      return
    }
    ctx.emit({ hops: ['app', 'map', dest], color: COLORS.request, tag: mget, back: true, backColor: COLORS.hit, backTag: 'cart, profile' })
    ctx.log(o.busiest <= 'C' ? 'old' : 'new', `busiest shard ${o.busiest}: ${o.busiestLoad} commands a second, ${o.busiestShare}% of all`, o.busiestShare > 50 ? 'err' : 'ok')
    if (s.keys === 'hot') ctx.log('new', `every key hashes to the slot of {shop}: ${s.shards - 1} primaries get no traffic`, 'err')
  }
  return [load, send, learn, steady, () => {}]
}

/** One step of the client's story per cycle, then a pause before it repeats. */
export function vkclusCycle(round: number, ctx: SimContext) {
  const steps = vkclusSteps(vkclusParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkclusStats(ctx: SimContext): Stat[] {
  const s = vkclusParams(ctx.params)
  const o = vkclusOutcome(s)
  return [
    { node: 'app', label: 'CROSSSLOT errors / s', value: String(o.crossRate), num: o.crossRate, tone: o.crossRate ? 'bad' : 'good', failure: o.crossRate ? 'Multi-key command across slots' : undefined },
    { node: 'app', label: 'Requests served / s', value: String(o.served), num: o.served, tone: o.served < VKCLUS_RATE ? 'bad' : 'good' },
    { node: 'app', label: 'Round trips per request', value: String(o.roundTrips), num: o.roundTrips, tone: o.roundTrips > 1.01 ? 'bad' : 'neutral' },
    { node: 'map', label: 'MOVED in the first minute', value: String(o.movedFirst), num: o.movedFirst, tone: o.movedFirst > 1 ? 'bad' : 'good' },
    { node: 'map', label: 'MOVED replies / s, after', value: String(o.movedAfter), num: o.movedAfter, tone: o.movedAfter ? 'bad' : 'good' },
    o.wrong === null
      ? { node: 'map', label: 'Map entries still wrong', value: 'no map kept', tone: 'neutral' }
      : { node: 'map', label: 'Map entries still wrong', value: String(o.wrong), num: o.wrong, tone: o.wrong ? 'bad' : 'good' },
    { node: 'map', label: 'Map reloads', value: String(o.reloads), num: o.reloads },
    { node: 'old', label: 'Busiest shard load', value: `${o.busiestLoad}/s`, num: o.busiestLoad, tone: o.busiestShare > 50 ? 'bad' : 'neutral' },
    { node: 'old', label: 'Busiest shard share', value: `${o.busiestShare}%`, num: o.busiestShare, tone: o.busiestShare > 50 ? 'bad' : 'good', failure: o.busiestShare > 50 ? 'One hash tag holds every key' : undefined },
    { node: 'old', label: 'Busiest shard', value: `primary ${o.busiest}` },
    { node: 'new', label: 'Slots moved since map load', value: String(o.moved), num: o.moved },
    { node: 'new', label: 'Hash slots in use', value: String(o.slotsInUse), num: o.slotsInUse },
    { node: 'new', label: 'New primaries', value: String(o.newPrimaries), num: o.newPrimaries },
  ]
}

export function vkclusConfig(ctx: SimContext): ConfigFile[] {
  const s = vkclusParams(ctx.params)
  const o = vkclusOutcome(s)
  return [{
    node: 'app',
    path: 'this example',
    text: [
      `client: ${clientName[s.client]}`,
      `keys: ${o.example.keys.join(' and ')} (slots ${o.example.slots.join(', ')})`,
      `${VKCLUS_RATE} requests a second, one MGET each, users 1 to ${VKCLUS_USERS}`,
      `primaries: 3 when the map was loaded, ${s.shards} now; ${o.moved} slots moved`,
      `load per primary: ${o.perShard.map((v, i) => `${NAMES[i]} ${v}/s`).join(', ')}`,
    ].join('\n'),
  }, {
    node: 'old',
    path: 'valkey.conf (every node)',
    text: ['cluster-enabled yes', 'cluster-node-timeout 15000', 'cluster-require-full-coverage yes', 'cluster-slot-stats-enabled no'].join('\n'),
  }]
}
