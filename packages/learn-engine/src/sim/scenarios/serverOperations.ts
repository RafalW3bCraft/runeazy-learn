import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'

export const SERVER_OPERATION_TOPICS = ['job-scheduling', 'load-testing', 'workflow-engines', 'profiling-gc'] as const
export type ServerOperationTopic = typeof SERVER_OPERATION_TOPICS[number]

/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

/** Minutes past 02:00 at which the order-export CronJob (schedule every five minutes) comes due in the half hour shown. */
export const CRON_TIMES = [0, 5, 10, 15, 20, 25]
/** Unix time in minutes of 2026-11-23 02:00 UTC: the CronJob controller names each Job <cronjob>-<scheduled minute>. */
export const CRON_BASE_MINUTE = 29923320
export type CronPolicy = 'Allow' | 'Forbid' | 'Replace'

/**
 * Six scheduled times, five minutes apart; every run works for `duration` minutes. With concurrencyPolicy Allow every
 * schedule creates a Job, so long runs overlap. Forbid skips a schedule while a run is still active (with
 * startingDeadlineSeconds: 30 it is not started late either). Replace deletes the running Job and starts the new one.
 */
export function cronRuns(duration: number, policy: string) {
  const runs: { at: number; end: number; outcome: 'complete' | 'killed' | 'skipped' }[] = []
  let peak = 0
  for (const at of CRON_TIMES) {
    const active = runs.filter((run) => run.outcome !== 'skipped' && run.end > at)
    if (active.length && policy === 'Forbid') {
      runs.push({ at, end: at, outcome: 'skipped' })
      continue
    }
    if (policy === 'Replace') for (const run of active) { run.end = at; run.outcome = 'killed' }
    runs.push({ at, end: at + duration, outcome: 'complete' })
    peak = Math.max(peak, runs.filter((run) => run.outcome !== 'skipped' && run.end > at).length)
  }
  const count = (outcome: string) => runs.filter((run) => run.outcome === outcome).length
  return { runs, created: runs.length - count('skipped'), skipped: count('skipped'), killed: count('killed'), completed: count('complete'), peak }
}

const clock = (minute: number) => `02:${String(minute).padStart(2, '0')}`
/** Animation seconds per simulated minute of the CronJob timeline. */
const CRON_MINUTE = 0.5

/**
 * The order-export CronJob over half an hour. The CronJob controller creates a Job through the API server at each
 * scheduled time, the Job controller starts a pod, and the pod copies the last five minutes of orders out of
 * PostgreSQL until it completes. Skipped schedules (Forbid) are recorded as events; Replace deletes the running Job.
 */
function cronCycle(_k: number, ctx: SimContext) {
  const duration = p(ctx.params, 'duration', 3), policy = p(ctx.params, 'policy', 'Allow')
  const plan = cronRuns(duration, policy)
  const toPod = leg(ctx, 'cron', 'api') + leg(ctx, 'api', 'jobs') + leg(ctx, 'jobs', 'pod')
  let last = 0
  for (const run of plan.runs) {
    const at = run.at * CRON_MINUTE, name = `order-export-${CRON_BASE_MINUTE + run.at}`
    if (run.outcome === 'skipped') {
      ctx.emit({ hops: ['cron', 'api'], color: COLORS.miss, tag: 'skipped', tagTone: 'warn', delay: at })
      ctx.log('cron', `Normal  JobAlreadyActive  cronjob/order-export  Not starting job because prior execution is running and concurrency policy is Forbid`, 'warn')
      ctx.log('cron', `Warning  MissSchedule  cronjob/order-export  Missed scheduled time to start a job: Mon, 23 Nov 2026 ${clock(run.at)}:00 +0000`, 'warn')
      continue
    }
    ctx.emit({ hops: ['cron', 'api', 'jobs', 'pod'], color: COLORS.request, tag: clock(run.at), delay: at })
    ctx.log('cron', `Normal  SuccessfulCreate  cronjob/order-export  Created job ${name}`, 'info')
    const start = at + toPod
    for (let minute = 1; minute < run.end - run.at; minute += 2) {
      ctx.emit({ hops: ['pod', 'pg'], color: COLORS.sync, tag: minute === 1 && run.at === 0 ? 'COPY' : undefined, delay: start + (minute - 1) * CRON_MINUTE, speed: 1.4, back: true, backColor: COLORS.sync })
    }
    const end = start + (run.end - run.at) * CRON_MINUTE
    if (run.outcome === 'killed') {
      ctx.emit({ hops: ['cron', 'api', 'jobs', 'pod'], color: COLORS.error, tag: 'delete', delay: run.end * CRON_MINUTE, dropAt: 3, dropTag: 'killed' })
      ctx.log('cron', `Normal  SuccessfulDelete  cronjob/order-export  Deleted job ${name}`, 'err')
      ctx.log('pod', `${name}: SIGTERM after ${run.end - run.at} of ${duration} min; export ${clock(run.at)} incomplete`, 'err')
    } else {
      ctx.emit({ hops: ['pod', 'jobs', 'api', 'cron'], color: COLORS.hit, tag: 'Complete', tagTone: 'ok', reply: true, delay: end })
      ctx.log('pg', `LOG:  duration: ${duration * 60000 - 1800}.412 ms  statement: COPY (SELECT * FROM orders WHERE created_at >= '${clock(run.at)}' ...) TO STDOUT`, 'info')
      ctx.log('cron', `Normal  SawCompletedJob  cronjob/order-export  Saw completed job: ${name}, condition: Complete`, 'ok')
    }
    last = Math.max(last, end + toPod)
  }
  if (plan.peak > 1) ctx.log('pod', `${plan.peak} order-export pods running at once, all copying overlapping windows`, 'warn')
  return Math.max(last, CRON_TIMES.length * 5 * CRON_MINUTE) + 2.5
}

