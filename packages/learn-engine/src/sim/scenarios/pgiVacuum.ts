import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── VACUUM and autovacuum: the forced freeze vacuum, its cost-based delay, the failsafe and the XID stop limit ──
//
// PostgreSQL 19 docs, 24.1.5 Preventing Transaction ID Wraparound Failures: XIDs are 32 bits and compared modulo
// 2^32, so a row version must be frozen within two billion transactions; autovacuum is forced on any table whose
// pg_class.relfrozenxid is older than autovacuum_freeze_max_age (default 200 million, 19.10.1), even with autovacuum
// off; warnings start when the oldest XID is 100 million from wraparound, and the server refuses to assign new XIDs
// once fewer than three million are left (only read-only transactions start; VACUUM still runs). 24.1.6: the dead-row
// trigger is Minimum(autovacuum_vacuum_max_threshold, autovacuum_vacuum_threshold + autovacuum_vacuum_scale_factor *
// reltuples) with defaults 100,000,000, 50 and 0.2; a wraparound autovacuum is not interrupted by lock conflicts.
// 19.10.2 Cost-based Vacuum Delay: after costs reach vacuum_cost_limit (200) the worker sleeps for the cost delay;
// vacuum_cost_page_miss is 2 and vacuum_cost_page_dirty 20; autovacuum_vacuum_cost_delay defaults to 2 ms (20 ms in
// PostgreSQL 11 and older). 19.10.4: vacuum_failsafe_age, 1.6 billion: VACUUM stops applying the cost delay and skips
// index vacuuming. REL_19_STABLE source: varsup.c SetTransactionIdLimit (xidWrapLimit = oldest + (MaxTransactionId >> 1),
// xidStopLimit = wrap - 3000000, xidWarnLimit = wrap - 100000000), vacuumlazy.c (failsafe checked every 4 GB of
// scanned pages, VacuumCostActive = false once it triggers), vacuum.c vacuum_delay_point.
// PostgreSQL 13 docs, for the older server: no vacuum_failsafe_age (added in 14), no autovacuum_vacuum_max_threshold
// (added in 18), vacuum_cost_page_miss 10, warnings at eleven million and the stop at one million transactions left.
//
// The story: an append-and-update `events` table has never had a vacuum that advanced its relfrozenxid, so when its
// age reaches 200 million the launcher sends an autovacuum worker to freeze it, while the application keeps using
// XIDs. Simplifications, all this example's: 5000 XIDs a second, steady; 8 kB pages (131072 per GB); every page is
// read from disk and dirtied by freezing, so each costs page_miss + page_dirty; one worker, so no cost balancing;
// the disk moves 25600 pages a second (200 MB/s), which is also the unthrottled speed; time per page is the sleep
// share plus the disk time; index vacuuming, WAL and the 4x cap on one sleep are left out; 60 rows per page for
// reltuples. When the stop limit is reached no more XIDs are used, so the age stays there until VACUUM finishes.

export type PgvacuumVersion = 'pg19' | 'pg13'
export interface PgvacuumSetup { size: number; delay: number; ver: PgvacuumVersion }

export const PGVAC_PAGES_PER_GB = 131_072
export const PGVAC_XIDS_PER_S = 5000
export const PGVAC_DISK_PAGES_PER_S = 25_600
export const PGVAC_COST_LIMIT = 200
export const PGVAC_FREEZE_MAX_AGE = 200_000_000
export const PGVAC_FAILSAFE_AGE = 1_600_000_000
/** vacuumlazy.c FAILSAFE_EVERY_PAGES: 4 GB of 8 kB pages. */
export const PGVAC_FAILSAFE_EVERY = 524_288
/** varsup.c: MaxTransactionId >> 1, the distance from the oldest XID to wraparound. */
export const PGVAC_WRAP = 2_147_483_647
const ROWS_PER_PAGE = 60

const VERSION = {
  pg19: { name: 'PostgreSQL 19', pageMiss: 2, stop: 3_000_000, warn: 100_000_000, failsafe: true, maxThreshold: 100_000_000 },
  pg13: { name: 'PostgreSQL 13', pageMiss: 10, stop: 1_000_000, warn: 11_000_000, failsafe: false, maxThreshold: null },
} as const

