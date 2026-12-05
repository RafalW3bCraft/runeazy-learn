import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Event Hubs capacity: throughput units, partitions and processor instances, with Event Grid for alerts ──
//
// Microsoft Learn, "Scaling with Event Hubs" and "Azure Event Hubs quotas and limits": in the standard tier one
// throughput unit (TU) gives ingress of up to 1 MB or 1,000 events a second, whichever comes first, and egress of up
// to 2 MB or 4,096 events a second. A namespace can have up to 40 TUs, shared by all its event hubs, partitions and
// consumers. Beyond the purchased TUs ingress is throttled with an EventHubsException whose Reason is ServiceBusy;
// egress is not throttled with exceptions but cannot go beyond the TUs either. "Auto inflate in Azure Event Hubs":
// standard tier only; it starts at the TUs you choose and scales up automatically to a maximum you set, and it never
// scales back down. The partition count is set when an event hub is created (1 to 32 in standard) and cannot be
// changed afterwards outside the premium and dedicated tiers. Partitions are the ceiling for consumer parallelism:
// only one epoch consumer (EventProcessorClient, EventHubConsumerClient) owns a partition in a consumer group at a
// time, and processor instances beyond the partition count are assigned no partition and sit idle. Processors save
// checkpoints (offsets) per partition in a checkpoint store such as Blob Storage. "Features and terminology": event
// retention in standard defaults to 1 hour (maximum 7 days), and events become unavailable when it expires.
// Event Grid, "Delivery and retry": push delivery, at least once, retried on a fixed exponential schedule for up to
// 30 attempts or 1,440 minutes (both defaults), then dropped or dead-lettered if a dead-letter location is set.
//
// This example's numbers: devices send 4,000 telemetry events a second of 1 KB each, so the 1,000 events a second
// per TU binds before 1 MB. One consumer group reads the stream; each processor instance handles 600 events a second.
// One reading in 200 is an alert that the processors publish to an Event Grid topic, which pushes it to a handler.
// Simplifications: steady state only (auto-inflate is shown after it has scaled up; the time it takes and producer
// retries are not modelled); egress never binds because one consumer group reads at most what was accepted, under
// half the egress limit; a processor's 600 a second does not depend on how many partitions it owns, and partitions
// are assumed evenly loaded (round-robin, no partition key); retention is fixed at the 1 hour default; the Event Grid
// handler always succeeds, so retries are described but not modelled.

export interface AzehSetup { tus: string; partitions: number; processors: number }

export const AZEH_RATE = 4000
export const AZEH_TU_IN = 1000
export const AZEH_TU_OUT_MB = 2
export const AZEH_PER_PROCESSOR = 600
export const AZEH_AUTO_MIN = 2
export const AZEH_AUTO_MAX = 10
export const AZEH_RETENTION_HOURS = 1
export const AZEH_ALERT_EVERY = 200
export const AZEH_GRID_ATTEMPTS = 30
export const AZEH_GRID_TTL_MIN = 1440

export function azehParams(params: Params): AzehSetup {
  return { tus: String(p(params, 'tus', '2')), partitions: Number(p(params, 'partitions', '8')), processors: Number(p(params, 'processors', 4)) }
}

export function azehOutcome(s: AzehSetup) {
  const auto = s.tus === 'auto'
  const start = auto ? AZEH_AUTO_MIN : Math.max(1, Math.round(Number(s.tus)))
  const tus = auto ? Math.min(AZEH_AUTO_MAX, Math.max(start, Math.ceil(AZEH_RATE / AZEH_TU_IN))) : start
  const capacity = tus * AZEH_TU_IN
  const accepted = Math.min(AZEH_RATE, capacity)
  const throttled = AZEH_RATE - accepted
  const partitions = Math.max(1, Math.round(s.partitions))
  const processors = Math.max(1, Math.round(s.processors))
  const active = Math.min(processors, partitions)
  const idle = processors - active
  const processed = Math.min(accepted, active * AZEH_PER_PROCESSOR)
  const behind = accepted - processed
  // Events enqueue at `accepted` a second and are read at `processed`; the oldest unread event ages by
  // (1 - processed / accepted) seconds each second, so it reaches the retention period after this many hours.
  const expireHours = behind > 0 ? Math.round((AZEH_RETENTION_HOURS / (behind / accepted)) * 10) / 10 : null
  return {
    auto, start, tus, capacity, accepted, throttled, partitions, processors, active, idle, processed, behind, expireHours,
    perProcessor: Math.ceil(partitions / active),
    backlogPerMinute: behind * 60,
    alerts: Math.round(processed / AZEH_ALERT_EVERY),
    /** TUs needed for the ingress and processors needed to keep up, given the partitions. */
    tusNeeded: Math.ceil(AZEH_RATE / AZEH_TU_IN),
    processorsNeeded: Math.ceil(accepted / AZEH_PER_PROCESSOR),
    partitionLimited: Math.ceil(accepted / AZEH_PER_PROCESSOR) > partitions,
  }
}

