import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Row locks, the waits-for graph and deadlock_timeout ──
//
// PostgreSQL 19 docs 13.3.2 and 13.3.4: an UPDATE takes a row-level lock that is held until the transaction ends;
// a transaction that wants a row another one has locked waits; two transactions that lock the same rows in opposite
// order wait for each other, and PostgreSQL detects the deadlock and aborts one of them ("exactly which transaction
// will be aborted is difficult to predict"); the best defence is to lock in a consistent order. 19.12:
// deadlock_timeout, default 1s, is how long a session waits on a lock before it checks for a deadlock; the check is
// relatively expensive; ideally the setting exceeds the typical transaction time. 19.8: log_lock_waits, default on,
// logs a wait longer than deadlock_timeout. SQL INSERT: ON CONFLICT DO UPDATE locks every conflicting row.
// src/backend/storage/lmgr/README (REL_19_STABLE), "The Deadlock Detection Algorithm": a process that cannot get a
// lock sleeps without any check and sets a timer of DeadlockTimeout; when it fires it searches the waits-for graph
// (an edge A -> B when A waits for a lock B holds) for a cycle back to itself; if there is one its own request is
// cancelled with an error, which aborts its transaction; a cycle that does not include it is ignored. Miscellaneous
// note 2: the victim is not necessarily the last process to wait: the first one in the cycle to run its check is.
// proc.c: ProcSleep runs CheckDeadLock once per wait, when the timer fires; with log_lock_waits it logs "still
// waiting for ... after ... ms", "acquired ... after" or "detected deadlock while waiting"; CheckDeadLock takes every
// lock-table partition lock exclusively while it searches. deadlock.c: DeadLockReport raises "deadlock detected" with
// the "Process N waits for ...; blocked by process M." lines and counts it in pg_stat_database.deadlocks.
//
// The story (incident.io, "Debugging deadlocks in Postgres", 2025): syncs of the Catalog product run concurrently,
// each one transaction with a bulk upsert of the same entries. The rows came out of a Go map, so each sync's VALUES
// list had its own random order, and the row locks were taken one by one in that order. Sorting fixed it.
//
// This example's: 8 entries that all exist, so every row of the upsert is a conflict that locks the row; a row lock
// takes 5 ms; after the upsert the transaction holds its locks for another 400 ms of work before it commits; each
// sync starts at a random moment in the first 60 ms of a round; 20 rounds; a deadlock victim is not retried in its
// round. Simplifications: rows are locked in the order of the VALUES list, as incident.io observed; a waiter waits
// directly on the row's holder and waiters are granted in arrival order (PostgreSQL's tuple lock, which queues later
// waiters behind the first, and soft edges with queue rearrangement are left out); "random" orders come from a
// seeded generator so every run of the lesson gives the same numbers.

export type PglocksOrder = 'map' | 'sorted'
export interface PglocksSetup { order: PglocksOrder; syncs: number; timeout: number }

export const PGLOCKS_ROWS = 8
export const PGLOCKS_ROW_MS = 5
export const PGLOCKS_HOLD_MS = 400
export const PGLOCKS_START_SPREAD_MS = 60
export const PGLOCKS_ROUNDS = 20
const FIRST_PID = 4101

export function pglocksParams(params: Params): PglocksSetup {
  return {
    order: (p(params, 'order', 'map') === 'sorted' ? 'sorted' : 'map'),
    syncs: Math.max(1, Math.min(4, Math.round(Number(p(params, 'syncs', 2))))),
    timeout: Math.max(100, Number(p(params, 'timeout', 1000))),
  }
}

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The row order of one sync's VALUES list, and its start, in one round. */
export function pglocksPlan(order: PglocksOrder, round: number, sync: number) {
  const rnd = mulberry(round * 7919 + sync * 104729 + 17)
  const rows = Array.from({ length: PGLOCKS_ROWS }, (_, i) => i + 1)
  const start = Math.floor(rnd() * (PGLOCKS_START_SPREAD_MS + 1))
  if (order === 'map') {
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[rows[i], rows[j]] = [rows[j], rows[i]]
    }
  }
  return { rows, start }
}

interface Sync {
  id: number
  rows: number[]
  idx: number
  phase: 'idle' | 'locking' | 'holding' | 'done' | 'aborted'
  nextAt: number
  waitRow: number | null
  waitStart: number
  checkAt: number
  logged: boolean
  commitAt: number
  held: number[]
  end: number
}

