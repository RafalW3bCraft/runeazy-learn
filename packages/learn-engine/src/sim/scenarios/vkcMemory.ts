import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Memory limits that hold: maxmemory, a replica's full sync and the container's memory limit ──
//
// valkey.conf (valkey-io/valkey, branch 8.1): maxmemory makes the server evict keys under maxmemory-policy, or
// refuse writes, once the memory it counts reaches the limit; "the size of the output buffers needed to feed the
// replicas are subtracted from the used memory count", so with replicas attached "it is suggested that you set a
// lower limit for maxmemory so that there is some free RAM on the system for replica output buffers". The defaults
// are client-output-buffer-limit replica 256mb 64mb 60 (closed at once at 256 MB, or after staying over 64 MB for
// 60 s in a row) and repl-backlog-size 10mb. src/evict.c (freeMemoryGetNotCountedMemory): the replication buffer
// beyond the backlog size, and the AOF buffer, are not counted for eviction. Valkey docs, Replication: in a full
// sync the primary forks a background process that produces the RDB snapshot and "at the same time it starts to
// buffer all new write commands"; diskless sync is the default. Valkey docs, Administration: while saving an RDB
// file Valkey "can use up to 2 times the memory normally used", in proportion to the pages modified meanwhile.
// INFO: used_memory is what the allocator handed out, used_memory_rss what the operating system sees, and
// mem_not_counted_for_evict the replica and AOF buffers. Linux cgroup v2: a forked child is born into its parent's
// cgroup, and when a cgroup's usage reaches memory.max and cannot be reduced, the OOM killer is invoked in it.
// Kubernetes: a container that goes on using memory beyond its limit is terminated (OOMKilled).
// Aiven for Valkey docs (Memory management and persistence): maxmemory is 70% of available RAM, a new replica's
// initial sync forks and streams an RDB snapshot, writes during the fork make memory diverge, the replica client
// output buffer limit is 20% of the memory Valkey may use, and a sync whose changes overflow it is closed and
// starts from scratch.
//
// The story: a provider runs one customer's Valkey primary in a container with a 10 GiB memory limit. The cache is
// full, so used_memory sits at maxmemory, and a new replica asks for a full sync.
// Simplifications, all this example's: 512 MiB of other process memory (allocator overhead, code, client buffers)
// sits on top of used_memory; the snapshot streams and loads at 32 MiB/s, so the sync takes maxmemory / 32 seconds;
// each MiB written during the sync is one MiB of replication stream for the replica's output buffer and one MiB of
// pages copied for the forked child (real page-sized copies can be larger); the 10 MB backlog, the 5 s
// repl-diskless-sync-delay and Aiven's lower 10% buffer limit under memory pressure are left out. The peak is
// reached when the sync completes or the replica is cut off; a cut-off sync starts again from scratch.

export type VkmemoryLimit = 'default' | 'aiven' | 'none'
export interface VkmemorySetup { maxmemory: string; writes: number; limit: VkmemoryLimit }

/** This example's container memory limit, MiB. */
export const VKMEMORY_LIMIT = 10240
/** This example's process memory on top of used_memory, MiB. */
export const VKMEMORY_OTHER = 512
/** This example's snapshot stream and load rate, MiB/s. */
export const VKMEMORY_SYNC_RATE = 32
export const VKMEMORY_MAXMEMORY: Record<string, number> = { '10gb': 10240, '8gb': 8192, '7gb': 7168, '6gb': 6144 }

