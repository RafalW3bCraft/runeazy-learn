import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Choosing RDB, AOF or both: what a power cut loses, what a restart loads, and what each choice costs ──
//
// Valkey docs, Persistence (valkey.io/topics/persistence): RDB takes point-in-time snapshots at save points
// ("save <seconds> <changes>"); after a crash "you should be prepared to lose the latest minutes of data". The AOF logs
// every write; appendfsync always fsyncs before the replies are sent (one write and one fsync for a batch of
// commands, "group commit"), everysec fsyncs once a second in a background thread ("you may lose 1 second of data"),
// no leaves it to the kernel ("Normally Linux will flush data every 30 seconds"). With both enabled, the AOF is used
// at restart "since it is guaranteed to be the most complete"; RDB "allows faster restarts with big datasets".
// valkey.conf at tag 9.2.2: save points by default 3600 1, 300 100, 60 10000; appendonly no; appendfsync everysec;
// aof-use-rdb-preamble yes (the AOF base file is in RDB format); stop-writes-on-bgsave-error yes; changing appendonly
// in the config file of an existing database and restarting can lose data. Source at 9.2.2: server.c serverCron saves
// when server.dirty >= changes and unixtime - lastsave > seconds ("%d changes in %d seconds. Saving..."); rdb.c sets
// lastsave when a save succeeds; server.c loadDataFromDisk loads the AOF when appendonly is on, otherwise dump.rdb;
// aof.c flushAppendOnlyFile postpones an everysec write up to 2000 ms while a background fsync is still running.
//
// The story: one Valkey server, one application writing at a steady rate, and then the machine loses power: memory
// and the kernel's page cache are gone, only what reached the disk is left. Simplifications, all this example's:
// the "writes lost" figure is the worst case, a power cut just before the next snapshot or fsync; a save point is taken
// to fire after max(seconds, changes / rate) and the snapshot's own run time is ignored; everysec loses exactly 1 s
// (a slow disk can make it about 2 s, see aof.c) and no exactly 30 s (the docs' typical Linux figure); always is
// counted as one fsync per write, as if no two writes shared an event-loop pass (group commit lowers it); the dataset
// loads from an RDB file in 30 s, the AOF tail replays at 200000 commands a second and the last AOF rewrite was one
// hour before the crash; AOF rewrite forks, replicas, fsync latency and the throughput cost of always are left out.

export type VkpersistMode = 'none' | 'rdb' | 'aof' | 'both'
export type VkpersistFsync = 'always' | 'everysec' | 'no'
export interface VkpersistSetup { mode: VkpersistMode; fsync: VkpersistFsync; rate: number }

/** valkey.conf 9.2.2 default save points: seconds, changes. */
export const VKPERSIST_SAVE: [number, number][] = [[3600, 1], [300, 100], [60, 10000]]
/** Seconds of AOF writes a power cut can lose under each appendfsync policy (docs: 1 s for everysec, ~30 s for no). */
export const VKPERSIST_FSYNC_LOSS: Record<VkpersistFsync, number> = { always: 0, everysec: 1, no: 30 }
/** This example's: seconds to load the dataset from an RDB file, or from the AOF's RDB preamble. */
export const VKPERSIST_RDB_LOAD_S = 30
/** This example's: AOF commands replayed a second at restart. */
export const VKPERSIST_REPLAY = 200_000
/** This example's: seconds since the last AOF rewrite, so the AOF tail holds this many seconds of writes. */
export const VKPERSIST_TAIL_S = 3600

export function vkpersistParams(params: Params): VkpersistSetup {
  const m = String(p(params, 'mode', 'rdb'))
  const f = String(p(params, 'fsync', 'everysec'))
  return {
    mode: (m === 'none' || m === 'aof' || m === 'both' ? m : 'rdb') as VkpersistMode,
    fsync: (f === 'always' || f === 'no' ? f : 'everysec') as VkpersistFsync,
    rate: Math.max(1, Number(p(params, 'rate', 1000))),
  }
}

/** Seconds between snapshots at a steady write rate: the first save point whose seconds and changes are both met. */
export function vkpersistInterval(rate: number) {
  let best = Infinity
  let point = VKPERSIST_SAVE[0]
  for (const sp of VKPERSIST_SAVE) {
    const t = Math.max(sp[0], sp[1] / rate)
    if (t < best) { best = t; point = sp }
  }
  return { seconds: Math.round(best), point }
}

