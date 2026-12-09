import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Logical decoding: replica identity, the reorder buffer's memory limit, and streaming ──
//
// PostgreSQL 19 docs 47.2 Logical Decoding Concepts, 47.6.1 pgoutput, 47.10 Streaming of Large Transactions, 29.1.1
// Replica Identity, ALTER TABLE ... REPLICA IDENTITY, 19.4 logical_decoding_work_mem, CREATE SUBSCRIPTION streaming,
// 27.2 pg_stat_replication_slots; REL_19_STABLE source: reorderbuffer.c (ReorderBufferCheckMemoryLimit,
// ReorderBufferChangeSize, ReorderBufferSerializeTXN, ReorderBufferStreamTXN), heapam.c (ExtractReplicaIdentity),
// execReplication.c (CheckCmdReplicaIdentity), worker.c (FindReplTupleInLocalRel).
// What the docs and source say: the walsender decodes WAL into per-transaction lists of changes (the reorder buffer)
// and hands a transaction to the output plugin only when its commit is decoded, so subscribers see committed
// transactions in commit order and aborted ones never. A published table needs a replica identity to publish UPDATE
// and DELETE: DEFAULT is the primary key, and without one an UPDATE fails on the publisher with "cannot update table
// ... because it does not have a replica identity and publishes updates". DEFAULT logs the old key only when a key
// column changed; FULL logs the whole old row with every UPDATE, and the subscriber finds the row with a suitable
// btree or hash index or else by a sequential scan. When the reorder buffer's memory reaches logical_decoding_work_mem
// (64MB by default), the largest transaction is serialized to disk (spill_count, spill_bytes) or, when the
// subscription streams, sent to the subscriber before its commit (stream_count, stream_bytes; the rest is streamed at
// commit). Since PostgreSQL 18 CREATE SUBSCRIPTION defaults to streaming = parallel; pgoutput itself defaults to off.
//
// The story: an archive job runs one UPDATE of `rows` thousand rows of orders (1,000,000 rows) in one transaction.
// orders is in publication shop_pub; a PostgreSQL 19 subscriber copies it through subscription shop_sub.
// Simplifications, all this example's: each row image takes 512 bytes of reorder-buffer memory, bookkeeping included
// (real sizes are sizeof(ReorderBufferChange) plus HeapTupleData plus t_len for each image); FULL adds a second image
// of the same size; the key never changes, so DEFAULT logs no old row; no other transaction is decoded at the same
// time, so each eviction takes exactly the memory limit; the subscriber's copy has no index when the publisher uses
// FULL, and a sequential scan reads half the table on average before it finds the row; network time is ignored.

export type PglogicalIdentity = 'pk' | 'nokey' | 'full'
export type PglogicalStreaming = 'off' | 'on' | 'parallel'
export interface PglogicalSetup { identity: PglogicalIdentity; rows: number; streaming: PglogicalStreaming }

/** This example's: bytes of reorder-buffer memory per row image, bookkeeping included. */
export const PGLOGICAL_IMAGE_BYTES = 512
/** logical_decoding_work_mem default, 64MB (PostgreSQL MB = 1024 * 1024 bytes). */
export const PGLOGICAL_LIMIT_MB = 64
export const PGLOGICAL_TABLE_ROWS = 1_000_000
const MB = 1024 * 1024

