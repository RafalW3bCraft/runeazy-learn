import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Service Bus duplicate detection: the MessageId and the detection window ──
//
// Microsoft Learn, "Duplicate detection in Azure Service Bus": a send can be committed into the queue while the
// acknowledgment never reaches the client, leaving the client in doubt; duplicate detection lets the sender resend
// the same message and the queue discards duplicate copies. With it enabled, Service Bus keeps track of the
// application-controlled MessageId of every message sent during a time window; a new message whose MessageId was
// logged in the window is reported as accepted (the send succeeds) but instantly ignored and dropped. Only the
// MessageId is considered (MessageId plus PartitionKey when partitioning is on). The window defaults to 10 minutes,
// minimum 20 seconds, maximum 7 days, and a larger window costs throughput because every recorded MessageId must be
// matched against new ones. The basic tier does not support duplicate detection, and "Enable duplicate message
// detection" says it can only be turned on when the queue or topic is created (the window can be changed later).
// "Message transfers, locks, and settlement": receivers should still check the message-id, because a peek-locked
// message whose lock expires is delivered again.
//
// Here a checkout service sends 20 orders a second to an orders queue, and a payment worker charges a card for every
// order message it receives. During a 5-minute network fault 1 send a second (300 orders) is committed but its
// acknowledgment is lost: this example's numbers. When the connection comes back, the checkout resends all 300 in one
// go, a number of minutes you set after the fault began. Simplifications: every in-doubt send really was committed;
// the 300 originals were sent evenly, one a second, from minute 0 to minute 5; the resend happens at one instant; a
// MessageId leaves the history exactly one window after it was sent; partitioning is off; the worker has no
// idempotency check of its own, so every duplicate copy it receives is a second charge. "IDs in history" is this
// example's arithmetic (send rate x window), not a figure Microsoft publishes.

export interface AzsbSetup { mode: string; window: number; resend: number }

export const AZSB_RATE = 20
export const AZSB_DOUBT = 300
export const AZSB_FAULT_MIN = 5

export function azsbParams(params: Params): AzsbSetup {
  return { mode: String(p(params, 'mode', 'orderid')), window: Number(p(params, 'window', 10)), resend: Number(p(params, 'resend', 8)) }
}

export function azsbOutcome(s: AzsbSetup) {
  const detecting = s.mode !== 'off'
  const stableId = s.mode === 'orderid'
  const perMinute = AZSB_DOUBT / AZSB_FAULT_MIN
  // Originals sent at minute i / 60 (i = 0..299). At the resend, an original is still in the history when it was
  // sent less than `window` minutes earlier; those older than the window have expired and their resends get through.
  const expired = Math.min(AZSB_DOUBT, Math.max(0, Math.round((s.resend - s.window) * perMinute)))
  const dropped = detecting && stableId ? AZSB_DOUBT - expired : 0
  const accepted = AZSB_DOUBT - dropped
  return {
    detecting, stableId, expired, dropped,
    accepted,
    chargedTwice: accepted,
    history: detecting ? AZSB_RATE * s.window * 60 : 0,
    resent: AZSB_DOUBT,
    // Age of the oldest in-doubt original when the resend arrives.
    oldestAge: s.resend,
  }
}

const MODE_TEXT: Record<string, string> = { off: 'duplicate detection off', orderid: 'MessageId = order ID', guid: 'new GUID per send' }

