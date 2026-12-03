import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'
import { computingScenario } from './computing'
import { cycledScenario, type Cycled } from './cycled'
import { attentionConfig, attentionCycle, attentionStats } from './attention'
import { batchingStats, servingConfig, servingCycle, servingStats } from './serving'
import { kvConfig, kvCycle, kvStats } from './kvcache'
import { parallelConfig, parallelCycle, parallelStats } from './parallelism'
import { netConfig, netCycle, netStats } from './clusternet'
import { ckptConfig, ckptCycle, ckptStats } from './checkpoint'
import { powerConfig, powerCycle, powerStats } from './aipower'
import { rackConfig, rackCycle, rackStats } from './torrack'
import { hvConfig, hvCycle, hvStats } from './hypervisor'
import { placeConfig, placeCycle, placeStats } from './placement'
import { sdnConfig, sdnCycle, sdnStats } from './sdn'
import { blockConfig, blockCycle, blockStats } from './blockvol'
import { ctlConfig, ctlCycle, ctlStats } from './ctlplane'
import { elasticConfig, elasticCycle, elasticStats } from './elastic'
import { stackConfig, stackCycle, stackStats } from './stackmodel'
import { secConfig, secCycle, secStats } from './sharedsec'
import { dbConfig, dbCycle, dbStats } from './rdsha'
import { costConfig, costCycle, costStats } from './pricing'
import { lockConfig, lockCycle, lockStats } from './lockin'
import { spamConfig, spamCycle, spamStats } from './spamml'
import { nnConfig, nnCycle, nnStats } from './tinynn'
import { tiConfig, tiCycle, tiStats } from './traininf'
import { tokConfig, tokCycle, tokStats } from './tokenize'
import { embConfig, embCycle, embStats } from './embed'
import { sampConfig, sampCycle, sampStats } from './sampling'
import { cotConfig, cotCycle, cotStats } from './cot'
import { loraConfig, loraCycle, loraStats } from './lora'
import { ragConfig, ragCycle, ragStats } from './ragswap'
import { reactConfig, reactCycle, reactStats } from './react'
import { mmluConfig, mmluCycle, mmluStats } from './mmlu'
import { pipeConfig, pipeCycle, pipeStats } from './sbertpipe'
import { dcpConfig, dcpCycle, dcpStats } from './powerchain'
import { capConfig, capCycle, capStats } from './kvcap'
import { quantConfig, quantCycle, quantStats } from './quantise'
import { rooflineConfig, rooflineCycle, rooflineStats } from './roofline'
import { zoneConfig, zoneCycle, zoneStats } from './zones'
import { microvmConfig, microvmCycle, microvmStats } from './microvm'
import { regionConfig, regionCycle, regionStats } from './regions'