export interface PglocksDeadlock {
  round: number
  victim: number
  other: number
  victimRow: number
  otherRow: number
  waitedMs: number
  stuckMs: number
  firstWaiter: boolean
}

/** One round: every sync upserts the 8 entries in its own order; ms by ms until all have committed or aborted. */
export function pglocksRound(s: PglocksSetup, round: number) {
  const syncs: Sync[] = Array.from({ length: s.syncs }, (_, id) => {
    const plan = pglocksPlan(s.order, round, id)
    return { id, rows: plan.rows, idx: 0, phase: 'idle', nextAt: plan.start, waitRow: null, waitStart: 0, checkAt: 0, logged: false, commitAt: 0, held: [], end: 0 }
  })
  const holder = new Map<number, number>()
  const queue = new Map<number, number[]>()
  const closedAt = new Map<number, number>()
  let checks = 0, needless = 0, logged = 0, longestWait = 0
  const deadlocks: PglocksDeadlock[] = []
  const take = (x: Sync, row: number, t: number) => {
    holder.set(row, x.id)
    x.held.push(row)
    x.idx++
    if (x.idx === PGLOCKS_ROWS) { x.phase = 'holding'; x.commitAt = t + PGLOCKS_HOLD_MS } else x.nextAt = t + PGLOCKS_ROW_MS
  }
  const release = (x: Sync, t: number) => {
    for (const row of x.held) {
      holder.delete(row)
      const q = queue.get(row) ?? []
      const next = q.shift()
      if (next !== undefined) {
        const w = syncs[next]
        longestWait = Math.max(longestWait, t - w.waitStart)
        w.waitRow = null
        take(w, row, t)
      }
    }
    x.held = []
  }
  /** Follow waits-for edges from `start`; true if they lead back to it. */
  const cycle = (start: Sync) => {
    let cur: Sync = start
    const seen = new Set<number>()
    for (;;) {
      if (cur.waitRow === null) return false
      const h = holder.get(cur.waitRow)
      if (h === undefined) return false
      if (h === start.id) return true
      if (seen.has(h)) return false
      seen.add(h)
      cur = syncs[h]
    }
  }
  for (let t = 0; t < 20000; t++) {
    for (const x of syncs) if (x.phase === 'holding' && x.commitAt === t) { x.phase = 'done'; x.end = t; release(x, t) }
    for (const x of syncs) {
      if (x.waitRow === null || x.checkAt !== t) continue
      checks++
      if (cycle(x)) {
        const other = syncs[holder.get(x.waitRow)!]
        const earlier = syncs.filter((y) => y.waitRow !== null && y.id !== x.id)
        const closed = closedAt.get(round) ?? t
        deadlocks.push({
          round, victim: x.id, other: other.id, victimRow: x.waitRow, otherRow: other.waitRow ?? 0,
          waitedMs: t - x.waitStart, stuckMs: t - closed,
          firstWaiter: earlier.every((y) => y.waitStart >= x.waitStart),
        })
        if (!x.logged) logged++
        const q = queue.get(x.waitRow)!
        q.splice(q.indexOf(x.id), 1)
        x.waitRow = null
        x.phase = 'aborted'
        x.end = t
        closedAt.delete(round)
        release(x, t)
      } else {
        needless++
        if (!x.logged) { logged++; x.logged = true }
      }
    }
    for (const x of syncs) {
      if (x.phase === 'idle' && x.nextAt === t) x.phase = 'locking'
      if (x.phase !== 'locking' || x.waitRow !== null || x.nextAt !== t) continue
      const row = x.rows[x.idx]
      const h = holder.get(row)
      if (h === undefined) take(x, row, t)
      else {
        x.waitRow = row
        x.waitStart = t
        x.checkAt = t + s.timeout
        x.logged = false
        queue.set(row, [...(queue.get(row) ?? []), x.id])
        if (cycle(x) && !closedAt.has(round)) closedAt.set(round, t)
      }
    }
    if (syncs.every((x) => x.phase === 'done' || x.phase === 'aborted')) break
  }
  const committed = syncs.filter((x) => x.phase === 'done')
  return {
    deadlocks, checks, needless, logged, longestWait,
    committed: committed.length,
    slowest: Math.max(0, ...committed.map((x) => x.end - pglocksPlan(s.order, round, x.id).start)),
  }
}

const cache = new Map<string, ReturnType<typeof compute>>()

