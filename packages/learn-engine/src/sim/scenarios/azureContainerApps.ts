import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Container Apps: a KEDA queue scale rule, scale to zero and the cool down ──
//
// Microsoft Learn, "Set scaling rules in Azure Container Apps" (read 2026-12-05): Container Apps scales a revision's
// replicas with KEDA. A custom scale rule wraps a ScaledObject-based KEDA scaler, such as azure-servicebus with
// queueName and messageCount metadata. Limits: minimum replicas default 0, maximum replicas default 10, at most
// 1,000. Scale behavior: KEDA polls the event source every 30 seconds; desiredReplicas = ceil(currentMetricValue /
// targetMetricValue); from zero, a queue length above 0 scales the app to 1; after that each step scales to
// min(maxReplicaCount, desiredReplicas, max(4, 2 x currentReplicaCount)), so the steps run 1, 4, 8, 16, 32; the
// scale up stabilization window is 0 seconds and the scale down stabilization window 300 seconds; a scale down removes
// 100% of the replicas that need to go; once the queue length is 0, KEDA waits the 300-second cool down period before
// scaling the app to 0, and the cool down applies only to that last step. Billing in Azure Container Apps: a revision
// scaled to zero incurs no resource charges; a revision held at a minimum replica count above zero can be billed at
// the reduced idle rate; above the minimum every replica pays the active rate. "Reducing cold-start time": scaling
// from zero makes the next event wait for the image pull, provisioning and application start. KEDA docs
// (azure-service-bus scaler): messageCount defaults to 5 active messages.
//
// Here an order worker reads a Service Bus queue. A burst of 3,000 orders lands on an empty queue just after a poll,
// each replica handles 1 message a second and a new replica needs 20 seconds to pull its image and start: this
// example's numbers. Simplifications: time runs in whole seconds, replicas only start at polls and each poll makes one
// scale step (the Kubernetes autoscaler's own sync loop is folded into the 30-second poll); a message leaves the
// queue length when a replica has processed it; a replica processes nothing until it has started and then works at a
// fixed rate; no messages arrive after the burst; the scale down stabilization window and the cool down are applied as
// one rule (replicas fall to the highest desired count seen at polls in the last 300 seconds, never below minimum);
// replica-seconds count active replicas from the burst until the app is back at its minimum, and idle replicas held
// by the minimum are reported separately; replica counts are treated as guaranteed, though the docs call them a target.

export interface AcaSetup { target: number; min: number; max: number }

export const ACA_BURST = 3000
export const ACA_RATE = 1
export const ACA_COLD = 20
export const ACA_POLL = 30
export const ACA_COOLDOWN = 300

export function acaParams(params: Params): AcaSetup {
  return {
    target: Number(p(params, 'target', '5')),
    min: Number(p(params, 'min', '0')),
    max: Number(p(params, 'max', '10')),
  }
}

/** One scale step at a poll, as the scale behavior table describes it. */
export function acaStep(current: number, desired: number, max: number) {
  if (desired <= current) return current
  if (current === 0) return 1
  return Math.min(max, desired, Math.max(4, 2 * current))
}

export function acaOutcome(s: AcaSetup) {
  let queue = ACA_BURST
  let replicas = s.min // replicas asked for
  const ready: number[] = Array.from({ length: s.min }, () => 0) // second each replica can work from
  const polls: { t: number; queue: number; desired: number; replicas: number }[] = []
  const history: { t: number; desired: number }[] = []
  let firstWork = -1
  let drained = -1
  let back = -1
  let peak = s.min
  let replicaSeconds = 0
  let coldStarts = 0
  let done = 0
  for (let t = 0; t < 3600; t++) {
    if (t > 0 && t % ACA_POLL === 0) {
      const desired = queue > 0 ? Math.ceil(queue / s.target) : 0
      history.push({ t, desired })
      if (desired > replicas) {
        const next = Math.max(s.min, acaStep(replicas, desired, s.max))
        for (let i = replicas; i < next; i++) { ready.push(t + ACA_COLD); coldStarts++ }
        replicas = next
      } else {
        const recent = history.filter((h) => h.t > t - ACA_COOLDOWN).map((h) => h.desired)
        const keep = Math.max(s.min, ...recent)
        if (keep < replicas) { replicas = keep; ready.length = keep }
      }
      peak = Math.max(peak, replicas)
      polls.push({ t, queue, desired, replicas })
      if (drained >= 0 && replicas === s.min) { back = t; break }
    }
    const working = ready.filter((r) => r <= t).length
    if (replicas > s.min || queue > 0) replicaSeconds += replicas
    if (queue > 0 && working > 0) {
      if (firstWork < 0) firstWork = t
      const take = Math.min(queue, working * ACA_RATE)
      queue -= take
      done += take
      if (queue === 0) drained = t + 1
    }
  }
  const firstDesired = Math.ceil(ACA_BURST / s.target)
  return {
    firstDesired,
    capped: firstDesired > s.max,
    peak,
    firstWait: firstWork,
    drained,
    back,
    tail: back - drained,
    coldStarts,
    replicaSeconds,
    idle: s.min,
    done,
    polls,
    pollsToPeak: polls.findIndex((x) => x.replicas === peak) + 1,
  }
}