export function vkmemoryParams(params: Params): VkmemorySetup {
  const limit = String(p(params, 'limit', 'default'))
  return {
    maxmemory: String(p(params, 'maxmemory', '8gb')),
    writes: Number(p(params, 'writes', 10)),
    limit: (limit === 'aiven' || limit === 'none' ? limit : 'default') as VkmemoryLimit,
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

/** Hard limit, soft limit and soft seconds of the replica class, MiB (0 = off). */
export function vkmemoryBufferLimit(limit: VkmemoryLimit, maxmemory: number) {
  if (limit === 'aiven') return { hard: Math.round(maxmemory * 0.2), soft: 0, seconds: 0, text: `${Math.round(maxmemory * 0.2)}mb 0 0` }
  if (limit === 'none') return { hard: 0, soft: 0, seconds: 0, text: '0 0 0' }
  return { hard: 256, soft: 64, seconds: 60, text: '256mb 64mb 60' }
}

export function vkmemoryOutcome(s: VkmemorySetup) {
  const maxmemory = VKMEMORY_MAXMEMORY[s.maxmemory] ?? VKMEMORY_MAXMEMORY['8gb']
  const base = maxmemory + VKMEMORY_OTHER
  const syncSeconds = maxmemory / VKMEMORY_SYNC_RATE
  const b = vkmemoryBufferLimit(s.limit, maxmemory)
  const w = s.writes
  // When the replica is closed for its output buffer: hard limit at once, soft limit after its seconds.
  const times: number[] = []
  if (w > 0 && b.hard > 0) times.push(b.hard / w)
  if (w > 0 && b.soft > 0) times.push(b.soft / w + b.seconds)
  const cutAt = times.length ? Math.min(...times) : Infinity
  const cut = cutAt < syncSeconds
  const endAt = cut ? cutAt : syncSeconds
  // A primary whose full cache alone is over the limit is killed before any replica can sync.
  const killedIdle = base > VKMEMORY_LIMIT
  const buffer = killedIdle ? 0 : Math.round(w * endAt)
  const cow = killedIdle ? 0 : Math.min(Math.round(w * endAt), maxmemory)
  const need = base + buffer + cow
  const killed = need > VKMEMORY_LIMIT
  const killedAt = killedIdle ? 0 : killed ? r1((VKMEMORY_LIMIT - base) / (2 * w)) : null
  const sync = killed ? 'primary killed' : cut ? `cut off at ${r1(cutAt)} s, restarts` : `complete at ${r1(syncSeconds)} s`
  return {
    limitMiB: VKMEMORY_LIMIT,
    maxmemory,
    other: VKMEMORY_OTHER,
    base,
    syncSeconds: r1(syncSeconds),
    bufferLimit: b.text,
    cut: !killed && cut,
    cutAt: !killed && cut ? r1(cutAt) : null,
    buffer,
    cow,
    need,
    headroom: VKMEMORY_LIMIT - need,
    killed,
    killedIdle,
    killedAt,
    sync,
    container: killedIdle ? 'OOM killed before the sync' : killed ? `OOM killed at ${killedAt} s` : 'holds',
  }
}

type Step = (ctx: SimContext) => void

function vkmemorySteps(s: VkmemorySetup): Step[] {
  const o = vkmemoryOutcome(s)
  const full: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: `SET, ${s.writes} MiB/s`, back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['primary', 'cgroup'], color: COLORS.sync, tag: `${o.base} of ${VKMEMORY_LIMIT} MiB`, delay: 0.5 })
    if (o.killedIdle) {
      ctx.log('primary', `used_memory climbs toward maxmemory ${o.maxmemory} MiB as the cache fills`, 'info')
      ctx.log('cgroup', `full cache + ${VKMEMORY_OTHER} MiB = ${o.base} MiB > memory.max ${VKMEMORY_LIMIT} MiB`, 'err')
    } else {
      ctx.log('primary', `used_memory ${o.maxmemory} MiB = maxmemory: the cache is full and evicts`, 'info')
      ctx.log('primary', `used_memory_rss ${o.base} MiB: ${VKMEMORY_OTHER} MiB of other process memory`, 'info')
    }
  }
  const fork: Step = (ctx) => {
    if (o.killedIdle) {
      ctx.emit({ hops: ['cgroup', 'primary'], color: COLORS.error, tag: 'OOM kill', dropAt: 1, dropTag: 'killed' })
      ctx.log('cgroup', 'memory.max reached: the OOM killer ends valkey-server', 'err')
      ctx.log('app', 'connection reset; the cache restarts empty', 'err')
      return
    }
    ctx.emit({ hops: ['replica', 'primary'], color: COLORS.request, tag: 'PSYNC ? -1' })
    ctx.emit({ hops: ['primary', 'fork'], color: COLORS.sync, tag: 'fork()', delay: 0.4 })
    ctx.log('primary', 'new replica: full resync, fork a child to stream the RDB snapshot', 'info')
    ctx.log('fork', `child in the same cgroup: streams ${o.maxmemory} MiB in ${o.syncSeconds} s`, 'info')
  }
  const during: Step = (ctx) => {
    if (o.killedIdle) return
    ctx.emit({ hops: ['fork', 'replica'], color: COLORS.sync, tag: 'RDB snapshot' })
    ctx.emit({ hops: ['primary', 'replica'], color: COLORS.miss, tag: 'buffered writes', delay: 0.3 })
    ctx.emit({ hops: ['fork', 'cgroup'], color: COLORS.miss, tag: `copied pages ${o.cow} MiB`, delay: 0.6 })
    ctx.log('primary', `replica output buffer, not counted for eviction: grows ${s.writes} MiB/s`, s.writes ? 'warn' : 'info')
    ctx.log('fork', `each written page is copied: copy-on-write grows ${s.writes} MiB/s`, s.writes ? 'warn' : 'info')
  }
  const end: Step = (ctx) => {
    if (o.killedIdle) return
    if (o.killed) {
      ctx.emit({ hops: ['cgroup', 'primary'], color: COLORS.error, tag: 'OOM kill', dropAt: 1, dropTag: 'killed' })
      ctx.log('cgroup', `t=${o.killedAt} s  usage reached memory.max ${VKMEMORY_LIMIT} MiB: OOM killer`, 'err')
      ctx.log('cgroup', `the sync would have needed ${o.need} MiB, ${-o.headroom} MiB over`, 'err')
      ctx.log('app', 'connection reset; the replica never finished its sync', 'err')
    } else if (o.cut) {
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.error, tag: 'connection closed', dropAt: 1, dropTag: 'over the limit' })
      ctx.log('primary', `t=${o.cutAt} s  Client [...] scheduled to be closed ASAP for overcoming of output buffer limits.`, 'warn')
      ctx.log('replica', 'sync lost; it asks for a new full sync and the fork starts again', 'err')
      ctx.log('cgroup', `peak ${o.need} of ${VKMEMORY_LIMIT} MiB: the container holds`, 'ok')
    } else {
      ctx.emit({ hops: ['primary', 'replica'], color: COLORS.hit, tag: `${o.buffer} MiB buffered stream` })
      ctx.log('replica', `t=${o.syncSeconds} s  snapshot and buffered stream loaded: the replica is in sync`, 'ok')
      ctx.log('cgroup', `peak ${o.need} of ${VKMEMORY_LIMIT} MiB, ${o.headroom} MiB to spare`, 'ok')
    }
  }
  return [full, fork, during, end, () => {}]
}