export function pglogicalParams(params: Params): PglogicalSetup {
  return {
    identity: p(params, 'identity', 'pk') as PglogicalIdentity,
    rows: Number(p(params, 'rows', 100)),
    streaming: p(params, 'streaming', 'off') as PglogicalStreaming,
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function pglogicalOutcome(s: PglogicalSetup) {
  const ok = s.identity !== 'nokey'
  const full = s.identity === 'full'
  const changes = ok ? s.rows * 1000 : 0
  const perChange = full ? 2 * PGLOGICAL_IMAGE_BYTES : PGLOGICAL_IMAGE_BYTES
  const bytes = changes * perChange
  const decodedMb = bytes / MB
  // times the reorder buffer reached logical_decoding_work_mem (mem_exceeded_count, new in PostgreSQL 19)
  const exceeded = Math.floor(bytes / (PGLOGICAL_LIMIT_MB * MB))
  const streams = s.streaming !== 'off'
  const spillCount = streams ? 0 : exceeded
  const spilledMb = spillCount * PGLOGICAL_LIMIT_MB
  const streamCount = streams && exceeded ? exceeded + 1 : 0
  const streamedMb = streamCount ? decodedMb : 0
  const earlyMb = streams ? exceeded * PGLOGICAL_LIMIT_MB : 0
  const afterCommitMb = decodedMb - earlyMb
  const lookup = !ok ? 0 : full ? PGLOGICAL_TABLE_ROWS / 2 : 1
  const applied = !ok
    ? 'nothing to apply'
    : !streamCount
      ? 'after COMMIT'
      : s.streaming === 'parallel' ? 'while streaming' : 'after COMMIT, from files'
  return {
    ok, full, changes, perChange, bytes,
    decodedMb: r1(decodedMb),
    exceeded, spillCount, spilledMb, streamCount,
    streamedMb: r1(streamedMb),
    earlyMb,
    afterCommitMb: r1(afterCommitMb),
    lookup, applied,
    oldRow: !ok ? 'none: UPDATE failed' : full ? 'all columns' : 'none: key unchanged',
    result: ok ? `UPDATE ${changes}` : 'ERROR: no replica identity',
  }
}

type Step = (ctx: SimContext) => void
const IDENT: Record<PglogicalIdentity, string> = { pk: 'DEFAULT (primary key id)', nokey: 'DEFAULT, but no primary key', full: 'FULL, no primary key' }

function pglogicalSteps(s: PglogicalSetup): Step[] {
  const o = pglogicalOutcome(s)
  const steps: Step[] = [
    (ctx) => {
      if (!o.ok) {
        ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'UPDATE orders', back: true, backColor: COLORS.error, backTag: 'ERROR' })
        ctx.log('app', 'ERROR:  cannot update table "orders" because it does not have a replica identity and publishes updates', 'err')
        ctx.log('app', 'HINT:  To enable updating the table, set REPLICA IDENTITY using ALTER TABLE.', 'warn')
        return
      }
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: `UPDATE ${s.rows}k rows`, back: true, backColor: COLORS.hit, backTag: o.result })
      ctx.log('app', `BEGIN; UPDATE orders SET status = 'archived' WHERE ...;  -> ${o.result}`, 'info')
      ctx.log('pg', o.full ? 'each UPDATE record carries the whole old row (REPLICA IDENTITY FULL)' : 'each UPDATE record carries the new row only: the key did not change', 'info')
    },
    (ctx) => {
      if (!o.ok) {
        ctx.log('dec', 'nothing to decode: the UPDATE failed and its transaction rolled back', 'info')
        return
      }
      ctx.emit({ hops: ['pg', 'dec'], color: COLORS.sync, tag: 'WAL', back: false })
      ctx.log('dec', `decoded ${o.changes} changes, ${o.decodedMb} MB of reorder-buffer memory (limit ${PGLOGICAL_LIMIT_MB}MB)`, o.exceeded ? 'warn' : 'info')
      if (!o.exceeded) ctx.log('dec', 'under logical_decoding_work_mem: kept in memory until COMMIT', 'ok')
      else if (o.spillCount) ctx.log('dec', `limit reached ${o.exceeded} times: ${o.spilledMb} MB serialized to pg_replslot/shop_sub/*.spill`, 'warn')
      else {
        ctx.emit({ hops: ['dec', 'sub'], color: COLORS.miss, tag: `stream ${o.earlyMb} MB before COMMIT`, delay: 0.3 })
        ctx.log('dec', `limit reached ${o.exceeded} times: ${o.earlyMb} MB streamed to the subscriber before COMMIT`, 'info')
        ctx.log('sub', s.streaming === 'parallel' ? 'parallel apply worker applies the streamed changes now' : 'apply worker writes the streamed changes to a temporary file', 'info')
      }
    },
    (ctx) => {
      if (!o.ok) {
        ctx.log('sub', 'no change arrives: the subscriber still has the old rows', 'info')
        return
      }
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['dec', 'sub'], color: COLORS.sync, tag: o.streamCount ? `stream commit, ${o.afterCommitMb} MB` : `BEGIN ... COMMIT, ${o.afterCommitMb} MB`, delay: 0.4 })
      ctx.log('dec', o.spillCount ? `COMMIT decoded: ${o.spilledMb} MB read back from disk, ${o.afterCommitMb} MB sent now` : `COMMIT decoded: ${o.afterCommitMb} MB sent now`, 'info')
    },
    (ctx) => {
      if (!o.ok) {
        ctx.log('app', `fix: ALTER TABLE orders ADD PRIMARY KEY (id), or REPLICA IDENTITY FULL`, 'info')
        return
      }
      ctx.emit({ hops: ['sub', 'dec'], color: COLORS.hit, tag: 'confirmed flush LSN' })
      ctx.log('sub', o.full
        ? `${o.changes} updates applied, each found by a sequential scan (~${o.lookup} rows read)`
        : `${o.changes} updates applied, each found through the primary key index`, o.full ? 'warn' : 'ok')
      ctx.log('sub', `applied ${o.applied}`, 'info')
    },
    () => {},
  ]
  return steps
}

