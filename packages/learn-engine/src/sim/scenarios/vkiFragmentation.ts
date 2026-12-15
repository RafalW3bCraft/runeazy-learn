import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── jemalloc fragmentation and active defragmentation ──
//
// What the sources say (all read 2026-12-15):
// jemalloc manual (jemalloc.net, jemalloc.3): small objects are managed in slabs, each slab keeps a bitmap of the
// regions in use; with 4 KiB pages and a 16-byte quantum the small size classes are 8, 16, 32, 48, 64, ... up to
// 14 KiB; opt.dirty_decay_ms (10 s default) purges unused dirty pages over time. deps/jemalloc/src/sc.c (Valkey 9.2.2
// bundles jemalloc 5.3.0): a slab is the least common multiple of the page size and the region size, so the 64-byte
// class uses one 4 KiB page of 64 regions.
// Valkey docs, Memory optimization: Valkey will not always return memory to the OS when keys are removed; "often most
// of the removed keys were allocated on the same pages as the other keys that still exist"; the allocator reuses the
// freed chunks for new keys. Valkey docs, INFO: mem_fragmentation_ratio is used_memory_rss / used_memory and includes
// other process overheads; allocator_frag_ratio (allocator_active / allocator_allocated) is "the true (external)
// fragmentation metric". MEMORY PURGE asks jemalloc to purge dirty pages.
// valkey.conf 9.2.2: activedefrag no, active-defrag-ignore-bytes 100mb, active-defrag-threshold-lower 10,
// active-defrag-threshold-upper 100, active-defrag-cycle-min 1, active-defrag-cycle-max 25 (CPU percent),
// active-defrag-max-scan-fields 1000, active-defrag-cycle-us 500, jemalloc-bg-thread yes; it only works with the
// jemalloc shipped with the source (the Linux default). src/config.c 9.2.2 confirms the defaults and that the
// settings are modifiable at run time.
// src/allocator_defrag.c 9.2.2: getAllocatorFragmentation() counts the free regions in existing small-bin slabs,
// frag_bytes = sum((nregs * slabs - regs in use) * reg_size), and frag_pct = frag_bytes / allocated * 100;
// makeDefragDecision() moves an allocation only when its bin has at least 2 non-full slabs and its slab is less than
// 1/8 full or no fuller than the bin's average + 12.5%; moved values are allocated bypassing the thread cache.
// src/defrag.c 9.2.2 (updateDefragCpuPercent): defrag starts only when frag_pct >= active-defrag-threshold-lower and
// frag_bytes >= active-defrag-ignore-bytes; its CPU target is INTERPOLATE(frag_pct, lower, upper, cycle-min,
// cycle-max), limited to [cycle-min, cycle-max], and is not lowered while a scan runs. Each timer run lasts at least
// active-defrag-cycle-us and the wait between runs is sized to hit that CPU percentage on the main thread. Defrag
// pauses while a child process (BGSAVE, AOF rewrite) runs. INFO shows active_defrag_running as that percentage.
//
// The example: a cache holds 4096 MiB of values, every one a 64-byte allocation, packed in 4 KiB slabs of 64. The
// app then deletes keys in one of three patterns, and the model reports the state after deletion and, with
// activedefrag yes, after the defrag run has finished.
// Simplifications, all this example's: one size class and one allocation per key (real keys use several allocations
// of different sizes); used_memory_rss equals allocator_active (no code, stack or other process overhead, and freed
// empty slabs are taken as already purged by jemalloc's background thread); the defrag run packs the live regions
// perfectly into the fewest slabs and scans 256 MiB of live data per second of main-thread CPU; the main thread can
// serve 100000 commands a second when idle and the app sends 60000; the CPU target is reached exactly.

export type VkarenaDeletes = 'half' | 'oldest' | 'few'
export interface VkarenaSetup { deletes: VkarenaDeletes; activedefrag: boolean; cycleMax: number }

