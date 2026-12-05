import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Functions: the hosting plan's timeout and the 230-second HTTP limit ──
//
// Microsoft Learn (Azure Functions hosting options; host.json reference; Improve Azure Functions performance and
// reliability; Azure Queue storage trigger; Event-driven scaling; Premium plan; read 2026-12-05): the functionTimeout
// property in host.json sets the timeout for every function execution in the app. When an execution exceeds it, a
// timeout error occurs and the language worker process restarts. Defaults and maximums per plan: Consumption plan
// (legacy) 5 minutes, at most 10; Flex Consumption, Premium and Dedicated 30 minutes, unbounded (-1). Regardless of
// that setting, an HTTP triggered function has at most 230 seconds to respond, because of the default idle timeout of
// Azure Load Balancer; for longer work Microsoft suggests passing the payload to a queue processed by a queue trigger
// function, returning an immediate response (or the Durable Functions async pattern). When a queue trigger function
// fails, Functions retries it up to five times for a message, including the first try, then adds a message to the
// queue <name>-poison; the default visibilityTimeout is zero, so a failed message reappears at once. Cold starts: the
// Consumption plan can scale to zero and cold starts are expected; Flex Consumption has always ready instances, 0 by
// default; every Premium plan keeps at least one instance running.
//
// Here a user exports a report whose job takes the number of minutes you set: this example's workload. Either the
// HTTP function makes the report while the browser waits, or it queues a message and answers 202 Accepted at once
// for a queue function to make it; the third design also raises functionTimeout to 00:10:00 on Consumption (its
// maximum) or to 01:00:00 on Flex Consumption and Premium (a fixed bound, as host.json advice prefers to -1).
// Simplifications: one job, the app idle before it; cold start latency is not timed (Microsoft gives no figure); the
// enqueue counts as 0 s of waiting; after the 230 s limit the HTTP execution is modelled as running on to its timeout
// (the documentation states only the response limit); retries follow each other with no delay; each timed-out run
// counts one worker restart; the 60-minute scale-in and 10-minute platform update grace periods, Dedicated and
// Container Apps hosting are left out.

export interface AzfnSetup { plan: string; minutes: number; design: string }

export const AZFN_HTTP_LIMIT_SECONDS = 230
export const AZFN_QUEUE_ATTEMPTS = 5
export const AZFN_PLANS: Record<string, { name: string; dflt: number; max: number | null; raised: number; warm: number }> = {
  consumption: { name: 'Consumption', dflt: 5, max: 10, raised: 10, warm: 0 },
  flex: { name: 'Flex Consumption', dflt: 30, max: null, raised: 60, warm: 0 },
  premium: { name: 'Premium', dflt: 30, max: null, raised: 60, warm: 1 },
}

export function azfnParams(params: Params): AzfnSetup {
  return {
    plan: String(p(params, 'plan', 'consumption')),
    minutes: Number(p(params, 'minutes', 8)),
    design: String(p(params, 'design', 'http')),
  }
}

export function azfnOutcome(s: AzfnSetup) {
  const plan = AZFN_PLANS[s.plan] ?? AZFN_PLANS.consumption
  const queued = s.design !== 'http'
  const timeout = s.design === 'raised' ? plan.raised : plan.dflt
  const runSeconds = s.minutes * 60
  const finishes = s.minutes <= timeout
  const executions = queued ? (finishes ? 1 : AZFN_QUEUE_ATTEMPTS) : 1
  const timedOut = finishes ? 0 : executions
  const cutOff = !queued && runSeconds > AZFN_HTTP_LIMIT_SECONDS
  const received = queued ? finishes : finishes && !cutOff
  return {
    plan: plan.name, timeout, planDefault: plan.dflt, planMax: plan.max, warm: plan.warm,
    coldStart: plan.warm === 0,
    wait: queued ? 0 : Math.min(runSeconds, AZFN_HTTP_LIMIT_SECONDS),
    cutOff,
    response: queued ? '202 Accepted' : cutOff ? 'none in 230 s' : finishes ? '200 OK' : 'error',
    executions, timedOut,
    queueRuns: queued ? executions : 0,
    retries: queued ? executions - 1 : 0,
    poison: queued && !finishes ? 1 : 0,
    computeMinutes: executions * Math.min(s.minutes, timeout),
    received: received ? 1 : 0,
  }
}