export function pgvacuumParams(params: Params): PgvacuumSetup {
  return {
    size: Number(p(params, 'size', 1000)),
    delay: Number(p(params, 'delay', 2)),
    ver: (p(params, 'ver', 'pg19') === 'pg13' ? 'pg13' : 'pg19') as PgvacuumVersion,
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10
const millions = (n: number) => Math.round(n / 1_000_000)

export function pgvacuumOutcome(s: PgvacuumSetup) {
  const v = VERSION[s.ver]
  const pages = s.size * PGVAC_PAGES_PER_GB
  const costPerPage = v.pageMiss + 20
  const secondsPerPage = (costPerPage / PGVAC_COST_LIMIT) * (s.delay / 1000) + 1 / PGVAC_DISK_PAGES_PER_S
  const speed = 1 / secondsPerPage
  const fast = PGVAC_DISK_PAGES_PER_S
  const stopAge = PGVAC_WRAP - v.stop
  const warnAge = PGVAC_WRAP - v.warn
  const tStop = (stopAge - PGVAC_FREEZE_MAX_AGE) / PGVAC_XIDS_PER_S

  // The failsafe is checked each time another 4 GB of pages has been scanned.
  let seconds = pages / speed
  let failsafeAt: number | null = null
  if (v.failsafe) {
    const tCross = (PGVAC_FAILSAFE_AGE - PGVAC_FREEZE_MAX_AGE) / PGVAC_XIDS_PER_S
    const scanned = speed * tCross
    if (scanned < pages) {
      const check = Math.ceil(scanned / PGVAC_FAILSAFE_EVERY) * PGVAC_FAILSAFE_EVERY
      if (check < pages) {
        const tCheck = check / speed
        failsafeAt = PGVAC_FREEZE_MAX_AGE + PGVAC_XIDS_PER_S * tCheck
        seconds = tCheck + (pages - check) / fast
      }
    }
  }
  const refusedSeconds = Math.max(0, seconds - tStop)
  const peakAge = Math.min(stopAge, PGVAC_FREEZE_MAX_AGE + PGVAC_XIDS_PER_S * seconds)
  const reltuples = pages * ROWS_PER_PAGE
  const formula = 50 + 0.2 * reltuples
  const trigger = v.maxThreshold === null ? formula : Math.min(v.maxThreshold, formula)
  return {
    version: v.name,
    pages,
    costPerPage,
    speed: Math.round(speed),
    mbPerS: round1(speed / 128),
    hours: round1(seconds / 3600),
    seconds: Math.round(seconds),
    failsafe: failsafeAt !== null,
    failsafeAt: failsafeAt === null ? null : millions(failsafeAt),
    hasFailsafe: v.failsafe,
    refusedHours: round1(refusedSeconds / 3600),
    refused: refusedSeconds > 0,
    stopAt: millions(stopAge),
    stopHours: round1(tStop / 3600),
    warnAt: millions(warnAge),
    warned: peakAge >= warnAge,
    peak: millions(peakAge),
    left: millions(PGVAC_WRAP - peakAge),
    trigger: millions(trigger),
    capped: v.maxThreshold !== null && formula > v.maxThreshold,
  }
}

type Step = (ctx: SimContext) => void

function pgvacuumSteps(s: PgvacuumSetup): Step[] {
  const o = pgvacuumOutcome(s)
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'events'], color: COLORS.request, tag: 'INSERT, UPDATE', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['app', 'xid'], color: COLORS.request, tag: `${PGVAC_XIDS_PER_S} new XIDs/s`, delay: 0.3 })
      ctx.log('app', `each write transaction takes the next XID: ${PGVAC_XIDS_PER_S} a second`, 'info')
      ctx.log('xid', 'age(relfrozenxid) of events reaches 200000000', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['xid', 'launcher'], color: COLORS.sync, tag: 'age 200 million' })
      ctx.emit({ hops: ['launcher', 'worker'], color: COLORS.request, tag: 'freeze events', delay: 0.5 })
      ctx.log('launcher', 'age(relfrozenxid) > autovacuum_freeze_max_age (200000000): vacuum forced', 'warn')
      ctx.log('worker', 'autovacuum: VACUUM public.events (to prevent wraparound)', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['worker', 'events'], color: COLORS.sync, tag: `${o.mbPerS} MB/s`, back: true, backColor: COLORS.sync })
      ctx.log('worker', s.delay > 0
        ? `cost ${o.costPerPage} per page, limit 200: sleep ${s.delay} ms every ~${Math.floor(200 / o.costPerPage)} pages, ${o.speed} pages/s`
        : `cost delay 0: no sleeps, ${o.speed} pages/s, as fast as the disk`, s.delay >= 10 ? 'warn' : 'info')
      ctx.log('events', `${o.pages} pages to scan and freeze`, 'info')
    },
    (ctx) => {
      if (o.failsafe) {
        ctx.emit({ hops: ['worker', 'events'], color: COLORS.miss, tag: 'failsafe: no more sleeps' })
        ctx.log('worker', `age ${o.failsafeAt} million > vacuum_failsafe_age: bypassing nonessential maintenance`, 'warn')
        ctx.log('worker', 'cost delay off, index vacuuming skipped', 'info')
      } else if (o.refused) {
        ctx.emit({ hops: ['app', 'xid'], color: COLORS.request, tag: 'new XID', back: true, backColor: COLORS.error, backTag: 'refused' })
        ctx.log('xid', `age ${o.stopAt} million: ${s.ver === 'pg13' ? 'one million' : 'three million'} XIDs left`, 'err')
        ctx.log('app', 'ERROR: database is not accepting commands that assign new transaction IDs to avoid wraparound data loss', 'err')
      } else {
        ctx.emit({ hops: ['worker', 'events'], color: COLORS.sync, tag: 'freezing', back: true, backColor: COLORS.sync })
        ctx.log('worker', o.hasFailsafe ? `finished before age 1.6 billion: failsafe not needed` : 'no failsafe in PostgreSQL 13: the cost delay stays on', 'info')
      }
    },
    (ctx) => {
      ctx.emit({ hops: ['worker', 'launcher'], color: COLORS.hit, tag: `done in ${o.hours} h` })
      ctx.log('worker', `VACUUM finished after ${o.hours} h at age ${o.peak} million; relfrozenxid advanced`, o.refused ? 'warn' : 'ok')
      if (o.refused) ctx.log('app', `writes were refused for ${o.refusedHours} h`, 'err')
      else ctx.log('app', `writes never stopped; ${o.left} million XIDs were still left`, 'ok')
    },
    () => {},
  ]
}