/** This example's dataset before the deletes, MiB. */
export const VKARENA_START = 4096
/** jemalloc's 64-byte size class: one 4 KiB page, 64 regions. */
export const VKARENA_REGIONS = 64
/** This example's defrag work rate: live MiB scanned per second of main-thread CPU. */
export const VKARENA_RATE = 256
/** This example's main-thread capacity and offered load, commands a second. */
export const VKARENA_CAPACITY = 100000
export const VKARENA_LOAD = 60000
/** valkey.conf 9.2.2 defaults. */
export const VKARENA_IGNORE_MIB = 100
export const VKARENA_LOWER = 10
export const VKARENA_UPPER = 100
export const VKARENA_CYCLE_MIN = 1

const DELETES: Record<VkarenaDeletes, { label: string; keep: number }> = {
  half: { label: 'Half the keys, spread out', keep: 32 },
  oldest: { label: 'The oldest half', keep: 64 },
  few: { label: '1 key in 16, spread out', keep: 60 },
}

export function vkarenaParams(params: Params): VkarenaSetup {
  const d = String(p(params, 'deletes', 'half'))
  const max = Number(p(params, 'cycleMax', 25))
  return {
    deletes: (d === 'oldest' || d === 'few' ? d : 'half') as VkarenaDeletes,
    activedefrag: Boolean(p(params, 'activedefrag', false)),
    cycleMax: Math.min(99, Math.max(1, Math.round(max))),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10
const r2 = (n: number) => Math.round(n * 100) / 100

export function vkarenaOutcome(s: VkarenaSetup) {
  const totalSlabs = VKARENA_START * 256 // 4 KiB slabs
  // Live regions per slab and how many slabs remain after the deletes.
  let used: number
  let active: number
  let perSlab: number
  if (s.deletes === 'oldest') {
    // The oldest half of the keys sit in the first half of the slabs: those slabs empty completely.
    used = VKARENA_START / 2
    active = used
    perSlab = VKARENA_REGIONS
  } else {
    perSlab = DELETES[s.deletes].keep
    used = (VKARENA_START * perSlab) / VKARENA_REGIONS
    active = VKARENA_START
  }
  const fragBytes = active - used
  const fragPct = (fragBytes / used) * 100
  const started = s.activedefrag && fragPct >= VKARENA_LOWER && fragBytes >= VKARENA_IGNORE_MIB
  const interp = VKARENA_CYCLE_MIN + ((fragPct - VKARENA_LOWER) * (s.cycleMax - VKARENA_CYCLE_MIN)) / (VKARENA_UPPER - VKARENA_LOWER)
  const cpu = started ? Math.min(s.cycleMax, Math.max(VKARENA_CYCLE_MIN, Math.trunc(interp))) : 0
  const seconds = started ? r1(used / (VKARENA_RATE * (cpu / 100))) : 0
  // Packing perfectly: the regions in slabs that empty are moved into the slabs that stay.
  const slabsAfter = started ? Math.ceil((totalSlabs * perSlab) / VKARENA_REGIONS) : s.deletes === 'oldest' ? totalSlabs / 2 : totalSlabs
  const movedMiB = started ? used - (used * perSlab) / VKARENA_REGIONS : 0
  const rssBefore = active
  const rss = started ? used : active
  const capacity = Math.round(VKARENA_CAPACITY * (1 - cpu / 100))
  const behind = Math.max(0, VKARENA_LOAD - capacity)
  return {
    used,
    rssBefore,
    rss,
    returned: VKARENA_START - rss,
    fragBytes,
    fragBytesAfter: rss - used,
    fragPct: r1(fragPct),
    memRatio: r2(rss / used),
    allocRatio: r2(rss / used),
    allocRatioBefore: r2(active / used),
    perSlab,
    slabsAfter,
    started,
    reason: !s.activedefrag
      ? 'off'
      : started
        ? 'ran'
        : fragBytes === 0
          ? 'no fragmentation'
          : fragPct < VKARENA_LOWER
          ? `below threshold-lower (${r1(fragPct)}% < ${VKARENA_LOWER}%)`
          : `below ignore-bytes (${fragBytes} MiB)`,
    cpu,
    seconds,
    movedMiB,
    capacity,
    behind,
  }
}

type Step = (ctx: SimContext) => void

function vkarenaSteps(s: VkarenaSetup): Step[] {
  const o = vkarenaOutcome(s)
  const d = DELETES[s.deletes]
  const load: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'SET, 64-byte values', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['main', 'arena'], color: COLORS.sync, tag: 'malloc 64 bytes', delay: 0.4 })
    ctx.emit({ hops: ['arena', 'os'], color: COLORS.sync, tag: '4 KiB slabs', delay: 0.8 })
    ctx.log('arena', `${VKARENA_START} MiB of 64-byte values: every 4 KiB slab holds 64 of 64 regions`, 'info')
  }
  const del: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: `DEL: ${d.label.toLowerCase()}`, back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['main', 'arena'], color: COLORS.miss, tag: 'free regions', delay: 0.4 })
    if (s.deletes === 'oldest') {
      ctx.emit({ hops: ['arena', 'os'], color: COLORS.hit, tag: 'empty slabs purged', delay: 0.8 })
      ctx.log('arena', 'the oldest half sat in the first half of the slabs: those slabs are empty', 'ok')
      ctx.log('os', `jemalloc purges the empty pages: used_memory_rss ${o.rssBefore} MiB`, 'ok')
    } else {
      ctx.log('arena', `every slab keeps ${o.perSlab} of 64 regions: no slab is empty, none can be returned`, 'warn')
      ctx.log('main', `used_memory ${o.used} MiB, used_memory_rss ${o.rssBefore} MiB, mem_fragmentation_ratio ${o.allocRatioBefore.toFixed(2)}`, 'warn')
    }
  }
  const defrag: Step = (ctx) => {
    if (!s.activedefrag) {
      ctx.log('defrag', 'activedefrag no: nothing moves; the holes wait for new 64-byte values', 'info')
      return
    }
    if (!o.started) {
      ctx.log('defrag', `fragmentation ${o.fragPct}% of ${o.fragBytes} MiB: not started, ${o.reason}`, 'info')
      return
    }
    ctx.emit({ hops: ['defrag', 'main'], color: COLORS.sync, tag: `${o.cpu}% of the main thread` })
    ctx.emit({ hops: ['main', 'arena'], color: COLORS.sync, tag: 'move to a fuller slab', delay: 0.4 })
    ctx.log('defrag', `Starting active defrag, frag=${Math.round(o.fragPct)}%, frag_bytes=${o.fragBytes} MiB, cpu=${o.cpu}%`, 'info')
    if (o.behind > 0) {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.error, tag: 'GET waits', dropAt: 1, dropTag: 'queued' })
      ctx.log('app', `main thread left for commands: ${o.capacity}/s for ${VKARENA_LOAD}/s sent: ${o.behind}/s fall behind`, 'err')
    } else {
      ctx.emit({ hops: ['app', 'main'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.hit })
      ctx.log('app', `main thread left for commands: ${o.capacity}/s, enough for ${VKARENA_LOAD}/s`, 'ok')
    }
  }
  const done: Step = (ctx) => {
    if (o.started) {
      ctx.emit({ hops: ['arena', 'os'], color: COLORS.hit, tag: `${o.rssBefore - o.rss} MiB of slabs freed` })
      ctx.log('defrag', `Active defrag done in ${o.seconds} s: ${o.movedMiB} MiB moved`, 'ok')
      ctx.log('os', `used_memory_rss ${o.rss} MiB, mem_fragmentation_ratio ${o.memRatio.toFixed(2)}`, 'ok')
    } else {
      ctx.emit({ hops: ['main', 'os'], color: COLORS.sync, tag: `RSS ${o.rss} MiB` })
      ctx.log('os', `used_memory_rss ${o.rss} MiB for ${o.used} MiB of data`, o.rss > o.used ? 'warn' : 'ok')
    }
  }
  return [load, del, defrag, done, () => {}]
}

