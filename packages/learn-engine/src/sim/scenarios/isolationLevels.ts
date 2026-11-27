import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Isolation levels: customers book a delivery slot at checkout, and a report job reads the day's orders.
 *
 * A checkout is one PostgreSQL transaction: count the orders in the chosen slot, work for HOLD seconds, then
 * insert the order if the count was below CAP. A slot that fills up is replaced by a new one, so there is always
 * a last place to fight over. At read committed and repeatable read nothing stops two overlapping checkouts
 * that both saw the last place free: both insert (different rows, so no error) and the slot is overbooked, which
 * is write skew. At serializable (SSI) of two overlapping checkouts on one slot the first to commit wins and the
 * other gets 40001 at COMMIT, full slot or not; the app runs it all again, MAX_TRIES times in all. With FOR UPDATE
 * a checkout first locks the slot's row, so checkouts for one slot take turns and count after the lock is
 * granted; a wait over LOCK_TIMEOUT is cancelled. The report reads a total, then the list, READ_GAP apart: at
 * read committed each statement has its own snapshot, so an order committed in between makes them disagree.
 * The counts start again when the level changes, and open transactions are rolled back when a part fails.
 */
/** Orders per slot; seconds a checkout works; seconds before lock_timeout cancels a wait; tries in all under SSI. */
const [CAP, HOLD, LOCK_TIMEOUT, MAX_TRIES] = [5, 0.25, 2, 5]
/** Seconds between the report's two reads, reports a second, and packet speed. */
const [READ_GAP, REPORTS_PER_SECOND, FAST] = [0.3, 1, 1.6]

type Slot = { booked: number; lockFreeAt: number; lastInsert: number }
interface Tx { slot: Slot; arrived: number; readAt: number; end: number; seen: number | null; tries: number; timedOut: boolean }
type Meter = 'booked' | 'retries' | 'failed' | 'aborts' | 'full'

/** `reports`: reports that have done their first read, when, and how many orders they saw. */
interface S {
  gap: number; level: string; slots: Slot[]; open: Tx[]; reportAcc: { t: number }; reports: { at: number; total: number }[]
  total: number; overbooked: number; wrong: number; ran: number; rates: Record<Meter, RateMeter>; times: number[]
}

const newSlot = (): Slot => ({ booked: 0, lockFreeAt: 0, lastInsert: -1 })

/** Start (or start again) a checkout's transaction. With FOR UPDATE it first waits for the slot's row lock. */
function begin(s: S, tx: Tx, ctx: SimContext) {
  tx.readAt = s.level === 'lock' ? Math.max(ctx.time, tx.slot.lockFreeAt) : ctx.time
  tx.timedOut = tx.readAt - ctx.time > LOCK_TIMEOUT
  if (s.level === 'lock' && !tx.timedOut) tx.slot.lockFreeAt = tx.readAt + HOLD
  tx.end = tx.timedOut ? ctx.time + LOCK_TIMEOUT : tx.readAt + HOLD
  // The count runs at once, or (behind a lock) once the lock is granted: see tick.
  tx.seen = tx.readAt <= ctx.time ? tx.slot.booked : null
  s.open.push(tx)
}

function answer(s: S, tx: Tx, ctx: SimContext, outcome: 'booked' | 'full' | 'failed') {
  s.rates[outcome].mark(ctx.time)
  if (outcome !== 'failed') s.times = [...s.times.slice(-29), (ctx.time - tx.arrived) * 1000]
  const color = outcome === 'booked' ? COLORS.hit : outcome === 'full' ? COLORS.dns : COLORS.error
  ctx.emit({ hops: ['db', 'app', 'customers'], color, speed: FAST, reply: true })
}

/** The work is done: COMMIT, as the chosen level decides it. */
function commit(s: S, tx: Tx, ctx: SimContext) {
  if (tx.timedOut) return answer(s, tx, ctx, 'failed')
  if ((tx.seen ?? 0) >= CAP) return answer(s, tx, ctx, 'full')
  if (s.level === 'serializable' && tx.slot.lastInsert > tx.readAt) {
    // Another checkout on this slot committed after our snapshot was taken: SQLSTATE 40001.
    s.rates.aborts.mark(ctx.time)
    ctx.log('db', 'ERROR:  could not serialize access due to read/write dependencies among transactions', 'err')
    if (++tx.tries > MAX_TRIES) return answer(s, tx, ctx, 'failed')
    s.rates.retries.mark(ctx.time)
    ctx.emit({ hops: ['db', 'app'], color: COLORS.miss, back: true, reply: true, speed: 2 })
    return begin(s, tx, ctx)
  }
  tx.slot.booked++
  tx.slot.lastInsert = ctx.time
  s.total++
  if (tx.slot.booked === CAP + 1) s.overbooked++
  const i = s.slots.indexOf(tx.slot)
  if (i >= 0 && tx.slot.booked >= CAP) s.slots[i] = newSlot() // full: customers now see the next slot
  answer(s, tx, ctx, 'booked')
}