/** One step of the forced freeze vacuum per cycle, then a pause before it repeats. */
export function pgvacuumCycle(round: number, ctx: SimContext) {
  const steps = pgvacuumSteps(pgvacuumParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgvacuumStats(ctx: SimContext): Stat[] {
  const s = pgvacuumParams(ctx.params)
  const o = pgvacuumOutcome(s)
  return [
    { node: 'app', label: 'XIDs used per second', value: `${PGVAC_XIDS_PER_S}/s`, num: PGVAC_XIDS_PER_S },
    { node: 'app', label: 'Writes refused', value: `${o.refusedHours} h`, num: o.refusedHours, tone: o.refused ? 'bad' : 'good', failure: o.refused ? 'Out of XIDs: writes refused' : undefined },
    { node: 'xid', label: 'Peak XID age', value: `${o.peak} million`, num: o.peak, tone: o.refused ? 'bad' : o.warned ? 'bad' : 'neutral' },
    { node: 'xid', label: 'XIDs left at the peak', value: `${o.left} million`, num: o.left },
    { node: 'xid', label: 'Writes stop at age', value: `${o.stopAt} million`, num: o.stopAt },
    { node: 'launcher', label: 'Forced vacuum at age', value: '200 million', num: 200 },
    { node: 'launcher', label: 'Dead-row trigger', value: `${o.trigger} million`, num: o.trigger },
    { node: 'worker', label: 'Cost per page', value: String(o.costPerPage), num: o.costPerPage },
    { node: 'worker', label: 'Vacuum speed', value: `${o.mbPerS} MB/s`, num: o.mbPerS },
    { node: 'worker', label: 'Freeze vacuum time', value: `${o.hours} h`, num: o.hours, tone: o.refused ? 'bad' : 'neutral' },
    { node: 'worker', label: 'Failsafe', value: o.failsafe ? `on at ${o.failsafeAt} million` : o.hasFailsafe ? 'not needed' : 'none before PG 14', tone: o.failsafe ? 'bad' : 'neutral' },
    { node: 'events', label: 'Table size', value: `${s.size} GB`, num: s.size },
    { node: 'events', label: 'Pages to freeze', value: String(o.pages), num: o.pages },
  ]
}

export function pgvacuumConfig(ctx: SimContext): ConfigFile[] {
  const s = pgvacuumParams(ctx.params)
  const o = pgvacuumOutcome(s)
  const files: ConfigFile[] = [{
    node: 'worker',
    path: `postgresql.conf (${o.version})`,
    text: [
      'autovacuum_freeze_max_age = 200000000',
      `autovacuum_vacuum_cost_delay = ${s.delay}ms${s.delay === 2 ? '   # the default' : ''}`,
      'autovacuum_vacuum_cost_limit = -1   # use vacuum_cost_limit, 200',
      `vacuum_cost_page_miss = ${o.costPerPage - 20}   # the ${o.version} default`,
      'vacuum_cost_page_dirty = 20',
      o.hasFailsafe ? 'vacuum_failsafe_age = 1600000000' : '# vacuum_failsafe_age: added in PostgreSQL 14',
    ].join('\n'),
  }]
  if (o.hasFailsafe) {
    files.push({
      node: 'worker',
      path: 'pg_stat_progress_vacuum',
      text: [
        'relid  phase          mode        started_by',
        `events scanning heap  ${o.failsafe ? 'failsafe  ' : 'aggressive'}  autovacuum_wraparound`,
      ].join('\n'),
    })
  }
  files.push({
    node: 'xid',
    path: 'this example',
    text: [
      `events: ${s.size} GB = ${o.pages} pages, none all-frozen`,
      `${PGVAC_XIDS_PER_S} XIDs a second; the forced vacuum starts at age 200 million`,
      `speed: ${o.speed} pages/s (${o.mbPerS} MB/s); disk limit 25600 pages/s`,
      `writes stop at age ${o.stopAt} million, ${o.stopHours} h after the start`,
      o.refused ? `vacuum needs ${o.hours} h: writes refused for ${o.refusedHours} h` : `vacuum needs ${o.hours} h: done at age ${o.peak} million`,
    ].join('\n'),
  })
  return files
}