/** The k6 test lasts 10 s against Gunicorn with 4 sync workers; constant-arrival-rate may use at most 100 VUs. */
export const LOAD_TEST_MS = 10000
export const LOAD_WORKERS = 4
export const LOAD_MAX_VUS = 100
export const LOAD_THRESHOLD_MS = 500

export interface LoadRequest { arrival: number; start: number; finish: number }
const loadMemo = new Map<string, ReturnType<typeof computeLoad>>()
/**
 * A 10 s k6 test against an API with 4 Gunicorn sync workers; every request takes `service` ms of worker time and
 * waits first-come first-served in the listen backlog. constant-vus (closed): `vus` VUs each send their next request
 * as soon as the previous answer arrives. constant-arrival-rate (open): a request every 1000 / `rate` ms whatever
 * the answers do, using a VU per request in flight, at most 100; with none free, k6 drops the iteration.
 */
export function loadRun(executor: string, vus: number, rate: number, service: number) {
  const key = [executor, vus, rate, service].join()
  let run = loadMemo.get(key)
  if (!run) loadMemo.set(key, (run = computeLoad(executor, vus, rate, service)))
  return run
}

function computeLoad(executor: string, vus: number, rate: number, service: number) {
  const free = Array(LOAD_WORKERS).fill(0)
  const sent: LoadRequest[] = []
  const serve = (arrival: number) => {
    const worker = free.indexOf(Math.min(...free))
    const start = Math.max(arrival, free[worker])
    free[worker] = start + service
    const request = { arrival, start, finish: start + service }
    sent.push(request)
    return request
  }
  let dropped = 0
  const droppedAt: number[] = []
  if (executor === 'constant-arrival-rate') {
    let done = 0
    for (let i = 0; i * 1000 < LOAD_TEST_MS * rate; i++) {
      const arrival = Math.floor((i * 1000) / rate)
      while (done < sent.length && sent[done].finish <= arrival) done++
      if (sent.length - done >= LOAD_MAX_VUS) { dropped++; droppedAt.push(arrival); continue }
      serve(arrival)
    }
  } else {
    const next = Array(vus).fill(0)
    for (;;) {
      const at = Math.min(...next)
      if (at >= LOAD_TEST_MS) break
      next[next.indexOf(at)] = serve(at).finish
    }
  }
  const latencies = sent.map((request) => request.finish - request.arrival).sort((a, b) => a - b)
  const p95 = latencies.length ? latencies[Math.ceil(0.95 * latencies.length) - 1] : 0
  let queued = 0, busy = 0
  for (const request of sent) {
    queued = Math.max(queued, sent.filter((other) => other.arrival <= request.arrival && other.start > request.arrival).length)
    busy = Math.max(busy, sent.filter((other) => other.start <= request.start && other.finish > request.start).length)
  }
  const completed = sent.filter((request) => request.finish <= LOAD_TEST_MS).length
  return { sent: sent.length, dropped, droppedAt, p95, max: latencies.at(-1) ?? 0, queued, busy, throughput: completed / (LOAD_TEST_MS / 1000), pass: p95 < LOAD_THRESHOLD_MS, trace: sent }
}

