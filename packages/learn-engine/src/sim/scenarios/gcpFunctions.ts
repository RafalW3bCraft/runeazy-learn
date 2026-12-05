import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── An event-driven Cloud Run function and its trigger's retries ──
//
// Google Cloud documentation (Cloud Run, Eventarc and Pub/Sub guides, read 2026-12-05): a Cloud Run function is built
// from source into a container and deployed as a Cloud Run service. Every event-driven function gets its events from
// an Eventarc trigger, which delivers each one as an HTTP request in CloudEvents format and uses Pub/Sub as its
// transport. Retries are a property of the trigger, not of the function. A trigger for a Cloud Run destination can
// make a single delivery attempt with no retries (gcloud --max-retry-attempts=1; the default when the trigger is
// created from the Cloud Run page of the console); otherwise retries are on (the default in gcloud, Terraform and the
// Eventarc page). Eventarc Standard delivers at least once: an event the destination does not acknowledge is sent
// again with a delay that starts at 10 seconds and grows with each failure up to 600 seconds, for the 24 hours
// Eventarc keeps a message, and is then discarded unless the subscription has a dead-letter topic (maximum delivery
// attempts 5 to 100, default 5, counted approximately). A push delivery is acknowledged by status 102, 200, 201, 202
// or 204; any other status, or an expired acknowledgment deadline, is a failure. Handlers that can be retried should
// be idempotent, with the event ID as the key.
//
// Here an import publishes 400 "order placed" events. The function adds the order's loyalty points to a ledger, then
// asks a receipt service for a receipt. Either the receipt service is down for the first 60 seconds, or 20 events
// have no email address and the receipt step throws on them every time. All of that is this example's. Simplifications:
// the delay doubles after each failure (10, 20, 40 ... 600 s; Google documents only the two ends); the 400 events
// arrive together; the dead-letter topic takes an event after exactly 5 attempts; push backoff, delivery rate control,
// the acknowledgment deadline and duplicates of successful deliveries are not modelled.

export interface GfnSetup { retry: string; fault: string; idem: boolean }

export const GFN_EVENTS = 400
export const GFN_BAD_EVENTS = 20
export const GFN_OUTAGE_SECONDS = 60
export const GFN_MIN_BACKOFF = 10
export const GFN_MAX_BACKOFF = 600
export const GFN_RETENTION_SECONDS = 24 * 3600
export const GFN_DEAD_LETTER_ATTEMPTS = 5

export function gfnParams(params: Params): GfnSetup {
  return { retry: String(p(params, 'retry', 'off')), fault: String(p(params, 'fault', 'outage')), idem: Boolean(p(params, 'idem', false)) }
}

/** Seconds after the first delivery at which an unacknowledged event is delivered again, within the retention window. */
export function gfnSchedule(attempts = Infinity, window = GFN_RETENTION_SECONDS) {
  const at: number[] = []
  let t = 0
  let delay = GFN_MIN_BACKOFF
  while (t < window && at.length < attempts) {
    at.push(t)
    t += delay
    delay = Math.min(GFN_MAX_BACKOFF, delay * 2)
  }
  return at
}

export function gfnOutcome(s: GfnSetup) {
  const outage = s.fault !== 'bug'
  const retries = s.retry !== 'off'
  const deadLetter = s.retry === 'dlq'
  const failing = outage ? GFN_EVENTS : GFN_BAD_EVENTS
  const schedule = gfnSchedule(retries ? (deadLetter ? GFN_DEAD_LETTER_ATTEMPTS : Infinity) : 1)
  // An outage ends: the first delivery after it succeeds, if the trigger is still trying by then.
  const firstGood = outage ? schedule.findIndex((t) => t >= GFN_OUTAGE_SECONDS) : -1
  const recovered = firstGood >= 0
  const tries = recovered ? firstGood + 1 : schedule.length
  const failedTries = recovered ? firstGood : schedule.length
  const completed = GFN_EVENTS - failing + (recovered ? failing : 0)
  const deadLettered = !recovered && deadLetter ? failing : 0
  const redeliveries = failing * (tries - 1)
  return {
    failing, tries, failedTries, recovered, completed, deadLettered, redeliveries,
    deliveries: GFN_EVENTS - failing + failing * tries,
    failed: failing * failedTries,
    lost: GFN_EVENTS - completed - deadLettered,
    // The points are added before the receipt step fails, so every redelivery adds them again unless the handler checks the event ID.
    duplicates: s.idem ? 0 : redeliveries,
    lastAt: schedule[tries - 1],
    state: recovered ? 'all processed' : deadLettered ? 'dead-lettered' : retries ? 'discarded after 24 h' : 'dropped',
  }
}

const clock = (seconds: number) => (seconds >= 3600 ? `${Math.round(seconds / 3600)} h` : `${seconds} s`)

