import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── SNS fan-out into SQS: the visibility timeout and the redrive policy ──
//
// Amazon SNS Developer Guide: a message published to a topic is pushed to every subscribed endpoint; a subscribed SQS
// queue gets its own copy as an SQS message. Amazon SQS Developer Guide and API reference: a received message stays in
// the queue but is hidden for the visibility timeout (default 30 seconds, 0 seconds to 12 hours). If it is not deleted
// before the timeout expires it becomes visible again and can be received by another consumer, so a consumer that
// needs longer than the timeout causes a duplicate. A redrive policy names a dead-letter queue and a maxReceiveCount
// (1 to 1,000, default 10): when a message's receive count exceeds it, SQS moves the message to the dead-letter
// queue. A long timeout delays every retry of a failed attempt.
//
// Here one order is published to a topic with two subscribed standard queues. The invoice queue's workers take a
// time you set to build an invoice and delete the message; its redrive policy has maxReceiveCount 5: this example's
// numbers. Simplifications: a worker is always polling, so a visible message is received at once; every delivery
// runs to the end and makes an invoice; the first worker's late DeleteMessage removes the message (AWS says a
// delete with an old receipt handle succeeds as a request but might not delete the message, so a real queue can
// redeliver more often); the rare extra copy a standard queue may deliver is not modelled. The analytics queue's
// consumer is fast and deletes its copy after one receive.

export interface SqsSetup { visibility: number; work: number; crash: boolean }

export const SQS_MAX_RECEIVES = 5
export const SQS_QUEUES = 2

export function sqsParams(params: Params): SqsSetup {
  return { visibility: Number(p(params, 'visibility', 30)), work: Number(p(params, 'work', 45)), crash: Boolean(p(params, 'crash', false)) }
}

export function sqsOutcome(s: SqsSetup) {
  // Deliveries the message would get before a delete lands: one every `visibility` seconds until `work` has passed.
  const wanted = s.crash ? Infinity : Math.ceil(s.work / s.visibility)
  const dead = wanted > SQS_MAX_RECEIVES
  const receives = dead ? SQS_MAX_RECEIVES : wanted
  const invoices = s.crash ? 0 : receives
  return {
    receives, invoices, dead,
    duplicates: Math.max(0, invoices - 1),
    deadAfter: dead ? SQS_MAX_RECEIVES * s.visibility : 0,
    retryAfter: s.visibility,
    copies: SQS_QUEUES,
    end: dead ? 'dead-letter queue' : 'deleted',
  }
}

/** One cycle per step of an order's life: publish, each receive, then the delete or the move to the dead-letter queue. */
export function sqsCycle(round: number, ctx: SimContext) {
  const s = sqsParams(ctx.params)
  const o = sqsOutcome(s)
  const span = o.receives + 3
  const t = round % span
  if (t === span - 1) return 1.4
  if (t === 0) {
    ctx.emit({ hops: ['topic', 'invoices'], color: COLORS.request, tag: 'order 1042' })
    ctx.emit({ hops: ['topic', 'analytics'], color: COLORS.request, tag: 'order 1042', delay: 0.2 })
    ctx.log('topic', `Publish order 1042: one copy to each of ${o.copies} subscribed queues`, 'info')
    ctx.log('analytics', 'order 1042 received once and deleted', 'ok')
    return 1.3
  }
  if (t <= o.receives) {
    const at = (t - 1) * s.visibility
    const again = t > 1
    ctx.emit({ hops: ['invoices', 'workers'], color: again ? COLORS.miss : COLORS.request, tag: `receive ${t} at ${at} s` })
    if (s.crash) ctx.emit({ hops: ['workers', 'invoices'], color: COLORS.error, tag: 'crashed, no delete', reply: true, delay: 0.9 })
    ctx.log('invoices', `ReceiveMessage: order 1042, ApproximateReceiveCount ${t}, hidden until ${at + s.visibility} s`, again ? 'warn' : 'info')
    ctx.log('workers', s.crash ? `worker crashed on order 1042 (receive ${t})` : `building invoice ${t} for order 1042, ready at ${at + s.work} s`, s.crash ? 'err' : again ? 'warn' : 'info')
    return 1.3
  }
  if (o.dead) {
    ctx.emit({ hops: ['invoices', 'dlq'], color: COLORS.error, tag: `moved at ${o.deadAfter} s` })
    ctx.log('invoices', `order 1042 received ${SQS_MAX_RECEIVES} times and not deleted: moved to the dead-letter queue at ${o.deadAfter} s`, 'err')
    ctx.log('dlq', `order 1042 arrived after ${o.receives} receives${o.invoices ? ` and ${o.invoices} invoices` : ''}`, 'err')
  } else {
    ctx.emit({ hops: ['workers', 'invoices'], color: COLORS.hit, tag: `DeleteMessage at ${s.work} s`, reply: true })
    ctx.log('invoices', `DeleteMessage: order 1042 removed at ${s.work} s after ${o.receives} receive${o.receives > 1 ? 's' : ''}`, o.duplicates ? 'warn' : 'ok')
    if (o.duplicates) ctx.log('workers', `${o.invoices} invoices created for order 1042: ${o.duplicates} duplicate${o.duplicates > 1 ? 's' : ''}`, 'err')
  }
  return 1.3
}

