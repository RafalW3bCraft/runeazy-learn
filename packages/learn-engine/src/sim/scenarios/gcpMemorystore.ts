import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── What a Memorystore for Redis tier keeps when its node restarts ──
//
// Memorystore for Redis documentation (Google Cloud). Redis tier capabilities: the Basic Tier is one Redis node, an
// ephemeral cache with no replication and no automatic failover, meant for applications that can withstand a cold
// restart and a full cache flush; the Standard Tier replicates to a replica in another zone and fails over
// automatically. A tier cannot be changed afterwards; data moves by export and import.
// High availability: replication is asynchronous; when the primary fails the instance fails over, all connections to
// the primary endpoint are dropped, and the instance is unavailable for an average of 30 seconds during automated
// repairs and 15 seconds for maintenance events; the IP address stays the same. About maintenance: a Standard Tier
// failover typically lasts 15 seconds, a Basic Tier instance is unavailable for typically 5 minutes; a maintenance
// window is a day of the week and a start hour, and without one maintenance can begin at any time. About RDB
// snapshots: intervals of 1h, 6h, 12h or 24h; a Basic Tier instance recovers from the most recent snapshot whenever
// it restarts; a Standard Tier instance recovers from its replica, and from a snapshot only if that fails; the
// worst-case loss is the interval since the last good snapshot started plus the time to save the next one.
//
// Simplifications, all this example's: a cache of 20,000 keys serves 4,000 reads a second at the peak and 800 in
// the night maintenance window, with 90% hits when warm, in front of a database that can take 1,000 reads a second;
// 500 keys are written or changed each hour and reads are spread evenly over keys, so the hit rate falls in step
// with the keys lost. A failure, and maintenance without a window, are taken at the peak. A restored snapshot is
// taken at its worst-case age (one full interval), and the time to load it is not added. Google states no duration
// for a failed Basic Tier node; the model uses the 5 minutes it documents for Basic Tier maintenance. Writes not yet
// replicated at a failover can be lost; the model counts none. A Basic Tier instance without snapshots is modelled as
// empty after maintenance as well as after a failure, as "ephemeral cache" and the snapshot page imply. How long a
// cold cache takes to refill is not modelled.

export interface GmemSetup { tier: string; event: string; rdb: number }

export const GMEM_KEYS = 20000
export const GMEM_PEAK_READS = 4000
export const GMEM_NIGHT_READS = 800
export const GMEM_HIT = 90
export const GMEM_DB_CAPACITY = 1000
export const GMEM_CHANGED_PER_HOUR = 500
/** Documented: average seconds unavailable when a Standard Tier instance fails over during automated repairs. */
export const GMEM_FAILOVER_REPAIR = 30
/** Documented: typical seconds of a Standard Tier failover for a maintenance event. */
export const GMEM_FAILOVER_MAINTENANCE = 15
/** Documented: a Basic Tier instance is typically unavailable for 5 minutes during maintenance. */
export const GMEM_BASIC_MAINTENANCE = 300
/** This example's: Google gives no figure for a failed Basic Tier node. */
export const GMEM_BASIC_FAILURE = 300

export function gmemParams(params: Params): GmemSetup {
  const rdb = String(p(params, 'rdb', 'off'))
  return { tier: String(p(params, 'tier', 'basic')), event: String(p(params, 'event', 'failure')), rdb: rdb === 'off' ? 0 : Number(rdb) }
}

export function gmemOutcome(s: GmemSetup) {
  const standard = s.tier === 'standard'
  const planned = s.event !== 'failure'
  const reads = s.event === 'window' ? GMEM_NIGHT_READS : GMEM_PEAK_READS
  const unavailable = standard
    ? (planned ? GMEM_FAILOVER_MAINTENANCE : GMEM_FAILOVER_REPAIR)
    : (planned ? GMEM_BASIC_MAINTENANCE : GMEM_BASIC_FAILURE)
  const source = standard ? 'replica' : s.rdb ? 'snapshot' : 'nothing'
  const keysLost = standard ? 0 : s.rdb ? Math.min(GMEM_KEYS, GMEM_CHANGED_PER_HOUR * s.rdb) : GMEM_KEYS
  const keysKept = GMEM_KEYS - keysLost
  const warmHits = (reads * GMEM_HIT) / 100
  const hitsAfter = Math.round((warmHits * keysKept) / GMEM_KEYS)
  const dbAfter = reads - hitsAfter
  /** While the instance is unavailable every read falls through to the database. */
  const overDuring = Math.max(0, reads - GMEM_DB_CAPACITY)
  return {
    standard, planned, reads, unavailable, source, keysLost, keysKept, dbAfter, overDuring,
    nodes: standard ? 2 : 1,
    dbBefore: reads - warmHits,
    hitAfter: Math.round((hitsAfter * 100) / reads),
    overAfter: Math.max(0, dbAfter - GMEM_DB_CAPACITY),
    failedDuring: overDuring * unavailable,
  }
}

