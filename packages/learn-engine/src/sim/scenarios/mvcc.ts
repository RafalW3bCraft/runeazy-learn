import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── MVCC: row versions, snapshots and the VACUUM cutoff ──
//
// PostgreSQL 19 docs 13.2 Transaction Isolation, 5.6 System Columns, 9.28 (snapshot components), 24.1 Routine
// Vacuuming, 67.1 Transaction IDs; REL_19_STABLE heapam_visibility.c (HeapTupleSatisfiesMVCC), procarray.c
// (GetSnapshotData), snapmgr.c (GetTransactionSnapshot, SnapshotResetXmin), vacuumlazy.c and pruneheap.c.
// stock id 1 holds qty 500, written long ago (xmin 812). A stock report opens a transaction and reads qty; its first
// statement takes the snapshot 1000:1000: (xmin:xmax:xip_list). Then `orders` checkouts each run
// UPDATE stock SET qty = qty - 1 WHERE id = 1 and commit, getting xids 1000, 1001, ...; each update writes a new row
// version whose xmin is its xid and sets the old version's xmax. With `open`, one more checkout has updated and not
// committed: its version is invisible to everyone else, and its xmax on the latest committed version does not count.
// The report reads again. READ COMMITTED takes a new snapshot per statement and sees every committed checkout;
// REPEATABLE READ keeps its first snapshot and still sees 500. Then VACUUM runs while the report is still open. Its
// removable cutoff is the oldest xmin or running xid of any backend: a REPEATABLE READ report keeps xmin 1000 (its
// transaction snapshot stays registered), so every version deleted by xid 1000 or later is dead but not yet
// removable; a READ COMMITTED report between statements holds no snapshot, so they are removed. Read-only
// transactions never get an xid. VACUUM VERBOSE counts a version an open transaction is deleting as remaining, and
// one it is inserting not at all. HOT pruning is left out; the xids are this example's.

export type MvccIso = 'rc' | 'rr'
export interface MvccSetup { iso: MvccIso; orders: number; open: boolean }

export const MVCC_START = 500
export const MVCC_FIRST_XID = 1000
const OLD_XMIN = 812
const ISO_NAME: Record<MvccIso, string> = { rc: 'READ COMMITTED', rr: 'REPEATABLE READ' }

export function mvccParams(params: Params): MvccSetup {
  return { iso: p(params, 'iso', 'rc') as MvccIso, orders: Number(p(params, 'orders', 3)), open: Boolean(p(params, 'open', false)) }
}

export function mvccOutcome(s: MvccSetup) {
  const rr = s.iso === 'rr'
  const k = s.orders
  const open = s.open ? 1 : 0
  const nextXid = MVCC_FIRST_XID + k + open
  const second = rr ? MVCC_START : MVCC_START - k
  const versions = 1 + k + open
  const kept = rr ? k : 0
  const removed = rr ? 0 : k
  // the oldest xmin of any backend: the report's snapshot under REPEATABLE READ; otherwise the open checkout's xid,
  // or the next xid when nothing is running
  const cutoff = rr ? MVCC_FIRST_XID : MVCC_FIRST_XID + k
  return {
    rr, k, open, nextXid, second, versions, kept, removed, cutoff,
    remain: 1 + kept,
    age: nextXid - cutoff,
    first: `${MVCC_FIRST_XID}:${MVCC_FIRST_XID}:`,
    snapshot: rr ? `${MVCC_FIRST_XID}:${MVCC_FIRST_XID}:` : `${MVCC_FIRST_XID + k}:${MVCC_FIRST_XID + k}:`,
  }
}

type Step = (ctx: SimContext) => void

