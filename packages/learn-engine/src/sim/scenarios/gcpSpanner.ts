import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Spanner splits and the order of the primary key ──
//
// Spanner documentation (Schema design best practices, Schema and data model, Split statistics): Spanner stores rows
// in order of primary key and divides them into splits, ranges of contiguous rows; it adds and removes split
// boundaries by size and load and assigns work to servers in units of splits. A key whose first part increases
// monotonically, such as a timestamp, sends every insert to the end of the table, so one split and the one server
// holding it take all the writes. Load-based splitting cannot help: the split statistics report MOVING_HOT_SPOT,
// because the hotspot relocates before Spanner can split the range. A UUID version 4 (or a bit-reversed sequence)
// spreads inserts over the key space; a ShardId column, a hash modulo N in front of the timestamp, spreads them over
// N logical shards, with N set to the number of nodes expected. Compute capacity: 1000 processing units equal 1 node;
// each node of a regional instance provides a peak of about 3,500 writes a second at 100% CPU (single 1 KB rows),
// throughput scales linearly with capacity, and Google recommends at most 65% high-priority CPU on a regional
// instance. An instance larger than 1 node has one server task per zone for each 1000 processing units.
//
// Simplifications, all this example's: each node is drawn as one server that takes a node's documented peak, 3,500
// writes a second (Google publishes the figure per node, not per server or per split); writes beyond that are
// counted as delayed, where Spanner documents rising latency and possibly DEADLINE_EXCEEDED; each of the 4 shards is
// still ordered by timestamp, so it has one hot end and at most 4 servers take inserts; UUID keys spread evenly over
// every server; the CPU figures are writes served over that peak. Replication to the other zones, reads, and the
// minutes Spanner takes to split and move ranges are not modelled.

export interface GspanSetup { key: string; rate: number; pu: number }

export const GSPAN_NODE_WRITES = 3500
export const GSPAN_PU_PER_NODE = 1000
export const GSPAN_SHARDS = 4
export const GSPAN_CPU_MAX = 65

export function gspanParams(params: Params): GspanSetup {
  return { key: String(p(params, 'key', 'ts')), rate: Number(p(params, 'rate', 10000)), pu: Number(p(params, 'pu', 4000)) }
}

export function gspanOutcome(s: GspanSetup) {
  const nodes = Math.max(1, Math.round(s.pu / GSPAN_PU_PER_NODE))
  // Key ranges that take the inserts: the end of the table, the end of each shard, or the whole key space.
  const ranges = s.key === 'uuid' ? nodes : s.key === 'shard' ? GSPAN_SHARDS : 1
  const busy = Math.min(nodes, ranges)
  const capacity = busy * GSPAN_NODE_WRITES
  const served = Math.min(s.rate, capacity)
  const delayed = s.rate - served
  const perBusy = Math.round(s.rate / busy)
  const limit = s.key === 'ts' ? 'one hot split' : s.key === 'shard' && nodes >= GSPAN_SHARDS ? `${GSPAN_SHARDS} shards` : 'compute capacity'
  return {
    nodes, busy, capacity, served, delayed, perBusy, limit,
    idle: nodes - busy,
    share: Math.round(1000 / busy) / 10,
    cpu: Math.round((served * 100) / (nodes * GSPAN_NODE_WRITES)),
    reason: delayed && limit !== 'compute capacity' ? 'MOVING_HOT_SPOT' : 'none',
    moreNodesHelp: delayed > 0 && limit === 'compute capacity',
  }
}

const KEYS: Record<string, string> = {
  ts: 'PRIMARY KEY (LastAccess, UserId)',
  shard: 'PRIMARY KEY (ShardId, LastAccess, UserId)',
  uuid: 'PRIMARY KEY (LogEntryId)',
}