export const CLOUD_AI_MODELS = {
  "what-a-cloud-is": { label: "instance-hours", x: 4.0, y: 8.0, calculate: (x: number, y: number) => x*y },
  "iaas-paas-saas": { label: "customer tasks", x: 10.0, y: 4.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "regions-availability-zones": { label: "surviving replicas", x: 3.0, y: 1.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "shared-responsibility": { label: "unowned controls", x: 10.0, y: 7.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "managed-databases": { label: "recovery seconds", x: 60.0, y: 15.0, calculate: (x: number, y: number) => x+y },
  "serverless-functions": { label: "execution GiB-seconds", x: 4.0, y: 8.0, calculate: (x: number, y: number) => x*y },
  "cloud-cost": { label: "illustrative cost units", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x+y },
  "multi-cloud-lock-in": { label: "migration work units", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x+y },
  "inside-data-centre": { label: "facility kW", x: 40.0, y: 2.0, calculate: (x: number, y: number) => x*y },
  "racks-top-of-rack": { label: "oversubscription ratio", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x/y },
  "zone-failure-domains": { label: "remaining zones", x: 3.0, y: 1.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "hypervisors": { label: "remaining GiB", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "microvms": { label: "startup ms", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x+y },
  "vm-placement": { label: "VM slots", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.floor(x/y) },
  "software-defined-networking": { label: "payload bytes", x: 1500.0, y: 50.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "network-block-storage": { label: "write latency ms", x: 4.0, y: 8.0, calculate: (x: number, y: number) => x+y },
  "control-data-plane": { label: "serving instances", x: 10.0, y: 4.0, calculate: (x: number, _y: number) => x },
  "cell-based-architecture": { label: "affected customers", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.ceil(x/y) },
  "machine-learning": { label: "prediction", x: 4.0, y: 8.0, calculate: (x: number, y: number) => 2*x+y },
  "training-inference": { label: "total work units", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x+y },
  "neural-networks": { label: "activation", x: 4.0, y: 8.0, calculate: (x: number, y: number) => Math.max(0,2*x-y) },
  "embeddings": { label: "distance", x: 4.0, y: 8.0, calculate: (x: number, y: number) => Math.abs(x-y) },
  "tokens": { label: "token budget remaining", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "transformers-attention": { label: "attention score cells", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x*x*y },
  "large-language-models": { label: "probability percent", x: 4.0, y: 8.0, calculate: (x: number, y: number) => 100*x/(x+y) },
  "fine-tuning": { label: "optimizer steps", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.ceil(x/y) },
  "prompting": { label: "budget remaining", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.max(0,x-y) },
  "retrieval-augmented-generation": { label: "retrieved tokens", x: 4.0, y: 8.0, calculate: (x: number, y: number) => x*y },
  "agents-tool-use": { label: "maximum tool calls", x: 4.0, y: 8.0, calculate: (x: number, y: number) => x*y },
  "evaluating-ai": { label: "accuracy percent", x: 40.0, y: 8.0, calculate: (x: number, y: number) => 100*x/(x+y) },
  "gpu-memory-bandwidth": { label: "transfer ms", x: 40.0, y: 8.0, calculate: (x: number, y: number) => 1000*x/y },
  "gpu-cluster-networks": { label: "transfer ms", x: 40.0, y: 8.0, calculate: (x: number, y: number) => 1000*x/y },
  "ai-power-cooling": { label: "facility kW", x: 40.0, y: 2.0, calculate: (x: number, y: number) => x*y },
  "model-parallelism": { label: "parameter GiB per rank", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x/y },
  "training-checkpoints": { label: "expected lost minutes", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x/2+y },
  "model-serving": { label: "requests per second", x: 4.0, y: 8.0, calculate: (x: number, y: number) => 1000*x/y },
  "continuous-batching": { label: "items per second", x: 4.0, y: 8.0, calculate: (x: number, y: number) => 1000*x/(y+x) },
  "kv-cache": { label: "cache KiB", x: 40.0, y: 8.0, calculate: (x: number, y: number) => 2*x*y },
  "quantisation": { label: "parameter bytes", x: 40.0, y: 8.0, calculate: (x: number, y: number) => x*y/8 },
  "vector-databases": { label: "candidate comparisons", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.ceil(x/y) },
  "embedding-pipelines": { label: "chunks", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.ceil(x/y) },
  "ai-cost-capacity": { label: "replicas required", x: 40.0, y: 8.0, calculate: (x: number, y: number) => Math.ceil(x/y) },
}
export type CloudAITopic = keyof typeof CLOUD_AI_MODELS
export function cloudAIReading(topic: CloudAITopic, params: Params) {
  const model = CLOUD_AI_MODELS[topic]
  return { label: model.label, value: model.calculate(p(params, 'x', model.x), p(params, 'y', model.y)) }
}
/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

// ── Serverless functions: AWS Lambda execution environments, cold starts and concurrency ──

/** This example's function: Node.js init (Init Duration in its REPORT line) and a handler that queries PostgreSQL. */
export const LAMBDA_INIT_MS = 600
export const LAMBDA_SECONDS = 10
export type LambdaOutcome = 'warm' | 'cold' | 'throttled'
export interface LambdaRequest { t: number; outcome: LambdaOutcome; env: number; busy: number }

/**
 * A burst from zero: `rate` requests a second for ten seconds, each holding one execution environment for `duration`
 * ms (plus the init when the environment is new). A request takes any free environment; with none free, Lambda
 * creates one (a cold start) while the function is under its reserved concurrency, and otherwise throttles it (429).
 * Provisioned environments exist, initialised, from the start.
 */
export function lambdaBurst(rate: number, duration: number, reserved: number, provisioned: number) {
  const envs = Array.from({ length: Math.min(provisioned, reserved) }, () => 0)
  const requests: LambdaRequest[] = []
  let peak = 0
  for (let i = 0; i < rate * LAMBDA_SECONDS; i++) {
    const t = Math.floor((i * 1000) / rate)
    let env = envs.findIndex((busyUntil) => busyUntil <= t)
    let outcome: LambdaOutcome = 'warm'
    if (env >= 0) envs[env] = t + duration
    else if (envs.length < reserved) { env = envs.push(t + LAMBDA_INIT_MS + duration) - 1; outcome = 'cold' }
    else outcome = 'throttled'
    const busy = envs.filter((busyUntil) => busyUntil > t).length
    peak = Math.max(peak, busy)
    requests.push({ t, outcome, env, busy })
  }
  const count = (outcome: LambdaOutcome) => requests.filter((request) => request.outcome === outcome).length
  return { requests, cold: count('cold'), throttled: count('throttled'), warm: count('warm'), envs: envs.length, peak, steady: requests[rate * 5]?.busy ?? 0, expected: (rate * duration) / 1000 }
}
function lambdaParams(params: Params) {
  return [p(params, 'rate', 20), p(params, 'duration', 400), p(params, 'reserved', 20), p(params, 'provisioned', 0)] as const
}
const requestId = (i: number) => `${(0x3f2a9c10 + i * 7919).toString(16)}`

/** The first second of the burst request by request (where the cold starts and throttles happen), then one warm request a second. */
function lambdaCycle(round: number, ctx: SimContext) {
  const [rate, duration] = lambdaParams(ctx.params)
  const run = lambdaBurst(...lambdaParams(ctx.params))
  const shown = [...run.requests.slice(0, rate), ...run.requests.filter((_, i) => i >= rate && i % rate === 0)]
  const request = shown[round % shown.length]
  const i = run.requests.indexOf(request)
  const toLambda = leg(ctx, 'shoppers', 'checkout') + leg(ctx, 'checkout', 'lambda')
  if (request.outcome === 'throttled') {
    ctx.emit({ hops: ['shoppers', 'checkout', 'lambda'], color: COLORS.request, tag: 'Invoke', back: true, backColor: COLORS.error, backTag: '429' })
    ctx.log('checkout', `TooManyRequestsException: Rate Exceeded. (reserved ${run.envs} busy)`, 'err')
    return 2
  }
  const cold = request.outcome === 'cold'
  ctx.emit({ hops: ['shoppers', 'checkout', 'lambda'], color: COLORS.request, tag: 'Invoke' })
  ctx.emit({ hops: ['lambda', 'envs'], color: cold ? COLORS.miss : COLORS.request, tag: cold ? 'INIT' : undefined, tagTone: cold ? 'warn' : undefined, delay: toLambda })
  const ready = toLambda + leg(ctx, 'lambda', 'envs') + (cold ? 1.2 : 0)
  if (cold) ctx.log('envs', `INIT_START Runtime Version: nodejs:22  env ${request.env + 1}`, 'warn')
  ctx.emit({ hops: ['envs', 'db'], color: COLORS.sync, tag: 'SELECT', delay: ready, back: true, backColor: COLORS.sync, backTag: '1 row' })
  ctx.emit({ hops: ['envs', 'lambda', 'checkout', 'shoppers'], color: cold ? COLORS.miss : COLORS.hit, tag: '200', reply: true, delay: ready + leg(ctx, 'envs', 'db') * 2 })
  ctx.log('envs', `REPORT RequestId: ${requestId(i)} Duration: ${duration}.00 ms Memory Size: 512 MB${cold ? ` Init Duration: ${LAMBDA_INIT_MS}.00 ms` : ''}`, cold ? 'warn' : 'ok')
  return 2
}
function lambdaStats(ctx: SimContext): Stat[] {
  const run = lambdaBurst(...lambdaParams(ctx.params))
  return [
    { node: 'lambda', label: 'Throttled', value: String(run.throttled), num: run.throttled, tone: run.throttled ? 'bad' : 'good' },
    { node: 'lambda', label: 'Rate x time', value: String(run.expected), num: run.expected },
    { node: 'envs', label: 'Cold starts', value: String(run.cold), num: run.cold },
    { node: 'envs', label: 'Environments', value: String(run.envs), num: run.envs },
    { node: 'envs', label: 'Busy at 5 s', value: String(run.steady), num: run.steady },
    { node: 'db', label: 'DB connections', value: String(run.envs), num: run.envs },
  ]
}
function lambdaConfig(ctx: SimContext): ConfigFile[] {
  const [rate, duration, reserved, provisioned] = lambdaParams(ctx.params)
  const run = lambdaBurst(rate, duration, reserved, provisioned)
  return [
    { node: 'lambda', path: 'aws lambda (CLI)', text: `aws lambda put-function-concurrency --function-name quote \\\n    --reserved-concurrent-executions ${reserved}\n${provisioned ? `aws lambda put-provisioned-concurrency-config --function-name quote \\\n    --qualifier live --provisioned-concurrent-executions ${Math.min(provisioned, reserved)}\n` : ''}\n# ${rate} req/s x ${duration / 1000} s = ${run.expected} environments busy on average` },
    { node: 'envs', path: 'CloudWatch Logs: /aws/lambda/quote', text: run.requests.slice(0, rate).map((request) => request.outcome === 'throttled' ? `${String(request.t).padStart(4)} ms  throttled (429)` : `${String(request.t).padStart(4)} ms  env ${request.env + 1}  ${request.outcome}${request.outcome === 'cold' ? `, Init Duration: ${LAMBDA_INIT_MS} ms` : ''}`).join('\n') },
  ]
}

// ── Cell-based architecture: a thin router, a cell map, three cells, and faults that stay in one cell ──

export type CellFault = 'none' | 'deploy' | 'poison'
export const CELL_COUNT = 3
export const CELL_SECONDS = 30
/** The fault starts here; the alarm on the 5xx rate fires at FAULT_END - 5 and the cell is healthy again at FAULT_END. */
export const CELL_FAULT_START = 5
export const CELL_FAULT_END = 15
export const POISON_TENANT = 17
export const tenantName = (i: number) => `t-${String(i).padStart(2, '0')}`
/** Tenants are placed round-robin at sign-up: t-01 in cell 1, t-02 in cell 2, t-03 in cell 3, t-04 in cell 1... */
export const cellOf = (tenant: number) => ((tenant - 1) % CELL_COUNT) + 1

/**
 * Thirty seconds of traffic: every tenant sends one request a second, the router looks its cell up in the cell map
 * and forwards it. A bad deploy reaches the first `wave` cells at 5 s; a poison tenant (t-17, in cell 2) crashes its
 * cell's servers from 5 s. Either way the broken cells answer 5xx until 15 s (alarm, then rollback or quarantine).
 */
export function cellRun(fault: CellFault, wave: number, size: number) {
  const tenants = size * CELL_COUNT
  const broken = new Set<number>(fault === 'deploy' ? Array.from({ length: Math.min(wave, CELL_COUNT) }, (_, i) => i + 1) : fault === 'poison' ? [cellOf(POISON_TENANT)] : [])
  const window = CELL_FAULT_END - CELL_FAULT_START
  const perCell = [1, 2, 3].map((cell) => ({ cell, tenants: size, failed: broken.has(cell) ? size * window : 0, version: fault === 'deploy' && broken.has(cell) ? 'v2' : 'v1' }))
  const failed = perCell.reduce((sum, cell) => sum + cell.failed, 0)
  const affected = broken.size * size
  return { tenants, requests: tenants * CELL_SECONDS, failed, affected, share: Math.round((100 * affected) / tenants), broken: [...broken], perCell }
}
function cellParams(params: Params) {
  return [p(params, 'fault', 'none') as CellFault, p(params, 'wave', 1), p(params, 'size', 10)] as const
}

/** One request a cycle, from tenants t-01, t-02, t-03... in turn (so cells 1, 2, 3 in turn), one simulated second each. */
function cellCycle(round: number, ctx: SimContext) {
  const [fault, wave, size] = cellParams(ctx.params)
  const run = cellRun(fault, wave, size)
  const second = round % CELL_SECONDS
  const tenant = fault === 'poison' && (second === CELL_FAULT_START || second === CELL_FAULT_END + 5) ? POISON_TENANT : (round % Math.min(run.tenants, 12)) + 1
  const cell = cellOf(tenant), node = `cell${cell}`
  const down = run.broken.includes(cell) && second >= CELL_FAULT_START && second < CELL_FAULT_END
  const quarantined = fault === 'poison' && tenant === POISON_TENANT && second >= CELL_FAULT_END
  const toRouter = leg(ctx, 'customers', 'router')
  if (fault === 'deploy' && second === CELL_FAULT_START) for (const c of run.broken) ctx.log(`cell${c}`, `argocd app sync orders-cell-${c}  revision v2  Synced`, 'info')
  if (fault !== 'none' && second === CELL_FAULT_END - 5) for (const c of run.broken) ctx.log(`cell${c}`, `ALERT CellHigh5xxRate cell=${c} 5xx=100% for 1m`, 'err')
  if (fault === 'deploy' && second === CELL_FAULT_END) for (const c of run.broken) ctx.log(`cell${c}`, `argocd app rollback orders-cell-${c}  revision v1  Healthy`, 'ok')
  if (fault === 'poison' && second === CELL_FAULT_END) ctx.log('router', `deny tenant ${tenantName(POISON_TENANT)}: quarantined, cell ${cellOf(POISON_TENANT)} healthy`, 'warn')
  ctx.emit({ hops: ['customers', 'router'], color: COLORS.request, tag: `${tenantName(tenant)} GET` })
  // Envoy's active health checks, every five simulated seconds, to every cell.
  if (second % 5 === 0) for (const c of [1, 2, 3]) {
    const sick = run.broken.includes(c) && second >= CELL_FAULT_START && second < CELL_FAULT_END
    ctx.emit({ hops: ['router', `cell${c}`], color: COLORS.sync, delay: 0.3, back: true, backColor: sick ? COLORS.error : COLORS.sync })
  }
  if (quarantined) {
    ctx.emit({ hops: ['router', 'customers'], color: COLORS.error, tag: '403', reply: true, delay: toRouter })
    ctx.log('router', `[${second}s] ${tenantName(tenant)} "GET /orders" 403 quarantined`, 'warn')
    return 1.4
  }
  const lookup = round < 3 ? leg(ctx, 'router', 'map') * 2 : 0
  if (lookup) ctx.emit({ hops: ['router', 'map'], color: COLORS.miss, tag: `${tenantName(tenant)}?`, delay: toRouter, back: true, backColor: COLORS.miss, backTag: `cell ${cell}` })
  ctx.emit({ hops: ['router', node], color: COLORS.request, tag: `cell ${cell}`, delay: toRouter + lookup, back: true, backColor: down ? COLORS.error : COLORS.hit, backTag: down ? (fault === 'poison' ? '502' : '500') : '200' })
  ctx.emit({ hops: ['router', 'customers'], color: down ? COLORS.error : COLORS.hit, tag: down ? '5xx' : '200', reply: true, delay: toRouter + lookup + leg(ctx, 'router', node) * 2 })
  if (down && fault === 'poison' && tenant === POISON_TENANT) ctx.log(node, `panic: runtime error: index out of range [tenant ${tenantName(tenant)}]  pod restarting`, 'err')
  else ctx.log('router', `[${String(second).padStart(2, '0')}s] ${tenantName(tenant)} -> cell-${cell} "GET /orders" ${down ? (fault === 'poison' ? 502 : 500) : 200}`, down ? 'err' : 'ok')
  return 1.4
}
function cellStats(ctx: SimContext): Stat[] {
  const run = cellRun(...cellParams(ctx.params))
  return [
    { node: 'customers', label: 'Affected', value: String(run.affected), num: run.affected, tone: run.affected ? 'bad' : 'good' },
    { node: 'router', label: 'Share hit', value: `${run.share}%`, num: run.share },
    { node: 'router', label: 'Failed requests', value: String(run.failed), num: run.failed },
    { node: 'map', label: 'Tenants', value: String(run.tenants), num: run.tenants },
    ...run.perCell.map((cell) => ({ node: `cell${cell.cell}`, label: 'Failed', value: String(cell.failed), num: cell.failed, tone: (cell.failed ? 'bad' : 'good') as Stat['tone'] })),
  ]
}
function cellConfig(ctx: SimContext): ConfigFile[] {
  const [fault, wave, size] = cellParams(ctx.params)
  const run = cellRun(fault, wave, size)
  const rows = Array.from({ length: Math.min(run.tenants, 9) }, (_, i) => `${tenantName(i + 1)}  cell-${cellOf(i + 1)}`)
  return [
    { node: 'map', path: 'cell map (tenant -> cell)', text: `tenant  cell\n${rows.join('\n')}\n...     (${run.tenants} tenants, ${size} per cell)` },
    { node: 'router', path: '/etc/envoy/routes.yaml', text: `virtual_hosts:\n- name: orders\n  domains: ["api.shop.example"]\n  routes:\n${[1, 2, 3].map((c) => `  - match: { prefix: "/", headers: [{ name: x-cell, string_match: { exact: cell-${c} } }] }\n    route: { cluster: orders-cell-${c} }`).join('\n')}` },
    { node: 'cell1', path: 'rollout plan', text: `wave 1: ${Array.from({ length: Math.min(wave, 3) }, (_, i) => `cell-${i + 1}`).join(', ')}  then bake 1h\n${wave < 3 ? `wave 2: ${Array.from({ length: 3 - Math.min(wave, 3) }, (_, i) => `cell-${i + 1 + Math.min(wave, 3)}`).join(', ')}` : '(no wave 2: every cell at once)'}\nhalt and roll back if 5xx > 1% in any cell` },
  ]
}

// ── Vector databases: pgvector's HNSW index, ef_search, m and filtered search ──

/**
 * 1,000 two-dimensional points (integer coordinates, so distances are exact and the graph can be drawn) stand in
 * for document embeddings. Every tenth document (id % 10 === 3) is in the "shoes" category. Twelve query vectors
 * ask for their 10 nearest documents.
 */
export const VECTOR_COUNT = 1000
export const VECTOR_LIMIT = 10
export type VectorFilter = 'none' | 'post' | 'iterative'
function lcg(seed: number) {
  let state = seed >>> 0
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0)
}
type Point = [number, number]
const dist2 = (a: Point, b: Point) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
let vectorPoints: Point[] | undefined
export function vectorPointsOf(): Point[] {
  if (!vectorPoints) { const next = lcg(7); vectorPoints = Array.from({ length: VECTOR_COUNT }, () => [next() % 1000, next() % 1000] as Point) }
  return vectorPoints
}
export function vectorQueries(): Point[] {
  const next = lcg(99)
  return Array.from({ length: 12 }, () => [next() % 1000, next() % 1000] as Point)
}
export const isShoe = (id: number) => id % 10 === 3
/** Neighbours of each point among `ids`: its m nearest (ties by id), made two-way. */
function linkNearest(points: Point[], ids: number[], m: number) {
  const links = new Map<number, Set<number>>(ids.map((id) => [id, new Set<number>()]))
  for (const i of ids) {
    const near = ids.filter((j) => j !== i).map((j) => [dist2(points[i], points[j]), j] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, m)
    for (const [, j] of near) { links.get(i)!.add(j); links.get(j)!.add(i) }
  }
  return new Map([...links].map(([id, set]) => [id, [...set].sort((a, b) => a - b)]))
}
const graphs = new Map<number, { layer0: Map<number, number[]>; layer1: Map<number, number[]> }>()
/** Two layers, as in HNSW: every point in layer 0, every eighth point also in layer 1, each linked to its m nearest. */
export function hnswGraph(m: number) {
  let graph = graphs.get(m)
  if (!graph) {
    const points = vectorPointsOf()
    const all = points.map((_, i) => i)
    graph = { layer0: linkNearest(points, all, m), layer1: linkNearest(points, all.filter((i) => i % 8 === 0), m) }
    graphs.set(m, graph)
  }
  return graph
}
/** Greedy descent on layer 1 from point 0, then a best-first search on layer 0 keeping the ef closest found. */
export function hnswSearch(m: number, query: Point, ef: number) {
  const points = vectorPointsOf(), { layer0, layer1 } = hnswGraph(m)
  let current = 0, best = dist2(points[0], query), distances = 1, moved = true
  while (moved) {
    moved = false
    for (const next of layer1.get(current)!) {
      distances++
      const d = dist2(points[next], query)
      if (d < best) { best = d; current = next; moved = true }
    }
  }
  const before = (a: readonly [number, number], b: readonly [number, number]) => a[0] - b[0] || a[1] - b[1]
  const seen = new Set([current])
  distances++
  const start = [dist2(points[current], query), current] as const
  const candidates: (readonly [number, number])[] = [start]
  let results: (readonly [number, number])[] = [start]
  const worst = () => results.reduce((w, r) => (r[0] > w[0] || (r[0] === w[0] && r[1] < w[1]) ? r : w))
  while (candidates.length) {
    candidates.sort(before)
    const [d, c] = candidates.shift()!
    if (d > worst()[0] && results.length >= ef) break
    for (const next of layer0.get(c)!) {
      if (seen.has(next)) continue
      seen.add(next)
      distances++
      const dn = dist2(points[next], query)
      if (results.length < ef || dn < worst()[0]) {
        candidates.push([dn, next])
        results.push([dn, next])
        if (results.length > ef) { const w = worst(); results = results.filter((r) => r !== w) }
      }
    }
  }
  return { ids: [...results].sort(before).map((r) => r[1]), distances }
}
const vectorRuns = new Map<string, ReturnType<typeof computeVectorRun>>()
function computeVectorRun(m: number, ef: number, filter: VectorFilter) {
  const points = vectorPointsOf()
  const queries = vectorQueries().map((query, q) => {
    const wanted = (id: number) => filter === 'none' || isShoe(id)
    const exact = points.map((p, i) => [dist2(p, query), i] as const).filter(([, i]) => wanted(i)).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, VECTOR_LIMIT).map(([, i]) => i)
    let size = ef, search = hnswSearch(m, query, size)
    let rows = search.ids.filter(wanted)
    while (filter === 'iterative' && rows.length < VECTOR_LIMIT && size < VECTOR_COUNT) { size += ef; search = hnswSearch(m, query, size); rows = search.ids.filter(wanted) }
    rows = rows.slice(0, VECTOR_LIMIT)
    return { q: q + 1, rows: rows.length, found: rows.filter((id) => exact.includes(id)).length, distances: search.distances, scanned: size }
  })
  const total = (key: 'rows' | 'found' | 'distances') => queries.reduce((sum, q) => sum + q[key], 0)
  return { queries, recall: Math.floor((200 * total('found') + 12 * VECTOR_LIMIT) / (24 * VECTOR_LIMIT)), distances: Math.floor(total('distances') / queries.length), rows: Math.floor((total('rows') * 10 + 6) / 12) / 10 }
}
export function vectorRun(m: number, ef: number, filter: VectorFilter) {
  const key = `${m}/${ef}/${filter}`
  if (!vectorRuns.has(key)) vectorRuns.set(key, computeVectorRun(m, ef, filter))
  return vectorRuns.get(key)!
}
function vectorParams(params: Params) {
  return [p(params, 'm', 16), p(params, 'ef', 40), p(params, 'filter', 'none') as VectorFilter] as const
}

/** One question a cycle: embed it, ask PostgreSQL for the 10 nearest, walk the HNSW graph, return the rows. */
function vectorCycle(round: number, ctx: SimContext) {
  const [m, ef, filter] = vectorParams(ctx.params)
  const run = vectorRun(m, ef, filter)
  const query = run.queries[round % run.queries.length]
  const t1 = leg(ctx, 'user', 'app'), t2 = t1 + leg(ctx, 'app', 'embed') * 2, t3 = t2 + leg(ctx, 'app', 'postgres'), t4 = t3 + leg(ctx, 'postgres', 'hnsw') * 2
  ctx.emit({ hops: ['user', 'app'], color: COLORS.request, tag: `question ${query.q}` })
  ctx.emit({ hops: ['app', 'embed'], color: COLORS.sync, tag: 'embed', delay: t1, back: true, backColor: COLORS.sync, backTag: 'vector' })
  ctx.emit({ hops: ['app', 'postgres'], color: COLORS.request, tag: 'ORDER BY <->', delay: t2 })
  ctx.emit({ hops: ['postgres', 'hnsw'], color: COLORS.sync, tag: `ef ${query.scanned}`, delay: t3, back: true, backColor: COLORS.sync, backTag: `${query.distances} dists` })
  const short = query.rows < VECTOR_LIMIT
  ctx.emit({ hops: ['postgres', 'app', 'user'], color: short ? COLORS.miss : COLORS.hit, tag: `${query.rows} rows`, reply: true, delay: t4 })
  ctx.log('app', `SELECT id FROM docs${filter === 'none' ? '' : " WHERE category = 'shoes'"} ORDER BY embedding <-> $1 LIMIT 10`, 'info')
  ctx.log('postgres', `q${query.q}: Index Scan using docs_embedding_idx  rows=${query.rows}  ${query.found}/${VECTOR_LIMIT} true nearest`, short ? 'warn' : query.found < VECTOR_LIMIT ? 'warn' : 'ok')
  return 2.2
}
function vectorStats(ctx: SimContext): Stat[] {
  const run = vectorRun(...vectorParams(ctx.params))
  return [
    { node: 'hnsw', label: 'Recall', value: `${run.recall}%`, num: run.recall, tone: run.recall >= 95 ? 'good' : 'bad' },
    { node: 'hnsw', label: 'Distances', value: String(run.distances), num: run.distances },
    { node: 'postgres', label: 'Exact scan', value: String(VECTOR_COUNT), num: VECTOR_COUNT },
    { node: 'app', label: 'Rows back', value: String(run.rows), num: run.rows, tone: run.rows < VECTOR_LIMIT ? 'bad' : 'good' },
  ]
}
function vectorConfig(ctx: SimContext): ConfigFile[] {
  const [m, ef, filter] = vectorParams(ctx.params)
  const run = vectorRun(m, ef, filter)
  return [
    { node: 'hnsw', path: 'schema.sql', text: `CREATE EXTENSION IF NOT EXISTS vector;\nCREATE TABLE docs (id bigint PRIMARY KEY, category text,\n                   embedding vector(2));\nCREATE INDEX docs_embedding_idx ON docs\n  USING hnsw (embedding vector_l2_ops)\n  WITH (m = ${m}, ef_construction = 64);` },
    { node: 'postgres', path: 'psql session', text: `SET hnsw.ef_search = ${ef};\n${filter === 'iterative' ? 'SET hnsw.iterative_scan = relaxed_order;\n' : ''}SELECT id FROM docs${filter === 'none' ? '' : " WHERE category = 'shoes'"}\n  ORDER BY embedding <-> $1 LIMIT 10;\n\n${run.queries.map((q) => `q${String(q.q).padStart(2)}  rows ${String(q.rows).padStart(2)}  true nearest ${q.found}/10  distances ${q.distances}`).join('\n')}` },
  ]
}

type Rebuilt = Cycled
export const CLOUD_AI_REBUILT: Partial<Record<CloudAITopic, Rebuilt>> = {
  'serverless-functions': { cycle: lambdaCycle, stats: lambdaStats, config: lambdaConfig },
  'cell-based-architecture': { cycle: cellCycle, stats: cellStats, config: cellConfig },
  'vector-databases': { cycle: vectorCycle, stats: vectorStats, config: vectorConfig },
  'transformers-attention': { cycle: attentionCycle, stats: attentionStats, config: attentionConfig },
  'model-serving': { cycle: servingCycle, stats: servingStats, config: servingConfig },
  'microvms': { cycle: microvmCycle, stats: microvmStats, config: microvmConfig },
  'regions-availability-zones': { cycle: regionCycle, stats: regionStats, config: regionConfig },
  'zone-failure-domains': { cycle: zoneCycle, stats: zoneStats, config: zoneConfig },
  'continuous-batching': { cycle: servingCycle, stats: batchingStats, config: servingConfig },
  'kv-cache': { cycle: kvCycle, stats: kvStats, config: kvConfig },
  'quantisation': { cycle: quantCycle, stats: quantStats, config: quantConfig },
  'gpu-memory-bandwidth': { cycle: rooflineCycle, stats: rooflineStats, config: rooflineConfig },
  'model-parallelism': { cycle: parallelCycle, stats: parallelStats, config: parallelConfig },
  'gpu-cluster-networks': { cycle: netCycle, stats: netStats, config: netConfig },
  'training-checkpoints': { cycle: ckptCycle, stats: ckptStats, config: ckptConfig },
  'ai-power-cooling': { cycle: powerCycle, stats: powerStats, config: powerConfig },
  'racks-top-of-rack': { cycle: rackCycle, stats: rackStats, config: rackConfig },
  'hypervisors': { cycle: hvCycle, stats: hvStats, config: hvConfig },
  'vm-placement': { cycle: placeCycle, stats: placeStats, config: placeConfig },
  'software-defined-networking': { cycle: sdnCycle, stats: sdnStats, config: sdnConfig },
  'network-block-storage': { cycle: blockCycle, stats: blockStats, config: blockConfig },
  'control-data-plane': { cycle: ctlCycle, stats: ctlStats, config: ctlConfig },
  'what-a-cloud-is': { cycle: elasticCycle, stats: elasticStats, config: elasticConfig },
  'iaas-paas-saas': { cycle: stackCycle, stats: stackStats, config: stackConfig },
  'shared-responsibility': { cycle: secCycle, stats: secStats, config: secConfig },
  'managed-databases': { cycle: dbCycle, stats: dbStats, config: dbConfig },
  'cloud-cost': { cycle: costCycle, stats: costStats, config: costConfig },
  'multi-cloud-lock-in': { cycle: lockCycle, stats: lockStats, config: lockConfig },
  'machine-learning': { cycle: spamCycle, stats: spamStats, config: spamConfig },
  'neural-networks': { cycle: nnCycle, stats: nnStats, config: nnConfig },
  'training-inference': { cycle: tiCycle, stats: tiStats, config: tiConfig },
  'tokens': { cycle: tokCycle, stats: tokStats, config: tokConfig },
  'embeddings': { cycle: embCycle, stats: embStats, config: embConfig },
  'large-language-models': { cycle: sampCycle, stats: sampStats, config: sampConfig },
  'prompting': { cycle: cotCycle, stats: cotStats, config: cotConfig },
  'fine-tuning': { cycle: loraCycle, stats: loraStats, config: loraConfig },
  'retrieval-augmented-generation': { cycle: ragCycle, stats: ragStats, config: ragConfig },
  'agents-tool-use': { cycle: reactCycle, stats: reactStats, config: reactConfig },
  'evaluating-ai': { cycle: mmluCycle, stats: mmluStats, config: mmluConfig },
  'embedding-pipelines': { cycle: pipeCycle, stats: pipeStats, config: pipeConfig },
  'inside-data-centre': { cycle: dcpCycle, stats: dcpStats, config: dcpConfig },
  'ai-cost-capacity': { cycle: capCycle, stats: capStats, config: capConfig },
}

const rebuiltScenario = cycledScenario

export function cloudAIScenario(topic: CloudAITopic) {
  const rebuilt = CLOUD_AI_REBUILT[topic]
  if (rebuilt) return rebuiltScenario(rebuilt)
  const animation = computingScenario('ai-gpus')
  return {
    ...animation,
    stats: (_state: unknown, ctx: { params: Params }) => {
      const reading = cloudAIReading(topic, ctx.params)
      return [{ node: 'result', label: reading.label, value: String(Number(reading.value.toFixed(2))), num: reading.value }]
    },
  }
}