/** One cycle per delivery shown (at most four: the first three and the last), then the outcome and a pause. */
export function gfnCycle(round: number, ctx: SimContext) {
  const s = gfnParams(ctx.params)
  const o = gfnOutcome(s)
  const shown = Math.min(o.tries, 4)
  const span = shown + 2
  const t = round % span
  if (t === span - 1) return 1.4
  const schedule = gfnSchedule(o.tries)
  if (t < shown) {
    const n = t === shown - 1 ? o.tries : t + 1
    const first = n === 1
    const good = first ? GFN_EVENTS - o.failing : o.recovered && n === o.tries ? o.failing : 0
    const bad = first ? o.failing : good ? 0 : o.failing
    ctx.emit({ hops: ['trigger', 'fn'], color: first ? COLORS.request : COLORS.miss, tag: first ? `${GFN_EVENTS} events` : `delivery ${n}: ${o.failing} events` })
    if (first || !s.idem) ctx.emit({ hops: ['fn', 'ledger'], color: COLORS.sync, tag: first ? 'add points' : 'add points again', delay: 0.5 })
    else ctx.emit({ hops: ['fn', 'ledger'], color: COLORS.hit, tag: 'event ID seen: skip', delay: 0.5 })
    ctx.emit({ hops: ['fn', 'receipts'], color: bad ? COLORS.miss : COLORS.request, tag: 'send receipt', back: good > 0, backColor: COLORS.hit, delay: 0.9 })
    if (good) ctx.emit({ hops: ['fn', 'trigger'], color: COLORS.hit, tag: `${good} acknowledged`, reply: true, delay: 1.5 })
    if (bad) ctx.emit({ hops: ['fn', 'trigger'], color: COLORS.error, tag: `${bad} x error 500`, reply: true, delay: 1.7 })
    const when = first ? 'delivery 1' : `delivery ${n} at ${clock(schedule[n - 1])}`
    ctx.log('fn', `${when}: ${good} acknowledged, ${bad} failed at the receipt step${!first && !s.idem ? '; points added again' : ''}`, bad ? 'err' : 'ok')
    return 1.5
  }
  if (o.deadLettered) ctx.emit({ hops: ['trigger', 'dlq'], color: COLORS.sync, tag: `${o.deadLettered} events` })
  ctx.log('trigger', o.recovered
    ? `all ${GFN_EVENTS} events acknowledged, the last after ${o.tries} deliveries (${clock(o.lastAt)})`
    : o.deadLettered ? `${o.deadLettered} events forwarded to the dead-letter topic after ${o.tries} delivery attempts`
      : s.retry === 'off' ? `single delivery attempt: ${o.lost} unacknowledged events dropped`
        : `${o.lost} events still unacknowledged after ${clock(GFN_RETENTION_SECONDS)} and ${o.tries} deliveries each: discarded`,
  o.lost ? 'err' : o.deadLettered ? 'warn' : 'ok')
  return 1.5
}

export function gfnStats(ctx: SimContext): Stat[] {
  const s = gfnParams(ctx.params)
  const o = gfnOutcome(s)
  return [
    { node: 'trigger', label: 'Events lost', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'trigger', label: 'Deliveries', value: String(o.deliveries), num: o.deliveries },
    { node: 'fn', label: 'Failed invocations', value: String(o.failed), num: o.failed, tone: o.failed > GFN_EVENTS ? 'bad' : 'neutral' },
    { node: 'fn', label: 'Tries per failing event', value: String(o.tries), num: o.tries, tone: o.tries > 10 ? 'bad' : 'neutral' },
    { node: 'ledger', label: 'Duplicate point awards', value: String(o.duplicates), num: o.duplicates, tone: o.duplicates ? 'bad' : 'good' },
    { node: 'receipts', label: 'Receipts sent', value: `${o.completed} of ${GFN_EVENTS}`, num: o.completed, tone: o.completed === GFN_EVENTS ? 'good' : 'bad' },
    { node: 'dlq', label: 'Dead-lettered', value: String(o.deadLettered), num: o.deadLettered },
  ]
}

export function gfnConfig(ctx: SimContext): ConfigFile[] {
  const s = gfnParams(ctx.params)
  const o = gfnOutcome(s)
  const trigger = [
    'gcloud eventarc triggers create orders-to-points \\',
    '  --destination-run-service=award-points \\',
    '  --event-filters="type=google.cloud.pubsub.topic.v1.messagePublished" \\',
    `  --transport-topic=projects/PROJECT_ID/topics/orders${s.retry === 'off' ? ' \\\n  --max-retry-attempts=1' : ''}`,
    s.retry === 'off' ? '# one delivery attempt, no retries' : `# retries on: delay ${GFN_MIN_BACKOFF} s to ${GFN_MAX_BACKOFF} s, messages kept ${clock(GFN_RETENTION_SECONDS)}`,
    ...(s.retry === 'dlq' ? ['gcloud pubsub subscriptions update SUBSCRIPTION_ID \\', '  --dead-letter-topic=orders-dead-letter \\', `  --max-delivery-attempts=${GFN_DEAD_LETTER_ATTEMPTS}`] : []),
  ]
  const handler = s.idem
    ? '@functions_framework.cloud_event\ndef award_points(cloud_event):\n    order = decode(cloud_event)\n    # one transaction: skip if this event ID is recorded\n    add_points_once(cloud_event["id"], order)\n    send_receipt(order)  # an error here means "deliver again"'
    : '@functions_framework.cloud_event\ndef award_points(cloud_event):\n    order = decode(cloud_event)\n    add_points(order)  # runs again on every delivery\n    send_receipt(order)  # an error here means "deliver again"'
  return [
    { node: 'trigger', path: 'Eventarc trigger (gcloud)', text: trigger.join('\n') },
    { node: 'fn', path: 'main.py (sketch)', text: handler },
    { node: 'ledger', path: 'this example', text: `${GFN_EVENTS} events, ${o.failing} failing ${s.fault === 'bug' ? 'on every delivery' : `for ${GFN_OUTAGE_SECONDS} s`}\n${o.tries === 1 ? '1 delivery' : `${o.tries} deliveries`} per failing event, ${o.failedTries} failed\nduplicate point awards: ${o.duplicates}\noutcome: ${o.state}` },
  ]
}
