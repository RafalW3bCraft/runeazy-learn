import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── DynamoDB capacity units and a hot partition ──
//
// Amazon DynamoDB Developer Guide: a strongly consistent read of an item up to 4 KB takes one read unit, an
// eventually consistent read (the default) half a unit, a transactional read two; a write of an item up to 1 KB
// takes one write unit, a transactional write two. Item sizes round up to the next 4 KB for reads and the next
// 1 KB for writes. Every partition is designed to deliver at most 3,000 read units and 1,000 write units a second,
// and DynamoDB hashes the partition key to pick the partition. A partition that receives more is throttled with the
// reason KeyRangeThroughputExceeded, reads and writes independently, whatever the table's total capacity and in
// both capacity modes. Adaptive capacity lets a hot partition take more than its even share of a table's
// provisioned capacity, but not more than the table's total or the partition maximum.
// Here an Orders table is provisioned with 6,000 read and 4,000 write capacity units on 4 partitions, and today's
// orders get 1,200 GetItem and 300 PutItem requests a second: this example's numbers (DynamoDB does not show a
// partition count). With the order date as partition key all of it lands on one key, so one partition; with the
// customer ID it spreads evenly over the 4. Simplifications: adaptive capacity is instant, burst capacity (up to
// 300 seconds of unused capacity) and SDK retries are not counted, and one key value stays on one partition, though
// DynamoDB can split a hot item collection by sort key unless the sort key only increases, as an order time does.

export interface DynamoSetup { key: string; size: number; strong: boolean }

export const DYNAMO_PARTITION_RCU = 3000
export const DYNAMO_PARTITION_WCU = 1000
export const DYNAMO_TABLE_RCU = 6000
export const DYNAMO_TABLE_WCU = 4000
export const DYNAMO_PARTITIONS = 4
export const DYNAMO_READS = 1200
export const DYNAMO_WRITES = 300

export function dynamoParams(params: Params): DynamoSetup {
  return { key: String(p(params, 'key', 'date')), size: Number(p(params, 'size', 10)), strong: Boolean(p(params, 'strong', true)) }
}

/** One kind of request: what it asks of the busiest partition and of the table, and what is throttled. */
function side(rate: number, units: number, spread: number, partitionMax: number, table: number) {
  const load = rate * units
  const perPartition = load / spread
  // Adaptive capacity: above the even share, up to the partition maximum and the table's total.
  const allowed = Math.min(spread * partitionMax, table)
  const over = Math.max(0, load - allowed)
  return {
    units, load, perPartition,
    evenShare: table / DYNAMO_PARTITIONS,
    over,
    throttled: Math.round(over / units),
    used: Math.round((Math.min(load, allowed) * 1000) / table) / 10,
    reason: over === 0 ? 'none' : table <= spread * partitionMax ? 'ProvisionedThroughputExceeded' : 'KeyRangeThroughputExceeded',
  }
}

export function dynamoOutcome(s: DynamoSetup) {
  const spread = s.key === 'customer' ? DYNAMO_PARTITIONS : 1
  const readUnits = Math.ceil(s.size / 4) * (s.strong ? 1 : 0.5)
  const writeUnits = Math.ceil(s.size)
  const read = side(DYNAMO_READS, readUnits, spread, DYNAMO_PARTITION_RCU, DYNAMO_TABLE_RCU)
  const write = side(DYNAMO_WRITES, writeUnits, spread, DYNAMO_PARTITION_WCU, DYNAMO_TABLE_WCU)
  return {
    spread, readUnits, writeUnits, read, write,
    otherReads: spread === 1 ? 0 : read.perPartition,
    otherWrites: spread === 1 ? 0 : write.perPartition,
    throttled: read.throttled + write.throttled,
  }
}