export function vkpersistOutcome(s: VkpersistSetup) {
  const rdbOn = s.mode === 'rdb' || s.mode === 'both'
  const aofOn = s.mode === 'aof' || s.mode === 'both'
  const snap = vkpersistInterval(s.rate)
  const snapshotEvery = rdbOn ? snap.seconds : null
  /** The AOF wins at restart when it is on; otherwise dump.rdb; with neither, nothing. */
  const loads = aofOn ? 'appendonlydir' : rdbOn ? 'dump.rdb' : 'nothing'
  const window = aofOn ? VKPERSIST_FSYNC_LOSS[s.fsync] : rdbOn ? snap.seconds : null
  const lost = window === null ? null : Math.round(window * s.rate)
  const fsyncs = !aofOn ? 0 : s.fsync === 'always' ? s.rate : s.fsync === 'everysec' ? 1 : 0
  const replay = aofOn ? Math.round(s.rate * VKPERSIST_TAIL_S) : 0
  const restart = s.mode === 'none' ? 0 : VKPERSIST_RDB_LOAD_S + Math.round(replay / VKPERSIST_REPLAY)
  const forksPerHour = rdbOn ? Math.floor(3600 / snap.seconds) : 0
  const flushedBy = !aofOn ? 'AOF off' : s.fsync === 'always' ? 'fsync before each reply' : s.fsync === 'everysec' ? 'background fsync each 1 s' : 'the kernel, about every 30 s'
  return {
    ...s,
    rdbOn,
    aofOn,
    snapshotEvery,
    savePoint: rdbOn ? `save ${snap.point[0]} ${snap.point[1]}` : null,
    loads,
    window,
    lost,
    fsyncs,
    replay,
    restart,
    forksPerHour,
    flushedBy,
    backup: rdbOn ? 'copy dump.rdb at any time' : aofOn ? 'pause rewrites, copy the dir' : 'nothing to copy',
  }
}

const modeName: Record<VkpersistMode, string> = { none: 'no persistence', rdb: 'RDB snapshots only', aof: 'AOF only', both: 'RDB and AOF' }

type Step = (ctx: SimContext) => void

function vkpersistSteps(s: VkpersistSetup): Step[] {
  const o = vkpersistOutcome(s)
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET order:42', back: true, backColor: COLORS.hit, backTag: 'OK' })
    if (o.aofOn) {
      ctx.emit({ hops: ['valkey', 'page'], color: COLORS.sync, tag: 'write(2) to the AOF', delay: 0.2 })
      if (s.fsync !== 'no') ctx.emit({ hops: ['page', 'aof'], color: COLORS.sync, tag: s.fsync === 'always' ? 'fsync before the reply' : 'fsync, once a second', delay: 0.5 })
    }
    ctx.log('valkey', `${modeName[s.mode]}: the app writes ${s.rate} times a second`, 'info')
    if (o.aofOn) ctx.log('page', `appendfsync ${s.fsync}: ${o.flushedBy}`, 'info')
  }
  const snapshot: Step = (ctx) => {
    if (!o.rdbOn) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET order:43', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('rdb', 'no save points: no snapshot is taken', 'info')
      return
    }
    ctx.emit({ hops: ['valkey', 'rdb'], color: COLORS.sync, tag: 'BGSAVE child writes temp RDB' })
    ctx.log('valkey', `${o.savePoint === 'save 60 10000' ? '10000 changes in 60 seconds' : o.savePoint === 'save 300 100' ? '100 changes in 300 seconds' : '1 changes in 3600 seconds'}. Saving...`, 'info')
    ctx.log('rdb', `DB saved on disk; next snapshot in ${o.snapshotEvery} s`, 'ok')
  }
  const power: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET order:44', dropAt: 1, dropTag: 'power lost' })
    if (o.aofOn) ctx.emit({ hops: ['valkey', 'page'], color: COLORS.sync, tag: 'unsynced AOF data', dropAt: 1, dropTag: 'page cache gone', delay: 0.3 })
    ctx.log('valkey', 'power cut: memory and the page cache are gone', 'err')
    if (o.lost === null) ctx.log('app', 'no persistence: every key is lost', 'err')
    else ctx.log('app', `worst case: ${o.lost} acknowledged writes lost (${o.window} s)`, o.lost ? 'warn' : 'ok')
  }
  const restart: Step = (ctx) => {
    if (o.aofOn) {
      ctx.emit({ hops: ['aof', 'page', 'valkey'], color: COLORS.sync, tag: 'base RDB + incr tail' })
      ctx.log('valkey', 'Reading RDB base file on AOF loading...', 'info')
      ctx.log('valkey', `DB loaded from append only file: ${o.restart} s (${o.replay} commands replayed)`, 'ok')
      if (o.rdbOn) ctx.log('rdb', 'dump.rdb is not read: the AOF is the more complete history', 'info')
    } else if (o.rdbOn) {
      ctx.emit({ hops: ['rdb', 'valkey'], color: COLORS.sync, tag: 'load dump.rdb' })
      ctx.log('valkey', `DB loaded from disk: ${o.restart} s`, 'ok')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET order:42', back: true, backColor: COLORS.miss, backTag: '(nil)' })
      ctx.log('valkey', 'starts empty: nothing to load', 'warn')
    }
  }
  const after: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET order:42', back: true, backColor: o.lost === 0 ? COLORS.hit : COLORS.miss, backTag: o.lost === 0 ? 'every acknowledged write' : 'the last writes missing' })
    ctx.log('app', o.lost === null ? 'the app must refill everything' : `${o.lost} writes to redo or accept as lost`, o.lost ? 'warn' : 'ok')
  }
  return [write, snapshot, write, power, restart, after, () => {}]
}