/** One step per cycle, then a pause before it repeats. */
export function vkarenaCycle(round: number, ctx: SimContext) {
  const steps = vkarenaSteps(vkarenaParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkarenaStats(ctx: SimContext): Stat[] {
  const s = vkarenaParams(ctx.params)
  const o = vkarenaOutcome(s)
  return [
    { node: 'app', label: 'Commands sent', value: `${VKARENA_LOAD}/s`, num: VKARENA_LOAD },
    { node: 'app', label: 'Commands falling behind', value: `${o.behind}/s`, num: o.behind, tone: o.behind > 0 ? 'bad' : 'good', failure: o.behind > 0 ? 'Defrag takes too much of the main thread' : undefined },
    { node: 'main', label: 'used_memory', value: `${o.used} MiB`, num: o.used },
    { node: 'main', label: 'mem_fragmentation_ratio', value: o.memRatio.toFixed(2), num: o.memRatio, tone: o.memRatio >= 1.5 ? 'bad' : 'good' },
    { node: 'main', label: 'Main thread for commands', value: `${100 - o.cpu}%`, num: 100 - o.cpu },
    { node: 'arena', label: 'allocator_frag_ratio', value: o.allocRatio.toFixed(2), num: o.allocRatio, tone: o.allocRatio > 1.1 ? 'bad' : 'good' },
    { node: 'arena', label: 'Fragmented bytes', value: `${o.started ? o.fragBytesAfter : o.fragBytes} MiB`, num: o.started ? o.fragBytesAfter : o.fragBytes },
    { node: 'arena', label: 'Fragmentation percent', value: `${o.fragPct}%`, num: o.fragPct },
    { node: 'arena', label: 'Live regions per slab', value: `${o.started ? 64 : o.perSlab} of 64`, num: o.started ? 64 : o.perSlab },
    { node: 'defrag', label: 'active_defrag_running', value: `${o.cpu}%`, num: o.cpu },
    { node: 'defrag', label: 'Defrag time', value: o.started ? `${o.seconds} s` : `0 s, ${o.reason === 'off' ? 'off' : 'not started'}`, num: o.seconds },
    { node: 'defrag', label: 'Memory moved', value: `${o.movedMiB} MiB`, num: o.movedMiB },
    { node: 'os', label: 'used_memory_rss', value: `${o.rss} MiB`, num: o.rss, tone: o.rss > o.used * 1.1 ? 'bad' : 'good' },
    { node: 'os', label: 'Memory returned', value: `${o.returned} MiB`, num: o.returned },
  ]
}

export function vkarenaConfig(ctx: SimContext): ConfigFile[] {
  const s = vkarenaParams(ctx.params)
  const o = vkarenaOutcome(s)
  return [
    {
      node: 'defrag',
      path: '/etc/valkey/valkey.conf',
      text: [
        `activedefrag ${s.activedefrag ? 'yes' : 'no'}`,
        'active-defrag-ignore-bytes 100mb',
        'active-defrag-threshold-lower 10',
        'active-defrag-threshold-upper 100',
        'active-defrag-cycle-min 1',
        `active-defrag-cycle-max ${s.cycleMax}${s.cycleMax === 25 ? '   # the default' : ''}`,
        'active-defrag-cycle-us 500',
        'jemalloc-bg-thread yes',
      ].join('\n'),
    },
    {
      node: 'main',
      path: 'valkey-cli INFO memory (this example)',
      text: [
        `used_memory:${o.used} MiB`,
        `used_memory_rss:${o.rss} MiB`,
        `mem_fragmentation_ratio:${o.memRatio.toFixed(2)}`,
        `allocator_frag_ratio:${o.allocRatio.toFixed(2)}`,
        `active_defrag_running:${o.cpu}`,
      ].join('\n'),
    },
    {
      node: 'arena',
      path: 'this example',
      text: [
        `${VKARENA_START} MiB of 64-byte values, 64 per 4 KiB slab`,
        `deletes: ${DELETES[s.deletes].label}: ${o.perSlab} of 64 regions per slab left`,
        `frag = ${o.fragBytes} / ${o.used} MiB = ${o.fragPct}%`,
        o.started ? `cpu = ${o.cpu}%; ${o.used} MiB / (${VKARENA_RATE} MiB/s x ${o.cpu}%) = ${o.seconds} s` : `defrag: ${o.reason}`,
        `commands: ${VKARENA_CAPACITY} x ${100 - o.cpu}% = ${o.capacity}/s for ${VKARENA_LOAD}/s`,
      ].join('\n'),
    },
  ]
}
