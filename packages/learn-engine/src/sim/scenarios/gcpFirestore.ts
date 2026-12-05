import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Ramping writes into Firestore, with Bigtable as the contrast ──
//
// Firestore documentation (Best practices; Understand reads and writes at scale; Sharded timestamps; Standard edition
// index overview; Understand error codes): Firestore partitions data into key ranges called splits and adds splits
// under load. Splitting is not instantaneous: after a few minutes of sustained load it introduces split boundaries,
// and if operations are spread evenly over the key range, write throughput can double every few minutes. Traffic that
// outpaces splitting meets high latency and ABORTED, RESOURCE_EXHAUSTED or DEADLINE_EXCEEDED errors. Automatic
// document IDs use a scatter algorithm; sequential IDs move the hot spot to the newest split, so more splits do not
// help. A collection whose documents carry a sequential indexed field, such as a timestamp, is limited to 500 writes
// a second; exempting the field from indexing removes the limit. A write updates the document and its index entries
// together, and by default every non-array, non-map field gets an ascending and a descending index.
// Bigtable documentation (Understand performance; Schema design best practices): a table has one index, the row key;
// an SSD node provides up to 14,000 rows a second for a write-only workload of 1 KB rows, an estimate; sequential
// row keys push writes onto a single node.
//
// This example's numbers, not Google's: a new collection takes 500 writes a second before its first split (Google
// publishes no starting figure; 500 is the figure it gives for a collection that cannot be spread), "every few
// minutes" is 5 minutes, sequential IDs are held to the same 500 a second, and every write over the accepted rate
// fails, where the real service first slows down and the client libraries retry. Orders have 6 plain fields.

export interface GfireSetup { ramp: string; key: string; target: number }

export const GFIRE_START = 500
export const GFIRE_SEQUENTIAL_INDEX_LIMIT = 500
export const GFIRE_STEP_MINUTES = 5
export const GFIRE_FIELDS = 6
export const GFIRE_BIGTABLE_NODE_WRITES = 14000

export function gfireParams(params: Params): GfireSetup {
  return { ramp: String(p(params, 'ramp', 'once')), key: String(p(params, 'key', 'spread')), target: Number(p(params, 'target', 4000)) }
}

export function gfireOutcome(s: GfireSetup) {
  const spread = s.key === 'spread'
  const factor = s.ramp === 'half' ? 1.5 : 2
  const sentAt = (k: number) => (s.ramp === 'once' ? s.target : Math.min(s.target, Math.round(GFIRE_START * factor ** k)))
  const roomAt = (k: number) => (spread ? GFIRE_START * 2 ** k : GFIRE_START)
  const period = (k: number) => {
    const sent = sentAt(k)
    const accepted = Math.min(sent, roomAt(k))
    return { minute: k * GFIRE_STEP_MINUTES, sent, accepted, failed: sent - accepted }
  }
  let doublings = 0
  while (GFIRE_START * 2 ** doublings < s.target) doublings++
  let rampSteps = 0
  while (sentAt(rampSteps) < s.target) rampSteps++
  const steps = spread ? Math.max(doublings, rampSteps) : null
  const shown = spread ? steps! : Math.max(rampSteps, 2)
  const periods = Array.from({ length: shown + 1 }, (_, k) => period(k))
  const hour = period(60 / GFIRE_STEP_MINUTES)
  const indexed = GFIRE_FIELDS - (s.key === 'time' ? 0 : 1)
  return {
    spread, doublings, rampSteps, steps, periods,
    minutes: steps === null ? null : steps * GFIRE_STEP_MINUTES,
    sentStart: periods[0].sent,
    acceptedStart: periods[0].accepted,
    failStart: periods[0].failed,
    failLater: hour.failed,
    failedWrites: spread ? periods.reduce((sum, q) => sum + q.failed * GFIRE_STEP_MINUTES * 60, 0) : null,
    entries: indexed * 2,
    limit: spread ? null : s.key === 'time' ? 'sequential indexed field' : 'sequential document IDs',
    bigtableNodes: Math.ceil(s.target / GFIRE_BIGTABLE_NODE_WRITES),
    bigtableHot: s.key === 'seq',
  }
}