/** One step of the full sync per cycle, then a pause before it repeats. */
export function vkmemoryCycle(round: number, ctx: SimContext) {
  const steps = vkmemorySteps(vkmemoryParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkmemoryStats(ctx: SimContext): Stat[] {
  const s = vkmemoryParams(ctx.params)
  const o = vkmemoryOutcome(s)
  return [
    { node: 'app', label: 'Write rate', value: `${s.writes} MiB/s`, num: s.writes },
    { node: 'primary', label: 'maxmemory', value: `${o.maxmemory} MiB`, num: o.maxmemory },
    { node: 'primary', label: 'mem_not_counted_for_evict', value: `${o.buffer} MiB`, num: o.buffer, tone: o.buffer > 256 ? 'bad' : 'neutral' },
    { node: 'fork', label: 'Copy-on-write pages', value: `${o.cow} MiB`, num: o.cow },
    { node: 'fork', label: 'Snapshot time', value: `${o.syncSeconds} s`, num: o.syncSeconds },
    { node: 'replica', label: 'Full sync', value: o.sync, tone: o.killed || o.cut ? 'bad' : 'good', failure: o.cut ? 'Replica sync cut off by its output buffer limit' : undefined },
    { node: 'replica', label: 'Replica buffer limit', value: o.bufferLimit },
    { node: 'cgroup', label: 'Memory needed at peak', value: `${o.need} MiB`, num: o.need, tone: o.killed ? 'bad' : 'good' },
    { node: 'cgroup', label: 'Headroom', value: `${o.headroom} MiB`, num: o.headroom, tone: o.headroom < 0 ? 'bad' : 'good' },
    { node: 'cgroup', label: 'Container', value: o.container, tone: o.killed ? 'bad' : 'good', failure: o.killed ? 'Valkey OOM killed at the container limit' : undefined },
  ]
}

export function vkmemoryConfig(ctx: SimContext): ConfigFile[] {
  const s = vkmemoryParams(ctx.params)
  const o = vkmemoryOutcome(s)
  return [
    {
      node: 'primary',
      path: '/etc/valkey/valkey.conf',
      text: [
        `maxmemory ${s.maxmemory}`,
        'maxmemory-policy allkeys-lru',
        `client-output-buffer-limit replica ${o.bufferLimit}${s.limit === 'default' ? '   # the default' : ''}`,
        'repl-backlog-size 10mb',
        'repl-diskless-sync yes',
      ].join('\n'),
    },
    {
      node: 'cgroup',
      path: 'pod spec (resources)',
      text: `resources:\n  limits:\n    memory: 10Gi   # cgroup memory.max = ${VKMEMORY_LIMIT} MiB`,
    },
    {
      node: 'fork',
      path: 'this example',
      text: [
        `base: maxmemory ${o.maxmemory} + other ${VKMEMORY_OTHER} = ${o.base} MiB`,
        `sync: ${o.maxmemory} MiB / ${VKMEMORY_SYNC_RATE} MiB/s = ${o.syncSeconds} s`,
        o.cutAt !== null ? `replica cut off at ${o.cutAt} s (limit ${o.bufferLimit})` : 'replica not cut off',
        `peak: ${o.base} + buffer ${o.buffer} + copied ${o.cow} = ${o.need} MiB`,
        `limit ${VKMEMORY_LIMIT} MiB: ${o.container}`,
      ].join('\n'),
    },
  ]
}