/** One cycle per step: the fault, the resend, the queue's decision, the worker's charges, then a pause. */
export function azsbCycle(round: number, ctx: SimContext) {
  const s = azsbParams(ctx.params)
  const o = azsbOutcome(s)
  const t = round % 5
  if (t === 4) return 1.4
  if (t === 0) {
    ctx.emit({ hops: ['checkout', 'queue'], color: COLORS.request, tag: 'send order 1042' })
    ctx.emit({ hops: ['queue', 'checkout'], color: COLORS.error, tag: 'ack lost', reply: true, delay: 0.8 })
    ctx.log('queue', `order 1042 committed at minute 0${o.detecting ? `, MessageId logged for ${s.window} min` : ''}`, 'info')
    ctx.log('checkout', `network fault: ${AZSB_DOUBT} sends in doubt between minute 0 and minute ${AZSB_FAULT_MIN}`, 'warn')
    return 1.3
  }
  if (t === 1) {
    ctx.emit({ hops: ['checkout', 'queue'], color: COLORS.miss, tag: `resend ${AZSB_DOUBT} at ${s.resend} min` })
    if (o.detecting) ctx.emit({ hops: ['queue', 'history'], color: COLORS.sync, tag: o.stableId ? 'same MessageIds?' : 'new GUIDs', delay: 0.5 })
    ctx.log('checkout', `connection back: resending ${AZSB_DOUBT} orders, ${MODE_TEXT[s.mode] ?? s.mode}`, 'info')
    return 1.3
  }
  if (t === 2) {
    ctx.emit({ hops: ['queue', 'checkout'], color: COLORS.hit, tag: 'all sends succeed', reply: true })
    if (o.detecting) {
      ctx.log('history', o.stableId
        ? `${o.dropped} MessageIds still in the ${s.window}-min window: dropped; ${o.expired} older than the window: expired`
        : `no resent MessageId was logged before: nothing to drop`, o.accepted ? 'warn' : 'ok')
    } else ctx.log('history', 'duplicate detection off: no MessageIds kept', 'warn')
    ctx.log('queue', `${o.accepted} duplicate copies enqueued, ${o.dropped} dropped`, o.accepted ? 'err' : 'ok')
    return 1.3
  }
  if (o.accepted) {
    ctx.emit({ hops: ['queue', 'worker'], color: COLORS.error, tag: `${o.accepted} duplicates` })
    ctx.log('worker', `${o.chargedTwice} customers charged twice`, 'err')
  } else {
    ctx.emit({ hops: ['queue', 'worker'], color: COLORS.hit, tag: 'each order once' })
    ctx.log('worker', 'every order charged once', 'ok')
  }
  return 1.3
}

export function azsbStats(ctx: SimContext): Stat[] {
  const s = azsbParams(ctx.params)
  const o = azsbOutcome(s)
  return [
    { node: 'worker', label: 'Charged twice', value: String(o.chargedTwice), num: o.chargedTwice, tone: o.chargedTwice ? 'bad' : 'good' },
    { node: 'queue', label: 'Duplicates enqueued', value: String(o.accepted), num: o.accepted, tone: o.accepted ? 'bad' : 'good' },
    { node: 'history', label: 'Duplicates dropped', value: String(o.dropped), num: o.dropped },
    { node: 'history', label: 'IDs in history', value: String(o.history), num: o.history },
    { node: 'checkout', label: 'Resent orders', value: String(o.resent), num: o.resent },
    { node: 'checkout', label: 'Oldest resend age', value: `${o.oldestAge} min`, num: o.oldestAge },
  ]
}

export function azsbConfig(ctx: SimContext): ConfigFile[] {
  const s = azsbParams(ctx.params)
  const o = azsbOutcome(s)
  return [
    { node: 'queue', path: 'orders queue', text: o.detecting ? `requiresDuplicateDetection: true\nduplicateDetectionHistoryTimeWindow: PT${s.window}M\n(set at creation; the window can change later)` : `requiresDuplicateDetection: false\n(can only be enabled when the queue is created)` },
    { node: 'checkout', path: 'send (this example)', text: s.mode === 'guid' ? `message_id = str(uuid4())   # new on every send\nresend after ${s.resend} min: ${o.accepted} copies get in` : `message_id = order_id\nresend after ${s.resend} min, window ${o.detecting ? `${s.window} min` : 'none'}\nexpired: ${o.detecting ? o.expired : AZSB_DOUBT}, dropped: ${o.dropped}` },
  ]
}
