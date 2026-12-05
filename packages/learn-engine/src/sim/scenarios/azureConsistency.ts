import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Cosmos DB consistency levels across two regions ──
//
// Microsoft Learn, "Consistency levels in Azure Cosmos DB": five levels, strongest to weakest: strong, bounded
// staleness, session, consistent prefix, eventual. Strong is linearizable: a write commits only when every region
// acknowledges it (dynamic quorum can drop slow regions only with three or more regions), and multi-region write
// p99 latency is 2 x the round trip between the two farthest regions + 10 ms. Every other level commits to a local
// majority (3 of 4 replicas) and replicates to other regions asynchronously; their writes are under 10 ms at p99.
// Bounded staleness keeps every region's lag under K versions or T seconds, whichever is reached first; if a
// region's lag passes the bound, writes for that partition are throttled until it is back within it. For accounts
// with more than one region the minimum is K = 100,000 writes or T = 300 seconds. Session gives read-your-writes
// to a client holding the session token: a replica without the token's data makes the client retry other replicas
// and then other regions. A client without a token for the partition reads as if eventual. Strong and bounded
// staleness read two replicas of four (local minority), so a read costs twice the RU of the single-replica levels
// (Request Units: a 1 KB point read is 1 RU). RPO on losing a region: strong 0, bounded staleness K and T, the
// others under 15 minutes. "Azure network round-trip latency statistics": West US 2 to East US 2 median 68 ms.
//
// The example: a cart API writes in West US 2 (the single write region) and East US 2 is a read region. A network
// blip leaves East US 2 behind by a delay you set. Two readers in East US 2 read the cart: the same user's session,
// whose token arrives in a cookie, and another client with no token.
// Simplifications, all this example's: 50 writes a second to one cart partition, 10,000 RU/s provisioned (Cosmos DB
// provisions it in every region), 1 KB items, K fixed at its minimum 100,000 so only T binds, the delay treated as
// one number for the whole region, and for strong the delay is read as East US 2 not acknowledging, which holds
// every write (two regions, no dynamic quorum). The 68 ms is a published median used in a p99 formula; RPO for the
// weaker levels is shown as its 15 minute (900 s) ceiling.

export interface AzconsSetup { level: string; lag: number; bound: number }

export const AZCONS_RTT_MS = 68
export const AZCONS_WRITES = 50
export const AZCONS_RU = 10000
export const AZCONS_K = 100000

export const AZCONS_LEVELS: Record<string, string> = {
  strong: 'Strong', bounded: 'Bounded staleness', session: 'Session', prefix: 'Consistent prefix', eventual: 'Eventual',
}

export function azconsParams(params: Params): AzconsSetup {
  return {
    level: String(p(params, 'level', 'session')),
    lag: Number(p(params, 'lag', 120)),
    bound: Number(p(params, 'bound', 300)),
  }
}

export function azconsOutcome(s: AzconsSetup) {
  const strong = s.level === 'strong'
  const bounded = s.level === 'bounded'
  const replicas = strong || bounded ? 2 : 1
  const readRU = replicas
  const readsPerSecond = AZCONS_RU / readRU
  const writeP99 = strong ? 2 * AZCONS_RTT_MS + 10 : 10
  const held = (strong && s.lag > 0) || (bounded && s.lag > s.bound) ? AZCONS_WRITES : 0
  const regionLag = strong ? 0 : bounded ? Math.min(s.lag, s.bound) : s.lag
  const sessionLag = s.level === 'session' ? 0 : regionLag
  const otherLag = regionLag
  const retried = s.level === 'session' && s.lag > 0
  const rpo = strong ? 0 : bounded ? s.bound : 900
  const guarantee = strong ? 'latest write' : bounded ? `within ${s.bound} s` : s.level === 'session' ? 'none, no token' : s.level === 'prefix' ? 'batches in order' : 'none, any order'
  return {
    replicas, readRU, readsPerSecond, writeP99, held, regionLag, sessionLag, otherLag, retried, rpo, guarantee,
    quorum: strong ? 'every region' : '3 of 4 local',
  }
}

