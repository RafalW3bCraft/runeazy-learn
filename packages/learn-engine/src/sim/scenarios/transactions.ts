import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, num, p } from '../types'

/**
 * Transactions and locks: customers move shop credit between four accounts, so many transfers hit the same rows.
 *
 * A transfer reaches the database, reads two balances, works for a while ("Time from read to write") and then
 * writes both rows. "Protection" decides what happens when two transfers overlap on a row:
 *  - none: nothing stops them. Each writes the balance it worked out from its own, old read, so the later
 *    write wipes out the earlier one: a lost update. Nobody gets an error, and the money stops adding up.
 *  - lock: SELECT ... FOR UPDATE. A transfer waits until both rows are free, then holds them until it commits.
 *    Nothing is lost, but transfers queue, and one that would wait longer than LOCK_TIMEOUT is cancelled.
 *    Rows are always locked lowest id first, so there are no deadlocks here.
 *  - version: nobody waits. The write is UPDATE ... WHERE version = the one that was read. If another transfer
 *    changed a row meanwhile, zero rows change and the app starts again, at most MAX_TRIES times in all.
 *
 * Transfers arrive at random moments, as real customers do, so now and then two land almost together.
 * A transfer that is open when the database or the app server fails is rolled back: it changes nothing.
 * The accounts start again at START each whenever Protection changes, so every setting begins with clean books.
 */
const ACCOUNTS = 4
const START = 1000
/** Seconds a transfer waits for a row lock before PostgreSQL cancels it (lock_timeout = '2s'). */
const LOCK_TIMEOUT = 2
const MAX_TRIES = 4
const FAST = 1.6

/** One account. `freeAt` is when the lock on the row is released (lock mode). */
type Row = { balance: number; version: number; freeAt: number }

/** One transfer that has reached the database and is not finished yet. */
interface Tx {
  client: string
  from: Row
  to: Row
  amount: number
  /** When it arrived, when it has its rows and starts work, and when it writes. */
  times: [arrived: number, start: number, done: number]
  /** What it read: the balance and version of the row it takes from, then of the row it gives to. */
  read: [number, number, number, number]
  tries: number
  timedOut: boolean
}

interface S {
  /** Countdown to the next transfer: a random gap, run down faster when more transfers a second are asked for. */
  gap: number
  mode: string
  rows: Row[]
  open: Tx[]
  waiting: number
  lost: number
  done: RateMeter
  failed: RateMeter
  retries: RateMeter
  /** Milliseconds recent transfers took, from reaching the database to the commit. */
  times: number[]
}

const freshRows = (): Row[] => Array.from({ length: ACCOUNTS }, () => ({ balance: START, version: 1, freeAt: 0 }))
const money = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** Read both rows and start the work. With a version check this is also how a transfer starts again. */
function read(s: S, tx: Tx, ctx: SimContext) {
  const hold = p(ctx.params, 'hold', 100) / 1000
  const start = s.mode === 'lock' ? Math.max(ctx.time, tx.from.freeAt, tx.to.freeAt) : ctx.time
  tx.timedOut = start - ctx.time > LOCK_TIMEOUT
  if (s.mode === 'lock' && !tx.timedOut) tx.from.freeAt = tx.to.freeAt = start + hold
  tx.times = [tx.times[0], start, tx.timedOut ? ctx.time + LOCK_TIMEOUT : start + hold]
  tx.read = [tx.from.balance, tx.from.version, tx.to.balance, tx.to.version]
  s.open.push(tx)
}

/** The transfer is over: count it and tell the customer. */
function answer(s: S, tx: Tx, ctx: SimContext, ok: boolean) {
  if (ok) s.done.mark(ctx.time)
  else s.failed.mark(ctx.time)
  // The model's own commit time, not the frame it was noticed in, so a transfer nobody held up takes exactly the hold.
  if (ok) s.times = [...s.times.slice(-29), (tx.times[2] - tx.times[0]) * 1000]
  ctx.emit({ hops: ['db', 'app', tx.client], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })
}

/** The work is done: write both rows, the way the chosen protection does it. */
function write(s: S, tx: Tx, ctx: SimContext) {
  if (tx.timedOut) return answer(s, tx, ctx, false)
  const changed = Number(tx.from.version !== tx.read[1]) + Number(tx.to.version !== tx.read[3])
  if (s.mode === 'version' && changed) {
    // UPDATE ... WHERE version = ... changed 0 rows: another transfer got there first.
    if (++tx.tries >= MAX_TRIES) return answer(s, tx, ctx, false)
    s.retries.mark(ctx.time)
    ctx.emit({ hops: ['db', 'app'], color: COLORS.miss, back: true, reply: true, speed: 2 })
    return read(s, tx, ctx)
  }
  // With no protection the new balance comes from the old read, whatever happened to the row since.
  if (s.mode === 'none') s.lost += changed
  tx.from.balance = (s.mode === 'none' ? tx.read[0] : tx.from.balance) - tx.amount
  tx.to.balance = (s.mode === 'none' ? tx.read[2] : tx.to.balance) + tx.amount
  tx.from.version++
  tx.to.version++
  answer(s, tx, ctx, true)
}