/** Each cycle: one second of sends, then the reads, checkpoints and alerts, then a pause. */
export function azehCycle(round: number, ctx: SimContext) {
  const s = azehParams(ctx.params)
  const o = azehOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['devices', 'namespace'], color: o.throttled ? COLORS.miss : COLORS.request, tag: `${AZEH_RATE}/s` })
    ctx.emit({ hops: ['namespace', 'partitions'], color: COLORS.request, tag: `${o.accepted}/s over ${o.partitions}`, delay: 0.5 })
    if (o.throttled) ctx.emit({ hops: ['namespace', 'devices'], color: COLORS.error, tag: `${o.throttled}/s ServiceBusy`, reply: true, delay: 0.9 })
    ctx.log('namespace', `${o.tus} TU${o.tus > 1 ? 's' : ''}${o.auto ? ` (auto-inflated from ${o.start}, max ${AZEH_AUTO_MAX})` : ''}: ingress up to ${o.capacity} events/s; ${AZEH_RATE} sent${o.throttled ? `, ${o.throttled}/s throttled with ServiceBusy` : ', none throttled'}`, o.throttled ? 'err' : 'ok')
  } else {
    const late = o.behind > 0
    ctx.emit({ hops: ['partitions', 'processors'], color: late ? COLORS.miss : COLORS.hit, tag: `${o.processed}/s read` })
    ctx.emit({ hops: ['processors', 'eventgrid'], color: COLORS.sync, tag: `${o.alerts} alerts/s`, delay: 0.8 })
    ctx.log('processors', `${o.active} of ${o.processors} processor${o.processors > 1 ? 's' : ''} own the ${o.partitions} partitions${o.idle ? `; ${o.idle} idle with no partition` : ''}; ${o.processed}/s processed${late ? `, ${o.behind}/s falling behind` : ', caught up'}`, late || o.idle ? 'warn' : 'ok')
    if (late) ctx.log('partitions', `unread events reach the ${AZEH_RETENTION_HOURS} hour retention after ${o.expireHours} h and then expire unread`, 'err')
    ctx.log('eventgrid', `${o.alerts} alerts/s pushed to the handler; failed deliveries retried up to ${AZEH_GRID_ATTEMPTS} attempts or ${AZEH_GRID_TTL_MIN} min`, 'info')
  }
  return 1.3
}

export function azehStats(ctx: SimContext): Stat[] {
  const s = azehParams(ctx.params)
  const o = azehOutcome(s)
  return [
    { node: 'devices', label: 'Throttled ingress', value: `${o.throttled}/s`, num: o.throttled, tone: o.throttled ? 'bad' : 'good' },
    { node: 'devices', label: 'Events sent', value: `${AZEH_RATE}/s`, num: AZEH_RATE },
    { node: 'namespace', label: 'Throughput units', value: o.auto ? `${o.tus} (auto)` : String(o.tus), num: o.tus },
    { node: 'namespace', label: 'Ingress limit', value: `${o.capacity}/s`, num: o.capacity },
    { node: 'partitions', label: 'Events accepted', value: `${o.accepted}/s`, num: o.accepted },
    { node: 'partitions', label: 'Unread events expire', value: o.expireHours === null ? 'never' : `after ${o.expireHours} h`, num: o.expireHours ?? 0, tone: o.expireHours === null ? 'good' : 'bad' },
    { node: 'processors', label: 'Falling behind', value: `${o.behind}/s`, num: o.behind, tone: o.behind ? 'bad' : 'good' },
    { node: 'processors', label: 'Idle processors', value: String(o.idle), num: o.idle, tone: o.idle ? 'bad' : 'good' },
    { node: 'processors', label: 'Events processed', value: `${o.processed}/s`, num: o.processed },
    { node: 'eventgrid', label: 'Alerts pushed', value: `${o.alerts}/s`, num: o.alerts },
  ]
}

export function azehConfig(ctx: SimContext): ConfigFile[] {
  const s = azehParams(ctx.params)
  const o = azehOutcome(s)
  return [
    { node: 'namespace', path: 'namespace (standard tier)', text: `throughput units: ${o.auto ? `${o.start}, auto-inflate on, maximum ${AZEH_AUTO_MAX} (now ${o.tus})` : o.tus}\nper TU: ingress ${AZEH_TU_IN} events/s or 1 MB/s, egress 4096 events/s or ${AZEH_TU_OUT_MB} MB/s\ningress limit: ${o.capacity} events/s for ${AZEH_RATE} sent (1 KB each)\nthrottled: ${o.throttled}/s (ServiceBusy)` },
    { node: 'partitions', path: 'event hub telemetry', text: `partitions: ${o.partitions} (fixed at creation in standard)\nretention: ${AZEH_RETENTION_HOURS} hour (default; up to 7 days)\nconsumer group: $Default\nunread events expire: ${o.expireHours === null ? 'never, processors keep up' : `after ${o.expireHours} h`}` },
    { node: 'processors', path: 'this example', text: `${o.processors} EventProcessorClient instance${o.processors > 1 ? 's' : ''}, ${AZEH_PER_PROCESSOR} events/s each\nowning a partition: ${o.active}  idle: ${o.idle}\nup to ${o.perProcessor} partition${o.perProcessor > 1 ? 's' : ''} per active instance\ncheckpoints: Blob Storage container, one per consumer group\nprocessed ${o.processed}/s, behind ${o.behind}/s` },
    { node: 'eventgrid', path: 'event subscription alerts', text: `delivery: push to a webhook handler\nretry: up to ${AZEH_GRID_ATTEMPTS} attempts or ${AZEH_GRID_TTL_MIN} minutes (defaults)\nschedule: 10 s, 30 s, 1 min, 5 min, 10 min, 30 min, 1 h, ...\ndead-letter: a Blob Storage container (off unless set)` },
  ]
}
