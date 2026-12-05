import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Pub/Sub: fan-out, load sharing and ordering keys ──
//
// Pub/Sub documentation: a topic can have many subscriptions and each subscription receives a copy of every message
// published after it was created (fan out). Subscribers attached to the same subscription each get a subset, and no
// two get the same messages (load balanced), so adding a subscription multiplies the copies while adding a
// subscriber divides one subscription's work. With message ordering enabled on a subscription, messages that share
// an ordering key are delivered in the order Pub/Sub received them; acknowledgments for later messages are not
// processed until those for earlier messages of the key are, and a redelivery redelivers every later message of the
// key, so one message that is never acknowledged holds its key (the docs suggest a dead-letter topic "to prevent
// indefinite message holding"). Without ordering the same message is redelivered by itself. A subscription keeps
// unacknowledged messages for 7 days by default (10 minutes to 31 days), then Pub/Sub may discard them. Cloud
// Monitoring: a steady small backlog with a growing oldest unacknowledged message age points to stuck messages.
// Here an order service publishes 900 order events a second for 60 customers, 15 a second each, the customer ID
// being the ordering key, and one subscriber client processes 300 a second: this example's numbers. Simplified:
// keys spread evenly over subscribers, every subscription has the same number of subscribers and the same ordering
// setting, the stuck message is one event of one customer that no subscription's subscriber ever acknowledges, and
// redelivery timing (the acknowledgment deadline, 10 seconds by default) is not modelled.

export interface GtopicSetup { subs: number; workers: number; mode: string }

export const GTOPIC_RATE = 900
export const GTOPIC_KEYS = 60
export const GTOPIC_PER_SUBSCRIBER = 300
export const GTOPIC_RETENTION_DAYS = 7
export const GTOPIC_ACK_DEADLINE = 10

export function gtopicParams(params: Params): GtopicSetup {
  return { subs: Number(p(params, 'subs', 1)), workers: Number(p(params, 'workers', 1)), mode: String(p(params, 'mode', 'off')) }
}

export function gtopicOutcome(s: GtopicSetup) {
  const ordered = s.mode === 'on' || s.mode === 'onstuck'
  const stuck = s.mode === 'offstuck' || s.mode === 'onstuck'
  const perKey = GTOPIC_RATE / GTOPIC_KEYS
  // Per subscription: with ordering, everything behind the stuck message on its key waits.
  const held = ordered && stuck ? perKey : 0
  const flowing = GTOPIC_RATE - held
  const capacity = s.workers * GTOPIC_PER_SUBSCRIBER
  const processed = Math.min(flowing, capacity)
  const growth = GTOPIC_RATE - processed
  return {
    ordered, stuck, perKey, held, flowing, capacity, processed, growth,
    copies: GTOPIC_RATE * s.subs,
    subscribers: s.subs * s.workers,
    perSubscriber: Math.round(flowing / s.workers),
    short: Math.max(0, flowing - capacity),
    oldest: stuck || growth > 0 ? 'growing' : 'steady',
  }
}

/** Each cycle: one second of publishing and delivery, then the backlog metrics, then a pause. */
export function gtopicCycle(round: number, ctx: SimContext) {
  const s = gtopicParams(ctx.params)
  const o = gtopicOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['publisher', 'topic'], color: COLORS.request, tag: `${GTOPIC_RATE} msg/s` })
    ctx.emit({ hops: ['topic', 'subs'], color: COLORS.request, tag: s.subs > 1 ? `${GTOPIC_RATE}/s x ${s.subs} copies` : `${GTOPIC_RATE}/s, 1 copy`, delay: 0.4 })
    ctx.emit({ hops: ['subs', 'workers'], color: o.short ? COLORS.miss : COLORS.request, tag: `${o.perSubscriber}/s each`, back: true, backColor: COLORS.hit, delay: 0.8 })
    if (o.stuck) ctx.emit({ hops: ['subs', 'workers'], color: COLORS.error, tag: o.ordered ? `customer-42: ${o.held}/s held` : 'customer-42 #7 again', delay: 1.3 })
    ctx.log('subs', `${s.subs} subscription${s.subs > 1 ? 's' : ''} x ${GTOPIC_RATE}/s = ${o.copies} copies/s; ${s.workers} subscriber${s.workers > 1 ? 's' : ''} each process ${o.processed}/s${o.growth ? `, backlog +${o.growth}/s` : ''}`, o.growth ? 'warn' : 'ok')
    if (o.stuck) ctx.log('workers', o.ordered ? `customer-42 #7 not acknowledged: ${o.held}/s for that key wait behind it` : 'customer-42 #7 not acknowledged: redelivered by itself, later messages pass', o.ordered ? 'err' : 'warn')
  } else {
    ctx.emit({ hops: ['subs', 'monitor'], color: COLORS.sync, tag: o.growth ? `backlog +${o.growth}/s` : o.stuck ? 'backlog 1, ageing' : 'backlog steady' })
    ctx.log('monitor', `num_unacked_messages_by_region ${o.growth ? `+${o.growth}/s` : o.stuck ? 'steady at 1' : 'near 0'}; oldest_unacked_message_age_by_region ${o.oldest}`, o.oldest === 'growing' ? 'warn' : 'info')
  }
  return 1.3
}

export function gtopicStats(ctx: SimContext): Stat[] {
  const s = gtopicParams(ctx.params)
  const o = gtopicOutcome(s)
  return [
    { node: 'subs', label: 'Backlog growth', value: `${o.growth}/s${s.subs > 1 ? ' each' : ''}`, num: o.growth, tone: o.growth ? 'bad' : 'good' },
    { node: 'subs', label: 'Held back per second', value: String(o.held), num: o.held, tone: o.held ? 'bad' : 'good' },
    { node: 'topic', label: 'Copies per second', value: String(o.copies), num: o.copies },
    { node: 'workers', label: 'Per subscriber', value: `${o.perSubscriber}/s`, num: o.perSubscriber, tone: o.short ? 'bad' : 'good' },
    { node: 'workers', label: 'Order per customer', value: o.ordered ? 'kept' : 'not kept' },
    { node: 'monitor', label: 'Oldest unacked age', value: o.oldest, tone: o.oldest === 'growing' ? 'bad' : 'good' },
    { node: 'publisher', label: 'Published', value: `${GTOPIC_RATE}/s`, num: GTOPIC_RATE },
  ]
}

export function gtopicConfig(ctx: SimContext): ConfigFile[] {
  const s = gtopicParams(ctx.params)
  const o = gtopicOutcome(s)
  const names = ['billing-sub', 'shipping-sub', 'email-sub', 'analytics-sub'].slice(0, s.subs)
  return [
    { node: 'subs', path: 'gcloud pubsub subscriptions create', text: names.map((n) => `gcloud pubsub subscriptions create ${n} \\\n  --topic=orders${o.ordered ? ' --enable-message-ordering' : ''}`).join('\n') + `\n# defaults: ack deadline ${GTOPIC_ACK_DEADLINE}s,\n# unacked messages kept ${GTOPIC_RETENTION_DAYS} days` },
    { node: 'workers', path: 'this example', text: `${GTOPIC_RATE} msg/s published, ${GTOPIC_KEYS} customers x ${o.perKey}/s\n${s.subs} subscription${s.subs > 1 ? 's' : ''} -> ${o.copies} copies/s\neach: ${s.workers} x ${GTOPIC_PER_SUBSCRIBER}/s = ${o.capacity}/s for ${o.flowing}/s\nbacklog +${o.growth}/s, held back ${o.held}/s` },
  ]
}
