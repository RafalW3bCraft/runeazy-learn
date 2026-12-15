import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A Valkey lock key: SET NX PX, the TTL as the only deadline, DELIFEQ against DEL, and a failover that forgets ──
//
// Valkey docs, Distributed Locks (valkey.io/topics/distlock), "Correct Implementation with a Single Instance": acquire
// with SET resource_name my_random_value NX PX 30000 (set only if the key does not exist, expire after 30000 ms); the
// value must be unique across all clients and all lock requests; release with DELIFEQ resource_name my_random_value in
// Valkey 9.0.0 and later, or with the Lua script that GETs the key and DELs it only if the value matches; "Using just
// DEL is not safe as a client may remove another client's lock" when it was blocked for longer than the lock validity
// time. The lock validity time is the key's TTL: the time the client has to finish before another client may acquire
// the lock. "Why Failover-based Implementations Are Not Enough": replication is asynchronous, so if the primary
// crashes before the SET reaches the replica and the replica is promoted, client B acquires the lock A holds.
// "Disclaimer about consistency": implement fencing tokens; Valkey does not use a monotonic clock for TTL expiry.
// Valkey docs, DELIFEQ (since 9.0.0): deletes the key if its value matches, replies 1, else 0 (no key or another
// value). DELEX key IFEQ value (since 9.2.0) does the same. SET (history): IFEQ added in 8.1.0, IFNE in 9.2.0.
// Valkey docs, WAIT: blocks until the previous writes of the connection are acknowledged by numreplicas replicas or the
// timeout passes, and returns the number reached; it does not make Valkey strongly consistent, but with Sentinel or
// Cluster failover a write that reached a replica is more likely, not guaranteed, to survive: they promote the best
// replica on a best-effort basis. Valkey docs, Sentinel: down-after-milliseconds is how long an instance must be
// unreachable before a Sentinel thinks it is down; sentinel.conf (9.2.2): sentinel down-after-milliseconds mymaster
// 30000; replica selection prefers priority, then the larger replication offset. Valkey docs, Replication: replicas do
// not expire keys, the primary sends a DEL; a promoted replica expires keys on its own. Source, valkey-io/valkey 9.2.2
// src/t_string.c: setGenericCommand propagates SET ... PX as SET key value PXAT <absolute ms>, so a replica keeps the
// same deadline; delifeqCommand calls delexGenericCommand, which compares the stored string and propagates a DEL.
//
// The story: workers A, B and C (for example three Sidekiq processes, as in GitLab's ExclusiveLease) each want to run
// one 45 s job under the key lock:cleanup. Worker A wins at t = 0 with SET lock:cleanup token-A NX PX 60000; B and C
// try SET NX again every second. The 60 s TTL follows GitLab's in_lock default of 1 minute.
// Simplifications, all this example's: time moves in whole seconds; every job takes 45 s plus, for worker A only, a
// stall (a GC pause or a slow call) of 0 to 60 s; a waiting worker retries every second and B tries before C; a
// worker releases when its job ends, and does not check that it still holds the lock before or while it works. The
// failover: the primary crashes right after it replies OK to A's SET; in the "lost" case the SET had not reached the
// replica, in the "waited" case A ran WAIT 1 100 and got 1 back, so the replica has the key with the same PXAT. The
// replica is promoted and reachable 31 s after the crash (down-after-milliseconds 30000 plus 1 s this example takes for
// the Sentinel vote and promotion); SETs sent during the outage fail. Fencing tokens, Redlock and lock renewal are
// described, not modelled.

export type VklockFault = 'none' | 'lost' | 'waited'
export interface VklockSetup { stall: number; delifeq: boolean; fault: VklockFault }

/** This example's: how long each job runs, in seconds. */
export const VKLOCK_JOB = 45
/** PX 60000: GitLab's in_lock default TTL of 1 minute. */
export const VKLOCK_TTL = 60
/** Sentinel's default down-after-milliseconds is 30000; this example adds 1 s for the vote and the promotion. */
export const VKLOCK_PROMOTED = 31
const NAMES = ['A', 'B', 'C'] as const
type Who = (typeof NAMES)[number]

export function vklockParams(params: Params): VklockSetup {
  const f = String(p(params, 'fault', 'none'))
  return {
    stall: Number(p(params, 'stall', 0)),
    delifeq: Boolean(p(params, 'delifeq', true)),
    fault: (f === 'lost' || f === 'waited' ? f : 'none') as VklockFault,
  }
}

export interface VklockHold { who: Who; from: number; to: number; token: string }
export interface VklockRelease { who: Who; at: number; result: string; deleted: Who | null; foreign: boolean }

