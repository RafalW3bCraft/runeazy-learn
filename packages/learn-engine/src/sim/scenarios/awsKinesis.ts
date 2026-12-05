import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Kinesis shard throughput, with an EventBridge bus downstream ──
//
// Amazon Kinesis Data Streams Developer Guide and API reference: a stream is a set of shards. Each shard supports
// writes up to 1,000 records or 1 MB a second, and reads up to 2 MB or 2,000 records a second (5 GetRecords calls a
// second). An MD5 hash of a record's partition key picks the shard, so all records with one partition key map to
// the same shard; a write over a shard's limit fails with ProvisionedThroughputExceededException while other shards
// have room. Consumers that poll with GetRecords share the 2 MB a second of each shard; a consumer registered for
// enhanced fan-out gets its own 2 MB a second per shard. For provisioned mode the guide sizes a stream as
// ceiling(max(write KiB / 1024, write KiB x consumers / 2048)) shards.
// Amazon EventBridge User Guide: a rule on an event bus matches events against an event pattern and sends each
// match to up to five targets; delivery is retried for 24 hours and up to 185 times by default.
//
// This example's numbers: producers send 2,400 clickstream records a second of 1 KB each, so a shard's record and
// byte limits are reached together and everything is counted in records. With shop ID as the partition key one
// big shop sends half of the records; with session ID the keys are many and even. Four consumer applications each
// read the whole stream; one of them publishes an OrderPlaced event to an EventBridge bus for 1 record in 100.
// Simplifications: keys other than the hot one spread exactly evenly; shared consumers split a shard's read
// throughput equally (in the service they contend and the losers are throttled); producer retries, burst capacity
// and resharding time are not modelled; the order events only count what the consumer has read.

export interface KinesisSetup { shards: number; key: string; fanout: boolean }

export const KINESIS_RATE = 2400
export const KINESIS_HOT_SHARE = 0.5
export const KINESIS_WRITE_LIMIT = 1000
export const KINESIS_READ_LIMIT = 2000
export const KINESIS_CONSUMERS = 4
export const KINESIS_ORDER_EVERY = 100

export function kinesisParams(params: Params): KinesisSetup {
  return { shards: Number(p(params, 'shards', 4)), key: String(p(params, 'key', 'shop')), fanout: Boolean(p(params, 'fanout', false)) }
}

export function kinesisOutcome(s: KinesisSetup) {
  const shards = Math.max(1, Math.round(s.shards))
  const hotKey = s.key === 'shop' ? KINESIS_RATE * KINESIS_HOT_SHARE : 0
  const spread = (KINESIS_RATE - hotKey) / shards
  const hotIn = hotKey + spread
  const hotAccepted = Math.min(hotIn, KINESIS_WRITE_LIMIT)
  const otherAccepted = Math.min(spread, KINESIS_WRITE_LIMIT)
  const hotThrottled = hotIn - hotAccepted
  const throttled = hotThrottled + (shards - 1) * (spread - otherAccepted)
  const accepted = KINESIS_RATE - throttled
  // Per consumer, per shard: an equal split of the shared 2,000 a second, or the full 2,000 with enhanced fan-out.
  const share = s.fanout ? KINESIS_READ_LIMIT : KINESIS_READ_LIMIT / KINESIS_CONSUMERS
  const processed = Math.min(hotAccepted, share) + (shards - 1) * Math.min(otherAccepted, share)
  const readers = s.fanout ? 0 : KINESIS_CONSUMERS
  return {
    shards,
    hotKey,
    hotIn: Math.round(hotIn),
    otherIn: Math.round(spread),
    hotThrottled: Math.round(hotThrottled),
    throttled: Math.round(throttled),
    accepted: Math.round(accepted),
    capacity: shards * KINESIS_WRITE_LIMIT,
    share: Math.round(share),
    processed: Math.round(processed),
    behind: Math.round(accepted - processed),
    orders: Math.round(processed / KINESIS_ORDER_EVERY),
    /** The guide's provisioned sizing formula; with enhanced fan-out the shared-read term does not apply. */
    needed: Math.ceil(Math.max(KINESIS_RATE / KINESIS_WRITE_LIMIT, (KINESIS_RATE * readers) / KINESIS_READ_LIMIT)),
    keyOverShard: hotKey > KINESIS_WRITE_LIMIT,
  }
}