function compute(s: PglocksSetup) {
  const rounds = Array.from({ length: PGLOCKS_ROUNDS }, (_, r) => pglocksRound(s, r))
  const deadlocks = rounds.flatMap((r) => r.deadlocks)
  const sum = (f: (r: (typeof rounds)[number]) => number) => rounds.reduce((a, r) => a + f(r), 0)
  const stuck = deadlocks.length ? Math.round(deadlocks.reduce((a, d) => a + d.stuckMs, 0) / deadlocks.length) : 0
  return {
    ...s,
    rounds: PGLOCKS_ROUNDS,
    runs: PGLOCKS_ROUNDS * s.syncs,
    deadlocks: deadlocks.length,
    aborted: deadlocks.length,
    committed: sum((r) => r.committed),
    checks: sum((r) => r.checks),
    needless: sum((r) => r.needless),
    logged: sum((r) => r.logged),
    stuck,
    firstWaiterVictims: deadlocks.filter((d) => d.firstWaiter).length,
    longestWait: Math.max(0, ...rounds.map((r) => r.longestWait)),
    slowest: Math.max(0, ...rounds.map((r) => r.slowest)),
    example: deadlocks[0] ?? null,
  }
}

export function pglocksOutcome(s: PglocksSetup) {
  const key = `${s.order}|${s.syncs}|${s.timeout}`
  let o = cache.get(key)
  if (!o) { o = compute(s); cache.set(key, o) }
  return o
}

type Step = (ctx: SimContext) => void
const pid = (id: number) => FIRST_PID + id