/** One step of writing, snapshotting, the power cut and the restart per cycle, then a pause before it repeats. */
export function vkpersistCycle(round: number, ctx: SimContext) {
  const steps = vkpersistSteps(vkpersistParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkpersistStats(ctx: SimContext): Stat[] {
  const s = vkpersistParams(ctx.params)
  const o = vkpersistOutcome(s)
  return [
    o.lost === null
      ? { node: 'app', label: 'Writes lost on power loss', value: 'every key', tone: 'bad', failure: 'No persistence: a restart starts empty' }
      : { node: 'app', label: 'Writes lost on power loss', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    o.window === null
      ? { node: 'app', label: 'Loss window', value: 'everything', tone: 'bad' }
      : { node: 'app', label: 'Loss window', value: `${o.window} s`, num: o.window, tone: o.window ? 'neutral' : 'good' },
    { node: 'valkey', label: 'Restart time', value: `${o.restart} s`, num: o.restart },
    { node: 'valkey', label: 'Loaded at restart', value: o.loads },
    { node: 'page', label: 'AOF fsyncs a second', value: String(o.fsyncs), num: o.fsyncs },
    { node: 'page', label: 'Flushed to disk by', value: o.flushedBy },
    o.snapshotEvery === null
      ? { node: 'rdb', label: 'Snapshot every', value: 'never: no save points' }
      : { node: 'rdb', label: 'Snapshot every', value: `${o.snapshotEvery} s`, num: o.snapshotEvery },
    { node: 'rdb', label: 'Forks per hour', value: String(o.forksPerHour), num: o.forksPerHour },
    { node: 'aof', label: 'appendfsync', value: o.aofOn ? s.fsync : 'AOF off' },
    { node: 'aof', label: 'Commands to replay', value: String(o.replay), num: o.replay },
    { node: 'aof', label: 'Backup copy', value: o.backup },
  ]
}

export function vkpersistConfig(ctx: SimContext): ConfigFile[] {
  const s = vkpersistParams(ctx.params)
  const o = vkpersistOutcome(s)
  return [{
    node: 'valkey',
    path: 'valkey.conf',
    text: [
      o.rdbOn ? 'save 3600 1 300 100 60 10000' : 'save ""',
      'stop-writes-on-bgsave-error yes',
      'dbfilename dump.rdb',
      `appendonly ${o.aofOn ? 'yes' : 'no'}`,
      'appenddirname "appendonlydir"',
      `appendfsync ${s.fsync}`,
      'aof-use-rdb-preamble yes',
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `persistence: ${modeName[s.mode]}`,
      `writes: ${s.rate} a second, then a power cut`,
      o.rdbOn ? `snapshot every ${o.snapshotEvery} s (${o.savePoint})` : 'no snapshots',
      `RDB load ${VKPERSIST_RDB_LOAD_S} s; AOF tail replays ${VKPERSIST_REPLAY} commands a second`,
      `last AOF rewrite ${VKPERSIST_TAIL_S} s before the crash`,
    ].join('\n'),
  }]
}