/** Animation seconds per simulated millisecond of the k6 test. */
const LOAD_MS = 0.0011
const seconds = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`)

/**
 * One k6 run, sampled: requests leave k6 at their arrival times, wait in Gunicorn's listen backlog while all four
 * workers are busy, run one PostgreSQL query and come back. Answers slower than the 500 ms threshold come back
 * orange; dropped iterations (no free VU) go to Prometheus as dropped_iterations.
 */
function loadCycle(_k: number, ctx: SimContext) {
  const executor = p(ctx.params, 'executor', 'constant-vus'), vus = p(ctx.params, 'vus', 4), rate = p(ctx.params, 'rate', 50), service = p(ctx.params, 'service', 100)
  const run = loadRun(executor, vus, rate, service)
  const toBacklog = leg(ctx, 'k6', 'backlog'), toApi = leg(ctx, 'backlog', 'api')
  const every = Math.max(1, Math.ceil(run.sent / 28))
  let end = LOAD_TEST_MS * LOAD_MS
  run.trace.forEach((request, i) => {
    if (i % every) return
    const first = i === 0, waited = request.start > request.arrival + 0.5
    const latency = request.finish - request.arrival
    ctx.emit({ hops: ['k6', 'backlog'], color: COLORS.request, tag: first ? 'GET /orders' : undefined, delay: request.arrival * LOAD_MS })
    const leave = Math.max(request.arrival * LOAD_MS + toBacklog + 0.05, request.start * LOAD_MS + toBacklog)
    ctx.emit({ hops: ['backlog', 'api'], color: waited ? COLORS.miss : COLORS.request, tag: waited && i === every * 4 ? 'waited' : undefined, tagTone: 'warn', delay: leave })
    const atApi = leave + toApi
    if (i % (every * 3) === 0) ctx.emit({ hops: ['api', 'pg'], color: COLORS.sync, tag: first ? 'SELECT' : undefined, delay: atApi, speed: 1.6, back: true, backColor: COLORS.sync })
    const replyAt = Math.max(atApi + 0.3, request.finish * LOAD_MS + toBacklog + toApi)
    const slow = latency >= LOAD_THRESHOLD_MS
    ctx.emit({ hops: ['api', 'backlog', 'k6'], color: slow ? COLORS.miss : COLORS.hit, tag: i % (every * 6) === 0 ? seconds(latency) : undefined, tagTone: slow ? 'warn' : 'ok', reply: true, delay: replyAt })
    end = Math.max(end, replyAt + toApi + toBacklog)
  })
  run.droppedAt.forEach((at, i) => {
    if (i % Math.max(every, Math.ceil(run.dropped / 8))) return
    ctx.emit({ hops: ['k6', 'prom'], color: COLORS.error, tag: i === 0 ? 'dropped' : undefined, tagTone: 'err', delay: at * LOAD_MS })
  })
  for (let at = 1000; at <= LOAD_TEST_MS; at += 2000) ctx.emit({ hops: ['k6', 'prom'], color: COLORS.sync, tag: at === 1000 ? 'remote write' : undefined, delay: at * LOAD_MS, speed: 1.3 })
  if (run.queued > LOAD_WORKERS) ctx.log('backlog', `${run.queued} connections waiting in the listen backlog for a free Gunicorn worker`, 'warn')
  if (run.dropped) ctx.log('k6', `WARN[0003] Insufficient VUs, reached ${LOAD_MAX_VUS} active VUs and cannot initialize more  executor=constant-arrival-rate scenario=orders`, 'warn')
  ctx.log('api', `10.0.9.14 "GET /orders?limit=20 HTTP/1.1" 200 1843 ${service}ms`, 'info')
  ctx.log('k6', `http_req_duration..............: avg=${seconds(run.trace.reduce((sum, r) => sum + r.finish - r.arrival, 0) / Math.max(1, run.sent))} p(95)=${seconds(run.p95)} max=${seconds(run.max)}`, run.pass ? 'ok' : 'warn')
  ctx.log('k6', `http_reqs......................: ${run.sent}${run.dropped ? `   dropped_iterations: ${run.dropped}` : ''}`, run.dropped ? 'warn' : 'info')
  if (!run.pass) ctx.log('k6', `ERRO[0010] thresholds on metrics 'http_req_duration' have been crossed`, 'err')
  ctx.log('prom', `k6_http_req_duration_p95 ${(run.p95 / 1000).toFixed(3)}  k6_dropped_iterations_total ${run.dropped}`, 'info')
  return end + 2.5
}

function loadStats(ctx: SimContext): Stat[] {
  const executor = p(ctx.params, 'executor', 'constant-vus')
  const run = loadRun(executor, p(ctx.params, 'vus', 4), p(ctx.params, 'rate', 50), p(ctx.params, 'service', 100))
  return [
    { node: 'k6', label: 'Requests sent', value: String(run.sent), num: run.sent },
    { node: 'k6', label: 'Dropped', value: String(run.dropped), num: run.dropped, tone: run.dropped ? 'bad' : 'neutral' },
    { node: 'backlog', label: 'Queued', value: String(run.queued), num: run.queued, tone: run.queued ? 'bad' : 'good' },
    { node: 'api', label: 'Throughput', value: `${run.throughput}/s`, num: run.throughput },
    { node: 'pg', label: 'Queries at once', value: String(run.busy), num: run.busy },
    { node: 'prom', label: 'p95 latency', value: `${Math.round(run.p95)} ms`, num: run.p95 },
    { node: 'prom', label: 'Threshold', value: run.pass ? 'pass' : 'fail', tone: run.pass ? 'good' : 'bad', ...(run.pass ? {} : { failure: `p(95) of http_req_duration is ${seconds(run.p95)}, over the 500 ms threshold` }) },
  ]
}

function loadConfig(ctx: SimContext) {
  const executor = p(ctx.params, 'executor', 'constant-vus'), service = p(ctx.params, 'service', 100)
  const scenario = executor === 'constant-arrival-rate'
    ? `      executor: 'constant-arrival-rate',\n      rate: ${p(ctx.params, 'rate', 50)},\n      timeUnit: '1s',\n      duration: '10s',\n      preAllocatedVUs: 50,\n      maxVUs: ${LOAD_MAX_VUS},`
    : `      executor: 'constant-vus',\n      vus: ${p(ctx.params, 'vus', 4)},\n      duration: '10s',`
  return [
    { node: 'k6', path: 'orders-test.js', text: `import http from 'k6/http'\n\nexport const options = {\n  scenarios: {\n    orders: {\n${scenario}\n    },\n  },\n  thresholds: {\n    http_req_duration: ['p(95)<500'],\n  },\n}\n\nexport default function () {\n  http.get('http://orders.internal:8000/orders?limit=20')\n}` },
    { node: 'api', path: 'gunicorn.conf.py', text: `bind = "0.0.0.0:8000"\nworkers = 4            # sync workers: 4 requests at a time\nworker_class = "sync"\nbacklog = 2048         # connections waiting for a worker\ntimeout = 30\n# each GET /orders takes about ${service} ms` },
  ]
}