export const transactions: Scenario<S> = {
  init: (_scene, params) => {
    const [done, failed, retries] = [new RateMeter(), new RateMeter(), new RateMeter()]
    return { gap: 0, mode: p(params, 'protect', 'lock'), rows: freshRows(), open: [], waiting: 0, lost: 0, done, failed, retries, times: [] }
  },

  tick(s, ctx, dt) {
    const mode = p(ctx.params, 'protect', 'lock')
    const [appDown, dbDown] = [ctx.failed.has('app'), ctx.failed.has('db')]
    if (appDown || dbDown) {
      // Open transfers are rolled back. Their customers get an error if an app server is left to send it.
      for (const tx of s.open) {
        s.failed.mark(ctx.time)
        if (!appDown) ctx.emit({ hops: ['app', tx.client], color: COLORS.error, speed: FAST, reply: true })
      }
      s.open = []
      for (const row of s.rows) row.freeAt = 0
    }
    // A new protection starts with clean books, and the transfers that were open are forgotten.
    if (mode !== s.mode) Object.assign(s, { mode, rows: freshRows(), open: [], lost: 0 })
    const due = s.open.filter((tx) => tx.times[2] <= ctx.time).sort((x, y) => x.times[2] - y.times[2])
    s.open = s.open.filter((tx) => tx.times[2] > ctx.time)
    for (const tx of due) write(s, tx, ctx)
    s.waiting = s.open.filter((tx) => tx.timedOut || tx.times[1] > ctx.time).length

    s.gap -= p(ctx.params, 'rps', 4) * ctx.traffic * dt
    for (let guard = 0; s.gap <= 0 && guard < 20; guard++) {
      s.gap -= Math.log(1 - ctx.rand())
      const client = ctx.rand() < 0.5 ? 'client' : 'client2'
      const hops = appDown ? [client, 'app'] : [client, 'app', 'db']
      ctx.emit({ hops, color: COLORS.request, speed: FAST, dropAt: appDown ? 1 : dbDown ? 2 : undefined, meta: { client } })
    }
  },

  onArrive(s, trip, ctx, dropped) {
    if (!trip.meta) return // an answer on its way back
    if (dropped || ctx.failed.has('db')) return s.failed.mark(ctx.time)
    // Move 10 to 50 from one account to another. An account that is running low receives instead.
    const i = Math.floor(ctx.rand() * ACCOUNTS)
    let [from, to] = [s.rows[i], s.rows[(i + 1 + Math.floor(ctx.rand() * (ACCOUNTS - 1))) % ACCOUNTS]]
    if (from.balance < 100) [from, to] = [to, from]
    const amount = 10 * (1 + Math.floor(ctx.rand() * 5))
    read(s, { client: trip.meta.client as string, from, to, amount, times: [ctx.time, 0, 0], read: [0, 0, 0, 0], tries: 0, timedOut: false }, ctx)
  },

  loads: (s) => ({ db: Math.min(1, s.waiting / 8) }),

  stats(s, ctx) {
    const total = s.rows.reduce((sum, row) => sum + row.balance, 0)
    const right = total === ACCOUNTS * START
    const [done, failed, retries] = [s.done.rate(ctx.time), s.failed.rate(ctx.time), s.retries.rate(ctx.time, 5)]
    const ms = s.times.length ? Math.round(s.times.reduce((x, y) => x + y, 0) / s.times.length) : 0
    return [
      { node: 'db', label: 'Money in all accounts', value: right ? money(total) : `${money(total)} (not ${money(ACCOUNTS * START)})`, num: total, tone: right ? 'good' : 'bad' },
      { node: 'db', label: 'Lost updates', value: String(s.lost), num: s.lost, tone: s.lost ? 'bad' : 'neutral' },
      { node: 'db', label: 'Waiting for a lock', value: String(s.waiting), num: s.waiting, tone: s.waiting >= 4 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Transfers done / s', value: num(done), num: done, tone: done > 0 && !failed ? 'good' : 'neutral' },
      { node: 'app', label: 'Answer time', value: s.times.length ? `${ms} ms` : '–', num: ms, tone: ms > 1000 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Retries / s', value: num(retries), num: retries, tone: retries > 2 ? 'bad' : 'neutral' },
      { node: 'app', label: 'Failed / s', value: num(failed), num: failed, tone: failed ? 'bad' : 'neutral' },
    ]
  },
}