/** Runs the three workers second by second and returns who held the lock when, and what each release did. */
export function vklockOutcome(s: VklockSetup) {
  const failover = s.fault !== 'none'
  let key: { token: string; who: Who; exp: number } | null = { token: 'token-A', who: 'A', exp: VKLOCK_TTL }
  const holds: VklockHold[] = [{ who: 'A', from: 0, to: VKLOCK_JOB + s.stall, token: 'token-A' }]
  const releases: VklockRelease[] = []
  const waiting: Who[] = ['B', 'C']
  const done = new Set<Who>()
  let failedSets = 0
  for (let t = 1; t <= 400 && done.size < 3; t++) {
    const down = failover && t < VKLOCK_PROMOTED
    if (failover && t === VKLOCK_PROMOTED && s.fault === 'lost') key = null
    // 1. the key expires on the serving primary when its TTL has run out
    if (!down && key && key.exp <= t) key = null
    // 2. workers whose job ends now release
    for (const h of holds) {
      if (h.to !== t || done.has(h.who)) continue
      done.add(h.who)
      if (down) { releases.push({ who: h.who, at: t, result: 'connection error', deleted: null, foreign: false }); continue }
      const mine = key !== null && key.token === h.token
      if (s.delifeq) {
        releases.push({ who: h.who, at: t, result: mine ? '1, deleted' : key ? '0, not its token' : '0, key gone', deleted: mine ? h.who : null, foreign: false })
        if (mine) key = null
      } else {
        const victim = key ? key.who : null
        releases.push({ who: h.who, at: t, result: key ? '1, deleted' : '0, key gone', deleted: victim, foreign: victim !== null && victim !== h.who })
        key = null
      }
    }
    // 3. waiting workers try SET NX PX, B first
    for (const w of [...waiting]) {
      if (down) { failedSets++; continue }
      if (key) continue
      const token = `token-${w}`
      key = { token, who: w, exp: t + VKLOCK_TTL }
      holds.push({ who: w, from: t, to: t + VKLOCK_JOB, token })
      waiting.splice(waiting.indexOf(w), 1)
    }
  }
  const end = Math.max(...holds.map((h) => h.to))
  let overlap = 0
  let most = 0
  for (let t = 0; t < end; t++) {
    const n = holds.filter((h) => h.from <= t && t < h.to).length
    most = Math.max(most, n)
    if (n >= 2) overlap++
  }
  const hold = (w: Who) => holds.find((h) => h.who === w) ?? null
  const release = (w: Who) => releases.find((r) => r.who === w) ?? null
  const foreign = releases.filter((r) => r.foreign).length
  const a = hold('A')!
  return {
    ...s,
    holds,
    releases,
    hold,
    release,
    /** Seconds in which two workers each believed they held the lock. */
    overlap,
    /** The most workers that believed they held the lock in the same second. */
    most,
    /** Releases that deleted a lock another worker had taken. */
    foreign,
    aEnd: a.to,
    failedSets,
    promotedAt: failover ? VKLOCK_PROMOTED : null,
    replicaHasKey: s.fault !== 'lost',
  }
}

type Step = (ctx: SimContext) => void
const span = (h: VklockHold | null) => (h ? `${h.from} to ${h.to} s` : 'never')
const releaseText = (s: VklockSetup, r: VklockRelease | null) =>
  r === null ? 'not yet' : `${s.delifeq ? 'DELIFEQ' : 'DEL'}: ${r.foreign ? `deleted ${r.deleted}'s lock` : r.result}`
const node = (w: Who) => w.toLowerCase()