const timespan = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`

/** Each cycle: the export request, then the work and its outcome, then a pause. */
export function azfnCycle(round: number, ctx: SimContext) {
  const s = azfnParams(ctx.params)
  const o = azfnOutcome(s)
  const turn = round % 3
  if (turn === 2) return 1.4
  const where = s.design === 'http' ? 'api' : 'worker'
  if (turn === 0) {
    if (o.coldStart) ctx.emit({ hops: ['app', 'api'], color: COLORS.miss, tag: 'cold start: 0 warm' })
    ctx.emit({ hops: ['user', 'api'], color: COLORS.request, tag: 'POST /export', delay: 0.3 })
    if (s.design === 'http') {
      if (o.cutOff) ctx.emit({ hops: ['api', 'user'], color: COLORS.error, tag: 'no response in 230 s', reply: true, delay: 1.2 })
      else if (o.received) ctx.emit({ hops: ['api', 'user'], color: COLORS.hit, tag: `200 OK after ${o.wait} s`, reply: true, delay: 1.2 })
      else ctx.emit({ hops: ['api', 'user'], color: COLORS.error, tag: 'timeout error', reply: true, delay: 1.2 })
      ctx.log('api', o.cutOff ? `the browser waits ${o.wait} s and gets no response: an HTTP function has ${AZFN_HTTP_LIMIT_SECONDS} s to respond` : `report made in ${o.wait} s, within the ${AZFN_HTTP_LIMIT_SECONDS} s HTTP limit`, o.cutOff ? 'err' : 'ok')
    } else {
      ctx.emit({ hops: ['api', 'queue'], color: COLORS.sync, tag: 'enqueue job', delay: 0.6 })
      ctx.emit({ hops: ['api', 'user'], color: COLORS.hit, tag: '202 Accepted', reply: true, delay: 0.9 })
      ctx.log('api', 'job queued; 202 Accepted returned at once', 'ok')
    }
    return 1.4
  }
  if (s.design !== 'http') {
    ctx.emit({ hops: ['queue', 'worker'], color: o.timedOut ? COLORS.miss : COLORS.request, tag: o.executions > 1 ? `dequeued ${o.executions} times` : 'dequeue', back: !o.timedOut, backColor: COLORS.hit })
  }
  ctx.emit({ hops: ['app', where], color: o.timedOut ? COLORS.error : COLORS.sync, tag: o.timedOut ? `timeout at ${o.timeout} min` : `${s.minutes} min of ${o.timeout}`, delay: 0.6 })
  ctx.log(where, o.timedOut
    ? `the ${s.minutes} min job passes functionTimeout ${timespan(o.timeout)}: ${o.timedOut} timed-out run${o.timedOut > 1 ? 's' : ''}, the worker process restarts${o.poison ? `; message moved to the poison queue after ${AZFN_QUEUE_ATTEMPTS} tries` : ''}`
    : `the ${s.minutes} min job finishes within functionTimeout ${timespan(o.timeout)}`, o.timedOut ? 'err' : 'ok')
  return 1.4
}

export function azfnStats(ctx: SimContext): Stat[] {
  const s = azfnParams(ctx.params)
  const o = azfnOutcome(s)
  return [
    { node: 'user', label: 'Caller wait', value: `${o.wait} s`, num: o.wait, tone: o.cutOff ? 'bad' : 'neutral' },
    { node: 'user', label: 'Reports received', value: `${o.received} of 1`, num: o.received, tone: o.received ? 'good' : 'bad' },
    { node: 'api', label: 'HTTP response limit', value: `${AZFN_HTTP_LIMIT_SECONDS} s`, num: AZFN_HTTP_LIMIT_SECONDS },
    { node: 'api', label: 'Response', value: o.response, tone: o.response === 'none in 230 s' || o.response === 'error' ? 'bad' : 'good' },
    { node: 'queue', label: 'Retries', value: String(o.retries), num: o.retries, tone: o.retries ? 'bad' : 'neutral' },
    { node: 'queue', label: 'Poison messages', value: String(o.poison), num: o.poison, tone: o.poison ? 'bad' : 'good' },
    { node: 'worker', label: 'Executions', value: String(o.queueRuns), num: o.queueRuns },
    { node: 'app', label: 'Function timeout', value: `${o.timeout} min`, num: o.timeout },
    { node: 'app', label: 'Timed-out runs', value: String(o.timedOut), num: o.timedOut, tone: o.timedOut ? 'bad' : 'good' },
    { node: 'app', label: 'Minutes of compute', value: `${o.computeMinutes} min`, num: o.computeMinutes },
    { node: 'app', label: 'Warm instances', value: String(o.warm), num: o.warm, tone: o.warm ? 'good' : 'neutral' },
  ]
}

export function azfnConfig(ctx: SimContext): ConfigFile[] {
  const s = azfnParams(ctx.params)
  const o = azfnOutcome(s)
  const host = s.design === 'raised'
    ? `{\n  "version": "2.0",\n  "functionTimeout": "${timespan(o.timeout)}"\n}`
    : `{\n  "version": "2.0"\n}\n// no functionTimeout: the ${o.plan} default,\n// ${o.planDefault} minutes, applies`
  return [
    { node: 'app', path: 'host.json', text: host },
    { node: 'app', path: `${o.plan} plan`, text: `functionTimeout default ${o.planDefault} min, maximum ${o.planMax === null ? 'unbounded' : `${o.planMax} min`}\nHTTP response: at most ${AZFN_HTTP_LIMIT_SECONDS} s on every plan\nwarm instances when idle: ${o.warm}${o.warm ? ' (Premium keeps at least one)' : ''}` },
    { node: 'queue', path: 'this example', text: `report job: ${s.minutes} min\n${s.design === 'http' ? 'made inside the HTTP request' : 'queued; up to 5 tries, then <queue>-poison'}\nexecutions: ${o.executions}, timed out: ${o.timedOut}\nreports received: ${o.received} of 1` },
  ]
}