export function sqsStats(ctx: SimContext): Stat[] {
  const s = sqsParams(ctx.params)
  const o = sqsOutcome(s)
  return [
    { node: 'invoices', label: 'Receives per message', value: String(o.receives), num: o.receives, tone: o.receives > 1 ? 'bad' : 'good' },
    { node: 'invoices', label: 'Retry after a failure', value: `${o.retryAfter} s`, num: o.retryAfter },
    { node: 'workers', label: 'Invoices per order', value: String(o.invoices), num: o.invoices, tone: o.invoices === 1 ? 'good' : 'bad' },
    { node: 'dlq', label: 'In dead-letter queue', value: o.dead ? '1 message' : '0 messages', num: o.dead ? 1 : 0, tone: o.dead ? 'bad' : 'good' },
    { node: 'dlq', label: 'Dead-lettered after', value: o.dead ? `${o.deadAfter} s` : 'never', num: o.deadAfter, tone: o.dead ? 'bad' : 'good' },
    { node: 'topic', label: 'Copies per publish', value: String(o.copies), num: o.copies },
    { node: 'analytics', label: 'Analytics receives', value: '1', num: 1, tone: 'good' },
  ]
}

export function sqsConfig(ctx: SimContext): ConfigFile[] {
  const s = sqsParams(ctx.params)
  const o = sqsOutcome(s)
  return [
    { node: 'invoices', path: 'queue attributes', text: `VisibilityTimeout: ${s.visibility}\nReceiveMessageWaitTimeSeconds: 20\nMessageRetentionPeriod: 345600\nRedrivePolicy: {"deadLetterTargetArn":\n  "arn:aws:sqs:us-east-1:123456789012:invoices-dlq",\n  "maxReceiveCount":"${SQS_MAX_RECEIVES}"}` },
    { node: 'workers', path: 'this example', text: s.crash
      ? `the worker crashes on every receive and never deletes\nreceives: ${o.receives}, one every ${s.visibility} s\nmoved to the dead-letter queue at ${SQS_MAX_RECEIVES} x ${s.visibility} = ${o.deadAfter} s`
      : `processing time ${s.work} s, visibility timeout ${s.visibility} s\nreceives: ${o.dead ? `${SQS_MAX_RECEIVES} (the limit; ceil(${s.work} / ${s.visibility}) is more)` : `ceil(${s.work} / ${s.visibility}) = ${o.receives}`}\ninvoices: ${o.invoices}, ${o.dead ? `then dead-lettered at ${o.deadAfter} s` : `deleted at ${s.work} s`}` },
    { node: 'topic', path: 'subscriptions', text: `orders topic (standard)\n  sqs  arn:aws:sqs:us-east-1:123456789012:invoices\n  sqs  arn:aws:sqs:us-east-1:123456789012:analytics` },
  ]
}