function vklockSteps(s: VklockSetup): Step[] {
  const o = vklockOutcome(s)
  const failover = s.fault !== 'none'
  // after a failover the clients talk to the promoted replica
  const server = (t: number) => (failover && t >= VKLOCK_PROMOTED ? 'rep' : 'vk')
  const acquire: Step = (ctx) => {
    ctx.emit({ hops: ['a', 'vk'], color: COLORS.request, tag: 'SET lock:cleanup token-A NX PX 60000', back: true, backColor: COLORS.hit, backTag: 'OK' })
    ctx.emit({ hops: ['b', 'vk'], color: COLORS.request, tag: 'SET lock:cleanup token-B NX PX 60000', back: true, backColor: COLORS.miss, backTag: '(nil)', delay: 0.4 })
    ctx.emit({ hops: ['c', 'vk'], color: COLORS.request, tag: 'SET lock:cleanup token-C NX PX 60000', back: true, backColor: COLORS.miss, backTag: '(nil)', delay: 0.6 })
    ctx.log('a', `t=0  worker A holds lock:cleanup for up to ${VKLOCK_TTL} s; its job takes ${VKLOCK_JOB} s${s.stall ? ` plus a ${s.stall} s stall` : ''}`, 'ok')
    ctx.log('b', 'worker B got (nil): it retries every second', 'info')
  }
  const replicate: Step = (ctx) => {
    if (s.fault === 'lost') {
      ctx.emit({ hops: ['vk', 'rep'], color: COLORS.sync, tag: 'SET ... PXAT', dropAt: 0.3, dropTag: 'primary crashed' })
      ctx.log('vk', 't=0  the primary crashes before the SET reaches the replica', 'err')
      ctx.log('rep', 'the replica has no lock:cleanup key', 'warn')
    } else if (s.fault === 'waited') {
      ctx.emit({ hops: ['vk', 'rep'], color: COLORS.sync, tag: 'SET ... PXAT', back: true, backColor: COLORS.sync, backTag: 'REPLCONF ACK' })
      ctx.emit({ hops: ['a', 'vk'], color: COLORS.request, tag: 'WAIT 1 100', back: true, backColor: COLORS.hit, backTag: '(integer) 1', delay: 0.4 })
      ctx.log('vk', 't=0  WAIT 1 100 returned 1: the replica has the key, then the primary crashes', 'warn')
    } else {
      ctx.emit({ hops: ['vk', 'rep'], color: COLORS.sync, tag: 'SET ... PXAT', delay: 0.2 })
      ctx.log('rep', 'the SET arrives as SET lock:cleanup token-A PXAT <deadline>', 'info')
    }
  }
  const middle: Step = (ctx) => {
    const b = o.hold('B')
    if (failover) {
      ctx.emit({ hops: ['b', 'vk'], color: COLORS.request, tag: 'SET lock:cleanup NX', dropAt: 1, dropTag: 'connection error' })
      ctx.log('rep', `t=${VKLOCK_PROMOTED}  Sentinel promotes the replica (down-after-milliseconds 30000)`, 'warn')
    }
    if (b && b.from < o.aEnd) {
      ctx.emit({ hops: ['b', server(b.from)], color: COLORS.request, tag: 'SET lock:cleanup token-B NX', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.4 })
      const why = s.fault === 'lost' && b.from === VKLOCK_PROMOTED ? 'the promoted replica never had the key' : `A's key expired at ${VKLOCK_TTL} s`
      ctx.log('b', `t=${b.from}  worker B holds the lock: ${why}`, 'warn')
      ctx.log('a', `worker A is still working until ${o.aEnd} s and believes it holds the lock`, 'err')
    } else {
      ctx.emit({ hops: ['b', server(VKLOCK_PROMOTED)], color: COLORS.request, tag: 'SET lock:cleanup token-B NX', back: true, backColor: COLORS.miss, backTag: '(nil)', delay: 0.4 })
      ctx.log('b', `worker A's key is still there${s.fault === 'waited' ? ' on the promoted replica' : ''}: (nil)`, 'info')
    }
  }
  const releaseA: Step = (ctx) => {
    const r = o.release('A')!
    const at = server(r.at)
    const cmd = s.delifeq ? 'DELIFEQ lock:cleanup token-A' : 'DEL lock:cleanup'
    ctx.emit({ hops: ['a', at], color: COLORS.request, tag: cmd, back: true, backColor: r.foreign ? COLORS.error : r.deleted ? COLORS.hit : COLORS.miss, backTag: `(integer) ${r.result.startsWith('1') ? 1 : 0}` })
    if (r.foreign) ctx.log('a', `t=${r.at}  worker A's DEL deleted worker ${r.deleted}'s lock`, 'err')
    else if (r.deleted) ctx.log('a', `t=${r.at}  worker A released its own lock`, 'ok')
    else ctx.log('a', `t=${r.at}  DELIFEQ returned 0: the key holds ${r.result.includes('token') ? 'another token' : 'nothing'}, so nothing was deleted`, 'ok')
    const next = o.holds.find((h) => h.from === r.at && h.who !== 'A')
    if (next) {
      ctx.emit({ hops: [node(next.who), at], color: COLORS.request, tag: `SET lock:cleanup token-${next.who} NX`, back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.4 })
      ctx.log(node(next.who), `t=${next.from}  worker ${next.who} holds the lock`, r.foreign ? 'warn' : 'ok')
    }
  }
  const rest: Step = (ctx) => {
    for (const w of ['B', 'C'] as Who[]) {
      const r = o.release(w)
      if (!r) continue
      const cmd = s.delifeq ? `DELIFEQ lock:cleanup token-${w}` : 'DEL lock:cleanup'
      ctx.emit({ hops: [node(w), server(r.at)], color: COLORS.request, tag: cmd, back: true, backColor: r.foreign ? COLORS.error : COLORS.hit, backTag: `(integer) ${r.result.startsWith('1') ? 1 : 0}`, delay: w === 'C' ? 0.5 : 0 })
      if (r.foreign) ctx.log(node(w), `t=${r.at}  worker ${w}'s DEL deleted worker ${r.deleted}'s lock`, 'err')
    }
    ctx.log('vk', o.overlap ? `${o.overlap} s with two workers inside the lock; ${o.foreign} locks deleted by a non-owner` : 'one worker at a time: no overlap', o.overlap ? 'err' : 'ok')
  }
  return [acquire, replicate, middle, releaseA, rest, () => {}]
}

