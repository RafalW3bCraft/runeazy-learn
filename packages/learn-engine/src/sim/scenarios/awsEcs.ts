import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── An ECS rolling deployment on Fargate ──
//
// Amazon ECS Developer Guide and API reference: during a rolling update the service scheduler replaces running tasks
// with new ones. minimumHealthyPercent is the lower limit on healthy tasks, as a percent of the desired count,
// rounded up; maximumPercent is the upper limit on RUNNING or PENDING tasks, rounded down. The defaults for a
// replica service are 100% and 200%. The scheduler must be able to stop or start at least one task, or the
// deployment is stuck. Behind a load balancer a new task counts as healthy once the target group health check passes.
// The deployment circuit breaker fails a deployment when the tasks replaced for failing health checks reach its
// threshold: by default 50% of the desired count, rounded up, never below 3 or above 200; with rollback it returns
// to the last completed deployment. Fargate needs the awsvpc network mode and provides the capacity for extra
// tasks. Here a service of 4 tasks serves 350 requests a second, 100 per task; a round of replacement takes
// 2 minutes (start plus health check), and the scheduler is modelled in whole rounds: this example's numbers.

export interface EcsSetup { min: number; max: number; broken: boolean }

export const ECS_DESIRED = 4
export const ECS_TRAFFIC = 350
export const ECS_PER_TASK = 100
export const ECS_ROUND_MINUTES = 2

export function ecsParams(params: Params): EcsSetup {
  return { min: Number(p(params, 'min', '100')), max: Number(p(params, 'max', '200')), broken: Boolean(p(params, 'broken', false)) }
}

export function ecsThreshold(desired: number) {
  return Math.min(200, Math.max(3, Math.ceil(desired * 0.5)))
}

export function ecsOutcome(s: EcsSetup) {
  const minHealthy = Math.ceil((ECS_DESIRED * s.min) / 100)
  const maxRunning = Math.floor((ECS_DESIRED * s.max) / 100)
  const stopFirst = Math.max(0, ECS_DESIRED - minHealthy)
  const startFirst = Math.max(0, maxRunning - ECS_DESIRED)
  const batch = stopFirst + startFirst
  const stuck = batch === 0
  const threshold = ecsThreshold(ECS_DESIRED)
  const rounds = stuck ? 0 : s.broken ? Math.ceil(threshold / batch) : Math.ceil(ECS_DESIRED / batch)
  const lowest = stuck ? ECS_DESIRED : stopFirst ? minHealthy : ECS_DESIRED
  const capacity = lowest * ECS_PER_TASK
  return {
    minHealthy, maxRunning, stopFirst, startFirst, batch, stuck, threshold, rounds, lowest,
    minutes: rounds * ECS_ROUND_MINUTES,
    peak: stuck ? ECS_DESIRED : ECS_DESIRED + startFirst,
    dropped: Math.max(0, ECS_TRAFFIC - capacity),
    failed: s.broken && !stuck ? threshold : 0,
    state: stuck ? 'stuck' : s.broken ? 'rolled back' : 'completed',
  }
}

/** One cycle per replacement round, then a pause. */
export function ecsCycle(round: number, ctx: SimContext) {
  const s = ecsParams(ctx.params)
  const o = ecsOutcome(s)
  const span = Math.max(1, o.rounds) + 2
  const t = round % span
  if (t >= span - 1) return 1.4
  ctx.emit({ hops: ['users', 'alb'], color: COLORS.request, tag: `${ECS_TRAFFIC} req/s` })
  if (o.stuck) {
    ctx.emit({ hops: ['alb', 'old'], color: COLORS.request, tag: `${ECS_DESIRED} old tasks`, back: true, backColor: COLORS.hit, delay: 0.4 })
    if (t === 0) ctx.log('ecs', `cannot stop or start a task: min ${o.minHealthy} and max ${o.maxRunning} of ${ECS_DESIRED}; deployment stuck`, 'err')
    return 1.3
  }
  const inDeploy = t < o.rounds
  const short = inDeploy && o.dropped > 0
  ctx.emit({ hops: ['alb', 'old'], color: short ? COLORS.miss : COLORS.request, tag: inDeploy ? `${o.lowest} healthy` : s.broken ? `${ECS_DESIRED} old tasks` : 'drained', back: true, backColor: short ? COLORS.miss : COLORS.hit, delay: 0.4 })
  if (short) ctx.emit({ hops: ['alb', 'users'], color: COLORS.error, tag: `${o.dropped} req/s dropped`, reply: true, delay: 1 })
  if (inDeploy) {
    ctx.emit({ hops: ['ecs', 'new'], color: COLORS.sync, tag: `start ${o.batch}`, delay: 0.2 })
    if (s.broken) ctx.emit({ hops: ['new', 'ecs'], color: COLORS.error, tag: 'health check failed', reply: true, delay: 0.9 })
    ctx.log('ecs', `round ${t + 1}: ${o.stopFirst ? `stop ${o.stopFirst} old, ` : ''}start ${o.batch} new (at most ${o.maxRunning} running, at least ${o.minHealthy} healthy)`, short ? 'warn' : 'info')
  } else if (t === o.rounds) {
    if (s.broken) ctx.log('ecs', `circuit breaker: ${o.failed} tasks failed health checks (threshold ${o.threshold}); deployment FAILED, rolled back`, 'err')
    else {
      ctx.emit({ hops: ['alb', 'new'], color: COLORS.request, tag: `${ECS_DESIRED} new tasks`, back: true, backColor: COLORS.hit, delay: 0.5 })
      ctx.log('ecs', `deployment COMPLETED in ${o.minutes} min; peak ${o.peak} tasks`, 'ok')
    }
  }
  return 1.3
}

export function ecsStats(ctx: SimContext): Stat[] {
  const s = ecsParams(ctx.params)
  const o = ecsOutcome(s)
  return [
    { node: 'alb', label: 'Dropped per second', value: String(o.dropped), num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'old', label: 'Lowest healthy', value: `${o.lowest} of ${ECS_DESIRED}`, num: o.lowest, tone: o.lowest < ECS_DESIRED ? 'bad' : 'good' },
    { node: 'new', label: 'Peak tasks', value: String(o.peak), num: o.peak },
    { node: 'new', label: 'Failed new tasks', value: String(o.failed), num: o.failed, tone: o.failed ? 'bad' : 'good' },
    { node: 'ecs', label: 'Deployment', value: o.stuck ? 'stuck' : s.broken ? 'rolled back' : `done in ${o.minutes} min`, num: o.minutes, tone: o.stuck || s.broken ? 'bad' : 'good' },
    { node: 'users', label: 'Requests', value: `${ECS_TRAFFIC}/s`, num: ECS_TRAFFIC },
  ]
}

export function ecsConfig(ctx: SimContext): ConfigFile[] {
  const s = ecsParams(ctx.params)
  const o = ecsOutcome(s)
  return [
    { node: 'ecs', path: 'service deployment configuration', text: `desiredCount: ${ECS_DESIRED}\nminimumHealthyPercent: ${s.min}  -> at least ${o.minHealthy} healthy\nmaximumPercent: ${s.max}  -> at most ${o.maxRunning} running\ndeploymentCircuitBreaker: enable, rollback (threshold ${o.threshold})` },
    { node: 'new', path: 'this example', text: `${ECS_PER_TASK} req/s per task, ${ECS_TRAFFIC} req/s in total\nper round: stop ${o.stopFirst} old, start ${o.batch} new\nrounds: ${o.rounds} x ${ECS_ROUND_MINUTES} min` },
  ]
}