function pglocksSteps(s: PglocksSetup): Step[] {
  const o = pglocksOutcome(s)
  const plan = pglocksPlan(s.order, 0, 0).rows
  const d = o.example
  return [
    (ctx) => {
      for (let i = 0; i < s.syncs; i++) ctx.emit({ hops: ['sync', 'pg'], color: COLORS.request, tag: i === 0 ? 'INSERT ... ON CONFLICT' : undefined, delay: i * 0.25 })
      ctx.log('sync', `${s.syncs} syncs upsert the same ${PGLOCKS_ROWS} entries; rows ${s.order === 'sorted' ? 'sorted by key' : 'in Go map order'}`, 'info')
      ctx.log('sync', `sync 1 locks rows in the order ${plan.join(', ')}`, 'info')
    },
    (ctx) => {
      if (d) {
        ctx.emit({ hops: ['pg', 'detector'], color: COLORS.miss, tag: `wait, check at ${s.timeout} ms` })
        ctx.log('pg', `pid ${pid(d.victim)} waits for row ${d.victimRow}, held by pid ${pid(d.other)}`, 'warn')
        ctx.log('pg', `pid ${pid(d.other)} waits for row ${d.otherRow}, held by pid ${pid(d.victim)}: a cycle`, 'warn')
      } else if (s.syncs > 1) {
        ctx.emit({ hops: ['pg', 'detector'], color: COLORS.miss, tag: 'wait in the queue' })
        ctx.log('pg', 'a later sync waits for row 1, held by the first: same order, no cycle', 'info')
      } else {
        ctx.emit({ hops: ['sync', 'pg'], color: COLORS.hit, tag: 'no other sync', back: true })
        ctx.log('pg', 'one sync alone never waits', 'ok')
      }
    },
    (ctx) => {
      if (d) {
        ctx.emit({ hops: ['detector', 'pg'], color: COLORS.error, tag: 'cycle: cancel my request' })
        ctx.emit({ hops: ['pg', 'sync'], color: COLORS.error, tag: 'ERROR 40P01', delay: 0.3 })
        ctx.emit({ hops: ['pg', 'log'], color: COLORS.miss, tag: 'deadlock detected', delay: 0.5 })
        ctx.log('detector', `pid ${pid(d.victim)} ran its check after ${d.waitedMs} ms and found itself in the cycle`, 'err')
        ctx.log('log', `LOG:  process ${pid(d.victim)} detected deadlock while waiting for ShareLock on transaction ${1000 + d.other} after ${d.waitedMs}.000 ms`, 'warn')
        ctx.log('log', 'ERROR:  deadlock detected', 'err')
        ctx.log('log', `DETAIL:  Process ${pid(d.victim)} waits for ShareLock on transaction ${1000 + d.other}; blocked by process ${pid(d.other)}.`, 'err')
        ctx.log('log', `        Process ${pid(d.other)} waits for ShareLock on transaction ${1000 + d.victim}; blocked by process ${pid(d.victim)}.`, 'err')
      } else if (o.needless) {
        ctx.emit({ hops: ['detector', 'pg'], color: COLORS.hit, tag: 'no cycle: keep waiting' })
        ctx.emit({ hops: ['pg', 'log'], color: COLORS.miss, tag: 'still waiting', delay: 0.3 })
        ctx.log('detector', `a wait passed deadlock_timeout (${s.timeout} ms): check found no cycle`, 'info')
        ctx.log('log', `LOG:  process ${pid(s.syncs - 1)} still waiting for ShareLock on transaction ${1000} after ${s.timeout}.000 ms`, 'warn')
      } else {
        ctx.emit({ hops: ['pg', 'sync'], color: COLORS.hit, tag: 'locks granted in turn' })
        ctx.log('detector', `no wait reached deadlock_timeout (${s.timeout} ms): no check ran`, 'ok')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['sync', 'pg'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
      ctx.log('sync', `${o.committed} of ${o.runs} syncs committed in ${o.rounds} rounds; ${o.aborted} aborted by a deadlock`, o.aborted ? 'warn' : 'ok')
      if (o.aborted) ctx.log('sync', 'the aborted syncs are retried later', 'info')
    },
    () => {},
  ]
}

/** One step per cycle: the upserts, the wait, the check, the commits; then a pause. */
export function pglocksCycle(round: number, ctx: SimContext) {
  const steps = pglocksSteps(pglocksParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pglocksStats(ctx: SimContext): Stat[] {
  const o = pglocksOutcome(pglocksParams(ctx.params))
  return [
    { node: 'sync', label: 'Syncs committed', value: `${o.committed} of ${o.runs}`, num: o.committed, tone: o.aborted ? 'bad' : 'good' },
    { node: 'sync', label: 'Slowest sync', value: `${o.slowest} ms`, num: o.slowest },
    { node: 'pg', label: 'Deadlocks', value: String(o.deadlocks), num: o.deadlocks, tone: o.deadlocks ? 'bad' : 'good' },
    { node: 'pg', label: 'Longest lock wait', value: `${o.longestWait} ms`, num: o.longestWait },
    { node: 'detector', label: 'Stuck in a deadlock', value: `${o.stuck} ms`, num: o.stuck, tone: o.stuck ? 'bad' : 'neutral' },
    { node: 'detector', label: 'Deadlock checks run', value: String(o.checks), num: o.checks },
    { node: 'detector', label: 'Checks with no cycle', value: String(o.needless), num: o.needless },
    { node: 'log', label: 'Lock waits logged', value: String(o.logged), num: o.logged },
  ]
}

export function pglocksConfig(ctx: SimContext): ConfigFile[] {
  const s = pglocksParams(ctx.params)
  const o = pglocksOutcome(s)
  const plan = pglocksPlan(s.order, 0, 0).rows
  const files: ConfigFile[] = [
    {
      node: 'detector',
      path: 'postgresql.conf',
      text: [
        `deadlock_timeout = ${s.timeout}ms${s.timeout === 1000 ? '      # the default, 1s' : '      # default 1s'}`,
        'log_lock_waits = on            # the default',
        '#lock_timeout = 0              # off by default',
      ].join('\n'),
    },
    {
      node: 'sync',
      path: 'catalog sync (sketch of the upsert)',
      text: [
        'INSERT INTO catalog_entries (id, name, ...)',
        `VALUES ${plan.map((r) => `(${r}, ...)`).join(', ')}`,
        'ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, ...;',
        `-- rows ${s.order === 'sorted' ? 'sorted by id: every sync locks 1, 2, 3 ...' : 'in Go map order: a new order every time'}`,
      ].join('\n'),
    },
    {
      node: 'pg',
      path: 'this example',
      text: [
        `${PGLOCKS_ROWS} existing entries, ${PGLOCKS_ROW_MS} ms per row lock, ${PGLOCKS_HOLD_MS} ms more work before COMMIT`,
        `${s.syncs} syncs per round, each starting in the first ${PGLOCKS_START_SPREAD_MS} ms; ${PGLOCKS_ROUNDS} rounds`,
        `deadlocks: ${o.deadlocks}; victims that were the first to wait: ${o.firstWaiterVictims}`,
      ].join('\n'),
    },
  ]
  return files
}