export type WorkflowActivity = 'reserve' | 'charge' | 'ship'
/**
 * Order 42 runs three activities: reserve stock, charge the card on Stripe, ship. The worker crashes once, after the
 * charge. With `durableHistory` (Temporal) a new worker replays the event history and skips activities whose
 * completion was recorded; without it the order restarts from the top. With `lostAcknowledgment` the crash comes
 * after Stripe charged but before ActivityTaskCompleted was recorded, so Temporal retries the charge. With
 * `idempotent` the charge carries Idempotency-Key order-42-charge and Stripe answers a repeat with the first result.
 */
export function workflowRecovery(durableHistory: boolean, idempotent: boolean, lostAcknowledgment: boolean) {
  const history = new Set<WorkflowActivity>()
  const keys = new Set<string>()
  const effects = { reserve: 0, charge: 0, ship: 0 }
  let stripeCalls = 0, replayed = 0
  const trace: { action: WorkflowActivity | 'restart'; outcome: 'executed' | 'replayed' | 'deduplicated' | 'crashed' }[] = []
  function activity(action: WorkflowActivity, recordCompletion: boolean) {
    if (durableHistory && history.has(action)) {
      replayed++
      trace.push({ action, outcome: 'replayed' })
      return
    }
    if (action === 'charge') stripeCalls++
    if (action === 'charge' && idempotent && keys.has('order-42-charge')) trace.push({ action, outcome: 'deduplicated' })
    else {
      effects[action]++
      if (action === 'charge') keys.add('order-42-charge')
      trace.push({ action, outcome: 'executed' })
    }
    if (durableHistory && recordCompletion) history.add(action)
  }
  activity('reserve', true)
  activity('charge', !lostAcknowledgment)
  trace.push({ action: 'restart', outcome: 'crashed' })
  activity('reserve', true)
  activity('charge', true)
  activity('ship', true)
  return { effects, stripeCalls, replayed, history: [...history], trace }
}

const ACTIVITY: Record<WorkflowActivity, { name: string; to: string; call: string; ok: string }> = {
  reserve: { name: 'ReserveStock', to: 'inventory', call: 'reserve', ok: 'held' },
  charge: { name: 'ChargeCard', to: 'stripe', call: 'charge', ok: 'paid' },
  ship: { name: 'ShipOrder', to: 'inventory', call: 'ship', ok: 'label' },
}

/**
 * One order through Temporal. The checkout API starts workflow order-42; the worker runs each activity and reports
 * its result to the Temporal server, which appends it to the event history in PostgreSQL. The worker crashes after
 * the charge; a new worker replays the history (or, without it, starts the order again), the charge is retried after
 * its 10 s start-to-close timeout when its result was lost, and the workflow completes.
 */
