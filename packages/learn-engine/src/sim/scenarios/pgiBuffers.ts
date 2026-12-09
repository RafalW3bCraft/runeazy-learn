import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── 8 kB pages in shared_buffers: clock sweep, usage_count and buffer access strategy rings ──
//
// What the PostgreSQL 19 documentation and the REL_19_STABLE source say:
// - 66.6 Database Page Layout: tables and indexes are arrays of fixed-size pages, usually 8 kB; a page starts with a
//   24-byte header, then 4-byte item identifiers.
// - 19.4 Resource Consumption: shared_buffers defaults to typically 128MB; on a dedicated server with 1GB or more of
//   RAM a reasonable start is 25% of memory, and more than 40% is unlikely to work better, because PostgreSQL also
//   relies on the operating system cache. vacuum_buffer_usage_limit (default 2MB, 0 = no limit) sizes the ring of
//   VACUUM and ANALYZE and is silently capped at 1/8 of shared_buffers. effective_io_concurrency defaults to 16 and
//   io_combine_limit to 128kB (16 pages).
// - src/backend/storage/buffer/README and freelist.c (StrategyGetBuffer): a victim buffer is chosen by a clock sweep;
//   the hand passes buffers in a circle, a pinned buffer or one with a nonzero usage_count is skipped and its count
//   lowered by one, the first unpinned buffer at 0 is taken. buf_internals.h: BM_MAX_USAGE_COUNT is 5. bufmgr.c
//   (PinBuffer): a normal pin raises usage_count by one up to 5; a pin through a ring strategy only lifts 0 to 1, and a
//   page newly read into a buffer starts at 1.
// - heapam.c (initscan): a sequential scan of a table with more than NBuffers / 4 pages uses BAS_BULKREAD. freelist.c
//   (GetAccessStrategy): that ring is 256 kB plus 8 kB * io_combine_limit * effective_io_concurrency, 2304 kB with the
//   defaults, capped by the pin limit (NBuffers / number of server processes, far above 288 pages here); BAS_VACUUM
//   uses vacuum_buffer_usage_limit; every ring is capped at NBuffers / 8 (GetAccessStrategyWithSize).
//   GetBufferFromRing reuses a ring buffer only while its usage_count is 0 or 1.
// - README and StrategyRejectBuffer: in a bulkread ring, a buffer that was dirtied and needs a WAL flush before it can
//   be written is dropped from the ring and replaced through the normal clock sweep, so a scan that modifies every
//   page (a bulk UPDATE) degrades to the normal strategy. VACUUM keeps dirty buffers in its ring and flushes WAL.
//
// The story (all sizes are this example's): a server with 16 GB of RAM runs a shop. Its queries read a hot set of
// 512 MB (the orders index and recent orders, 90% of reads), a warm set of 3584 MB (older orders and customers, 9% of
// reads) and other pages never cached (1%). shared_buffers holds the hot set first, then as much of the warm set as
// fits; a pool larger than both keeps the rest unused. A nightly job then reads the `events` table once: a SELECT
// count(*), an UPDATE of every row, or a VACUUM.
// Simplifications: hot pages are read far more often than the clock hand comes round, so their usage_count never
// reaches 0 and the job never takes them; a warm page is read so rarely that it is at 0 or 1 when the hand arrives, so
// the job takes unused buffers first, then one warm page per page it needs, in the order the hand reaches them (the
// real sweep may need a few laps of lowering counts first). The UPDATE fits every new row version on the same page
// (fillfactor 50, a column without an index); the SELECT finds hint bits already set, so it dirties nothing; VACUUM
// reads every page and indexes are left out. The ring's own few MB and the operating system page cache are not
// counted in the hit ratio: a miss here is a read from the kernel, which may still come from its page cache.

export type PgbuffersJob = 'select' | 'update' | 'vacuum'
export interface PgbuffersSetup { job: PgbuffersJob; table: number; sb: number }