/** Each cycle: a cart write in West US 2, replication to East US 2, then both readers read. */
export function azconsCycle(round: number, ctx: SimContext) {
  const s = azconsParams(ctx.params)
  const o = azconsOutcome(s)
  const name = AZCONS_LEVELS[s.level] ?? s.level
  const turn = round % 4
  if (turn === 3) return 1.2
  if (turn === 0) {
    if (o.held) {
      ctx.emit({ hops: ['writer', 'west'], color: COLORS.request, tag: 'write cart v8', dropAt: 1, dropTag: s.level === 'strong' ? 'waits for East US 2' : 'throttled' })
      ctx.log('west', s.level === 'strong' ? `strong: East US 2 has not acknowledged; ${o.held} writes/s wait (two regions, no dynamic quorum)` : `bounded staleness: East US 2 is ${s.lag} s behind, over T = ${s.bound} s; ${o.held} writes/s throttled`, 'err')
    } else if (s.level === 'strong') {
      ctx.emit({ hops: ['writer', 'west', 'east'], color: COLORS.request, tag: 'write cart v8', back: true, backColor: COLORS.hit, backTag: `committed, ${o.writeP99} ms p99` })
      ctx.log('west', `strong: committed in West US 2 and East US 2 before the reply (2 x ${AZCONS_RTT_MS} + 10 = ${o.writeP99} ms p99)`, 'ok')
    } else {
      ctx.emit({ hops: ['writer', 'west'], color: COLORS.request, tag: 'write cart v8', back: true, backColor: COLORS.hit, backTag: 'session token' })
      ctx.log('west', `${name}: committed on 3 of 4 local replicas, under 10 ms p99; East US 2 gets it asynchronously`, 'ok')
    }
  } else if (turn === 1) {
    if (s.level !== 'strong') {
      ctx.emit({ hops: ['west', 'east'], color: COLORS.sync, tag: o.regionLag ? `${o.regionLag} s behind` : 'replicated' })
      ctx.log('east', o.regionLag ? `East US 2 is ${o.regionLag} s behind West US 2` : 'East US 2 is caught up', o.regionLag ? 'warn' : 'info')
    }
  } else {
    if (o.retried) {
      ctx.emit({ hops: ['sreader', 'east'], color: COLORS.request, tag: 'read + token', back: true, backColor: COLORS.miss, backTag: 'token not here' })
      ctx.emit({ hops: ['sreader', 'west'], color: COLORS.request, tag: 'retry in West US 2', back: true, backColor: COLORS.hit, backTag: 'cart v8', delay: 0.8 })
    } else {
      ctx.emit({ hops: ['sreader', 'east'], color: COLORS.request, tag: `read, ${o.readRU} RU`, back: true, backColor: o.sessionLag ? COLORS.miss : COLORS.hit, backTag: o.sessionLag ? `${o.sessionLag} s old` : 'cart v8' })
    }
    ctx.emit({ hops: ['oreader', 'east'], color: COLORS.request, tag: `read, ${o.readRU} RU`, back: true, backColor: o.otherLag ? COLORS.miss : COLORS.hit, backTag: o.otherLag ? `${o.otherLag} s old` : 'cart v8', delay: 0.3 })
    ctx.log('east', `${name}: reads use ${o.replicas} replica${o.replicas > 1 ? 's' : ''}, ${o.readRU} RU per 1 KB read; other client sees data ${o.otherLag} s old`, o.otherLag ? 'warn' : 'ok')
  }
  return 1.3
}

export function azconsStats(ctx: SimContext): Stat[] {
  const s = azconsParams(ctx.params)
  const o = azconsOutcome(s)
  return [
    { node: 'oreader', label: 'Other reader lag', value: `${o.otherLag} s`, num: o.otherLag, tone: o.otherLag ? 'bad' : 'good' },
    { node: 'oreader', label: 'Guarantee', value: o.guarantee },
    { node: 'sreader', label: 'Session reader lag', value: `${o.sessionLag} s`, num: o.sessionLag, tone: o.sessionLag ? 'bad' : 'good' },
    { node: 'sreader', label: 'Served from', value: o.retried ? 'West US 2' : 'East US 2' },
    { node: 'east', label: 'Read RU per 1 KB read', value: `${o.readRU} RU`, num: o.readRU, tone: o.readRU > 1 ? 'bad' : 'neutral' },
    { node: 'east', label: 'Max reads per second', value: `${o.readsPerSecond}/s`, num: o.readsPerSecond },
    { node: 'writer', label: 'Writes held back', value: `${o.held}/s`, num: o.held, tone: o.held ? 'bad' : 'good' },
    { node: 'writer', label: 'Write p99 bound', value: `${o.writeP99} ms`, num: o.writeP99 },
    { node: 'west', label: 'RPO if region lost', value: `${o.rpo} s`, num: o.rpo },
    { node: 'west', label: 'Write quorum', value: o.quorum },
  ]
}

export function azconsConfig(ctx: SimContext): ConfigFile[] {
  const s = azconsParams(ctx.params)
  const o = azconsOutcome(s)
  const cli = {
    strong: 'Strong', bounded: 'BoundedStaleness', session: 'Session', prefix: 'ConsistentPrefix', eventual: 'Eventual',
  }[s.level] ?? 'Session'
  return [
    { node: 'west', path: 'az cosmosdb update', text: `--default-consistency-level ${cli}${s.level === 'bounded' ? `\n--max-staleness-prefix ${AZCONS_K}\n--max-interval ${s.bound}` : ''}\n(regions: West US 2 writes, East US 2 reads)` },
    { node: 'east', path: 'this example', text: `East US 2 behind by ${s.lag} s\nreads: ${o.replicas} of 4 replicas, ${o.readRU} RU per 1 KB\n${AZCONS_RU} RU/s / ${o.readRU} = ${o.readsPerSecond} reads/s` },
  ]
}