function workflowCycle(_k: number, ctx: SimContext) {
  const durable = p(ctx.params, 'history', true), idempotent = p(ctx.params, 'idempotent', false), lost = p(ctx.params, 'lostAck', true)
  const run = workflowRecovery(durable, idempotent, lost)
  const hop = (a: string, b: string) => leg(ctx, a, b)
  const seen = { reserve: 0, charge: 0, ship: 0 }
  let t = 0, crashed = false
  ctx.emit({ hops: ['checkout', 'temporal'], color: COLORS.request, tag: 'start order-42', delay: t })
  t += hop('checkout', 'temporal')
  if (durable) ctx.emit({ hops: ['temporal', 'history'], color: COLORS.sync, tag: 'Started', delay: t, speed: 1.5 })
  ctx.log('temporal', 'WorkflowExecutionStarted  workflowId=order-42 type=OrderWorkflow taskQueue=orders', 'info')
  t += 0.4
  for (const step of run.trace) {
    if (step.action === 'restart') {
      ctx.emit({ hops: ['worker', 'temporal'], color: COLORS.error, tag: lost ? 'complete' : undefined, delay: t, dropAt: 1, dropTag: 'crashed' })
      ctx.log('worker', lost ? 'worker-7f2c killed (OOM) after Stripe answered, before RespondActivityTaskCompleted' : 'worker-7f2c killed (OOM) after the ChargeCard result was recorded', 'err')
      t += hop('worker', 'temporal') + 0.8
      crashed = true
      ctx.emit({ hops: ['temporal', 'worker'], color: COLORS.sync, tag: durable ? 'replay history' : 'start again', delay: t })
      ctx.log('worker', durable ? 'worker-9d41 polling task queue orders: replaying order-42 from event history' : 'worker-9d41 restarted: order state was in memory, running order-42 from the top', durable ? 'info' : 'warn')
      t += hop('temporal', 'worker') + 0.3
      continue
    }
    const act = ACTIVITY[step.action]
    seen[step.action]++
    if (step.outcome === 'replayed') {
      ctx.emit({ hops: ['history', 'temporal', 'worker'], color: COLORS.sync, tag: `${act.call} done`, delay: t, speed: 1.4 })
      ctx.log('worker', `replay: ${act.name} result taken from event history, not executed`, 'ok')
      t += 0.9
      continue
    }
    const retry = crashed && step.action === 'charge' && durable
    if (retry) {
      ctx.log('temporal', 'ChargeCard attempt 1 passed StartToCloseTimeout (10s) with no result: scheduling attempt 2', 'warn')
      ctx.emit({ hops: ['temporal', 'worker'], color: COLORS.miss, tag: 'retry charge', tagTone: 'warn', delay: t })
      t += hop('temporal', 'worker') + 0.2
    }
    const repeat = seen[step.action] > 1
    const dup = repeat && step.outcome === 'executed'
    const out = hop('worker', act.to)
    ctx.emit({ hops: ['worker', act.to], color: COLORS.request, tag: act.call, delay: t, back: true,
      backColor: step.outcome === 'deduplicated' ? COLORS.sync : dup ? COLORS.error : COLORS.hit,
      backTag: step.outcome === 'deduplicated' ? 'same result' : dup ? `${act.ok} x2` : act.ok })
    if (step.action === 'charge') ctx.log('stripe', `POST /v1/payment_intents 200${idempotent ? ' Idempotency-Key: order-42-charge' : ''}${step.outcome === 'deduplicated' ? ' (replayed: original response, no new charge)' : dup ? ' (a second charge of $84.00)' : ' (charged $84.00)'}`, dup ? 'err' : 'ok')
    else ctx.log('inventory', step.action === 'reserve' ? `reserve sku=KB-104 qty=1 order=42${dup ? ': second hold on the same stock' : ''}` : 'ship order=42 label=1Z999AA10123456784', dup ? 'err' : 'ok')
    t += 2 * out + 0.3
    const recorded = !(step.action === 'charge' && lost && !crashed)
    if (recorded) {
      ctx.emit({ hops: ['worker', 'temporal'], color: COLORS.hit, tag: step.action === 'reserve' && !crashed ? 'completed' : undefined, delay: t })
      t += hop('worker', 'temporal')
      if (durable) {
        ctx.emit({ hops: ['temporal', 'history'], color: COLORS.sync, delay: t, speed: 1.5 })
        ctx.log('history', `ActivityTaskCompleted  ${act.name}${retry ? ' (attempt 2)' : ''}`, 'info')
      }
      t += 0.3
    }
  }
  ctx.emit({ hops: ['temporal', 'checkout'], color: run.effects.charge > 1 || run.effects.reserve > 1 ? COLORS.miss : COLORS.hit, tag: 'Completed', tagTone: run.effects.charge > 1 ? 'warn' : 'ok', reply: true, delay: t })
  ctx.log('temporal', `WorkflowExecutionCompleted  workflowId=order-42  charges=${run.effects.charge} holds=${run.effects.reserve}`, run.effects.charge > 1 || run.effects.reserve > 1 ? 'err' : 'ok')
  return t + hop('temporal', 'checkout') + 2.5
}