/** 8 kB pages per GB. */
export const PGB_PAGES_PER_GB = 131_072
export const PGB_HOT_MB = 512
export const PGB_WARM_MB = 3584
/** Shares of the app's reads: hot, warm; the remaining 1% are never cached. */
export const PGB_HOT_SHARE = 90
export const PGB_WARM_SHARE = 9
/** BAS_BULKREAD ring with the defaults: 256 kB + 8 kB * 16 * 16. */
export const PGB_BULKREAD_KB = 256 + 8 * 16 * 16
/** vacuum_buffer_usage_limit default. */
export const PGB_VACUUM_KB = 2048

const JOB_SQL: Record<PgbuffersJob, string> = {
  select: 'SELECT count(*) FROM events;',
  update: 'UPDATE events SET processed = true;',
  vacuum: 'VACUUM events;',
}

export function pgbuffersParams(params: Params): PgbuffersSetup {
  return {
    job: p(params, 'job', 'select') as PgbuffersJob,
    table: Number(p(params, 'table', 2)),
    sb: Number(p(params, 'sb', 4)),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function pgbuffersOutcome(s: PgbuffersSetup) {
  const poolMb = s.sb * 1024
  const tableMb = s.table * 1024
  const nbuffers = s.sb * PGB_PAGES_PER_GB
  const tablePages = Math.round(s.table * PGB_PAGES_PER_GB)
  const threshold = nbuffers / 4
  const big = tablePages > threshold
  const hotMb = Math.min(PGB_HOT_MB, poolMb)
  const warmMb = Math.min(PGB_WARM_MB, poolMb - hotMb)
  const unusedMb = poolMb - hotMb - warmMb
  // the strategy the job ends up with
  let strategy: 'bulkread' | 'vacuum' | 'normal'
  let ringKb = 0
  if (s.job === 'vacuum') {
    strategy = 'vacuum'
    ringKb = Math.min(PGB_VACUUM_KB, (nbuffers / 8) * 8)
  } else if (s.job === 'select' && big) {
    strategy = 'bulkread'
    ringKb = Math.min(PGB_BULKREAD_KB, (nbuffers / 8) * 8)
  } else {
    strategy = 'normal'
  }
  const ringPages = ringKb / 8
  const degraded = s.job === 'update' && big
  const jobMb = strategy === 'normal' ? Math.min(tableMb, poolMb - hotMb) : ringKb / 1024
  const evictedMb = strategy === 'normal' ? Math.min(warmMb, Math.max(0, tableMb - unusedMb)) : 0
  const keptMb = warmMb - evictedMb
  const before = r1(PGB_HOT_SHARE + (PGB_WARM_SHARE * warmMb) / PGB_WARM_MB)
  const after = r1(PGB_HOT_SHARE + (PGB_WARM_SHARE * keptMb) / PGB_WARM_MB)
  const label = strategy === 'bulkread' ? `bulkread ring, ${ringKb} kB`
    : strategy === 'vacuum' ? `vacuum ring, ${ringKb} kB`
    : degraded ? 'normal: ring dirtied'
    : s.job === 'update' ? 'normal clock sweep'
    : 'normal: under NBuffers / 4'
  return {
    poolMb, tableMb, nbuffers, tablePages, threshold, big, hotMb, warmMb, unusedMb,
    strategy, degraded, ringKb, ringPages, label,
    jobMb: r1(jobMb * 100) / 100,
    evictedMb, keptMb, evictedPages: evictedMb * 128,
    before, after,
    missesBefore: Math.round((100 - before) * 100),
    missesAfter: Math.round((100 - after) * 100),
    /** pg_stat_io for the job's reads: evictions to fill the ring, then reuses (bulkread and vacuum contexts). */
    reuses: strategy === 'normal' ? 0 : Math.max(0, tablePages - ringPages),
  }
}

type Step = (ctx: SimContext) => void

const mb = (n: number) => (n >= 1024 && n % 1024 === 0 ? `${n / 1024} GB` : `${n} MB`)

function pgbuffersSteps(s: PgbuffersSetup): Step[] {
  const o = pgbuffersOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'pool'], color: COLORS.request, tag: 'orders index', back: true, backColor: COLORS.hit, backTag: 'hit' })
      ctx.emit({ hops: ['app', 'pool'], color: COLORS.request, tag: 'old order', back: true, backColor: COLORS.hit, backTag: 'hit', delay: 0.4 })
      ctx.log('pool', `shared_buffers = ${s.sb}GB: ${o.nbuffers} buffers of 8 kB`, 'info')
      ctx.log('pool', `cached: hot ${mb(o.hotMb)}, warm ${mb(o.warmMb)} of ${mb(PGB_WARM_MB)}${o.unusedMb ? `, unused ${mb(o.unusedMb)}` : ''}`, 'info')
      ctx.log('app', `hit ratio before the job: ${o.before.toFixed(1)}%`, 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['job', 'pool'], color: COLORS.sync, tag: JOB_SQL[s.job] })
      ctx.log('job', JOB_SQL[s.job], 'info')
      if (s.job === 'vacuum') ctx.log('job', `BAS_VACUUM: vacuum_buffer_usage_limit = 2MB, ring of ${o.ringPages} buffers`, 'ok')
      else if (o.big) ctx.log('job', `events: ${o.tablePages} pages > NBuffers / 4 = ${o.threshold}: BAS_BULKREAD ring of ${PGB_BULKREAD_KB / 8} buffers`, s.job === 'select' ? 'ok' : 'info')
      else ctx.log('job', `events: ${o.tablePages} pages, not more than NBuffers / 4 = ${o.threshold}: no ring, normal clock sweep`, 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['job', 'pool', 'disk'], color: COLORS.miss, tag: 'read events pages' })
      ctx.emit({ hops: ['job', 'pool', 'disk'], color: COLORS.miss, delay: 0.3 })
      if (o.strategy !== 'normal') {
        ctx.log('job', `${o.tablePages} pages read through ${o.ringPages} buffers: ${o.reuses} reuses`, 'ok')
        if (s.job === 'vacuum') ctx.log('job', 'dirty ring buffers stay in the ring: VACUUM flushes WAL, then writes them', 'info')
      } else if (o.degraded) {
        ctx.log('job', 'every ring buffer is dirtied and needs a WAL flush: StrategyRejectBuffer drops it from the ring', 'warn')
        ctx.log('job', `the replacements come from the clock sweep: ${mb(o.jobMb)} of the pool now holds events pages`, 'warn')
      } else {
        ctx.log('job', `clock sweep: ${mb(o.jobMb)} of the pool now holds events pages at usage_count 1`, o.evictedMb ? 'warn' : 'info')
      }
      if (o.evictedMb) ctx.log('pool', `${o.evictedPages} warm pages evicted (${mb(o.evictedMb)}); hot pages stay at usage_count 5`, 'err')
      else ctx.log('pool', 'no warm page evicted; hot pages stay at usage_count 5', 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['app', 'pool'], color: COLORS.request, tag: 'orders index', back: true, backColor: COLORS.hit, backTag: 'hit' })
      if (o.evictedMb) {
        ctx.emit({ hops: ['app', 'pool', 'disk'], color: COLORS.miss, tag: 'old order: miss', delay: 0.4 })
        ctx.log('app', `old orders and customers read from the kernel again: ${o.missesAfter} misses per 10000 reads`, 'warn')
      } else {
        ctx.emit({ hops: ['app', 'pool'], color: COLORS.request, tag: 'old order', back: true, backColor: COLORS.hit, backTag: 'hit', delay: 0.4 })
      }
      ctx.log('app', `hit ratio after the job: ${o.after.toFixed(1)}%`, o.after < o.before ? 'err' : 'ok')
    },
    () => {},
  ]
}

