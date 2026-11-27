import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Stream processing: phones send ad views, a Flink job counts them per window of event time (the time on the
 * phone), and the counts are billed. A share of views come from phones that were offline and arrive "How late
 * offline phones send" seconds late. The job reads the topic in offset order. Its watermark, which never goes
 * back, is the newest event time seen minus "Watermark delay". A window closes and its count is written once the
 * watermark passes its end; a view for a closed window is late and dropped. A window is WINDOW seconds here.
 *
 * Every CHECKPOINT seconds the job saves its open windows, watermark and offset together. "At least once" writes
 * a count straight through to billing. "Exactly once" writes it into an open Kafka transaction that commits when
 * the next checkpoint completes, and billing reads committed records only. A crash loses the job's memory and
 * aborts the open transaction. On recovery the job restores the last checkpoint and reads again from its offset,
 * so each window that closed after that checkpoint closes again: billed twice, or with exactly once, once.
 */
const WINDOW = 5
const CHECKPOINT = 10
const OFFLINE = 0.2
/** Views a second the job can read, which matters when it is catching up. */
const [REPLAY, FAST] = [30, 1.5]

interface View { ts: number; offline: boolean }
interface Count { w: number; n: number }
/** The job's state: next offset, newest event time, watermark, and the count of each open window. */
interface Job { pos: number; maxTs: number; mark: number; windows: Map<number, number> }

interface S {
  acc: { t: number }; read: { t: number }
  /** The ad views topic, by offset; the job's state, and the copy of it saved at the last checkpoint. */
  log: View[]
  job: Job; snap: Job & { id: number }; down: boolean; nextCkpt: number
  /** Counts written into the open Kafka transaction (exactly once only), and counts thrown away by a crash. */
  open: Count[]
  aborted: number
  /** At billing: how often each window was billed, the newest count, and the last few result delays. */
  billed: Map<number, number>
  twice: number; last: number; delays: number[]
  /** Late views dropped since the start, like Flink's numLateRecordsDropped counter. */
  dropped: number
  rates: Record<'sent' | 'offline' | 'counted' | 'late', RateMeter>
}

const copy = (j: Job): Job => ({ ...j, windows: new Map(j.windows) })

/** A window has closed: write its count, into the open transaction or straight through to billing. */
function close(s: S, ctx: SimContext, c: Count) {
  if (p(ctx.params, 'guarantee', 'exactly-once') !== 'exactly-once') return ctx.emit({ hops: ['job', 'counts', 'billing'], color: COLORS.write, speed: FAST, meta: { counts: [c] } })
  s.open.push(c)
  ctx.emit({ hops: ['job', 'counts'], color: COLORS.write, speed: FAST })
}

/** The job reads the next view and counts it, or drops it if its window has already closed. */
function count(s: S, ctx: SimContext) {
  const [job, view] = [s.job, s.log[s.job.pos++]]
  const w = Math.floor(view.ts / WINDOW) * WINDOW, late = w + WINDOW <= job.mark
  ctx.emit({ hops: ['events', 'job'], color: view.offline ? COLORS.miss : COLORS.request, speed: 2, dropAt: late ? 1 : undefined })
  if (late) return void (s.rates.late.mark(ctx.time), s.dropped++)
  s.rates.counted.mark(ctx.time)
  job.windows.set(w, (job.windows.get(w) ?? 0) + 1)
  job.maxTs = Math.max(job.maxTs, view.ts)
  job.mark = Math.max(job.mark, job.maxTs - p(ctx.params, 'wm', 5)) // a watermark never moves back
  for (const [start, n] of [...job.windows].sort((a, b) => a[0] - b[0])) {
    if (start + WINDOW > job.mark) break
    job.windows.delete(start)
    close(s, ctx, { w: start, n })
  }
}