function workflowStats(ctx: SimContext): Stat[] {
  const run = workflowRecovery(p(ctx.params, 'history', true), p(ctx.params, 'idempotent', false), p(ctx.params, 'lostAck', true))
  const charged = run.effects.charge, held = run.effects.reserve
  return [
    { node: 'checkout', label: 'Order', value: charged > 1 ? 'paid x2' : held > 1 ? 'held x2' : 'shipped', tone: charged > 1 || held > 1 ? 'bad' : 'good' },
    { node: 'temporal', label: 'Replayed', value: String(run.replayed), num: run.replayed },
    { node: 'history', label: 'Results kept', value: String(run.history.length), num: run.history.length },
    { node: 'worker', label: 'Stripe calls', value: String(run.stripeCalls), num: run.stripeCalls },
    { node: 'inventory', label: 'Reserved', value: String(held), num: held, tone: held > 1 ? 'bad' : 'neutral' },
    { node: 'stripe', label: 'Charges', value: String(charged), num: charged, tone: charged > 1 ? 'bad' : 'good', ...(charged > 1 ? { failure: `Order 42 was charged ${charged} times` } : {}) },
  ]
}

function workflowConfig(ctx: SimContext) {
  const idempotent = p(ctx.params, 'idempotent', false)
  return [
    { node: 'worker', path: 'workflow.go', text: `func OrderWorkflow(ctx workflow.Context, o Order) error {\n\tctx = workflow.WithActivityOptions(ctx, workflow.ActivityOptions{\n\t\tStartToCloseTimeout: 10 * time.Second,\n\t\tRetryPolicy: &temporal.RetryPolicy{\n\t\t\tInitialInterval:    time.Second,\n\t\t\tBackoffCoefficient: 2.0,\n\t\t},\n\t})\n\tvar hold, charge, label string\n\tif err := workflow.ExecuteActivity(ctx, ReserveStock, o).Get(ctx, &hold); err != nil {\n\t\treturn err\n\t}\n\tif err := workflow.ExecuteActivity(ctx, ChargeCard, o).Get(ctx, &charge); err != nil {\n\t\treturn err\n\t}\n\treturn workflow.ExecuteActivity(ctx, ShipOrder, o).Get(ctx, &label)\n}` },
    { node: 'stripe', path: 'activities.go', text: `func ChargeCard(ctx context.Context, o Order) (string, error) {\n\tinfo := activity.GetInfo(ctx)\n\tparams := &stripe.PaymentIntentParams{\n\t\tAmount:   stripe.Int64(o.TotalCents),\n\t\tCurrency: stripe.String("gbp"),\n\t\tConfirm:  stripe.Bool(true),\n\t}\n${idempotent ? '\t// same key on every attempt: Stripe returns the first result\n\tparams.SetIdempotencyKey(info.WorkflowExecution.ID + "-charge")\n' : '\t// no idempotency key: every attempt is a new charge\n'}\tpi, err := paymentintent.New(params)\n\tif err != nil {\n\t\treturn "", err\n\t}\n\treturn pi.ID, nil\n}` },
  ]
}

/** Live data the orders API always keeps on the heap (caches, connection state), in MB. */
export const GC_LIVE_MB = 40
/** One G1 young pause, in ms: it copies the few surviving objects, which is about the same every time. */
export const GC_PAUSE_MS = 5
/** One second of traffic on one core: 100 requests, one after another. */
export const GC_REQUESTS = 100

/**
 * 100 requests on a JVM with a heap of `heapMb` of which 40 MB is live data. Each request allocates `allocationMb` of
 * short-lived objects and runs `cpuMs` of code. When the next request's objects do not fit, G1 runs a young
 * collection first: a 5 ms stop-the-world pause that frees everything but the live data.
 */
export function profileBatch(heapMb: number, allocationMb: number, cpuMs: number) {
  let used = GC_LIVE_MB, elapsed = 0, collections = 0
  const trace: { request: number; phase: 'work' | 'collect'; before: number; used: number; start: number; finish: number }[] = []
  for (let request = 1; request <= GC_REQUESTS; request++) {
    if (used + allocationMb > heapMb) {
      collections++
      trace.push({ request, phase: 'collect', before: used, used: GC_LIVE_MB, start: elapsed, finish: elapsed + GC_PAUSE_MS })
      used = GC_LIVE_MB
      elapsed += GC_PAUSE_MS
    }
    const before = used
    used += allocationMb
    trace.push({ request, phase: 'work', before, used, start: elapsed, finish: elapsed + cpuMs })
    elapsed += cpuMs
  }
  const gcMs = collections * GC_PAUSE_MS
  return { elapsed, collections, gcMs, cpuMs: GC_REQUESTS * cpuMs, used, share: Math.round((gcMs * 100) / elapsed), perCollection: Math.floor((heapMb - GC_LIVE_MB) / allocationMb), trace }
}