/** One cycle per 5-minute period of the ramp, then a pause. */
export function gfireCycle(round: number, ctx: SimContext) {
  const s = gfireParams(ctx.params)
  const o = gfireOutcome(s)
  const t = round % (o.periods.length + 1)
  if (t === o.periods.length) return 1.4
  const q = o.periods[t]
  ctx.emit({ hops: ['app', 'firestore'], color: COLORS.request, tag: `${q.sent} writes/s` })
  ctx.emit({ hops: ['firestore', 'docs'], color: q.failed ? COLORS.miss : COLORS.request, tag: `${q.accepted}/s accepted`, back: true, backColor: COLORS.hit, delay: 0.4 })
  ctx.emit({ hops: ['firestore', 'index'], color: s.key === 'time' ? COLORS.miss : COLORS.request, tag: `${o.entries} entries each`, delay: 0.5 })
  if (q.failed) ctx.emit({ hops: ['firestore', 'app'], color: COLORS.error, tag: `${q.failed}/s fail`, reply: true, delay: 1 })
  if (t === 0) ctx.emit({ hops: ['app', 'bigtable'], color: COLORS.sync, tag: `${o.bigtableNodes} node${o.bigtableNodes > 1 ? 's' : ''} for ${s.target}/s`, delay: 0.2 })
  ctx.log('firestore', `minute ${q.minute}: ${q.sent} writes/s sent, ${q.accepted}/s accepted${q.failed ? `, ${q.failed}/s fail with ABORTED or RESOURCE_EXHAUSTED` : ''}`, q.failed ? 'err' : 'ok')
  if (t === 0) {
    ctx.log('docs', o.spread ? `automatic IDs spread writes over the key range: splits can double throughput every ${GFIRE_STEP_MINUTES} min` : o.limit === 'sequential indexed field' ? 'document keys are spread, but the createdAt index is not' : 'sequential IDs: every new document lands at the end of the key range', o.spread ? 'info' : 'warn')
    ctx.log('index', s.key === 'time' ? `createdAt is indexed and always increasing: collection limited to ${GFIRE_SEQUENTIAL_INDEX_LIMIT} writes/s` : `${o.entries} index entries a write; createdAt is exempt from indexing`, s.key === 'time' ? 'warn' : 'info')
    ctx.log('bigtable', `${o.bigtableNodes} SSD node${o.bigtableNodes > 1 ? 's' : ''} for ${s.target} rows/s; one index, the row key${o.bigtableHot ? '; sequential row keys would load a single node' : ''}`, o.bigtableHot ? 'warn' : 'info')
  }
  return 1.3
}

export function gfireStats(ctx: SimContext): Stat[] {
  const s = gfireParams(ctx.params)
  const o = gfireOutcome(s)
  return [
    { node: 'firestore', label: 'Failing at the start', value: `${o.failStart}/s`, num: o.failStart, tone: o.failStart ? 'bad' : 'good' },
    { node: 'firestore', label: 'Failing after an hour', value: `${o.failLater}/s`, num: o.failLater, tone: o.failLater ? 'bad' : 'good' },
    { node: 'docs', label: 'Accepted at the start', value: `${o.acceptedStart}/s`, num: o.acceptedStart },
    o.minutes === null
      ? { node: 'docs', label: 'Minutes to target', value: 'never', tone: 'bad' }
      : { node: 'docs', label: 'Minutes to target', value: String(o.minutes), num: o.minutes },
    { node: 'index', label: 'Index entries per write', value: String(o.entries), num: o.entries },
    { node: 'bigtable', label: 'Bigtable nodes needed', value: String(o.bigtableNodes), num: o.bigtableNodes },
    { node: 'app', label: 'Sent at the start', value: `${o.sentStart}/s`, num: o.sentStart },
  ]
}

export function gfireConfig(ctx: SimContext): ConfigFile[] {
  const s = gfireParams(ctx.params)
  const o = gfireOutcome(s)
  const id = s.key === 'seq' ? 'orders/order-000481516' : 'orders/Jx3kQ9vTz0aLm2PbR7cY'
  return [
    { node: 'firestore', path: 'this example, minute by minute', text: o.periods.map((q) => `minute ${String(q.minute).padStart(2)}: sent ${q.sent}/s, accepted ${q.accepted}/s, failed ${q.failed}/s`).join('\n') + (o.spread ? `\ntarget reached after ${o.minutes} min` : `\nheld at ${GFIRE_START}/s by ${o.limit}`) },
    { node: 'docs', path: 'document name', text: `${id}\n(${s.key === 'seq' ? 'the app counts up: new documents sort last' : 'automatic ID: scattered over the key range'})` },
    { node: 'index', path: 'index entries for one order', text: `fields: customerId, status, total, currency, itemCount, createdAt\nascending + descending entry per indexed field\ncreatedAt: ${s.key === 'time' ? 'indexed (the default)' : 'exempt from indexing'}\n${o.entries / 2} fields x 2 = ${o.entries} entries a write` },
    { node: 'bigtable', path: 'the same writes in Bigtable', text: `SSD node: up to ${GFIRE_BIGTABLE_NODE_WRITES} rows/s written (estimate)\n${s.target}/s needs ${o.bigtableNodes} node${o.bigtableNodes > 1 ? 's' : ''}\nindex: the row key only${o.bigtableHot ? '\nsequential row keys load a single node' : ''}` },
  ]
}
