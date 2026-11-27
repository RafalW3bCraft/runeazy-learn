import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Batch processing: the shop's nightly sales report. Every night Airflow runs the DAG nightly_sales for one day
 * of orders: extract (the day's order lines from PostgreSQL to files in the data lake), transform (a Spark job),
 * load (replace that day's partition in the ClickHouse warehouse) and refresh (the dashboard shows the new day).
 * One second on the stage is one minute of the night: a run takes about 18 s here, about 18 minutes for real.
 *
 * The Spark job is MapReduce. The night's files are cut into MAPS pieces; each map task reads one and writes
 * (product_id, line) pairs to its worker's local disk, split by hash of the key into REDUCES shares. When every
 * map task is done, each reduce task fetches its share from every worker that holds map output (the shuffle)
 * and sums it. A worker runs one task at a time; the driver (on the Airflow machine, client mode) hands pending
 * tasks to free workers. Task times: a map task reads 5 GB of CSV (2.4 s) or 0.25 GB of Parquet columns (0.9 s);
 * a reduce task (join with the product, sum by category) is 2 s for an even share, plus FETCH for the shuffle.
 *
 * Failures. A worker that goes down loses its running task, which is retried on another worker, and its map
 * output: if reduce tasks still need it, Spark runs those map tasks again (a FetchFailed), never the whole job.
 * "Slow disk on worker 4" makes every task there SLOW times longer: a straggler. With speculative execution,
 * once 75% of a stage's tasks are done, a task running longer than 1.5 x the median gets a copy on a free worker;
 * the first to finish wins and the other is killed. A copy of a task that is slow because of its data (skew) is
 * just as slow. "One hot key": the job joins order lines with products by product id, and one product (a kettle on
 * sale) holds HOT of the lines, so one reduce task does most of the work. Salting splits that key over all
 * shares, and costs a small extra stage (the product rows copied, one more shuffle). If the database or the warehouse is
 * down, Airflow retries the task twice, RETRY_DELAY apart, then fails the run: that night is missing until a
 * backfill runs it again. The load overwrites the day's partition, so running a night again is safe.
 *
 * Dashboard queries (sales by category, last 7 days) read 3 of the table's 20 columns, because ClickHouse stores
 * each column on its own. Partitioned by day, a query reads 7 days; otherwise the whole year.
 */
const W = ['w1', 'w2', 'w3', 'w4']
const IP = ['10.0.3.11', '10.0.3.12', '10.0.3.13', '10.0.3.14']
const [MAPS, REDUCES] = [12, 8]
const MAP_TIME = { csv: 2.4, parquet: 0.9 }
const [REDUCE_TIME, FETCH, MERGE_TIME, SLOW, HOT] = [2, 0.3, 0.8, 6, 0.7]
const [EXTRACT, LOAD, GAP, RETRY_DELAY, RETRIES] = [2, 2, 2, 3, 2]
const [SPEC_QUANTILE, SPEC_MULTIPLIER] = [0.75, 1.5]
/** Night's raw data: 60 GB of CSV, 30 million order lines. Parquet: 15 GB, of which the job reads 4 columns. */
const [RAW_GB, ROWS_M, PARQUET_READ_GB] = [60, 30, 3]
/** Warehouse: a year of history before the first night; the 3 columns a query needs take 0.24 GB per day. */
const [HISTORY_DAYS, GB_PER_DAY, SCAN_GBS] = [365, 0.24, 4]
const FAST = 2

type Stage = 'map' | 'reduce' | 'merge'
interface Task { stage: Stage; i: number; work: number; done: boolean; first: number; took: number; key?: string }
interface Attempt { task: Task; n: number; w: number; start: number; end: number; spec: boolean }
/** A Spark job: the stage running, its tasks, live attempts, which worker holds each map output, and the reduce tasks waiting while lost map output is rebuilt. */
interface Job { stage: Stage; tasks: Task[]; running: Attempt[]; start: number; out: Map<number, number>; tid: number; longest: number; pending?: Task[] }
type Phase = 'extract' | 'transform' | 'load' | 'refresh' | 'gap'
interface Run { day: number; kind: 'scheduled' | 'backfill' | 'manual'; phase: Phase; until: number; tries: number; waiting: boolean; job: Job | null; start: number }
interface Night { day: number; kind: string; state: 'running' | 'success' | 'failed'; start: number; end?: number }

interface S {
  acc: { t: number }
  run: Run
  /** Next scheduled night, nights asked for again (backfill, clear), and what each night ended as. */
  next: number
  queue: { day: number; kind: Run['kind'] }[]
  nights: Night[]
  loaded: Set<number>
  missing: Set<number>
  rows: number
  report: number
  /** Last finished job: duration, longest task, bytes read. */
  last: { dur: number; longest: number; read: number } | null
  retried: number; copies: number; extractRetries: number; succeeded: number; failed: number
  done: number[]
  wasDown: boolean[]
  queries: { gb: number; s: number }[]
  m: Record<'queries' | 'failedQ', RateMeter>
}

const date = (day: number) => {
  const d = new Date(Date.UTC(2026, 10, 1 + day))
  return d.toISOString().slice(0, 10)
}
const dayOf = (iso: string) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(2026, 10, 1)) / 86400000)
const runId = (r: { day: number; kind: string }) => `${r.kind}__${date(r.day)}T02:00:00+00:00`
/** Wall clock of the night: a run starts at 02:00 the day after the data, and one stage second is one minute. */
const at = (s: S, ctx: SimContext) => {
  const mins = Math.max(0, Math.floor(ctx.time - s.run.start))
  return `${date(s.run.day + 1)} ${String(2 + Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:${String(Math.floor((ctx.time % 1) * 60)).padStart(2, '0')}`
}
const down = (ctx: SimContext, id: string) => ctx.failed.has(id)
const fmt = (ctx: SimContext) => (p(ctx.params, 'format', 'csv') === 'parquet' ? 'parquet' : 'csv')
const airflow = (s: S, ctx: SimContext, text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') =>
  ctx.log('sched', `[${at(s, ctx)},000] {taskinstance.py:1225} ${tone === 'err' ? 'ERROR' : tone === 'warn' ? 'WARNING' : 'INFO'} - ${text}`, tone)
const spark = (s: S, ctx: SimContext, node: string, cls: string, text: string, tone: 'info' | 'ok' | 'warn' | 'err' = 'info') =>
  ctx.log(node, `${date(s.run.day + 1).slice(2).replace(/-/g, '/')} ${at(s, ctx).slice(11)} ${tone === 'err' || tone === 'warn' ? 'WARN' : 'INFO'} ${cls}: ${text}`, tone)
const stageNo = (st: Stage) => (st === 'map' ? 0 : st === 'reduce' ? 1 : 2)

function newRun(s: S, day: number, kind: Run['kind'], ctx: SimContext): Run {
  const run: Run = { day, kind, phase: 'extract', until: ctx.time + EXTRACT, tries: 0, waiting: false, job: null, start: ctx.time }
  s.nights = [...s.nights.filter((n) => !(n.day === day && n.state !== 'running')), { day, kind, state: 'running' as const, start: ctx.time }].slice(-40)
  return run
}

function startExtract(s: S, ctx: SimContext) {
  const r = s.run
  r.phase = 'extract'
  r.until = ctx.time + EXTRACT
  r.waiting = false
  ctx.emit({ hops: ['sched', 'pg'], color: COLORS.request, speed: FAST, dropAt: down(ctx, 'pg') ? 1 : undefined })
  for (let k = 0; k < 4; k++) ctx.emit({ hops: ['pg', 'lake'], color: COLORS.sync, speed: FAST, delay: 0.6 + k * 0.3, dropAt: down(ctx, 'pg') ? 0 : undefined })
}

/** A task of the run's DAG could not reach its database: retry after RETRY_DELAY, or give the night up. */
function taskFailed(s: S, ctx: SimContext, task: string, why: string) {
  const r = s.run
  r.tries++
  if (task === 'extract_orders') s.extractRetries++
  airflow(s, ctx, `Task failed with exception: ${why}`, 'err')
  if (r.tries <= RETRIES) {
    airflow(s, ctx, `Marking task as UP_FOR_RETRY. dag_id=nightly_sales, task_id=${task}, run_id=${runId(r)}`, 'warn')
    r.waiting = true
    r.until = ctx.time + RETRY_DELAY
    return
  }
  airflow(s, ctx, `Marking task as FAILED. dag_id=nightly_sales, task_id=${task}, run_id=${runId(r)}`, 'err')
  endRun(s, ctx, false)
}

function endRun(s: S, ctx: SimContext, ok: boolean) {
  const r = s.run
  const night = s.nights.find((n) => n.day === r.day && n.state === 'running')
  if (night) Object.assign(night, { state: ok ? 'success' : 'failed', end: ctx.time })
  if (ok) s.succeeded++
  else {
    s.failed++
    if (!s.loaded.has(r.day)) s.missing.add(r.day)
  }
  r.phase = 'gap'
  r.until = ctx.time + GAP
  r.job = null
}

function newJob(ctx: SimContext): Job {
  const work = MAP_TIME[fmt(ctx)]
  return { stage: 'map', tasks: Array.from({ length: MAPS }, (_, i) => ({ stage: 'map' as Stage, i, work, done: false, first: -1, took: 0 })), running: [], start: ctx.time, out: new Map(), tid: 0, longest: 0 }
}

/** The reduce tasks: an even share each, or one share holding the hot key, or the hot key salted over every share. */
function reduceTasks(ctx: SimContext): Task[] {
  const skew = p(ctx.params, 'skew', 'even')
  const total = REDUCE_TIME * REDUCES
  return Array.from({ length: REDUCES }, (_, i) => {
    const work = skew === 'hot' ? (i === 3 ? total * HOT : (total * (1 - HOT)) / (REDUCES - 1)) : REDUCE_TIME
    return { stage: 'reduce' as Stage, i, work, done: false, first: -1, took: 0, key: skew === 'hot' && i === 3 ? 'product 4417 (kettle)' : undefined }
  })
}

function launch(s: S, ctx: SimContext, job: Job, task: Task, w: number, spec: boolean) {
  const factor = p(ctx.params, 'slow', false) && w === 3 ? SLOW : 1
  const a: Attempt = { task, n: job.running.filter((x) => x.task === task).length + (task.first < 0 ? 0 : 1), w, start: ctx.time, end: ctx.time + task.work * factor + (task.stage === 'map' ? 0 : FETCH), spec }
  if (task.first < 0) task.first = ctx.time
  job.running.push(a)
  const tid = job.tid++
  ctx.emit({ hops: ['sched', W[w]], color: spec ? COLORS.miss : COLORS.request, speed: FAST })
  if (task.stage === 'map') ctx.emit({ hops: ['lake', W[w]], color: COLORS.sync, speed: FAST, delay: 0.3 })
  else {
    // The shuffle: this share of the keys is fetched from every worker that holds map output.
    const from = [...new Set(job.out.values())].filter((x) => x !== w && !down(ctx, W[x])).slice(0, 3)
    for (const f of from) {
      const hops = (f < w ? W.slice(f, w + 1) : W.slice(w, f + 1).reverse())
      ctx.emit({ hops, color: COLORS.sync, speed: FAST * 1.5 })
    }
  }
  const msg = `Starting task ${task.i}.${a.n} in stage ${stageNo(task.stage)}.0 (TID ${tid}) (${IP[w]}, executor ${w + 1}, partition ${task.i}, ${task.stage === 'map' ? 'PROCESS_LOCAL' : 'NODE_LOCAL'}, 7820 bytes)`
  spark(s, ctx, 'sched', 'TaskSetManager', spec ? `Launching speculative task ${task.i}.${a.n} in stage ${stageNo(task.stage)}.0 on ${IP[w]}` : msg, spec ? 'warn' : 'info')
}

/** The driver: notice lost executors, finish attempts, start speculative copies, hand out pending tasks. */
function drive(s: S, ctx: SimContext, job: Job) {
  // Executors that went down: their running attempts are lost, and their map output with them.
  for (let w = 0; w < W.length; w++) {
    if (!down(ctx, W[w])) continue
    for (const a of job.running.filter((x) => x.w === w)) {
      job.running = job.running.filter((x) => x !== a)
      if (!a.task.done && !job.running.some((x) => x.task === a.task)) s.retried++
      spark(s, ctx, 'sched', 'TaskSetManager', `Lost task ${a.task.i}.${a.n} in stage ${stageNo(a.task.stage)}.0 (${IP[w]} executor ${w + 1}): ExecutorLostFailure (executor ${w + 1} exited) Reason: Remote RPC client disassociated.`, 'err')
    }
    const lost = [...job.out].filter(([, x]) => x === w).map(([i]) => i)
    if (!lost.length) continue
    for (const i of lost) job.out.delete(i)
    if (job.stage === 'map') {
      // Finished map tasks whose output was on that worker run again.
      for (const i of lost) if (job.tasks[i]) job.tasks[i].done = false
      s.retried += lost.length
      continue
    }
    if (job.stage === 'merge') continue
    // Reduce tasks can no longer fetch that output: run just those map tasks again, then go on with the rest.
    const maps = Array.from({ length: MAPS }, (_, i) => ({ stage: 'map' as Stage, i, work: MAP_TIME[fmt(ctx)], done: !lost.includes(i), first: -1, took: 0 }))
    for (const a of job.running) {
      if (!a.task.done) s.retried++
    }
    s.retried += lost.length
    job.running = []
    spark(s, ctx, 'sched', 'DAGScheduler', `Resubmitting ShuffleMapStage 0 (${lost.length} lost map outputs on executor ${w + 1}) and ResultStage 1 due to fetch failure`, 'warn')
    job.pending = job.tasks.filter((t) => !t.done)
    job.tasks = maps
    job.stage = 'map'
  }

  // Attempts that finished: the first one wins, the others are killed.
  for (const a of [...job.running]) {
    if (ctx.time < a.end || !job.running.includes(a)) continue
    const t = a.task
    job.running = job.running.filter((x) => x !== a)
    if (t.done) continue
    t.done = true
    t.took = ctx.time - t.first
    job.longest = Math.max(job.longest, t.took)
    s.done[a.w]++
    if (t.stage === 'map') job.out.set(t.i, a.w)
    spark(s, ctx, 'sched', 'TaskSetManager', `Finished task ${t.i}.${a.n} in stage ${stageNo(t.stage)}.0 in ${Math.round((ctx.time - a.start) * 60000)} ms on ${IP[a.w]} (executor ${a.w + 1}) (${job.tasks.filter((x) => x.done).length}/${job.tasks.length})`, 'ok')
    for (const o of job.running.filter((x) => x.task === t)) {
      job.running = job.running.filter((x) => x !== o)
      spark(s, ctx, 'sched', 'TaskSetManager', `Killing attempt ${o.n} for task ${t.i}.${o.n} in stage ${stageNo(t.stage)}.0 on ${IP[o.w]} as the attempt ${a.n} succeeded on ${IP[a.w]}`, 'info')
    }
  }

  const free = () => W.map((_, w) => w).filter((w) => !down(ctx, W[w]) && !job.running.some((a) => a.w === w))
  // Speculative execution: a task far slower than the median of its stage gets a copy on a free worker.
  if (p(ctx.params, 'speculation', false)) {
    const finished = job.tasks.filter((t) => t.done).map((t) => t.took).sort((x, y) => x - y)
    if (finished.length >= SPEC_QUANTILE * job.tasks.length) {
      const median = finished[Math.floor(finished.length / 2)]
      for (const a of job.running) {
        if (a.task.done || job.running.filter((x) => x.task === a.task).length > 1) continue
        if (ctx.time - a.start <= SPEC_MULTIPLIER * median) continue
        const w = free().find((x) => x !== a.w)
        if (w === undefined) break
        spark(s, ctx, 'sched', 'TaskSetManager', `Marking task ${a.task.i} in stage ${stageNo(a.task.stage)}.0 (on ${IP[a.w]}) as speculatable because it ran more than ${Math.round(SPEC_MULTIPLIER * median * 60000)} ms`, 'warn')
        s.copies++
        launch(s, ctx, job, a.task, w, true)
      }
    }
  }

  // Hand pending tasks to free workers, lowest partition first.
  for (const t of job.tasks) {
    if (t.done || job.running.some((a) => a.task === t)) continue
    const w = free()[0]
    if (w === undefined) break
    launch(s, ctx, job, t, w, false)
  }

  if (job.tasks.some((t) => !t.done)) return
  if (job.stage === 'map' && job.pending) {
    // The lost map output is back: go on with the reduce tasks that had not finished.
    job.stage = job.pending[0].stage
    job.tasks = job.pending
    job.pending = undefined
    return
  }
  if (job.stage === 'map') {
    job.stage = 'reduce'
    job.tasks = reduceTasks(ctx)
    return
  }
  if (job.stage === 'reduce' && p(ctx.params, 'skew', 'even') === 'salted') {
    job.stage = 'merge'
    job.tasks = [{ stage: 'merge', i: 0, work: MERGE_TIME, done: false, first: -1, took: 0 }]
    return
  }
  // The job is done.
  const dur = ctx.time - job.start
  s.last = { dur, longest: job.longest, read: fmt(ctx) === 'parquet' ? PARQUET_READ_GB : RAW_GB }
  spark(s, ctx, 'sched', 'DAGScheduler', `Job 0 finished: save at daily_sales.py:41, took ${(dur * 60).toFixed(1)} s`, 'ok')
  airflow(s, ctx, `Marking task as SUCCESS. dag_id=nightly_sales, task_id=transform_sales, run_id=${runId(s.run)}`, 'ok')
  s.run.phase = 'load'
  s.run.until = ctx.time + LOAD
  s.run.tries = 0
  s.run.job = null
  startLoad(s, ctx)
}

function startLoad(s: S, ctx: SimContext) {
  const r = s.run
  r.waiting = false
  r.until = ctx.time + LOAD
  W.forEach((id, k) => {
    if (!down(ctx, id)) ctx.emit({ hops: [id, 'wh'], color: COLORS.write, speed: FAST, delay: k * 0.2, dropAt: down(ctx, 'wh') ? 1 : undefined })
  })
}

export const batchProcessing: Scenario<S> = {
  init: () => ({
    acc: { t: 0 },
    run: { day: 0, kind: 'scheduled', phase: 'gap', until: 0, tries: 0, waiting: false, job: null, start: 0 },
    next: 0,
    queue: [],
    nights: [],
    loaded: new Set(),
    missing: new Set(),
    rows: HISTORY_DAYS * ROWS_M,
    report: -1,
    last: null,
    retried: 0, copies: 0, extractRetries: 0, succeeded: 0, failed: 0,
    done: [0, 0, 0, 0],
    wasDown: [false, false, false, false],
    queries: [],
    m: { queries: new RateMeter(), failedQ: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    // The morning dashboard: buyers open the report all the time on the stage.
    every(s.acc, 0.8 * ctx.traffic, dt, () => {
      s.m.queries.mark(ctx.time)
      const dead = down(ctx, 'wh')
      const gb = p(ctx.params, 'partition', false) ? 7 * GB_PER_DAY : (HISTORY_DAYS + s.loaded.size) * GB_PER_DAY
      ctx.emit({ hops: ['dash', 'wh'], color: COLORS.request, speed: FAST, dropAt: dead ? 1 : undefined, back: !dead, backColor: COLORS.hit, meta: { kind: 'q', gb } })
    })
    W.forEach((id, w) => {
      const now = down(ctx, id)
      if (now && !s.wasDown[w]) ctx.log(id, `${at(s, ctx).slice(11)} ERROR CoarseGrainedExecutorBackend: Executor self-exiting due to : Driver ${'10.0.3.10'}:7078 disassociated! Shutting down.`, 'err')
      if (!now && s.wasDown[w]) ctx.log(id, `${at(s, ctx).slice(11)} INFO CoarseGrainedExecutorBackend: Successfully registered with driver`, 'ok')
      s.wasDown[w] = now
    })

    const r = s.run
    if (r.phase === 'gap') {
      if (ctx.time < r.until) return
      const q = s.queue.shift()
      s.run = q ? newRun(s, q.day, q.kind, ctx) : newRun(s, s.next++, 'scheduled', ctx)
      airflow(s, ctx, `Executing <Task(SQLExecuteQueryOperator): extract_orders> on ${date(s.run.day)}T02:00:00+00:00`)
      startExtract(s, ctx)
      return
    }
    if (r.phase === 'extract') {
      if (r.waiting) {
        if (ctx.time >= r.until) startExtract(s, ctx)
        return
      }
      if (down(ctx, 'pg')) return taskFailed(s, ctx, 'extract_orders', 'connection to server at "orders-db-replica" (10.0.2.21), port 5432 failed: Connection refused')
      if (ctx.time < r.until) return
      airflow(s, ctx, `Marking task as SUCCESS. dag_id=nightly_sales, task_id=extract_orders, run_id=${runId(r)}`, 'ok')
      ctx.log('pg', `${at(s, ctx)}.412 UTC [48211] LOG:  duration: ${(EXTRACT * 60000 - 1180).toFixed(3)} ms  statement: COPY (SELECT * FROM order_lines WHERE created_at >= '${date(r.day)}' AND created_at < '${date(r.day + 1)}') TO STDOUT`, 'info')
      r.phase = 'transform'
      r.tries = 0
      r.job = newJob(ctx)
      airflow(s, ctx, `Executing <Task(SparkSubmitOperator): transform_sales> on ${date(r.day)}T02:00:00+00:00`)
    }
    if (r.phase === 'transform' && r.job) return drive(s, ctx, r.job)
    if (r.phase === 'load') {
      if (r.waiting) {
        if (ctx.time >= r.until) startLoad(s, ctx)
        return
      }
      if (down(ctx, 'wh')) return taskFailed(s, ctx, 'load_warehouse', 'Code: 210. DB::NetException: Connection refused (warehouse:9000)')
      if (ctx.time < r.until) return
      // INSERT ... then REPLACE PARTITION: the day's rows are swapped in whole, however often the night runs.
      if (!s.loaded.has(r.day)) {
        s.loaded.add(r.day)
        s.rows += ROWS_M
      }
      s.missing.delete(r.day)
      ctx.log('wh', `${at(s, ctx).slice(11)}.118 [ 412 ] {${runId(r).slice(-25, -15)}} <Information> executeQuery: ALTER TABLE analytics.sales REPLACE PARTITION '${date(r.day)}' FROM analytics.sales_staging`, 'ok')
      airflow(s, ctx, `Marking task as SUCCESS. dag_id=nightly_sales, task_id=load_warehouse, run_id=${runId(r)}`, 'ok')
      r.phase = 'refresh'
      r.until = ctx.time + 0.5
      ctx.emit({ hops: ['wh', 'dash'], color: COLORS.hit, speed: FAST })
      return
    }
    if (r.phase === 'refresh' && ctx.time >= r.until) {
      s.report = Math.max(s.report, ...s.loaded)
      airflow(s, ctx, `Marking run <DagRun nightly_sales @ ${date(r.day)} 02:00:00+00:00: ${runId(r)}> successful`, 'ok')
      endRun(s, ctx, true)
    }
  },

  onArrive(s, trip, ctx, dropped) {
    if (trip.meta?.kind !== 'q') return
    if (dropped) return void s.m.failedQ.mark(ctx.time)
    const gb = trip.meta.gb as number
    s.queries = [...s.queries, { gb, s: 0.05 + gb / SCAN_GBS }].slice(-5)
    if (ctx.rand() < 0.25) ctx.log('wh', `${at(s, ctx).slice(11)}.531 [ 77 ] {} <Information> executeQuery: Read ${num(((gb / GB_PER_DAY) * ROWS_M) / 1000, 2)} billion rows, ${num(gb, 1)} GiB in ${num(0.05 + gb / SCAN_GBS, 2)} sec.`, 'info')
  },

  stats(s, ctx) {
    const r = s.run
    const job = r.job
    const total = job ? job.tasks.length : 0
    const doneTasks = job ? job.tasks.filter((t) => t.done).length : 0
    const progress = r.phase === 'extract' ? 0 : r.phase === 'transform' && job ? Math.round(100 * ((job.stage === 'map' ? 0 : 0.6) + (job.stage === 'map' ? 0.6 : 0.4) * (doneTasks / Math.max(1, total)))) : 100
    const count = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: String(n), num: n, tone: bad ? 'bad' : undefined })
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
    const qGb = avg(s.queries.map((q) => q.gb))
    const qS = avg(s.queries.map((q) => q.s))
    const failedQ = s.m.failedQ.rate(ctx.time)
    const phaseName: Record<Phase, string> = { extract: 'extract', transform: job ? job.stage : 'transform', load: 'load', refresh: 'refresh', gap: 'done' }
    return [
      { node: 'pg', label: 'Rows exported', value: s.last || r.phase !== 'extract' ? `${ROWS_M} million` : '0', num: s.last || r.phase !== 'extract' ? ROWS_M : 0 },
      count('pg', 'Extract retries', s.extractRetries, s.extractRetries > 0),
      { node: 'lake', label: 'Night running', value: `${date(r.day)} · ${phaseName[r.phase]}`, num: r.day + 1 },
      { node: 'sched', label: 'Job progress', value: `${progress}%`, num: progress },
      count('sched', 'Tasks retried', s.retried, s.retried > 0),
      count('sched', 'Speculative copies', s.copies),
      { node: 'sched', label: 'Job duration', value: s.last ? `${Math.round(s.last.dur)} min` : '–', num: s.last ? s.last.dur : undefined },
      { node: 'sched', label: 'Longest task', value: s.last ? `${num(s.last.longest)} min` : '–', num: s.last ? s.last.longest : undefined, tone: s.last && s.last.longest > 6 ? 'bad' : undefined },
      { node: 'lake', label: 'Size of one night', value: `${fmt(ctx) === 'parquet' ? 15 : RAW_GB} GB`, num: fmt(ctx) === 'parquet' ? 15 : RAW_GB },
      { node: 'lake', label: 'Read by last job', value: s.last ? `${s.last.read} GB` : '–', num: s.last ? s.last.read : undefined },
      ...W.flatMap((id, w): Stat[] => {
        const a = job?.running.find((x) => x.w === w)
        const now = down(ctx, id) ? 'down' : a ? `${a.task.stage} ${a.task.i}${a.spec ? ' (copy)' : ''}` : 'idle'
        return [{ node: id, label: 'Now running', value: now, tone: down(ctx, id) ? 'bad' : undefined }, count(id, 'Tasks done', s.done[w])]
      }),
      count('wh', 'Nights missing', s.missing.size, s.missing.size > 0),
      { node: 'wh', label: 'Rows in sales table', value: `${num(s.rows / 1000, 2)} billion`, num: s.rows / 1000 },
      { node: 'wh', label: 'Bytes scanned / query', value: s.queries.length ? `${num(qGb, 1)} GB` : '–', num: s.queries.length ? qGb : undefined },
      { node: 'wh', label: 'Query time', value: s.queries.length ? `${num(qS, qS < 1 ? 2 : 1)} s` : '–', num: s.queries.length ? qS : undefined, tone: qS > 5 ? 'bad' : 'good' },
      { node: 'dash', label: 'Queries / s', value: num(s.m.queries.rate(ctx.time)), num: s.m.queries.rate(ctx.time) },
      { node: 'dash', label: 'Failed queries / s', value: num(failedQ), num: failedQ, tone: failedQ > 0 ? 'bad' : undefined },
      { node: 'dash', label: 'Report shows', value: s.report >= 0 ? date(s.report) : '2026-10-31', num: s.report + 1 },
    ]
  },

  config(_s, ctx): ConfigFile[] {
    const spec = p(ctx.params, 'speculation', false)
    const salted = p(ctx.params, 'skew', 'even') === 'salted'
    const part = p(ctx.params, 'partition', false)
    const f = fmt(ctx)
    return [
      {
        node: 'sched',
        path: '/opt/airflow/dags/nightly_sales.py',
        text: [
          'from datetime import datetime, timedelta',
          'from airflow import DAG',
          'from airflow.providers.common.sql.operators.sql import SQLExecuteQueryOperator',
          'from airflow.providers.apache.spark.operators.spark_submit import SparkSubmitOperator',
          '',
          'with DAG(',
          '    dag_id="nightly_sales",',
          '    schedule="0 2 * * *",            # 02:00 every night',
          '    start_date=datetime(2026, 11, 1),',
          '    catchup=True,                    # runs every night it missed',
          '    default_args={"retries": 2, "retry_delay": timedelta(minutes=3)},',
          ') as dag:',
          '    extract = SQLExecuteQueryOperator(task_id="extract_orders", conn_id="orders_replica",',
          `        sql="sql/extract_orders.sql")  # one day -> s3://lake/raw/orders/dt={{ ds }}/ as ${f.toUpperCase()}`,
          '    transform = SparkSubmitOperator(task_id="transform_sales",',
          '        application="/opt/jobs/daily_sales.py", application_args=["{{ ds }}"])',
          '    load = SQLExecuteQueryOperator(task_id="load_warehouse", conn_id="clickhouse",',
          '        sql="sql/replace_partition.sql")  # REPLACE PARTITION: safe to run again',
          '    refresh = SQLExecuteQueryOperator(task_id="refresh_report", conn_id="clickhouse",',
          '        sql="SYSTEM DROP QUERY CACHE")',
          '',
          '    extract >> transform >> load >> refresh',
        ].join('\n'),
      },
      {
        node: 'sched',
        path: '/opt/spark/conf/spark-defaults.conf',
        text: [
          'spark.master                         spark://10.0.3.10:7077',
          'spark.submit.deployMode              client',
          'spark.executor.instances             4',
          'spark.executor.cores                 1',
          'spark.sql.shuffle.partitions         8',
          'spark.task.maxFailures               4',
          `spark.speculation                    ${spec}`,
          'spark.speculation.quantile           0.75',
          'spark.speculation.multiplier         1.5',
          `spark.sql.files.maxPartitionBytes    ${f === 'csv' ? '5g' : '1280m'}`,
        ].join('\n'),
      },
      {
        node: 'sched',
        path: '/opt/jobs/daily_sales.py',
        text: [
          'import sys',
          'from pyspark.sql import SparkSession, functions as F',
          'spark = SparkSession.builder.appName("daily_sales").getOrCreate()',
          'day = sys.argv[1]',
          `lines = spark.read.${f === 'csv' ? 'option("header", True).csv' : 'parquet'}(f"s3a://lake/raw/orders/dt={day}/")`,
          'lines = lines.select("product_id", "amount", "order_id", "created_at")',
          'products = spark.read.parquet("s3a://lake/dim/products/")  # product_id, category',
          ...(salted
            ? [
                '# The hot product is split over 8 salts; its product row is copied 8 times.',
                'lines = lines.withColumn("salt", (F.rand(seed=7) * 8).cast("int"))',
                'products = products.crossJoin(spark.range(8).withColumnRenamed("id", "salt"))',
                'joined = lines.join(products, ["product_id", "salt"])   # shuffle by both',
              ]
            : ['joined = lines.join(products, "product_id")   # shuffle by product_id']),
          'daily = joined.groupBy("category").agg(F.sum("amount").alias("amount"))',
          'daily.withColumn("day", F.lit(day)).write.mode("overwrite") \\',
          '    .parquet(f"s3a://lake/staging/daily_sales/dt={day}/")',
        ].join('\n'),
      },
      {
        node: 'wh',
        path: '/var/lib/clickhouse/metadata/analytics/sales.sql',
        text: [
          'ATTACH TABLE _ UUID \'5b0c7f2e-91d4-4c1e-a6f3-0c9b8e3d2a41\'',
          '(',
          '    `day` Date,',
          '    `order_id` UInt64,',
          '    `category` LowCardinality(String),',
          '    `amount` Decimal(12, 2),',
          '    -- and 16 more columns: customer, product, price, discount, ...',
          ')',
          'ENGINE = MergeTree',
          ...(part ? ['PARTITION BY day', 'ORDER BY (day, category)'] : ['ORDER BY order_id']),
          'SETTINGS index_granularity = 8192',
        ].join('\n'),
      },
    ]
  },

  onCommand(s, id, ctx) {
    if (id === 'runs') {
      ctx.print('dag_id        | run_id                                | state   | start_date')
      ctx.print('==============+=======================================+=========+====================')
      const rows = s.nights.slice(-8).reverse()
      if (!rows.length) ctx.print('(no runs yet: the first night starts in a moment)', 'info')
      for (const n of rows) ctx.print(`nightly_sales | ${runId(n).padEnd(37)} | ${n.state.padEnd(7)} | ${date(n.day + 1)} 02:00`, n.state === 'failed' ? 'err' : n.state === 'success' ? 'ok' : 'info')
      return
    }
    if (id === 'backfill') {
      const todo = [...s.missing].filter((d) => d <= dayOf('2026-11-30') && !s.queue.some((q) => q.day === d)).sort((a, b) => a - b)
      if (!todo.length) {
        ctx.print('INFO - No failed or missing runs between 2026-11-01 and 2026-11-30: nothing to backfill.', 'ok')
        ctx.print('Backfill done for DAG <DAG: nightly_sales>. Exiting.', 'info')
        return
      }
      for (const d of todo) {
        s.queue.push({ day: d, kind: 'backfill' })
        ctx.print(`INFO - Creating DagRun backfill__${date(d)}T02:00:00+00:00 (state: queued)`, 'info')
      }
      ctx.print(`INFO - [backfill progress] | finished run 0 of ${todo.length} | tasks waiting: ${todo.length * 4} | succeeded: 0 | failed: 0`, 'info')
      ctx.print('INFO - Each night replaces its own partition, so running it again cannot count a sale twice.', 'ok')
      return
    }
    if (id === 'clear') {
      const d = dayOf('2026-11-03')
      if (!s.nights.some((n) => n.day === d) && s.next <= d) {
        ctx.print('No task instances to clear: nightly_sales has not reached 2026-11-03 yet. Try again in a minute.', 'warn')
        return
      }
      if (!s.queue.some((q) => q.day === d)) s.queue.push({ day: d, kind: 'manual' })
      ctx.print('<TaskInstance: nightly_sales.extract_orders scheduled__2026-11-03T02:00:00+00:00 [success]>', 'info')
      ctx.print('<TaskInstance: nightly_sales.transform_sales scheduled__2026-11-03T02:00:00+00:00 [success]>', 'info')
      ctx.print('<TaskInstance: nightly_sales.load_warehouse scheduled__2026-11-03T02:00:00+00:00 [success]>', 'info')
      ctx.print('<TaskInstance: nightly_sales.refresh_report scheduled__2026-11-03T02:00:00+00:00 [success]>', 'info')
      ctx.print('4 task instances cleared. The night of 2026-11-03 runs again after the current run.', 'ok')
      ctx.print(`Rows in sales table now: ${num(s.rows / 1000, 2)} billion. Watch it stay the same when the re-run loads.`, 'info')
      return
    }
    if (id === 'query') {
      if (down(ctx, 'wh')) {
        ctx.print('Code: 210. DB::NetException: Connection refused (warehouse:9000). (NETWORK_ERROR)', 'err')
        return
      }
      const part = p(ctx.params, 'partition', false)
      const days = part ? 7 : HISTORY_DAYS + s.loaded.size
      const gb = days * GB_PER_DAY
      const secs = 0.05 + gb / SCAN_GBS
      const cats = [['Kitchen', '2184630.55'], ['Garden', '1203377.10'], ['Toys', '988412.75'], ['Books', '441905.20'], ['Clothing', '1730264.90']]
      ctx.print('┌─category─┬─sum(amount)─┐')
      for (const [c, a] of cats) ctx.print(`│ ${c.padEnd(8)} │ ${a.padStart(11)} │`)
      ctx.print('└──────────┴─────────────┘')
      ctx.print(`5 rows in set. Elapsed: ${secs.toFixed(3)} sec. Processed ${num((days * ROWS_M) / 1000, 2)} billion rows, ${num(gb, 2)} GB (${num((days * ROWS_M) / 1000 / secs, 2)} billion rows/s., ${SCAN_GBS}.00 GB/s.)`, secs > 5 ? 'warn' : 'ok')
      ctx.print(part ? `# Read 7 of ${days > 7 ? HISTORY_DAYS + s.loaded.size : 7} day partitions, and 3 of 20 columns.` : `# No partitions: every one of ${days} days was read, though only 3 of 20 columns.`, 'info')
      return
    }
    if (id === 'oltp') {
      if (down(ctx, 'pg')) {
        ctx.print('psql: error: connection to server at "orders-db" (10.0.2.20), port 5432 failed: Connection refused', 'err')
        return
      }
      ctx.print('                                QUERY PLAN')
      ctx.print('--------------------------------------------------------------------------')
      ctx.print(' HashAggregate  (cost=4127312.40..4127312.45 rows=5 width=40)')
      ctx.print('   (actual time=571244.118..571244.121 rows=5 loops=1)')
      ctx.print('   ->  Seq Scan on order_lines  (cost=0.00..3854112.40 rows=10950000000 width=14)')
      ctx.print('         (actual time=0.019..498310.551 rows=10950000000 loops=1)')
      ctx.print(' Planning Time: 0.118 ms')
      ctx.print(' Execution Time: 571244.302 ms', 'err')
      ctx.print('# 9.5 minutes: a row store reads every column of every row, and the scan')
      ctx.print('# pushed checkout\'s hot pages out of shared_buffers while it ran.', 'warn')
    }
  },
}