/** Animation seconds per simulated millisecond of the batch. */
const GC_MS = 0.011

/**
 * One second of traffic through the orders API: sampled requests arrive and return, each allocating objects on the
 * heap; when the heap is full G1 stops the application for a young pause; Pyroscope collects stack samples
 * from the JVM through async-profiler.
 */
function gcCycle(_k: number, ctx: SimContext) {
  const heap = p(ctx.params, 'heap', 80), allocation = p(ctx.params, 'allocation', 10), cpu = p(ctx.params, 'cpu', 10)
  const batch = profileBatch(heap, allocation, cpu)
  const front = leg(ctx, 'load', 'api')
  const every = Math.ceil(GC_REQUESTS / 20)
  let gcShown = 0, gcIndex = 0
  for (const step of batch.trace) {
    const at = step.start * GC_MS
    if (step.phase === 'collect') {
      gcIndex++
      if (batch.collections > 20 && gcIndex % Math.ceil(batch.collections / 20)) continue
      ctx.emit({ hops: ['g1', 'heap'], color: COLORS.miss, tag: gcShown++ === 0 ? 'Pause Young' : undefined, tagTone: 'warn', delay: at, speed: 1.6, back: true, backColor: COLORS.miss, backTag: gcShown === 1 ? `${step.before}M->${step.used}M` : undefined })
      if (gcShown <= 3) ctx.log('g1', `[${(1 + step.start / 1000).toFixed(3)}s][info][gc] GC(${gcIndex}) Pause Young (Normal) (G1 Evacuation Pause) ${step.before}M->${step.used}M(${heap}M) ${GC_PAUSE_MS}.000ms`, 'warn')
      continue
    }
    if ((step.request - 1) % every) continue
    const hitPause = batch.trace.some((other) => other.phase === 'collect' && other.request === step.request)
    ctx.emit({ hops: ['load', 'api'], color: COLORS.request, tag: step.request === 1 ? 'GET /orders' : undefined, delay: Math.max(0, at - front) })
    ctx.emit({ hops: ['api', 'heap'], color: COLORS.sync, tag: step.request === 1 ? `new ${allocation} MB` : undefined, delay: at, speed: 1.6 })
    const latency = cpu + (hitPause ? GC_PAUSE_MS : 0)
    ctx.emit({ hops: ['api', 'load'], color: hitPause ? COLORS.miss : COLORS.hit, tag: step.request === 1 || (hitPause && gcShown <= 2) ? `${latency} ms` : undefined, tagTone: hitPause ? 'warn' : 'ok', reply: true, delay: step.finish * GC_MS })
  }
  for (let t = 100; t < batch.elapsed; t += 250) ctx.emit({ hops: ['api', 'profiler'], color: COLORS.sync, tag: t === 100 ? 'samples' : undefined, delay: t * GC_MS, speed: 1.2 })
  ctx.log('profiler', `profile 10s: ${100 - batch.share}% in request code, ${batch.share}% in G1 young pauses (${batch.collections} pauses)`, batch.share >= 10 ? 'warn' : 'info')
  ctx.log('api', `${GC_REQUESTS} requests in ${batch.elapsed} ms: ${batch.cpuMs} ms of work, ${batch.gcMs} ms stopped for GC`, batch.share >= 10 ? 'warn' : 'ok')
  return batch.elapsed * GC_MS + front + 2.5
}

function gcStats(ctx: SimContext): Stat[] {
  const batch = profileBatch(p(ctx.params, 'heap', 80), p(ctx.params, 'allocation', 10), p(ctx.params, 'cpu', 10))
  return [
    { node: 'load', label: 'Batch time', value: `${batch.elapsed} ms`, num: batch.elapsed },
    { node: 'api', label: 'CPU work', value: `${batch.cpuMs} ms`, num: batch.cpuMs },
    { node: 'heap', label: 'Per GC', value: String(batch.perCollection), num: batch.perCollection },
    { node: 'g1', label: 'Young GCs', value: String(batch.collections), num: batch.collections, tone: batch.share >= 10 ? 'bad' : 'neutral' },
    { node: 'g1', label: 'GC pause', value: `${batch.gcMs} ms`, num: batch.gcMs },
    { node: 'profiler', label: 'GC share', value: `${batch.share}%`, num: batch.share, tone: batch.share >= 10 ? 'bad' : 'good' },
  ]
}