export const streamProcessing: Scenario<S> = {
  init: () => {
    const job: Job = { pos: 0, maxTs: -Infinity, mark: -Infinity, windows: new Map() }
    return {
      acc: { t: 0 }, read: { t: 0 }, log: [], job, snap: { ...copy(job), id: 0 }, down: false, nextCkpt: CHECKPOINT,
      open: [], aborted: 0, billed: new Map(), twice: 0, last: 0, delays: [], dropped: 0,
      rates: { sent: new RateMeter(), offline: new RateMeter(), counted: new RateMeter(), late: new RateMeter() },
    }
  },

  tick(s, ctx, dt) {
    every(s.acc, p(ctx.params, 'rps', 4) * ctx.traffic, dt, () => {
      const lateBy = p(ctx.params, 'late', 3)
      const offline = lateBy > 0 && ctx.rand() < OFFLINE
      const view = { ts: ctx.time - ctx.rand() - (offline ? lateBy : 0), offline }
      s.rates.sent.mark(ctx.time)
      if (offline) s.rates.offline.mark(ctx.time)
      ctx.emit({ hops: ['phones', 'collector', 'events'], color: offline ? COLORS.miss : COLORS.request, speed: FAST, meta: { view } })
    })

    if (ctx.failed.has('job')) {
      if (s.down) return
      // The job dies: its memory is gone, and the open transaction is aborted. No reader ever sees those counts.
      s.down = true
      s.aborted += s.open.length
      s.open = []
      return ctx.log('job', `${clock(ctx.time)} Job ad-counts switched from state RUNNING to RESTARTING.`, 'err')
    }
    if (s.down) {
      // Back up: restore the last completed checkpoint, and read again from the offset saved in it.
      s.down = false
      s.job = copy(s.snap)
      s.nextCkpt = ctx.time + CHECKPOINT
      ctx.log('job', `${clock(ctx.time)} Restoring job ad-counts from Checkpoint ${s.snap.id} (offset ${s.snap.pos}).`, 'warn')
    }
    every(s.read, REPLAY, dt, () => {
      if (s.job.pos < s.log.length) count(s, ctx)
    })
    if (ctx.time < s.nextCkpt) return
    s.nextCkpt = ctx.time + CHECKPOINT
    s.snap = { ...copy(s.job), id: s.snap.id + 1 }
    ctx.log('job', `${clock(ctx.time)} Completed checkpoint ${s.snap.id} for job ad-counts.`, 'ok')
    // Exactly once: the checkpoint is complete, so the transaction holding the counts since the last one commits.
    if (s.open.length) ctx.emit({ hops: ['job', 'counts'], color: COLORS.sync, speed: FAST, meta: { commit: s.open } })
    s.open = []
  },

  onArrive(s, trip, ctx) {
    const m = trip.meta ?? {}
    if (m.view) s.log.push(m.view as View)
    if (m.commit) ctx.emit({ hops: ['counts', 'billing'], color: COLORS.hit, speed: FAST, meta: { counts: m.commit } })
    for (const c of (m.counts ?? []) as Count[]) {
      const times = s.billed.get(c.w) ?? 0
      s.billed.set(c.w, times + 1)
      if (times) s.twice += c.n
      s.last = c.n
      s.delays = [...s.delays, ctx.time - (c.w + WINDOW)].slice(-4)
    }
  },

  stats(s, ctx) {
    const rate = (m: keyof S['rates']) => s.rates[m].rate(ctx.time),
      perSecond = (node: string, label: string, n: number) => ({ node, label, value: num(n), num: n })
    const [lag, dropped, ago] = [s.log.length - s.job.pos, rate('late'), Math.max(0, Math.floor(ctx.time - s.nextCkpt + CHECKPOINT))]
    const delay = s.delays.length ? s.delays.reduce((a, b) => a + b, 0) / s.delays.length : 0
    return [
      perSecond('phones', 'Views sent / s', rate('sent')),
      perSecond('phones', 'From offline phones / s', rate('offline')),
      { node: 'events', label: 'Views stored', value: String(s.log.length), num: s.log.length },
      { node: 'events', label: 'Job lag (views)', value: String(lag), num: lag, tone: lag > 20 ? 'bad' : 'neutral' },
      perSecond('job', 'Views counted / s', s.down ? 0 : rate('counted')),
      { ...perSecond('job', 'Late views dropped / s', dropped), tone: dropped > 0 ? 'bad' : 'neutral' },
      { node: 'job', label: 'Late views dropped', value: String(s.dropped), num: s.dropped, tone: s.dropped > 0 ? 'bad' : 'neutral' },
      { node: 'job', label: 'Last checkpoint', value: s.snap.id ? `#${s.snap.id}, ${s.down ? 'job down' : `${ago} s ago`}` : 'none yet', num: s.snap.id },
      { node: 'counts', label: 'Counts not yet committed', value: String(s.open.length), num: s.open.length },
      { node: 'counts', label: 'Counts aborted', value: String(s.aborted), num: s.aborted },
      { node: 'billing', label: 'Windows billed', value: String(s.billed.size), num: s.billed.size },
      { node: 'billing', label: 'Views in last window', value: String(s.last), num: s.last },
      { node: 'billing', label: 'Result delay', value: `${num(delay)} s`, num: delay },
      { node: 'billing', label: 'Views counted twice', value: String(s.twice), num: s.twice, tone: s.twice > 0 ? 'bad' : 'neutral' },
    ]
  },
}