/** Each cycle: one second of inserts routed by key, then the monitoring view, then a pause. */
export function gspanCycle(round: number, ctx: SimContext) {
  const s = gspanParams(ctx.params)
  const o = gspanOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['app', 'spanner'], color: COLORS.request, tag: `${s.rate} inserts/s` })
    ctx.emit({ hops: ['spanner', 'hot'], color: o.delayed ? COLORS.miss : COLORS.request, tag: `${o.perBusy}/s`, back: true, backColor: o.delayed ? COLORS.miss : COLORS.hit, delay: 0.4 })
    if (o.busy > 1) ctx.emit({ hops: ['spanner', 'rest'], color: o.delayed ? COLORS.miss : COLORS.request, tag: `${o.perBusy}/s x ${o.busy - 1}`, back: true, backColor: o.delayed ? COLORS.miss : COLORS.hit, delay: 0.5 })
    if (o.delayed) ctx.emit({ hops: ['spanner', 'app'], color: COLORS.error, tag: `${o.delayed}/s delayed`, reply: true, delay: 1 })
    ctx.log('spanner', `${s.rate} inserts/s onto ${o.busy} of ${o.nodes} servers, ${GSPAN_NODE_WRITES}/s each at most${o.delayed ? `: ${o.delayed}/s delayed, limited by ${o.limit}` : ''}`, o.delayed ? 'err' : 'ok')
  } else {
    ctx.emit({ hops: ['spanner', 'monitor'], color: COLORS.sync, tag: `CPU ${o.cpu}%` })
    ctx.log('hot', s.key === 'ts' ? 'every new row sorts after the last one: all inserts go to the last split' : s.key === 'shard' ? `ShardId 0 to ${GSPAN_SHARDS - 1}: each shard appends at its own end, ${o.share}% of inserts on the busiest server` : `UUIDs sort at random: inserts spread over every split, ${o.share}% on the busiest server`, s.key === 'ts' ? 'warn' : 'info')
    if (o.reason !== 'none') ctx.log('monitor', `SPLIT_STATS_TOP_MINUTE: cpu_usage_score 100, unsplittable_reasons [${o.reason}]`, 'warn')
    else if (o.moreNodesHelp) ctx.log('monitor', `instance CPU ${o.cpu}% with every server full: add compute capacity`, 'warn')
    else ctx.log('monitor', `instance CPU ${o.cpu}%${o.cpu > GSPAN_CPU_MAX ? `, above the ${GSPAN_CPU_MAX}% recommended for a regional instance` : ''}`, o.cpu > GSPAN_CPU_MAX ? 'warn' : 'ok')
  }
  return 1.3
}

export function gspanStats(ctx: SimContext): Stat[] {
  const s = gspanParams(ctx.params)
  const o = gspanOutcome(s)
  return [
    { node: 'spanner', label: 'Delayed writes per second', value: String(o.delayed), num: o.delayed, tone: o.delayed ? 'bad' : 'good' },
    { node: 'spanner', label: 'Write capacity', value: `${o.capacity}/s`, num: o.capacity },
    { node: 'hot', label: 'Busiest server', value: `${o.perBusy}/s`, num: o.perBusy, tone: o.perBusy > GSPAN_NODE_WRITES ? 'bad' : 'good' },
    { node: 'hot', label: 'Busiest server share', value: `${o.share}%`, num: o.share },
    { node: 'rest', label: 'Idle servers', value: `${o.idle} of ${o.nodes}`, num: o.idle, tone: o.idle && o.delayed ? 'bad' : 'neutral' },
    { node: 'monitor', label: 'Instance CPU', value: `${o.cpu}%`, num: o.cpu, tone: o.cpu > GSPAN_CPU_MAX ? 'bad' : 'neutral' },
    { node: 'monitor', label: 'Hot split reason', value: o.reason, tone: o.reason === 'none' ? 'good' : 'bad' },
    { node: 'app', label: 'Writes', value: `${s.rate}/s`, num: s.rate },
  ]
}

export function gspanConfig(ctx: SimContext): ConfigFile[] {
  const s = gspanParams(ctx.params)
  const o = gspanOutcome(s)
  return [
    { node: 'hot', path: 'UserAccessLogs schema', text: s.key === 'ts' ? `CREATE TABLE UserAccessLogs (\n  LastAccess TIMESTAMP NOT NULL,\n  UserId INT64 NOT NULL,\n) ${KEYS.ts};` : s.key === 'shard' ? `CREATE TABLE UserAccessLogs (\n  ShardId INT64 NOT NULL\n    AS (MOD(UserId, ${GSPAN_SHARDS})) STORED,\n  LastAccess TIMESTAMP NOT NULL,\n  UserId INT64 NOT NULL,\n) ${KEYS.shard};` : `CREATE TABLE UserAccessLogs (\n  LogEntryId UUID DEFAULT (NEW_UUID()),\n  LastAccess TIMESTAMP NOT NULL,\n  UserId INT64 NOT NULL,\n) ${KEYS.uuid};` },
    { node: 'spanner', path: 'this example', text: `${s.pu} processing units = ${o.nodes} node${o.nodes > 1 ? 's' : ''}\nservers taking inserts: ${o.busy} of ${o.nodes}\n${o.busy} x ${GSPAN_NODE_WRITES} = ${o.capacity}/s for ${s.rate}/s\ndelayed: ${o.delayed}/s\nwrite capacity set by: ${o.limit}` },
  ]
}