function mvccSteps(s: MvccSetup): Step[] {
  const o = mvccOutcome(s)
  const steps: Step[] = [
    (ctx) => {
      ctx.emit({ hops: ['report', 'pg'], color: COLORS.sync, tag: 'BEGIN; SELECT qty', back: true, backColor: COLORS.hit, backTag: String(MVCC_START) })
      ctx.log('report', `BEGIN ISOLATION LEVEL ${ISO_NAME[s.iso]}; SELECT qty FROM stock WHERE id = 1;  -> ${MVCC_START}  (snapshot ${o.first})`, 'info')
    },
    (ctx) => {
      const shown = Math.min(o.k, 5)
      for (let i = 0; i < shown; i++) ctx.emit({ hops: ['checkout', 'pg'], color: COLORS.request, tag: i < 2 ? `xid ${MVCC_FIRST_XID + i} COMMIT` : undefined, delay: i * 0.3 })
      if (!o.k) ctx.log('checkout', 'no orders while the report is open', 'info')
      for (let i = 0; i < Math.min(o.k, 2); i++) ctx.log('checkout', `xid ${MVCC_FIRST_XID + i}: UPDATE stock SET qty = qty - 1 WHERE id = 1; COMMIT;  -> version xmin ${MVCC_FIRST_XID + i}, qty ${MVCC_START - i - 1}`, 'ok')
      if (o.k > 2) ctx.log('checkout', `${o.k} checkouts committed, xids ${MVCC_FIRST_XID} to ${MVCC_FIRST_XID + o.k - 1}: ${o.k} new versions, qty ${MVCC_START - o.k}`, 'ok')
    },
  ]
  if (o.open) {
    steps.push((ctx) => {
      ctx.emit({ hops: ['checkout', 'pg'], color: COLORS.miss, tag: `xid ${MVCC_FIRST_XID + o.k} open` })
      ctx.log('checkout', `xid ${MVCC_FIRST_XID + o.k}: UPDATE stock SET qty = qty - 1 WHERE id = 1;  -> qty ${MVCC_START - o.k - 1}, not committed yet`, 'warn')
    })
  }
  steps.push(
    (ctx) => {
      ctx.emit({ hops: ['report', 'pg'], color: COLORS.sync, tag: 'SELECT qty', back: true, backColor: o.rr ? COLORS.miss : COLORS.hit, backTag: String(o.second) })
      ctx.log('report', o.rr
        ? `SELECT qty FROM stock WHERE id = 1;  -> ${o.second}  (same snapshot ${o.first})`
        : `SELECT qty FROM stock WHERE id = 1;  -> ${o.second}  (new snapshot ${o.snapshot})`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['vacuum', 'pg'], color: COLORS.request, tag: 'VACUUM VERBOSE stock', back: true, backColor: o.kept ? COLORS.miss : COLORS.hit, backTag: o.kept ? `${o.kept} kept` : `${o.removed} removed` })
      ctx.log('vacuum', 'INFO:  finished vacuuming "shop.public.stock": index scans: 0', 'info')
      ctx.log('vacuum', `tuples: ${o.removed} removed, ${o.remain} remain, ${o.kept} are dead but not yet removable`, o.kept ? 'warn' : 'ok')
      ctx.log('vacuum', `removable cutoff: ${o.cutoff}, which was ${o.age} XIDs old when operation ended`, o.kept ? 'warn' : 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['report', 'pg'], color: COLORS.sync, tag: 'COMMIT' })
      ctx.log('report', o.kept ? `COMMIT;  the next VACUUM can remove the ${o.kept} dead versions` : 'COMMIT;', 'info')
    },
    () => {},
  )
  return steps
}

/** One step per cycle: the report's first read, the checkouts, its second read, VACUUM, COMMIT; then a pause. */
export function mvccCycle(round: number, ctx: SimContext) {
  const steps = mvccSteps(mvccParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function mvccStats(ctx: SimContext): Stat[] {
  const o = mvccOutcome(mvccParams(ctx.params))
  return [
    { node: 'report', label: 'Second read', value: String(o.second), num: o.second },
    { node: 'report', label: 'Report snapshot', value: o.snapshot },
    { node: 'pg', label: 'Row versions', value: String(o.versions), num: o.versions },
    { node: 'vacuum', label: 'Dead, not yet removable', value: String(o.kept), num: o.kept, tone: o.kept ? 'bad' : 'good' },
    { node: 'vacuum', label: 'Removed by VACUUM', value: String(o.removed), num: o.removed },
    { node: 'vacuum', label: 'Removable cutoff', value: String(o.cutoff), num: o.cutoff },
  ]
}

export function mvccConfig(ctx: SimContext): ConfigFile[] {
  const s = mvccParams(ctx.params)
  const o = mvccOutcome(s)
  const row = (lp: number, xmin: number, xmax: number | string, qty: number) =>
    `${String(lp).padEnd(4)}${String(xmin).padEnd(7)}${String(xmax).padEnd(7)}${qty}`
  const rows: string[] = []
  const all = Array.from({ length: o.versions }, (_, i) => ({
    lp: i + 1,
    xmin: i === 0 ? OLD_XMIN : MVCC_FIRST_XID + i - 1,
    xmax: i < o.versions - 1 ? MVCC_FIRST_XID + i : 0,
    qty: MVCC_START - i,
  }))
  const pick = all.length <= 6 ? all : [...all.slice(0, 3), null, ...all.slice(-2)]
  for (const v of pick) rows.push(v ? row(v.lp, v.xmin, v.xmax, v.qty) : '...')
  const activity = [
    'pid   state                backend_xid  backend_xmin',
    `4101  idle in transaction               ${o.rr ? MVCC_FIRST_XID : ''}`.trimEnd() + (o.rr ? '   (report)' : '   (report, no snapshot held)'),
  ]
  if (o.open) activity.push(`4207  idle in transaction  ${MVCC_FIRST_XID + o.k}         ${MVCC_FIRST_XID + o.k}   (open checkout)`)
  return [
    { node: 'pg', path: "heap_page_items('stock', 0), qty decoded", text: ['lp  t_xmin t_xmax qty', ...rows].join('\n') },
    { node: 'report', path: 'pg_stat_activity (while VACUUM runs)', text: activity.join('\n') },
  ]
}