function gcConfig(ctx: SimContext) {
  const heap = p(ctx.params, 'heap', 80), allocation = p(ctx.params, 'allocation', 10)
  return [
    { node: 'api', path: 'JAVA_TOOL_OPTIONS', text: `-XX:+UseG1GC\n-Xms${heap}m -Xmx${heap}m\n-Xlog:gc:file=/var/log/orders/gc.log:uptime,level,tags\n-agentpath:/opt/async-profiler/lib/libasyncProfiler.so=start,event=cpu,alloc=512k` },
    { node: 'profiler', path: 'top allocations (alloc profile)', text: `OrderSerializer.toJson        ${Math.round(allocation * 0.6)} MB per request\nArrayList.grow                ${Math.round(allocation * 0.25)} MB per request\nother                         ${allocation - Math.round(allocation * 0.6) - Math.round(allocation * 0.25)} MB per request` },
  ]
}

function cronStats(ctx: SimContext): Stat[] {
  const policy = p(ctx.params, 'policy', 'Allow'), plan = cronRuns(p(ctx.params, 'duration', 3), policy)
  return [
    { node: 'cron', label: 'Jobs created', value: String(plan.created), num: plan.created },
    { node: 'cron', label: 'Skipped', value: String(plan.skipped), num: plan.skipped, tone: plan.skipped ? 'bad' : 'neutral' },
    { node: 'api', label: 'Policy', value: policy },
    { node: 'jobs', label: 'Killed', value: String(plan.killed), num: plan.killed, tone: plan.killed ? 'bad' : 'neutral', ...(plan.killed ? { failure: `${plan.killed} export runs deleted before they finished (concurrencyPolicy: Replace)` } : {}) },
    { node: 'pod', label: 'Running at once', value: String(plan.peak), num: plan.peak, tone: plan.peak > 1 ? 'bad' : 'good' },
    { node: 'pg', label: 'Exports done', value: String(plan.completed), num: plan.completed },
  ]
}

function cronConfig(ctx: SimContext) {
  const duration = p(ctx.params, 'duration', 3), policy = p(ctx.params, 'policy', 'Allow')
  return [
    { node: 'cron', path: 'order-export.yaml', text: `apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: order-export\nspec:\n  schedule: "*/5 * * * *"\n  timeZone: "Etc/UTC"\n  concurrencyPolicy: ${policy}\n  startingDeadlineSeconds: 30\n  successfulJobsHistoryLimit: 3\n  failedJobsHistoryLimit: 1\n  jobTemplate:\n    spec:\n      backoffLimit: 2\n      template:\n        spec:\n          restartPolicy: Never\n          containers:\n          - name: export\n            image: registry.example.com/order-export:1.8.2\n            # each run takes about ${duration} min` },
    { node: 'api', path: 'kubectl get jobs', text: ['NAME                    STATUS     COMPLETIONS', ...cronRuns(duration, policy).runs.filter((run) => run.outcome !== 'skipped').map((run) => `order-export-${CRON_BASE_MINUTE + run.at}   ${run.outcome === 'killed' ? 'Deleted ' : 'Complete'}   ${run.outcome === 'killed' ? '0/1' : '1/1'}`)].join('\n') },
  ]
}

type Rebuilt = (ctx: SimContext) => Stat[]
const CYCLES: Record<ServerOperationTopic, (k: number, ctx: SimContext) => number> = { 'job-scheduling': cronCycle, 'load-testing': loadCycle, 'workflow-engines': workflowCycle, 'profiling-gc': gcCycle }
const STATS: Record<ServerOperationTopic, Rebuilt> = { 'job-scheduling': cronStats, 'load-testing': loadStats, 'workflow-engines': workflowStats, 'profiling-gc': gcStats }
const CONFIGS: Record<ServerOperationTopic, (ctx: SimContext) => { node: string; path: string; text: string }[]> = { 'job-scheduling': cronConfig, 'load-testing': loadConfig, 'workflow-engines': workflowConfig, 'profiling-gc': gcConfig }

interface State { signature: string; elapsed: number; next: number; emitted: number }
/** Every topic runs one round of its real flow, then says how many seconds until the next. */
export function serverOperationScenario(topic: ServerOperationTopic): Scenario<State> {
  return {
    init: () => ({ signature: '', elapsed: 0, next: 0, emitted: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify([ctx.params, [...ctx.failed].sort()])
      if (signature !== state.signature) {
        state.signature = signature
        state.elapsed = 0
        state.next = 0
        state.emitted = 0
      }
      state.elapsed += dt
      if (state.elapsed >= state.next) state.next = state.elapsed + CYCLES[topic](state.emitted++, ctx)
    },
    stats: (_state, ctx) => STATS[topic](ctx),
    config: (_state, ctx) => CONFIGS[topic](ctx),
  }
}