/** One step of the story per cycle, then a pause before it repeats. */
export function vklockCycle(round: number, ctx: SimContext) {
  const steps = vklockSteps(vklockParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vklockStats(ctx: SimContext): Stat[] {
  const s = vklockParams(ctx.params)
  const o = vklockOutcome(s)
  const ra = o.release('A')
  const rb = o.release('B')
  const rc = o.release('C')
  return [
    { node: 'vk', label: 'Time with two holders', value: `${o.overlap} s`, num: o.overlap, tone: o.overlap ? 'bad' : 'good', failure: o.overlap ? 'Two workers inside the lock' : undefined },
    { node: 'vk', label: 'Holders at once', value: String(o.most), num: o.most, tone: o.most > 1 ? 'bad' : 'good' },
    { node: 'vk', label: 'Locks deleted by non-owner', value: String(o.foreign), num: o.foreign, tone: o.foreign ? 'bad' : 'good' },
    { node: 'vk', label: 'Lock TTL', value: `${VKLOCK_TTL} s (PX 60000)`, num: VKLOCK_TTL },
    { node: 'a', label: 'Worker A held', value: span(o.hold('A')) },
    { node: 'a', label: 'Worker A finishes at', value: `${o.aEnd} s`, num: o.aEnd, tone: o.aEnd > VKLOCK_TTL ? 'bad' : 'neutral' },
    { node: 'a', label: 'Release by worker A', value: releaseText(s, ra), tone: ra?.foreign ? 'bad' : 'neutral' },
    { node: 'b', label: 'Worker B held', value: span(o.hold('B')) },
    { node: 'b', label: 'Release by worker B', value: releaseText(s, rb), tone: rb?.foreign ? 'bad' : 'neutral' },
    { node: 'c', label: 'Worker C held', value: span(o.hold('C')) },
    { node: 'c', label: 'Release by worker C', value: releaseText(s, rc), tone: rc?.foreign ? 'bad' : 'neutral' },
    { node: 'rep', label: 'Lock key on the replica', value: s.fault === 'lost' ? 'missing: not replicated' : 'token-A, same deadline', tone: s.fault === 'lost' ? 'bad' : 'good' },
    { node: 'rep', label: 'Replica promoted at', value: o.promotedAt === null ? 'no failover' : `${o.promotedAt} s`, num: o.promotedAt ?? undefined },
  ]
}

export function vklockConfig(ctx: SimContext): ConfigFile[] {
  const s = vklockParams(ctx.params)
  const o = vklockOutcome(s)
  const rel = s.delifeq ? 'DELIFEQ lock:cleanup token-A' : 'DEL lock:cleanup'
  return [{
    node: 'a',
    path: 'worker A (valkey-cli equivalent)',
    text: [
      'SET lock:cleanup token-A NX PX 60000',
      ...(s.fault === 'waited' ? ['WAIT 1 100'] : []),
      `# ... the job: ${VKLOCK_JOB} s${s.stall ? ` + ${s.stall} s stall` : ''}`,
      rel,
    ].join('\n'),
  }, {
    node: 'vk',
    path: 'this example',
    text: [
      `jobs: ${VKLOCK_JOB} s each; B and C retry SET NX every second`,
      `lock TTL: ${VKLOCK_TTL} s; worker A ends at ${o.aEnd} s`,
      s.fault === 'none' ? 'no failover' : `primary crashes at 0 s; replica promoted at ${VKLOCK_PROMOTED} s`,
      `time with two holders: ${o.overlap} s; non-owner deletes: ${o.foreign}`,
    ].join('\n'),
  }, {
    node: 'rep',
    path: 'sentinel.conf',
    text: ['sentinel monitor mymaster 127.0.0.1 6379 2', 'sentinel down-after-milliseconds mymaster 30000', 'sentinel failover-timeout mymaster 180000'].join('\n'),
  }]
}