export const isolationLevels: Scenario<S> = {
  init: (_scene, params) => ({
    gap: 0, level: p(params, 'level', 'read-committed'), slots: [], open: [], reportAcc: { t: 0 }, reports: [], total: 0, overbooked: 0,
    wrong: 0, ran: 0, times: [], rates: { booked: new RateMeter(), retries: new RateMeter(), failed: new RateMeter(), aborts: new RateMeter(), full: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    const level = p(ctx.params, 'level', 'read-committed')
    if (level !== s.level) Object.assign(s, { level, slots: [], open: [], reports: [], overbooked: 0, wrong: 0, ran: 0 })
    const want = p(ctx.params, 'slots', 4)
    while (s.slots.length < want) s.slots.push(newSlot())
    s.slots.length = want
    const [appDown, dbDown] = [ctx.failed.has('app'), ctx.failed.has('db')]
    if (appDown || dbDown) {
      for (const tx of s.open) answer(s, tx, ctx, 'failed')
      Object.assign(s, { open: [], reports: [] })
      for (const slot of s.slots) slot.lockFreeAt = 0
    }
    // Commits that are due, in order. Then a checkout granted its lock counts, and sees its predecessor's order.
    const due = s.open.filter((tx) => tx.end <= ctx.time).sort((a, b) => a.end - b.end)
    s.open = s.open.filter((tx) => tx.end > ctx.time)
    for (const tx of due) commit(s, tx, ctx)
    for (const tx of s.open) if (tx.seen === null && tx.readAt <= ctx.time && !tx.timedOut) tx.seen = tx.slot.booked
    // The report's second read. Read committed takes a new snapshot for it; the other levels reuse the first.
    for (const r of s.reports.filter((r) => ctx.time - r.at >= READ_GAP)) {
      const agrees = s.level === 'repeatable-read' || s.level === 'serializable' || s.total === r.total
      s.ran++
      if (!agrees) s.wrong++
      ctx.emit({ hops: ['db', 'report'], color: agrees ? COLORS.sync : COLORS.error, speed: FAST, reply: true })
    }
    s.reports = s.reports.filter((r) => ctx.time - r.at < READ_GAP)
    every(s.reportAcc, REPORTS_PER_SECOND, dt, () =>
      ctx.emit({ hops: ['report', 'db'], color: COLORS.sync, speed: FAST, dropAt: dbDown ? 1 : undefined, meta: { kind: 'report' } }),
    )
    s.gap -= p(ctx.params, 'rps', 4) * ctx.traffic * dt
    for (let guard = 0; s.gap <= 0 && guard < 20; guard++) {
      s.gap -= Math.log(1 - ctx.rand())
      ctx.emit({ hops: appDown ? ['customers', 'app'] : ['customers', 'app', 'db'], color: COLORS.request, speed: FAST, dropAt: appDown ? 1 : dbDown ? 2 : undefined, meta: { kind: 'checkout' } })
    }
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    if (!kind) return // an answer on its way back
    if ((dropped || ctx.failed.has('db')) && kind === 'checkout') s.rates.failed.mark(ctx.time)
    if (dropped || ctx.failed.has('db')) {
      if (kind === 'checkout' && !ctx.failed.has('app')) ctx.emit({ hops: ['app', 'customers'], color: COLORS.error, speed: FAST, reply: true })
      return
    }
    if (kind === 'report') return void s.reports.push({ at: ctx.time, total: s.total })
    const slot = s.slots[Math.floor(ctx.rand() * s.slots.length)]
    if (slot) begin(s, { slot, arrived: ctx.time, readAt: 0, end: 0, seen: null, tries: 1, timedOut: false }, ctx)
  },

  loads: (s) => ({ db: Math.min(1, s.open.length / 10) }),

  stats(s, ctx) {
    const rate = (m: Meter) => s.rates[m].rate(ctx.time)
    const perSecond = (node: string, label: string, n: number, bad = false) => ({ node, label, value: num(n), num: n, tone: (n > 0 && bad ? 'bad' : 'neutral') as 'bad' | 'neutral' })
    const ms = s.times.length ? Math.round(s.times.reduce((a, b) => a + b, 0) / s.times.length) : 0
    const waiting = s.open.filter((tx) => tx.readAt > ctx.time || tx.timedOut).length
    return [
      perSecond('customers', 'Checkouts / s', ctx.flow('customers')),
      perSecond('customers', 'Told slot is full / s', rate('full')),
      { node: 'app', label: 'Booked / s', value: num(rate('booked')), num: rate('booked'), tone: rate('booked') > 0 ? 'good' : 'neutral' },
      perSecond('app', 'Retries / s', rate('retries')),
      perSecond('app', 'Failed / s', rate('failed'), true),
      { node: 'app', label: 'Answer time', value: s.times.length ? `${ms} ms` : '–', num: ms, tone: ms > 1000 ? 'bad' : 'neutral' },
      { node: 'db', label: 'Overbooked slots', value: String(s.overbooked), num: s.overbooked, tone: s.overbooked ? 'bad' : 'good' },
      perSecond('db', 'Serialization failures / s', rate('aborts'), true),
      { node: 'db', label: 'Waiting for a lock', value: String(waiting), num: waiting, tone: waiting >= 4 ? 'bad' : 'neutral' },
      { node: 'report', label: 'Reports run', value: String(s.ran), num: s.ran },
      { node: 'report', label: "Reports that don't add up", value: String(s.wrong), num: s.wrong, tone: s.wrong ? 'bad' : 'good' },
    ]
  },
}