/** One step per cycle: the app's reads, the job's strategy, the job's pages, the app's reads afterwards; a pause. */
export function pgbuffersCycle(round: number, ctx: SimContext) {
  const steps = pgbuffersSteps(pgbuffersParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgbuffersStats(ctx: SimContext): Stat[] {
  const o = pgbuffersOutcome(pgbuffersParams(ctx.params))
  const worse = o.after < o.before
  return [
    { node: 'app', label: 'Hit ratio after job', value: `${o.after.toFixed(1)}%`, num: o.after, tone: worse ? 'bad' : 'good' },
    { node: 'app', label: 'Hit ratio before job', value: `${o.before.toFixed(1)}%`, num: o.before },
    { node: 'app', label: 'Misses per 10000 reads', value: String(o.missesAfter), num: o.missesAfter, tone: worse ? 'bad' : 'neutral' },
    { node: 'job', label: 'Buffer strategy', value: o.label, tone: o.strategy === 'normal' ? 'bad' : 'good' },
    { node: 'job', label: 'Buffers the job fills', value: `${o.jobMb} MB`, num: o.jobMb },
    { node: 'pool', label: 'Warm pages evicted', value: `${o.evictedMb} MB`, num: o.evictedMb, tone: o.evictedMb ? 'bad' : 'good', failure: o.evictedMb ? 'The job evicted warm pages' : undefined },
    { node: 'pool', label: 'Hot pages evicted', value: '0 MB', num: 0, tone: 'good' },
    { node: 'pool', label: 'Buffers (NBuffers)', value: String(o.nbuffers), num: o.nbuffers },
    { node: 'disk', label: 'Table pages', value: String(o.tablePages), num: o.tablePages },
    { node: 'disk', label: 'Ring threshold, pages', value: String(o.threshold), num: o.threshold },
  ]
}

export function pgbuffersConfig(ctx: SimContext): ConfigFile[] {
  const s = pgbuffersParams(ctx.params)
  const o = pgbuffersOutcome(s)
  const pad = (a: string, n: number) => a.padEnd(n)
  const rows = [
    [`orders_pkey, orders (hot)`, o.hotMb * 128],
    [`orders, customers (warm)`, o.keptMb * 128],
    ['events', Math.round(o.jobMb * 128)],
  ].filter(([, n]) => Number(n) > 0)
  if (o.unusedMb - Math.max(0, o.strategy === 'normal' ? Math.min(o.tableMb, o.unusedMb) : 0) > 0) {
    rows.push(['(unused)', (o.unusedMb - (o.strategy === 'normal' ? Math.min(o.tableMb, o.unusedMb) : 0)) * 128])
  }
  const ctxName = o.strategy === 'normal' ? 'normal' : o.strategy
  return [
    {
      node: 'pool',
      path: 'pg_buffercache after the job, by relation',
      text: [pad('relation', 28) + 'buffers', ...rows.map(([r, n]) => pad(String(r), 28) + String(n))].join('\n'),
    },
    {
      node: 'job',
      path: 'postgresql.conf (this example)',
      text: [
        `shared_buffers = ${s.sb}GB            # ${o.nbuffers} buffers`,
        'vacuum_buffer_usage_limit = 2MB   # the default',
        'effective_io_concurrency = 16     # the default',
        'io_combine_limit = 128kB          # the default, 16 pages',
      ].join('\n'),
    },
    {
      node: 'disk',
      path: "pg_stat_io for the job's backend (approximate)",
      text: [
        'context    reads    evictions  reuses',
        `${pad(ctxName, 11)}${pad(String(o.tablePages), 9)}${pad(String(o.strategy === 'normal' ? o.evictedPages : o.ringPages), 11)}${o.strategy === 'normal' ? 'NULL' : o.reuses}`,
      ].join('\n'),
    },
  ]
}
