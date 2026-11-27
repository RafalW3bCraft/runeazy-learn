import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Storage engines: the shop app writes cart events into one table and reads them back with short range scans.
 *
 * Every write is a batch of 1 MB (about 1,000 rows). It goes to the write-ahead log first. In the LSM engine
 * (RocksDB) it then goes into the memtable, which is flushed as one level-0 file every MEM MB. Once there are
 * TRIGGER level-0 files, compaction merges all of them into the levels below. Compaction rewrites each MB about
 * CW times on its way down, and its writes are capped by "Compaction speed" (a rate limiter), so it clears
 * speed / CW MB of level-0 data a second. With SLOWDOWN level-0 files or more, writes are let in at only SLOW
 * MB a second; with STOP files or more none is let in. A write that has waited TIMEOUT seconds fails.
 * A range scan cannot use bloom filters, so it reads one block from every sorted run: the memtable, every
 * level-0 file and each of the LEVELS levels below.
 *
 * In the B-tree engine (InnoDB) a write changes a 16 KB page in place. This model assumes about 1 KB of changed
 * rows per page write, and the doublewrite buffer writes each page twice, so with the log a write costs
 * BTREE_WA MB on disk. A scan reads the same 4 pages however much is written. B-tree writes never stall here.
 * The engine's state changes when a write is let in; the packets only draw it.
 */
const [MEM, TRIGGER, SLOWDOWN, STOP] = [4, 4, 20, 36]
const [CW, SLOW, TIMEOUT, LEVELS, BTREE_WA] = [10, 6, 2, 6, 33]
/** Milliseconds for a commit (log fsync), a scan's fixed part, a block read; scans a second; averaging seconds; speed. */
const [COMMIT_MS, SCAN_MS, BLOCK_MS, READS, WINDOW, FAST] = [1, 0.2, 0.05, 2, 6, 2]

/** A sum of numbers over the last WINDOW seconds. */
class Window {
  private items: [number, number][] = []
  add = (t: number, v: number) => void this.items.push([t, v])
  sum = (t: number) => (this.items = this.items.filter(([at]) => t - at <= WINDOW)).reduce((a, [, v]) => a + v, 0)
}

interface S {
  writes: { t: number }; reads: { t: number }
  /** MB in the memtable, level-0 files, and the running compaction: its level-0 files and the MB it still has to write. */
  mem: number; l0: number; job: number; left: number
  /** Writes held back by a stall (when each was sent), and while writes are slowed, when the next one is let in. */
  held: { sent: number; due: number }[]; nextIn: number
  writeMs: number[]; readMs: number[]
  /** MB the app wrote, MB written to disk, and MB written by compaction. */
  user: Window; disk: Window; compacted: Window
  done: RateMeter; timedOut: RateMeter; flushes: RateMeter
}
const lsm = (ctx: SimContext) => p(ctx.params, 'engine', 'lsm') === 'lsm'
const speed = (ctx: SimContext) => (ctx.failed.has('compaction') ? 0 : p(ctx.params, 'compaction', 120))
const keep = (list: number[], v: number) => list.push(v) > 30 && list.shift()
const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0)
const ms = (v: number) => (v >= 1000 ? `${num(v / 1000)} s` : v >= 10 ? `${Math.round(v)} ms` : `${+v.toFixed(2)} ms`)

/** The engine takes one write: into the log, then the memtable (flushed when full) or a B-tree page. */
function apply(s: S, ctx: SimContext, sent: number) {
  const onLsm = lsm(ctx)
  const hops = ['app', 'wal', onLsm ? 'memtable' : 'btree']
  keep(s.writeMs, COMMIT_MS + (ctx.time - sent) * 1000)
  s.done.mark(ctx.time)
  s.user.add(ctx.time, 1)
  ctx.emit({ hops, color: COLORS.write, speed: FAST })
  if (!onLsm) return s.disk.add(ctx.time, BTREE_WA)
  s.disk.add(ctx.time, 1) // the log
  if (++s.mem < MEM) return
  // The memtable is full: it becomes one new level-0 file (drawn once the write that filled it gets there).
  s.mem = 0
  s.l0++
  s.flushes.mark(ctx.time)
  s.disk.add(ctx.time, MEM)
  ctx.emit({ hops: ['memtable', 'l0'], color: COLORS.sync, speed: FAST, delay: travelTime(ctx.scene, hops, FAST) })
}