/** One cycle: warm cache, the event, recovery, the cache afterwards, then a pause. */
export function gmemCycle(round: number, ctx: SimContext) {
  const s = gmemParams(ctx.params)
  const o = gmemOutcome(s)
  const turn = round % 5
  if (turn === 4) return 1.4
  const what = s.event === 'failure' ? 'node failure' : s.event === 'window' ? 'maintenance in the night window' : 'maintenance with no window, at the peak'
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.request, tag: `${o.reads} reads/s`, back: true, backColor: COLORS.hit, backTag: `${GMEM_HIT}% hits` })
    ctx.emit({ hops: ['app', 'db'], color: COLORS.miss, tag: `${o.dbBefore}/s misses`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (o.standard) ctx.emit({ hops: ['cache', 'replica'], color: COLORS.sync, tag: 'replicate', delay: 0.6 })
    if (s.rdb) ctx.emit({ hops: [o.standard ? 'replica' : 'cache', 'snap'], color: COLORS.sync, tag: `snapshot every ${s.rdb}h`, delay: 0.9 })
    ctx.log('cache', `warm: ${GMEM_KEYS} keys, ${GMEM_HIT}% of ${o.reads} reads/s hit; ${o.dbBefore}/s reach the database`, 'ok')
  } else if (turn === 1) {
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.error, tag: 'connection dropped', dropAt: 1, dropTag: 'unavailable' })
    ctx.emit({ hops: ['app', 'db'], color: o.overDuring ? COLORS.error : COLORS.miss, tag: o.overDuring ? `${o.reads}/s, ${o.overDuring}/s too many` : `${o.reads}/s, all fit`, back: !o.overDuring, backColor: COLORS.hit, delay: 0.4 })
    ctx.log('cache', `${what}: ${o.standard ? 'failover to the replica' : 'the only node restarts'}; unavailable about ${o.unavailable} s`, 'err')
  } else if (turn === 2) {
    if (o.standard) {
      ctx.emit({ hops: ['replica', 'cache'], color: COLORS.sync, tag: 'promoted to primary' })
      ctx.log('replica', `replica promoted: ${GMEM_KEYS} keys kept; same IP address, clients reconnect`, 'ok')
    } else if (s.rdb) {
      ctx.emit({ hops: ['snap', 'cache'], color: COLORS.sync, tag: `load snapshot, up to ${s.rdb}h old` })
      ctx.log('snap', `recovered from the last snapshot: up to ${o.keysLost} keys written since are missing`, 'warn')
    } else {
      ctx.log('cache', `no replica and no snapshot: the node starts empty, ${GMEM_KEYS} keys lost`, 'err')
    }
  } else {
    const cold = o.overAfter > 0
    ctx.emit({ hops: ['app', 'cache'], color: COLORS.request, tag: `${o.reads} reads/s`, back: true, backColor: o.hitAfter ? COLORS.hit : COLORS.miss, backTag: `${o.hitAfter}% hits` })
    ctx.emit({ hops: ['app', 'db'], color: cold ? COLORS.error : COLORS.miss, tag: `${o.dbAfter}/s misses`, back: !cold, backColor: COLORS.hit, delay: 0.4 })
    ctx.log('db', `after: ${o.hitAfter}% hits, ${o.dbAfter}/s reach the database${cold ? `, ${o.overAfter}/s over its ${GMEM_DB_CAPACITY}/s until the cache refills` : ''}`, cold ? 'err' : 'ok')
  }
  return 1.3
}

export function gmemStats(ctx: SimContext): Stat[] {
  const s = gmemParams(ctx.params)
  const o = gmemOutcome(s)
  return [
    { node: 'cache', label: 'Keys lost', value: String(o.keysLost), num: o.keysLost, tone: o.keysLost ? 'bad' : 'good' },
    { node: 'cache', label: 'Unavailable', value: `${o.unavailable} s`, num: o.unavailable, tone: o.unavailable > 60 ? 'bad' : 'neutral' },
    { node: 'replica', label: 'Replicas', value: String(o.nodes - 1), num: o.nodes - 1, tone: o.standard ? 'good' : 'neutral' },
    { node: 'snap', label: 'Recovered from', value: o.source, tone: o.source === 'nothing' ? 'bad' : 'good' },
    { node: 'db', label: 'Database reads after', value: `${o.dbAfter}/s`, num: o.dbAfter, tone: o.overAfter ? 'bad' : 'good' },
    { node: 'db', label: 'Over capacity', value: `${o.overAfter}/s`, num: o.overAfter, tone: o.overAfter ? 'bad' : 'good' },
    { node: 'app', label: 'Hit rate after', value: `${o.hitAfter}%`, num: o.hitAfter, tone: o.hitAfter < 60 ? 'bad' : 'good' },
    { node: 'app', label: 'Reads', value: `${o.reads}/s`, num: o.reads },
  ]
}

export function gmemConfig(ctx: SimContext): ConfigFile[] {
  const s = gmemParams(ctx.params)
  const o = gmemOutcome(s)
  const period = ({ 1: 'ONE_HOUR', 6: 'SIX_HOURS', 12: 'TWELVE_HOURS', 24: 'TWENTY_FOUR_HOURS' } as Record<number, string>)[s.rdb]
  const persistence = `persistenceConfig:\n  persistenceMode: ${s.rdb ? `RDB\n  rdbSnapshotPeriod: ${period}` : 'DISABLED'}`
  const zones = o.standard ? 'locationId: us-central1-a\nalternativeLocationId: us-central1-b' : 'locationId: us-central1-a'
  return [
    { node: 'cache', path: 'gcloud redis instances describe', text: `tier: ${o.standard ? 'STANDARD_HA' : 'BASIC'}\nmemorySizeGb: 5\n${zones}\n${persistence}` },
    { node: 'db', path: 'this example', text: `${o.reads} reads/s, ${GMEM_HIT}% hits when warm\nkeys kept: ${o.keysKept} of ${GMEM_KEYS}\ndatabase after: ${o.dbAfter}/s of ${GMEM_DB_CAPACITY}/s\nwhile unavailable (${o.unavailable} s): ${o.reads}/s reach it,\n${o.failedDuring} reads beyond its limit` },
  ]
}