/** Each cycle: one second of writes, then the reads and the order events, then a pause. */
export function kinesisCycle(round: number, ctx: SimContext) {
  const s = kinesisParams(ctx.params)
  const o = kinesisOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  const rest = o.shards - 1
  if (turn === 0) {
    ctx.emit({ hops: ['producers', 'shard1'], color: o.hotThrottled ? COLORS.miss : COLORS.request, tag: `${o.hotIn}/s` })
    if (rest) ctx.emit({ hops: ['producers', 'others'], color: o.throttled > o.hotThrottled ? COLORS.miss : COLORS.request, tag: `${o.otherIn}/s x ${rest}`, delay: 0.2 })
    if (o.throttled) ctx.emit({ hops: [o.hotThrottled ? 'shard1' : 'others', 'producers'], color: COLORS.error, tag: `${o.throttled}/s throttled`, reply: true, delay: 1 })
    ctx.log('shard1', `PutRecords: ${o.hotIn} records/s for shardId-000000000000, limit ${KINESIS_WRITE_LIMIT}${o.hotThrottled ? `: ${o.hotThrottled}/s ProvisionedThroughputExceededException` : ''}`, o.hotThrottled ? 'err' : 'ok')
    if (rest) ctx.log('others', `${rest} shard${rest > 1 ? 's' : ''} at ${o.otherIn} records/s each, limit ${KINESIS_WRITE_LIMIT}`, o.throttled > o.hotThrottled ? 'err' : 'info')
  } else {
    const late = o.behind > 0
    ctx.emit({ hops: ['shard1', 'consumers'], color: late ? COLORS.miss : COLORS.hit, tag: s.fanout ? 'SubscribeToShard' : 'GetRecords' })
    if (rest) ctx.emit({ hops: ['others', 'consumers'], color: late ? COLORS.miss : COLORS.hit, tag: `${o.share}/s each`, delay: 0.2 })
    ctx.emit({ hops: ['consumers', 'bus'], color: COLORS.sync, tag: `${o.orders} OrderPlaced/s`, delay: 0.9 })
    ctx.log('consumers', s.fanout ? `enhanced fan-out: each consumer has its own ${KINESIS_READ_LIMIT} records/s per shard; caught up` : `${KINESIS_CONSUMERS} consumers share ${KINESIS_READ_LIMIT} records/s per shard, ${o.share} each${late ? `; each falls ${o.behind} records/s behind` : '; caught up'}`, late ? 'warn' : 'ok')
    ctx.log('bus', `rule order-placed matched ${o.orders} events/s; sent to its targets`, 'info')
  }
  return 1.3
}

export function kinesisStats(ctx: SimContext): Stat[] {
  const s = kinesisParams(ctx.params)
  const o = kinesisOutcome(s)
  return [
    { node: 'producers', label: 'Throttled writes', value: `${o.throttled}/s`, num: o.throttled, tone: o.throttled ? 'bad' : 'good' },
    { node: 'producers', label: 'Records sent', value: `${KINESIS_RATE}/s`, num: KINESIS_RATE },
    { node: 'shard1', label: 'Shard 1 incoming', value: `${o.hotIn}/s`, num: o.hotIn, tone: o.hotThrottled ? 'bad' : 'good' },
    { node: 'others', label: 'Other shards, each', value: o.shards > 1 ? `${o.otherIn}/s` : 'none', num: o.shards > 1 ? o.otherIn : 0 },
    { node: 'consumers', label: 'Behind per consumer', value: `${o.behind}/s`, num: o.behind, tone: o.behind ? 'bad' : 'good' },
    { node: 'consumers', label: 'Read share per shard', value: `${o.share}/s`, num: o.share },
    { node: 'bus', label: 'Order events', value: `${o.orders}/s`, num: o.orders },
  ]
}

export function kinesisConfig(ctx: SimContext): ConfigFile[] {
  const s = kinesisParams(ctx.params)
  const o = kinesisOutcome(s)
  return [
    { node: 'shard1', path: 'this example', text: `stream clicks: ${o.shards} shard${o.shards > 1 ? 's' : ''}, provisioned mode\nper shard: ${KINESIS_WRITE_LIMIT} records/s or 1 MB/s written\npartition key: ${s.key === 'shop' ? 'shop ID (one shop sends 1200/s)' : 'session ID (many small keys)'}\nshard 1: ${o.hotIn}/s  other shards: ${o.shards > 1 ? `${o.otherIn}/s each` : 'none'}\nthrottled: ${o.throttled}/s` },
    { node: 'consumers', path: 'consumers', text: `${KINESIS_CONSUMERS} consumer applications, each reads every shard\n${s.fanout ? `enhanced fan-out: ${KINESIS_READ_LIMIT} records/s (2 MB/s) per shard each` : `shared: ${KINESIS_READ_LIMIT} records/s (2 MB/s) per shard / ${KINESIS_CONSUMERS} = ${o.share} each`}\nbehind: ${o.behind}/s per consumer\nshards needed by the sizing formula: ${o.needed}` },
    { node: 'bus', path: 'rule order-placed', text: `{\n  "source": ["shop.orders"],\n  "detail-type": ["OrderPlaced"]\n}\ntargets: 2 (up to 5 per rule)\nretry: 24 hours, up to 185 attempts (defaults)` },
  ]
}