/** Each cycle: a second of reads, a second of writes, the metrics, then a pause. */
export function dynamoCycle(round: number, ctx: SimContext) {
  const s = dynamoParams(ctx.params)
  const o = dynamoOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 2) {
    ctx.emit({ hops: ['table', 'cloudwatch'], color: COLORS.sync, tag: `consumed ${o.read.used}% RCU, ${o.write.used}% WCU` })
    const events = [o.read.throttled ? `ReadKeyRangeThroughputThrottleEvents ${o.read.throttled}/s` : '', o.write.throttled ? `WriteKeyRangeThroughputThrottleEvents ${o.write.throttled}/s` : ''].filter(Boolean)
    ctx.log('cloudwatch', events.length ? events.join(', ') : 'no throttle events', events.length ? 'warn' : 'ok')
    return 1.3
  }
  const reads = turn === 0
  const x = reads ? o.read : o.write
  const unit = reads ? 'RCU' : 'WCU'
  const call = reads ? 'GetItem' : 'PutItem'
  const rate = reads ? DYNAMO_READS : DYNAMO_WRITES
  const max = reads ? DYNAMO_PARTITION_RCU : DYNAMO_PARTITION_WCU
  ctx.emit({ hops: ['app', 'table'], color: COLORS.request, tag: `${rate} ${call}/s x ${x.units} ${unit}` })
  ctx.emit({ hops: ['table', 'p1'], color: x.over ? COLORS.miss : COLORS.request, tag: `${x.perPartition} ${unit}/s`, back: true, backColor: COLORS.hit, delay: 0.4 })
  if (o.spread > 1) ctx.emit({ hops: ['table', 'rest'], color: COLORS.request, tag: `${x.perPartition} ${unit}/s x 3`, back: true, backColor: COLORS.hit, delay: 0.4 })
  if (x.over) ctx.emit({ hops: ['table', 'app'], color: COLORS.error, tag: `${x.throttled}/s throttled`, reply: true, delay: 1 })
  ctx.log('table', `${call} ${rate}/s x ${x.units} ${unit} = ${x.load} ${unit}/s on ${o.spread} partition${o.spread > 1 ? 's' : ''}, at most ${max} each${x.over ? `: ${x.throttled}/s throttled, Table${reads ? 'Read' : 'Write'}${x.reason}` : ''}`, x.over ? 'err' : 'ok')
  return 1.3
}

export function dynamoStats(ctx: SimContext): Stat[] {
  const s = dynamoParams(ctx.params)
  const o = dynamoOutcome(s)
  return [
    { node: 'table', label: 'Writes throttled', value: `${o.write.throttled}/s`, num: o.write.throttled, tone: o.write.throttled ? 'bad' : 'good' },
    { node: 'table', label: 'Reads throttled', value: `${o.read.throttled}/s`, num: o.read.throttled, tone: o.read.throttled ? 'bad' : 'good' },
    { node: 'p1', label: 'Partition 1 reads', value: `${o.read.perPartition} RCU/s`, num: o.read.perPartition, tone: o.read.over ? 'bad' : 'good' },
    { node: 'p1', label: 'Partition 1 writes', value: `${o.write.perPartition} WCU/s`, num: o.write.perPartition, tone: o.write.over ? 'bad' : 'good' },
    { node: 'rest', label: 'Reads per other partition', value: `${o.otherReads} RCU/s`, num: o.otherReads },
    { node: 'rest', label: 'Writes per other partition', value: `${o.otherWrites} WCU/s`, num: o.otherWrites },
    { node: 'cloudwatch', label: 'Read capacity used', value: `${o.read.used}%`, num: o.read.used },
    { node: 'cloudwatch', label: 'Write capacity used', value: `${o.write.used}%`, num: o.write.used },
    { node: 'app', label: 'Read units per read', value: `${o.readUnits} RCU`, num: o.readUnits },
    { node: 'app', label: 'Write units per write', value: `${o.writeUnits} WCU`, num: o.writeUnits },
  ]
}

export function dynamoConfig(ctx: SimContext): ConfigFile[] {
  const s = dynamoParams(ctx.params)
  const o = dynamoOutcome(s)
  const rounded = Math.ceil(s.size / 4) * 4
  return [
    { node: 'table', path: 'Orders table (this example)', text: `${s.key === 'customer' ? 'partition key: CustomerId   (many values)\nsort key:      OrderId' : 'partition key: OrderDate    ("2026-12-05")\nsort key:      OrderTime    (only increases)'}\nprovisioned:   ${DYNAMO_TABLE_RCU} RCU, ${DYNAMO_TABLE_WCU} WCU on ${DYNAMO_PARTITIONS} partitions\nper partition: at most ${DYNAMO_PARTITION_RCU} RCU, ${DYNAMO_PARTITION_WCU} WCU a second` },
    { node: 'app', path: 'capacity units', text: `item ${s.size} KB\nread:  ${rounded} KB / 4 KB = ${rounded / 4}${s.strong ? '' : ', halved'} -> ${o.readUnits} RCU (${s.strong ? 'strongly' : 'eventually'} consistent)\nwrite: ${Math.ceil(s.size)} KB / 1 KB -> ${o.writeUnits} WCU\n${DYNAMO_READS} reads/s = ${o.read.load} RCU/s, ${DYNAMO_WRITES} writes/s = ${o.write.load} WCU/s` },
    { node: 'p1', path: 'partition 1', text: `reads:  ${o.read.perPartition} of ${DYNAMO_PARTITION_RCU} RCU/s (even share ${o.read.evenShare})\nwrites: ${o.write.perPartition} of ${DYNAMO_PARTITION_WCU} WCU/s (even share ${o.write.evenShare})\nthrottled: ${o.read.throttled} reads/s, ${o.write.throttled} writes/s` },
  ]
}