/** One step per cycle: the UPDATE, decoding, the COMMIT, the apply; then a pause. */
export function pglogicalCycle(round: number, ctx: SimContext) {
  const steps = pglogicalSteps(pglogicalParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pglogicalStats(ctx: SimContext): Stat[] {
  const s = pglogicalParams(ctx.params)
  const o = pglogicalOutcome(s)
  return [
    { node: 'app', label: 'UPDATE result', value: o.ok ? o.result : 'ERROR', tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'UPDATE fails: no replica identity' },
    { node: 'app', label: 'Rows changed', value: String(o.changes), num: o.changes },
    { node: 'pg', label: 'Old row in WAL', value: o.oldRow },
    { node: 'dec', label: 'Decoded changes', value: `${o.decodedMb} MB`, num: o.decodedMb },
    { node: 'dec', label: 'Spilled to disk', value: `${o.spilledMb} MB`, num: o.spilledMb, tone: o.spilledMb ? 'bad' : 'good' },
    { node: 'dec', label: 'Streamed before COMMIT', value: `${o.earlyMb} MB`, num: o.earlyMb },
    { node: 'dec', label: 'Times over the limit', value: String(o.exceeded), num: o.exceeded },
    { node: 'sub', label: 'Received after COMMIT', value: `${o.afterCommitMb} MB`, num: o.afterCommitMb },
    { node: 'sub', label: 'Rows read per change', value: String(o.lookup), num: o.lookup, tone: o.lookup > 1 ? 'bad' : 'neutral' },
    { node: 'sub', label: 'Applied', value: o.applied },
  ]
}

export function pglogicalConfig(ctx: SimContext): ConfigFile[] {
  const s = pglogicalParams(ctx.params)
  const o = pglogicalOutcome(s)
  return [
    {
      node: 'pg',
      path: 'publisher (PostgreSQL 19)',
      text: [
        `-- orders: ${PGLOGICAL_TABLE_ROWS} rows, replica identity ${IDENT[s.identity]}`,
        s.identity === 'full' ? 'ALTER TABLE orders REPLICA IDENTITY FULL;' : s.identity === 'pk' ? 'ALTER TABLE orders ADD PRIMARY KEY (id);' : '-- no primary key, no REPLICA IDENTITY set',
        'CREATE PUBLICATION shop_pub FOR TABLE orders;',
        `SHOW logical_decoding_work_mem;   -- ${PGLOGICAL_LIMIT_MB}MB, the default`,
      ].join('\n'),
    },
    {
      node: 'dec',
      path: 'SELECT * FROM pg_stat_replication_slots',
      text: [
        'slot_name   spill_count spill_bytes  stream_count stream_bytes  mem_exceeded_count',
        `shop_sub    ${String(o.spillCount).padEnd(12)}${String(o.spilledMb * MB).padEnd(13)}${String(o.streamCount).padEnd(13)}${String(o.streamCount ? o.bytes : 0).padEnd(14)}${o.exceeded}`,
      ].join('\n'),
    },
    {
      node: 'sub',
      path: 'subscriber (PostgreSQL 19)',
      text: [
        'CREATE SUBSCRIPTION shop_sub',
        "  CONNECTION 'host=publisher dbname=shop'",
        '  PUBLICATION shop_pub',
        `  WITH (streaming = ${s.streaming});   -- default parallel since 18`,
        `-- this example: ${PGLOGICAL_IMAGE_BYTES} bytes per row image; ${o.changes} changes, ${o.decodedMb} MB`,
      ].join('\n'),
    },
  ]
}