export const storageEngines: Scenario<S> = {
  init: () => ({
    writes: { t: 0 }, reads: { t: 0 }, mem: 0, l0: 0, job: 0, left: 0, held: [], nextIn: 0, writeMs: [], readMs: [],
    user: new Window(), disk: new Window(), compacted: new Window(),
    done: new RateMeter(), timedOut: new RateMeter(), flushes: new RateMeter(),
  }),

  tick(s, ctx, dt) {
    const onLsm = lsm(ctx)
    if (s.job && speed(ctx) === 0) [s.job, s.left] = [0, 0] // compaction taken down: the running job is lost
    if (!s.job && s.l0 >= TRIGGER && speed(ctx) > 0) {
      // Level-0 files overlap, so one job takes all of them and merges them into the levels below.
      [s.job, s.left] = [s.l0, s.l0 * MEM * CW]
      ctx.emit({ hops: ['l0', 'compaction'], color: COLORS.sync, speed: FAST })
    }
    if (s.job) {
      const mb = Math.min(s.left, speed(ctx) * dt)
      s.left -= mb
      s.disk.add(ctx.time, mb)
      s.compacted.add(ctx.time, mb)
      if (s.left <= 0) {
        [s.l0, s.job] = [Math.max(0, s.l0 - s.job), 0]
        ctx.emit({ hops: ['compaction', 'levels'], color: COLORS.sync, speed: FAST })
      }
    }

    // Held writes: let in when their turn comes and writes are not stopped; failed once they have waited too long.
    const stopped = onLsm && s.l0 >= STOP
    s.held = s.held.filter((w) => {
      if (ctx.time - w.sent >= TIMEOUT) {
        s.timedOut.mark(ctx.time)
        keep(s.writeMs, TIMEOUT * 1000)
        return void ctx.emit({ hops: ['app', 'wal'], color: COLORS.write, dropAt: 1, speed: FAST })
      }
      return stopped || ctx.time < w.due || void apply(s, ctx, w.sent)
    })

    every(s.writes, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => {
      if (!onLsm || s.l0 < SLOWDOWN) return apply(s, ctx, ctx.time)
      // A write stall: RocksDB delays each write so that only SLOW MB a second get in, or with writes stopped, none.
      const due = Math.max(ctx.time, s.nextIn)
      // A write that cannot get its turn before the app gives up takes no turn: it just waits, then fails.
      if (stopped || due - ctx.time >= TIMEOUT) return void s.held.push({ sent: ctx.time, due: Infinity })
      s.nextIn = due + 1 / SLOW
      s.held.push({ sent: ctx.time, due })
    })

    every(s.reads, READS * ctx.traffic, dt, () => {
      keep(s.readMs, SCAN_MS + (onLsm ? 1 + s.l0 + LEVELS : 4) * BLOCK_MS)
      ctx.emit({ hops: onLsm ? ['app', 'memtable', 'l0', 'levels'] : ['app', 'btree'], color: COLORS.request, back: true, backColor: COLORS.hit, speed: FAST })
    })
  },

  stats(s, ctx) {
    const [done, out, user, disk] = [s.done.rate(ctx.time), s.timedOut.rate(ctx.time), s.user.sum(ctx.time), s.disk.sum(ctx.time)]
    const [writeMs, readMs, wa] = [avg(s.writeMs), avg(s.readMs), user ? disk / user : 0]
    const engine = lsm(ctx) ? 'levels' : 'btree'
    const stats: Stat[] = [
      { node: 'app', label: 'Writes done / s', value: num(done), num: done },
      { node: 'app', label: 'Write latency', value: ms(writeMs), num: Math.round(writeMs * 100) / 100, tone: writeMs > 50 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Writes timed out / s', value: num(out), num: out, tone: out ? 'bad' : 'neutral' },
      { node: 'app', label: 'Read latency', value: ms(readMs), num: Math.round(readMs * 100) / 100, tone: readMs > 1 ? 'bad' : 'neutral' },
      { node: 'wal', label: 'Appended (MB/s)', value: num(done), num: done },
      { node: engine, label: 'Write amplification', value: user ? `${num(wa)}x` : '–', num: Math.round(wa * 10) / 10 },
      { node: engine, label: 'Disk writes (MB/s)', value: num(disk / WINDOW, 0), num: Math.round(disk / WINDOW) },
    ]
    if (engine === 'btree') return [...stats, { node: 'btree', label: 'Pages read per scan', value: '4', num: 4 }]
    const [stalled, runs] = [s.l0 >= SLOWDOWN ? 'bad' : undefined, 1 + s.l0 + LEVELS] as const
    const debt = s.l0 * MEM * CW - (s.job ? s.job * MEM * CW - s.left : 0)
    const compacted = s.compacted.sum(ctx.time) / WINDOW
    return [
      ...stats,
      { node: 'memtable', label: 'Memtable full', value: `${s.mem} of ${MEM} MB`, num: s.mem },
      { node: 'memtable', label: 'Flushes / s', value: num(s.flushes.rate(ctx.time)), num: s.flushes.rate(ctx.time) },
      { node: 'l0', label: 'Level-0 files', value: `${s.l0} · slows at 20, stops at 36`, num: s.l0, tone: stalled },
      // As a number too (0 none, 1 slowing, 2 stopped), so its history can be drawn and checked.
      { node: 'l0', label: 'Write stall', value: s.l0 >= STOP ? 'writes stopped' : stalled ? 'slowing writes' : 'none', num: s.l0 >= STOP ? 2 : stalled ? 1 : 0, tone: stalled ?? 'good' },
      { node: 'l0', label: 'Sorted runs per scan', value: String(runs), num: runs },
      { node: 'compaction', label: 'Compaction debt', value: `${Math.round(debt)} MB`, num: Math.round(debt), tone: stalled },
      { node: 'compaction', label: 'Written (MB/s)', value: num(compacted, 0), num: Math.round(compacted) },
    ]
  },
}