/** Each cycle: one poll of the queue, the scale decision, the replicas at work, then a pause. */
export function acaCycle(round: number, ctx: SimContext) {
  const s = acaParams(ctx.params)
  const o = acaOutcome(s)
  // show the polls where something changes: every scale step, the first poll that finds the queue empty, the last
  const keys = o.polls.map((x, i) => ({ ...x, prev: i ? o.polls[i - 1].replicas : s.min }))
    .filter((x, i, all) => i === 0 || i === all.length - 1 || x.replicas !== x.prev || (x.queue === 0 && o.polls[i - 1].queue > 0))
  const span = keys.length + 1
  const k = round % span
  if (k === span - 1) return 1.4
  const poll = keys[k]
  const prev = poll.prev
  if (k === 0) {
    ctx.emit({ hops: ['orders', 'queue'], color: COLORS.request, tag: `${ACA_BURST} orders` })
    ctx.log('orders', `a burst of ${ACA_BURST} orders lands on the queue; ${s.min ? `${s.min} replica${s.min > 1 ? 's' : ''} already running` : 'the app is at 0 replicas'}`, 'info')
  }
  ctx.emit({ hops: ['keda', 'queue'], color: COLORS.sync, tag: `poll at ${poll.t} s`, back: true, backColor: COLORS.sync, delay: 0.2 })
  const grew = poll.replicas > prev
  const shrank = poll.replicas < prev
  if (grew) {
    ctx.emit({ hops: ['keda', 'replicas'], color: COLORS.sync, tag: `scale to ${poll.replicas}`, delay: 0.6 })
    ctx.emit({ hops: ['registry', 'replicas'], color: COLORS.miss, tag: `pull image x${poll.replicas - prev}`, delay: 0.8 })
  }
  if (shrank) ctx.emit({ hops: ['keda', 'replicas'], color: COLORS.sync, tag: `scale in to ${poll.replicas}`, delay: 0.6 })
  if (poll.queue > 0 && prev > 0) ctx.emit({ hops: ['queue', 'replicas'], color: COLORS.request, tag: `${poll.queue} waiting`, back: true, backColor: COLORS.hit, delay: 1 })
  const why = poll.queue > 0
    ? `queue ${poll.queue}: ceil(${poll.queue} / ${s.target}) = ${poll.desired} desired`
    : 'queue empty'
  const act = grew
    ? prev === 0 ? 'scale 0 -> 1 (activation)' : `scale ${prev} -> ${poll.replicas} (step limit max(4, 2 x ${prev}), max ${s.max})`
    : shrank ? `scale in ${prev} -> ${poll.replicas} after 300 s` : poll.queue > 0 ? `hold ${poll.replicas}` : `hold ${poll.replicas} for the 300 s wait`
  ctx.log('keda', `t=${poll.t} s ${why}; ${act}`, grew && o.capped && poll.replicas === s.max ? 'warn' : 'info')
  if (k === span - 2) ctx.log('replicas', `backlog drained at ${o.drained} s; back at ${s.min} replicas at ${o.back} s; ${o.replicaSeconds} replica-seconds`, 'ok')
  return 1.3
}

export function acaStats(ctx: SimContext): Stat[] {
  const s = acaParams(ctx.params)
  const o = acaOutcome(s)
  return [
    { node: 'orders', label: 'Orders in the burst', value: String(ACA_BURST), num: ACA_BURST },
    { node: 'queue', label: 'Backlog drained in', value: `${o.drained} s`, num: o.drained, tone: o.drained > 400 ? 'bad' : 'neutral' },
    { node: 'queue', label: 'First order waits', value: `${o.firstWait} s`, num: o.firstWait, tone: o.firstWait ? 'bad' : 'good' },
    { node: 'keda', label: 'Desired replicas', value: String(o.firstDesired), num: o.firstDesired, tone: o.capped ? 'bad' : 'neutral' },
    { node: 'keda', label: 'Back to minimum after', value: `${o.back} s`, num: o.back },
    { node: 'replicas', label: 'Peak replicas', value: String(o.peak), num: o.peak },
    { node: 'replicas', label: 'Replica-seconds', value: String(o.replicaSeconds), num: o.replicaSeconds },
    { node: 'replicas', label: 'Idle replicas kept', value: String(o.idle), num: o.idle, tone: o.idle ? 'bad' : 'neutral' },
    { node: 'registry', label: 'Cold starts', value: String(o.coldStarts), num: o.coldStarts },
  ]
}

export function acaConfig(ctx: SimContext): ConfigFile[] {
  const s = acaParams(ctx.params)
  const o = acaOutcome(s)
  return [
    { node: 'keda', path: 'container app template (scale)', text: `scale:\n  minReplicas: ${s.min}\n  maxReplicas: ${s.max}\n  rules:\n  - name: orders-queue\n    custom:\n      type: azure-servicebus\n      metadata:\n        queueName: orders\n        messageCount: '${s.target}'` },
    { node: 'replicas', path: 'this example', text: `${ACA_BURST} orders, ${ACA_RATE} per second per replica, ${ACA_COLD} s cold start\npolls: ${o.polls.map((x) => x.replicas).join(', ')} replicas\nfirst order waits ${o.firstWait} s, drained at ${o.drained} s\nback to ${s.min} at ${o.back} s, ${o.replicaSeconds} replica-seconds` },
  ]
}
