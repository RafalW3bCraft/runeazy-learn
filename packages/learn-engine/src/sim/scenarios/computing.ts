import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, every, p } from '../types'

export const COMPUTING_TOPICS = ['quorums', 'two-phase-commit', 'gossip', 'testing-distributed-systems', 'threads-processes', 'locks-races', 'amdahls-law', 'simd-gpus', 'ai-gpus', 'cluster-scheduling'] as const
export type ComputingTopic = typeof COMPUTING_TOPICS[number]
export const amdahlSpeedup = (cores: number, serial: number) => 1 / (serial + (1 - serial) / cores)
export function incrementSchedule(locked: boolean, interleaved: boolean, seed: number) {
  // Explicit read/read/write/write versus read/write/read/write schedules.
  const trace = locked || !interleaved || seed % 2 === 0 ? ['A.read', 'A.write', 'B.read', 'B.write'] : ['A.read', 'B.read', 'A.write', 'B.write']
  let counter = 0
  const local: Record<string, number> = {}
  for (const op of trace) {
    const [thread, action] = op.split('.')
    if (action === 'read') local[thread] = counter
    else counter = local[thread] + 1
  }
  return { counter, lost: 2 - counter, trace }
}
export function packJobs(jobs: number, cpu: number, memory: number, nodes = 3) {
  // Each node has 8 CPU units and 16 GiB; no overcommit, preemption or affinity.
  const perNode = Math.min(Math.floor(8 / cpu), Math.floor(16 / memory))
  const placed = Math.min(jobs, perNode * nodes)
  return { placed, pending: jobs - placed, freeCPU: 8 * nodes - placed * cpu }
}
export function computingReadings(topic: ComputingTopic, params: Params, live = 3): { label: string; value: number; unit?: string; aux: string; blocked?: boolean } {
  switch (topic) {
    case 'quorums': { const r = p(params, 'reads', 2), w = p(params, 'writes', 2); return { label: 'Guaranteed overlap', value: Math.max(0, r + w - 3), aux: live >= Math.max(r, w) ? 'Read and write available' : 'Insufficient replicas', blocked: live < Math.max(r, w) } }
    case 'two-phase-commit': { const no = p(params, 'voteNo', false) || live < 3; const blocked = !no && p(params, 'crash', false); return { label: 'Prepared waiting', value: blocked ? 3 : 0, aux: no ? 'ABORT' : blocked ? 'IN DOUBT' : 'COMMIT', blocked } }
    case 'testing-distributed-systems': { const x = incrementSchedule(p(params, 'guard', true), p(params, 'fault', true), p(params, 'seed', 1)); return { label: 'Invariant violations', value: x.lost ? 1 : 0, aux: x.trace.map((op) => op.replace('.read', ':R').replace('.write', ':W')).join(' '), blocked: x.lost > 0 } }
    case 'threads-processes': { const workers = p(params, 'workers', 4); const separate = p(params, 'processes', false); return { label: 'Modeled memory', value: separate ? workers * 66 : 64 + workers * 2, unit: 'MiB', aux: separate ? 'Private address spaces' : 'Shared heap, separate stacks' } }
    case 'locks-races': { const x = incrementSchedule(p(params, 'lock', false), true, 1); return { label: 'Lost increments', value: x.lost, aux: `Expected 2, observed ${x.counter}`, blocked: x.lost > 0 } }
    case 'amdahls-law': { const n = p(params, 'cores', 4), serial = p(params, 'serial', 20) / 100; const speed = amdahlSpeedup(n, serial); return { label: 'Ideal speedup', value: speed, unit: 'x', aux: `Normalized runtime ${(1 / speed).toFixed(3)}` } }
    case 'simd-gpus': { const active = p(params, 'active', 32), branches = p(params, 'branches', 1); return { label: 'Lane utilization', value: 100 * active / (32 * branches), unit: '%', aux: `${branches} disjoint branch path(s)`, blocked: active < 32 || branches > 1 } }
    case 'ai-gpus': { const batch = p(params, 'batch', 1), transfer = p(params, 'transfer', 20), tiled = p(params, 'tiled', false); return { label: 'Modeled throughput', value: 1000 * batch / (transfer + batch * (tiled ? 1 : 4)), unit: 'items/s', aux: `Transfer ${transfer} ms, compute ${batch * (tiled ? 1 : 4)} ms` } }
    case 'cluster-scheduling': { const x = packJobs(p(params, 'jobs', 12), p(params, 'cpu', 2), p(params, 'memory', 4), live); return { label: 'Pending jobs', value: x.pending, aux: `${x.placed} placed; ${x.freeCPU} CPU units free`, blocked: x.pending > 0 } }
    case 'gossip': return { label: 'Informed peers', value: 1, aux: 'Spreading a versioned update' }
  }
}
interface State { acc: { t: number }; round: { t: number }; infected: Set<string>; signature: string; rounds: number }
const PEERS = ['control', 'a', 'b', 'c']
export function computingScenario(topic: ComputingTopic): Scenario<State> {
  const rebuilt = COMPUTING_REBUILT[topic]
  if (rebuilt) return rebuiltScenario(rebuilt) as unknown as Scenario<State>
  return {
    init: () => ({ acc: { t: 0 }, round: { t: 0 }, infected: new Set(['control']), signature: '', rounds: 0 }),
    tick(s, ctx, dt) {
      if (topic === 'gossip') {
        const signature = JSON.stringify(ctx.params)
        if (signature !== s.signature) { s.infected = new Set(['control']); s.signature = signature; s.round.t = 0; s.rounds = 0 }
        every(s.round, 1 / p(ctx.params, 'interval', 1), dt, () => {
          s.rounds++
          const old = [...s.infected]
          for (const source of old) {
            if (ctx.failed.has(source)) continue
            const candidates = PEERS.filter((x) => x !== source && !ctx.failed.has(x) && !(p(ctx.params, 'partition', false) && (x === 'c' || source === 'c')))
            for (let j = 0; j < p(ctx.params, 'fanout', 1) && candidates.length; j++) {
              const [target] = candidates.splice(Math.floor(ctx.rand() * candidates.length), 1)
              s.infected.add(target)
              ctx.emit({ hops: [source, target], color: COLORS.sync, tag: 'version 2' })
            }
          }
        })
        return
      }
      every(s.acc, 0.4 * ctx.traffic, dt, () => {
        const live = ['a', 'b', 'c'].filter((id) => !ctx.failed.has(id)).length
        const reading = computingReadings(topic, ctx.params, live)
        const workers = topic === 'locks-races' || topic === 'testing-distributed-systems' ? ['a', 'b'] : ['a', 'b', 'c']
        for (const worker of workers) {
          if (topic === 'quorums' && ['a', 'b', 'c'].indexOf(worker) >= p(ctx.params, 'writes', 2)) continue
          const dead = ctx.failed.has(worker) || ctx.failed.has('control')
          const waiting = topic === 'two-phase-commit' && reading.blocked
          ctx.emit({ hops: ['client', 'control', worker], color: COLORS.request, back: !waiting && !dead,
            backColor: reading.blocked ? COLORS.miss : COLORS.hit, tag: topic === 'two-phase-commit' ? 'PREPARE' : 'work',
            ...(dead ? { dropAt: ctx.failed.has('control') ? 1 : 2 } : {}) })
          if (topic === 'two-phase-commit' && !dead && !waiting) ctx.emit({ hops: ['control', worker], color: reading.aux === 'COMMIT' ? COLORS.hit : COLORS.error, tag: reading.aux, delay: 1 })
          if (!dead && !waiting) ctx.emit({ hops: [worker, 'result'], color: reading.blocked ? COLORS.error : COLORS.hit, tag: reading.aux.slice(0, 24) })
        }
      })
    },
    stats(s, ctx): Stat[] {
      if (topic === 'gossip') return [
        { node: 'result', label: 'Informed peers', value: `${PEERS.filter((id) => s.infected.has(id) && !ctx.failed.has(id)).length}`, num: PEERS.filter((id) => s.infected.has(id) && !ctx.failed.has(id)).length },
        { node: 'control', label: 'Gossip rounds', value: `${s.rounds}`, num: s.rounds },
        ...PEERS.filter((id) => id !== 'control').map((id) => ({ node: id, label: 'Local version', value: s.infected.has(id) ? 'v2' : 'v1' })),
      ]
      const reading = computingReadings(topic, ctx.params, ['a', 'b', 'c'].filter((id) => !ctx.failed.has(id)).length)
      return [
        { node: 'result', label: reading.label, value: `${Number(reading.value.toFixed(2))}${reading.unit ? ` ${reading.unit}` : ''}`, num: reading.value, tone: reading.blocked ? 'bad' : 'neutral' },
        { node: 'control', label: 'Model state', value: reading.aux },
        ...['a', 'b', 'c'].flatMap((id) => {
          if (topic === 'cluster-scheduling') {
            const active = ['a', 'b', 'c'].filter((x) => !ctx.failed.has(x))
            const cpu = p(ctx.params, 'cpu', 2), memory = p(ctx.params, 'memory', 4)
            const perNode = Math.min(Math.floor(8 / cpu), Math.floor(16 / memory))
            const count = ctx.failed.has(id) ? 0 : Math.max(0, Math.min(perNode, p(ctx.params, 'jobs', 12) - active.indexOf(id) * perNode))
            return [{ node: id, label: 'Placed jobs', value: `${count}`, num: count }, { node: id, label: 'Memory reserved', value: `${count * memory} / 16 GiB` }]
          }
          return [{ node: id, label: 'Part status', value: ctx.failed.has(id) ? 'down' : topic === 'two-phase-commit' ? reading.aux : 'ready' }]
        }),
      ]
    },
    cutEdges(params) { return topic === 'gossip' && p(params, 'partition', false) ? [['control', 'c'], ['a', 'c'], ['b', 'c']] : [] },
  }
}

/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

// ── Cluster scheduling: kube-scheduler's NodeResourcesFit filter and score over three nodes ──

/** Three worker nodes, each 4 CPU (4000m) and 8 GiB allocatable, with what other pods already request on them. */
export const KUBE_NODES = [{ id: 'nodeA', name: 'node-a', cpu: 1000, mem: 2 }, { id: 'nodeB', name: 'node-b', cpu: 0, mem: 0 }, { id: 'nodeC', name: 'node-c', cpu: 2000, mem: 4 }]
export const KUBE_CPU = 4000
export const KUBE_MEM = 8
export type KubeStrategy = 'LeastAllocated' | 'MostAllocated'
export interface KubePod { i: number; node: number; scores: number[]; reason?: string }
/**
 * Pods web-1.. scheduled one at a time, as kube-scheduler does. Filter (NodeResourcesFit): a node fits when its
 * requested CPU and memory plus the pod's stay within allocatable. Score: the NodeResourcesFit scoring strategy, per
 * resource (allocatable - requested) x 100 / allocatable for LeastAllocated or requested x 100 / allocatable for
 * MostAllocated, averaged over CPU and memory with weight 1 (integer division, as in the scheduler). The highest score
 * wins; ties go to the first node (kube-scheduler picks one of the tied nodes at random). Other score plugins are left out.
 */
export function kubeSchedule(replicas: number, cpu: number, mem: number, strategy: KubeStrategy) {
  const used = KUBE_NODES.map((n) => ({ cpu: n.cpu, mem: n.mem, pods: 0 }))
  const pods: KubePod[] = []
  const part = (cap: number, req: number) => strategy === 'LeastAllocated' ? Math.floor(((cap - req) * 100) / cap) : Math.floor((req * 100) / cap)
  for (let i = 1; i <= replicas; i++) {
    const scores = used.map((u) => u.cpu + cpu > KUBE_CPU || u.mem + mem > KUBE_MEM ? -1 : Math.floor((part(KUBE_CPU, u.cpu + cpu) + part(KUBE_MEM, u.mem + mem)) / 2))
    const best = Math.max(...scores)
    if (best < 0) {
      const noCpu = used.filter((u) => u.cpu + cpu > KUBE_CPU).length, noMem = used.filter((u) => u.mem + mem > KUBE_MEM).length
      const reasons = [noCpu ? `${noCpu} Insufficient cpu` : '', noMem ? `${noMem} Insufficient memory` : ''].filter(Boolean).join(', ')
      pods.push({ i, node: -1, scores, reason: `0/3 nodes are available: ${reasons}.` })
      continue
    }
    const node = scores.indexOf(best)
    used[node].cpu += cpu; used[node].mem += mem; used[node].pods++
    pods.push({ i, node, scores })
  }
  const pending = pods.filter((pod) => pod.node < 0).length
  const freeCpu = used.reduce((sum, u) => sum + KUBE_CPU - u.cpu, 0)
  const largest = Math.max(...used.map((u) => KUBE_CPU - u.cpu))
  return { pods, used, pending, placed: replicas - pending, freeCpu, largest, cpuPct: used.map((u) => Math.round((u.cpu * 100) / KUBE_CPU)), memPct: used.map((u) => Math.round((u.mem * 100) / KUBE_MEM)) }
}
function kubeParams(params: Params) {
  return [p(params, 'replicas', 6), p(params, 'cpu', 1000), p(params, 'memory', 2), p(params, 'strategy', 'LeastAllocated') as KubeStrategy] as const
}
function kubeCycle(round: number, ctx: SimContext) {
  const run = kubeSchedule(...kubeParams(ctx.params))
  const pod = run.pods[round % run.pods.length]
  const t1 = round % run.pods.length === 0 ? leg(ctx, 'kubectl', 'api') : 0
  if (t1) {
    ctx.emit({ hops: ['kubectl', 'api'], color: COLORS.request, tag: 'apply' })
    ctx.log('kubectl', `kubectl apply -f web.yaml  (replicas: ${run.pods.length})`, 'info')
  }
  const toSched = t1 + leg(ctx, 'api', 'scheduler')
  ctx.emit({ hops: ['api', 'scheduler'], color: COLORS.sync, tag: `web-${pod.i}`, delay: t1 })
  if (pod.node < 0) {
    ctx.emit({ hops: ['scheduler', 'api'], color: COLORS.miss, tag: 'Pending', delay: toSched + 0.4 })
    ctx.log('scheduler', `Warning FailedScheduling pod/web-${pod.i} ${pod.reason}`, 'warn')
    return 1.8
  }
  const node = KUBE_NODES[pod.node]
  ctx.emit({ hops: ['scheduler', 'api'], color: COLORS.request, tag: `bind ${node.name.slice(5)}`, delay: toSched + 0.4 })
  const toNode = toSched + 0.4 + leg(ctx, 'scheduler', 'api')
  ctx.emit({ hops: ['api', node.id], color: COLORS.hit, tag: `web-${pod.i}`, delay: toNode, back: true, backColor: COLORS.hit, backTag: 'Running' })
  ctx.log('scheduler', `Normal Scheduled pod/web-${pod.i} assigned to ${node.name}  scores a=${pod.scores[0]} b=${pod.scores[1]} c=${pod.scores[2]}`, 'ok')
  return 1.8
}
function kubeStats(ctx: SimContext): Stat[] {
  const run = kubeSchedule(...kubeParams(ctx.params))
  return [
    { node: 'scheduler', label: 'Pending', value: String(run.pending), num: run.pending, tone: run.pending ? 'bad' : 'good' },
    { node: 'scheduler', label: 'Largest free', value: `${run.largest}m`, num: run.largest },
    { node: 'api', label: 'Placed', value: String(run.placed), num: run.placed },
    { node: 'api', label: 'Free CPU', value: `${run.freeCpu}m`, num: run.freeCpu },
    ...KUBE_NODES.flatMap((n, i): Stat[] => [
      { node: n.id, label: 'New pods', value: String(run.used[i].pods), num: run.used[i].pods },
      { node: n.id, label: 'CPU requested', value: `${run.cpuPct[i]}%`, num: run.cpuPct[i] },
      { node: n.id, label: 'Memory requested', value: `${run.memPct[i]}%`, num: run.memPct[i] },
    ]),
  ]
}
function kubeConfig(ctx: SimContext): ConfigFile[] {
  const [replicas, cpu, memory, strategy] = kubeParams(ctx.params)
  const run = kubeSchedule(replicas, cpu, memory, strategy)
  return [
    { node: 'kubectl', path: 'web.yaml', text: `apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: web }\nspec:\n  replicas: ${replicas}\n  template:\n    spec:\n      containers:\n      - name: web\n        image: nginx:1.27\n        resources:\n          requests: { cpu: ${cpu}m, memory: ${memory}Gi }` },
    { node: 'scheduler', path: '/etc/kubernetes/scheduler-config.yaml', text: `apiVersion: kubescheduler.config.k8s.io/v1\nkind: KubeSchedulerConfiguration\nprofiles:\n- schedulerName: default-scheduler\n  pluginConfig:\n  - name: NodeResourcesFit\n    args:\n      scoringStrategy:\n        type: ${strategy}\n        resources:\n        - { name: cpu, weight: 1 }\n        - { name: memory, weight: 1 }` },
    { node: 'api', path: 'kubectl get pods -o wide', text: `NAME    STATUS    NODE\n${run.pods.map((pod) => `web-${pod.i}`.padEnd(8) + (pod.node < 0 ? 'Pending   <none>' : `Running   ${KUBE_NODES[pod.node].name}`)).join('\n')}` },
  ]
}

// ── Two-phase commit: PostgreSQL PREPARE TRANSACTION / COMMIT PREPARED driven by a transaction manager ──

export const TPC_PARTS = ['orders', 'payments', 'stock'] as const
export type TpcCrash = 'none' | 'before' | 'after'
export type TpcState = 'active' | 'prepared' | 'committed' | 'rolled back'
/**
 * One checkout across three PostgreSQL databases. Phase 1: the coordinator runs the work and PREPARE TRANSACTION on
 * each; stock votes no when `voteNo` (its PREPARE fails and becomes a ROLLBACK). Phase 2: with every vote yes the
 * coordinator logs COMMIT and sends COMMIT PREPARED, otherwise ROLLBACK PREPARED to the prepared ones. A crash
 * `before` the decision leaves every prepared participant in doubt; a crash `after` it reaches orders only. The
 * coordinator is down for `down` seconds, then reads its log: a logged decision is re-sent, no decision means abort.
 * Columns: after the work, after the votes, when the coordinator stops, while it is down, after recovery.
 */
export function twoPhase(voteNo: boolean, crash: TpcCrash, down: number) {
  const votes = TPC_PARTS.map((_, i) => !(voteNo && i === 2))
  const allYes = votes.every(Boolean)
  const commit = allYes && crash !== 'before'
  const final: TpcState = commit ? 'committed' : 'rolled back'
  const voted: TpcState[] = votes.map((yes) => (yes ? 'prepared' : 'rolled back'))
  const stopped: TpcState[] = voted.map((state, i) => state !== 'prepared' ? state : crash === 'none' || (crash === 'after' && i === 0) ? final : 'prepared')
  const inDoubt = crash === 'none' ? 0 : stopped.filter((state) => state === 'prepared').length
  const phases: TpcState[][] = [TPC_PARTS.map(() => 'active'), voted, stopped, stopped, voted.map((state) => (state === 'prepared' ? final : state))]
  const decision = crash === 'before' ? 'none' : commit ? 'commit' : 'abort'
  return { votes, allYes, commit, final, phases, inDoubt, decision, locks: stopped.map((state) => (crash !== 'none' && state === 'prepared' ? down : 0)) }
}
function tpcParams(params: Params) {
  return [p(params, 'voteNo', false), p(params, 'crash', 'none') as TpcCrash, p(params, 'down', 30)] as const
}
function tpcCycle(round: number, ctx: SimContext) {
  const [voteNo, crash, down] = tpcParams(ctx.params)
  const run = twoPhase(voteNo, crash, down)
  const gid = `checkout-${1040 + (round % 50)}`
  let t = 0
  ctx.emit({ hops: ['shop', 'coord'], color: COLORS.request, tag: 'checkout' })
  t += leg(ctx, 'shop', 'coord')
  const far = Math.max(...TPC_PARTS.map((id) => leg(ctx, 'coord', id)))
  TPC_PARTS.forEach((id) => ctx.emit({ hops: ['coord', id], color: COLORS.request, tag: 'UPDATE', delay: t, back: true, backColor: COLORS.hit, backTag: 'ok' }))
  t += far * 2 + 0.2
  TPC_PARTS.forEach((id, i) => ctx.emit({ hops: ['coord', id], color: COLORS.request, tag: 'PREPARE', delay: t, back: true, backColor: run.votes[i] ? COLORS.hit : COLORS.miss, backTag: run.votes[i] ? 'yes' : 'no' }))
  ctx.log('coord', `PREPARE TRANSACTION '${gid}'  on orders, payments, stock`, 'info')
  if (!run.votes[2]) ctx.log('stock', `ERROR: new row for relation "stock" violates check constraint "qty_nonnegative"  (PREPARE becomes ROLLBACK)`, 'warn')
  t += far * 2 + 0.2
  const send = (ids: readonly string[], at: number, verb: 'COMMIT' | 'ROLLBACK') => ids.forEach((id) => ctx.emit({ hops: ['coord', id], color: verb === 'COMMIT' ? COLORS.hit : COLORS.miss, tag: verb, delay: at, back: true, backColor: COLORS.hit, backTag: 'done' }))
  const prepared = TPC_PARTS.filter((_, i) => run.votes[i])
  if (crash === 'none') {
    ctx.emit({ hops: ['coord', 'txlog'], color: COLORS.sync, tag: run.commit ? 'commit' : 'abort', delay: t })
    t += leg(ctx, 'coord', 'txlog') + 0.1
    send(prepared, t, run.commit ? 'COMMIT' : 'ROLLBACK')
    ctx.log('coord', `${run.commit ? 'COMMIT' : 'ROLLBACK'} PREPARED '${gid}'  on ${prepared.join(', ')}`, run.commit ? 'ok' : 'warn')
    t += far * 2 + 0.2
    ctx.emit({ hops: ['coord', 'shop'], color: run.commit ? COLORS.hit : COLORS.miss, tag: run.commit ? '201' : '409', reply: true, delay: t })
    return t + leg(ctx, 'coord', 'shop') + 1
  }
  if (crash === 'after') {
    ctx.emit({ hops: ['coord', 'txlog'], color: COLORS.sync, tag: run.commit ? 'commit' : 'abort', delay: t })
    t += leg(ctx, 'coord', 'txlog') + 0.1
    send(['orders'], t, run.commit ? 'COMMIT' : 'ROLLBACK')
    t += 0.3
  }
  ctx.log('coord', `coordinator lost  ${run.inDoubt} prepared transaction(s) in doubt for ${down} s`, 'err')
  ctx.emit({ hops: ['coord', 'shop'], color: COLORS.error, tag: '503', reply: true, delay: t })
  const pause = Math.min(6, Math.max(2, down / 10))
  t += pause
  ctx.log(run.votes[1] ? 'payments' : 'orders', `SELECT gid FROM pg_prepared_xacts;  ${gid}  (row locks held)`, 'warn')
  ctx.emit({ hops: ['coord', 'txlog'], color: COLORS.sync, tag: 'recover', delay: t, back: true, backColor: COLORS.sync, backTag: run.decision })
  t += leg(ctx, 'coord', 'txlog') * 2 + 0.1
  const pending = prepared.filter((id) => crash === 'before' || id !== 'orders')
  send(pending, t, run.commit ? 'COMMIT' : 'ROLLBACK')
  ctx.log('coord', `recovered: log says ${run.decision === 'none' ? 'no decision, presume abort' : run.decision}; ${run.commit ? 'COMMIT' : 'ROLLBACK'} PREPARED '${gid}'`, run.commit ? 'ok' : 'warn')
  return t + far * 2 + 1.2
}
function tpcStats(ctx: SimContext): Stat[] {
  const run = twoPhase(...tpcParams(ctx.params))
  const end = run.phases[2]
  return [
    { node: 'coord', label: 'In doubt', value: String(run.inDoubt), num: run.inDoubt, tone: run.inDoubt ? 'bad' : 'good' },
    { node: 'shop', label: 'Committed', value: String(Number(run.commit)), num: Number(run.commit) },
    { node: 'txlog', label: 'Decision', value: run.decision },
    { node: 'coord', label: 'Max lock wait', value: `${Math.max(...run.locks)} s`, num: Math.max(...run.locks) },
    ...TPC_PARTS.flatMap((id, i): Stat[] => [
      { node: id, label: 'State', value: end[i] === 'rolled back' ? 'rollback' : end[i] === 'committed' ? 'commit' : end[i], tone: end[i] === 'prepared' ? 'bad' : 'neutral' },
      { node: id, label: 'Locks held', value: `${run.locks[i]} s`, num: run.locks[i] },
    ]),
  ]
}
function tpcConfig(ctx: SimContext): ConfigFile[] {
  const [voteNo, crash, down] = tpcParams(ctx.params)
  const run = twoPhase(voteNo, crash, down)
  return [
    { node: 'orders', path: 'postgresql.conf', text: `# 0, the default, disables prepared transactions\nmax_prepared_transactions = 64\nmax_connections = 100` },
    { node: 'coord', path: 'psql (each participant)', text: `BEGIN;\nUPDATE ... ;\nPREPARE TRANSACTION 'checkout-1040';\n-- phase 2, once every vote is in:\n${run.commit ? 'COMMIT' : 'ROLLBACK'} PREPARED 'checkout-1040';\n\nvotes: ${TPC_PARTS.map((id, i) => `${id} ${run.votes[i] ? 'yes' : 'no'}`).join(', ')}\ncrash: ${crash}; in doubt: ${run.inDoubt}` },
    { node: 'stock', path: 'psql: in-doubt transactions', text: `SELECT gid, database FROM pg_prepared_xacts;\n${run.inDoubt ? TPC_PARTS.filter((_, i) => run.phases[2][i] === 'prepared').map((id) => ` checkout-1040 | ${id}`).join('\n') + `\n(in doubt for ${down} s)` : '(0 rows)'}` },
  ]
}

// ── Testing distributed systems: a seeded deterministic simulation with fault injection and a history checker ──

export type DstFault = 'none' | 'crash'
export interface DstOp { kind: 'write' | 'read'; value: number; type: 'ok' | 'info'; stale?: boolean; leader: string }
/**
 * One simulated test of a three-replica Raft key-value store (like etcd), FoundationDB-style: the seed drives every
 * random choice, so a seed replays exactly. The workload writes x = 1..6, reading x after each write. With a crash
 * fault the seed picks the write (2 to 5) at which the leader, replica 1, crashes, and whether its append reached a
 * follower first. Correct code acknowledges a write only once a majority has it; the `bug` acknowledges after the
 * leader's local write. The checker flags a read that returns less than the last acknowledged write (lost write).
 */
export function dstRun(bug: boolean, fault: DstFault, seed: number) {
  let state = (seed * 2654435761) >>> 0
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0)
  const faultAt = 2 + (next() % 4)
  const reached = (next() >>> 16) % 2 === 0
  const ops: DstOp[] = []
  let value = 0, acked = 0, leader = 'r1'
  for (let w = 1; w <= 6; w++) {
    if (fault === 'crash' && w === faultAt) {
      const ok = bug || reached
      if (reached) value = w
      if (ok) acked = w
      ops.push({ kind: 'write', value: w, type: ok ? 'ok' : 'info', leader })
      leader = 'r2'
    } else { value = w; acked = w; ops.push({ kind: 'write', value: w, type: 'ok', leader }) }
    ops.push({ kind: 'read', value, type: 'ok', stale: value < acked, leader })
  }
  const violations = ops.filter((op) => op.stale).length
  return { ops, faultAt: fault === 'crash' ? faultAt : 0, reached, violations, leader }
}
export function dstFailingSeeds(bug: boolean, fault: DstFault, seeds = 20) {
  return Array.from({ length: seeds }, (_, i) => i + 1).filter((seed) => dstRun(bug, fault, seed).violations > 0)
}
function dstParams(params: Params) {
  return [p(params, 'bug', false), p(params, 'fault', 'crash') as DstFault, p(params, 'seed', 7)] as const
}
const replicaNode = (id: string) => (id === 'r1' ? 'replica1' : 'replica2')
function dstCycle(round: number, ctx: SimContext) {
  const [bug, fault, seed] = dstParams(ctx.params)
  const run = dstRun(bug, fault, seed)
  const i = round % (run.ops.length + 1)
  if (i === run.ops.length) {
    ctx.emit({ hops: ['workload', 'checker'], color: COLORS.sync, tag: 'history', back: true, backColor: run.violations ? COLORS.error : COLORS.hit, backTag: run.violations ? 'invalid' : 'valid' })
    ctx.log('checker', run.violations ? `:valid? false  read x=${run.ops.find((op) => op.stale)!.value} after write ${run.faultAt} was acknowledged  (seed ${seed})` : `:valid? true  ${run.ops.length} ops linearizable  (seed ${seed})`, run.violations ? 'err' : 'ok')
    return 3
  }
  const op = run.ops[i]
  const node = replicaNode(op.leader)
  const t = leg(ctx, 'workload', node)
  if (op.kind === 'write') {
    const crashing = fault === 'crash' && op.value === run.faultAt
    ctx.emit({ hops: ['workload', node], color: COLORS.request, tag: `x=${op.value}` })
    if (crashing) {
      if (bug) ctx.emit({ hops: [node, 'workload'], color: COLORS.hit, tag: 'ok', reply: true, delay: t + 0.1 })
      if (run.reached) ctx.emit({ hops: ['replica1', 'replica2'], color: COLORS.sync, tag: 'append', delay: t + 0.1 })
      ctx.emit({ hops: ['sim', 'replica1'], color: COLORS.error, tag: 'crash', delay: t + 0.4 })
      ctx.emit({ hops: ['replica2', 'replica3'], color: COLORS.sync, tag: 'vote', delay: t + 1.2, back: true, backColor: COLORS.sync, backTag: 'granted' })
      if (!bug) ctx.emit({ hops: [node, 'workload'], color: COLORS.miss, tag: run.reached ? 'ok' : 'timeout', reply: true, delay: t + 1.6 })
      ctx.log('sim', `seed ${seed}: crash replica-1 at write ${op.value}; append ${run.reached ? 'reached' : 'did not reach'} a follower`, 'err')
      return 3
    }
    ctx.emit({ hops: [node, op.leader === 'r1' ? 'replica2' : 'replica3'], color: COLORS.sync, tag: 'append', delay: t, back: true, backColor: COLORS.sync })
    ctx.emit({ hops: [node, 'workload'], color: COLORS.hit, tag: 'ok', reply: true, delay: t + leg(ctx, node, op.leader === 'r1' ? 'replica2' : 'replica3') * 2 })
    ctx.log('workload', `{:type :ok, :f :write, :value ${op.value}}`, 'info')
    return 1.8 + t
  }
  ctx.emit({ hops: ['workload', node], color: COLORS.request, tag: 'read', back: true, backColor: op.stale ? COLORS.miss : COLORS.hit, backTag: `x=${op.value}` })
  ctx.log('workload', `{:type :ok, :f :read, :value ${op.value}}${op.stale ? '  stale' : ''}`, op.stale ? 'warn' : 'info')
  return 1.4 + t
}
function dstStats(ctx: SimContext): Stat[] {
  const [bug, fault, seed] = dstParams(ctx.params)
  const run = dstRun(bug, fault, seed)
  const failing = dstFailingSeeds(bug, fault).length
  // replica 1 stops at the crash write; replica 2 has every write except a crash write whose append never reached it
  const held1 = run.faultAt ? run.faultAt : 6
  const held2 = run.faultAt && !run.reached ? 5 : 6
  return [
    { node: 'checker', label: 'Violations', value: String(run.violations), num: run.violations, tone: run.violations ? 'bad' : 'good' },
    { node: 'checker', label: 'Failing seeds', value: `${failing}/20`, num: failing },
    { node: 'sim', label: 'Seed', value: String(seed), num: seed },
    { node: 'sim', label: 'Crash at', value: run.faultAt ? `write ${run.faultAt}` : 'none', num: run.faultAt },
    { node: 'workload', label: 'Ops', value: String(run.ops.length), num: run.ops.length },
    { node: 'replica1', label: 'Ends as', value: fault === 'crash' ? 'crashed' : 'leader', tone: fault === 'crash' ? 'bad' : 'neutral' },
    { node: 'replica1', label: 'Writes held', value: String(held1), num: held1 },
    { node: 'replica2', label: 'Ends as', value: fault === 'crash' ? 'leader' : 'follower' },
    { node: 'replica2', label: 'Writes held', value: String(held2), num: held2 },
    { node: 'replica3', label: 'Ends as', value: 'follower' },
  ]
}
function dstConfig(ctx: SimContext): ConfigFile[] {
  const [bug, fault, seed] = dstParams(ctx.params)
  const run = dstRun(bug, fault, seed)
  return [
    { node: 'workload', path: 'history.edn', text: run.ops.map((op) => `{:type ${op.kind === 'write' ? `:${op.type}` : ':ok'}, :f :${op.kind}, :value ${op.value}}${op.stale ? '  ; stale' : ''}`).join('\n') },
    { node: 'replica1', path: 'raft.go (ack path)', text: bug ? '// BUG: acknowledge after the local append\nlog.Append(entry)\nreply(ok)\nreplicate(entry)' : '// acknowledge once a majority has the entry\nlog.Append(entry)\nwaitForQuorum(entry)  // leader + 1 follower\nreply(ok)' },
    { node: 'sim', path: 'simulation run', text: `seed=${seed} fault=${fault}\n${run.faultAt ? `crash replica-1 at write ${run.faultAt}, append ${run.reached ? 'reached' : 'not reached'}` : 'no faults injected'}\nfailing seeds of 1..20: [${dstFailingSeeds(bug, fault).join(' ')}]` },
  ]
}

// ── Gossip: HashiCorp memberlist spreading one update (an alive message for a new member) ──

export const GOSSIP_INTERVAL_MS = 200
export const GOSSIP_RETRANSMIT_MULT = 4
export const GOSSIP_SHOWN = ['n1', 'n2', 'n3', 'n4']
export interface GossipSend { round: number; from: number; to: number; lost: boolean }
/** memberlist's retransmitLimit: RetransmitMult x ceil(log10(n + 1)) sends per member for each broadcast. */
export const gossipLimit = (members: number) => GOSSIP_RETRANSMIT_MULT * Math.ceil(Math.log10(members + 1))
const gossipCache = new Map<string, ReturnType<typeof computeGossip>>()
/**
 * Member 0 learns the update in round 0. Every gossip interval (a round) each member that knew it at the start of
 * the round and still has retransmits left sends it to `fanout` distinct random other members (GossipNodes), one
 * retransmit per send, until it has sent it gossipLimit(members) times. Each message is lost with probability
 * `loss` percent. A seeded generator (seed 42) makes every run the same.
 */
function computeGossip(members: number, fanout: number, loss: number) {
  let state = 42
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const limit = gossipLimit(members)
  const learned = new Array<number>(members).fill(-1), budget = new Array<number>(members).fill(0)
  learned[0] = 0; budget[0] = limit
  const sends: GossipSend[] = []
  const perRound: number[] = [1]
  let messages = 0, lost = 0, round = 0
  while (round < 60) {
    const senders = learned.map((r, i) => (r >= 0 && budget[i] > 0 ? i : -1)).filter((i) => i >= 0)
    if (!senders.length || perRound[perRound.length - 1] === members) break
    round++
    for (const from of senders) {
      const picked: number[] = []
      const k = Math.min(fanout, budget[from], members - 1)
      while (picked.length < k) {
        const to = Math.floor(rand() * members)
        if (to === from || picked.includes(to)) continue
        picked.push(to)
        const dropped = rand() < loss / 100
        messages++; budget[from]--
        if (dropped) lost++
        else if (learned[to] < 0) { learned[to] = round; budget[to] = limit }
        if (from < 4 || to < 4) sends.push({ round, from, to, lost: dropped })
      }
    }
    perRound.push(learned.filter((r) => r >= 0).length)
  }
  const informed = learned.filter((r) => r >= 0).length
  return { learned, sends, perRound, rounds: informed === members ? Math.max(...learned) : -1, informed, messages, lost, limit }
}
export function gossipRun(members: number, fanout: number, loss: number) {
  const key = `${members}/${fanout}/${loss}`
  let run = gossipCache.get(key)
  if (!run) { run = computeGossip(members, fanout, loss); gossipCache.set(key, run) }
  return run
}
function gossipParams(params: Params) {
  return [p(params, 'members', 50), p(params, 'fanout', 3), p(params, 'loss', 0)] as const
}
const gossipNode = (i: number) => (i < 4 ? GOSSIP_SHOWN[i] : 'rest')
function gossipCycle(round: number, ctx: SimContext) {
  const [members, fanout, loss] = gossipParams(ctx.params)
  const run = gossipRun(members, fanout, loss)
  const last = run.perRound.length - 1
  const r = (round % (last + 2)) + 1
  if (r > last) {
    ctx.emit({ hops: ['operator', 'n1'], color: COLORS.request, tag: 'members', back: true, backColor: run.rounds >= 0 ? COLORS.hit : COLORS.miss, backTag: `${run.informed} alive` })
    ctx.log('operator', `consul members | grep -c alive  ->  ${run.informed} of ${members} know web-new`, run.rounds >= 0 ? 'ok' : 'warn')
    return 2.5
  }
  if (r === 1) ctx.log('n1', `[DEBUG] memberlist: Stream connection from web-new; alive message queued (retransmit limit ${run.limit})`, 'info')
  const sends = run.sends.filter((send) => send.round === r && gossipNode(send.from) !== gossipNode(send.to)).slice(0, 8)
  sends.forEach((send, i) => {
    const hops = [gossipNode(send.from), gossipNode(send.to)]
    ctx.emit({ hops, color: send.lost ? COLORS.error : COLORS.sync, tag: i < 3 ? 'alive' : undefined, delay: i * 0.12, ...(send.lost ? { dropAt: 1, dropTag: 'lost' } : {}) })
  })
  ctx.log('n1', `round ${r} (${r * GOSSIP_INTERVAL_MS} ms): ${run.perRound[r]} of ${members} members know the update`, run.perRound[r] === members ? 'ok' : 'info')
  return 1.6
}
function gossipStats(ctx: SimContext): Stat[] {
  const [members, fanout, loss] = gossipParams(ctx.params)
  const run = gossipRun(members, fanout, loss)
  const restInformed = run.learned.slice(4).filter((x) => x >= 0).length
  return [
    { node: 'operator', label: 'Rounds to all', value: run.rounds >= 0 ? String(run.rounds) : 'never', num: run.rounds, tone: run.rounds >= 0 ? 'good' : 'bad' },
    { node: 'operator', label: 'Time to all', value: run.rounds >= 0 ? `${run.rounds * GOSSIP_INTERVAL_MS} ms` : 'never', num: run.rounds >= 0 ? run.rounds * GOSSIP_INTERVAL_MS : -1 },
    { node: 'operator', label: 'Informed', value: String(run.informed), num: run.informed },
    { node: 'n1', label: 'Messages', value: String(run.messages), num: run.messages },
    { node: 'n1', label: 'Retransmits', value: String(run.limit), num: run.limit },
    ...GOSSIP_SHOWN.slice(1).map((id, i): Stat => ({ node: id, label: 'Learned in', value: run.learned[i + 1] >= 0 ? `round ${run.learned[i + 1]}` : 'never', num: run.learned[i + 1] })),
    { node: 'rest', label: 'Know it', value: `${restInformed}/${members - 4}`, num: restInformed },
    { node: 'rest', label: 'Lost msgs', value: String(run.lost), num: run.lost },
  ]
}
function gossipConfig(ctx: SimContext): ConfigFile[] {
  const [members, fanout, loss] = gossipParams(ctx.params)
  const run = gossipRun(members, fanout, loss)
  return [
    { node: 'n1', path: 'memberlist.Config (Go)', text: `cfg := memberlist.DefaultLANConfig()\n// GossipInterval: 200 ms, RetransmitMult: 4 (defaults)\ncfg.GossipNodes = ${fanout}\n// retransmit limit = 4 x ceil(log10(${members} + 1)) = ${run.limit}` },
    { node: 'operator', path: 'members who know the update, per round', text: run.perRound.map((n, r) => `round ${String(r).padStart(2)}  ${String(r * GOSSIP_INTERVAL_MS).padStart(5)} ms  ${String(n).padStart(4)} of ${members}`).join('\n') + (run.rounds < 0 ? `\nretransmits exhausted: ${members - run.informed} never learn it` : '') },
  ]
}

type Rebuilt = { cycle: (round: number, ctx: SimContext) => number; stats: (ctx: SimContext) => Stat[]; config: (ctx: SimContext) => ConfigFile[]; cut?: (params: Params) => [string, string][] }
export const COMPUTING_REBUILT: Partial<Record<ComputingTopic, Rebuilt>> = {
  'cluster-scheduling': { cycle: kubeCycle, stats: kubeStats, config: kubeConfig },
  'two-phase-commit': { cycle: tpcCycle, stats: tpcStats, config: tpcConfig },
  'testing-distributed-systems': { cycle: dstCycle, stats: dstStats, config: dstConfig },
  'gossip': { cycle: gossipCycle, stats: gossipStats, config: gossipConfig },
}
interface RebuiltState { signature: string; cursor: number; elapsed: number; next: number }
function rebuiltScenario(rebuilt: Rebuilt): Scenario<RebuiltState> {
  return {
    init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
      state.elapsed += dt
      if (state.elapsed >= state.next) state.next = state.elapsed + rebuilt.cycle(state.cursor++, ctx)
    },
    stats: (_state, ctx) => rebuilt.stats(ctx),
    config: (_state, ctx) => rebuilt.config(ctx),
    cutEdges: rebuilt.cut,
  }
}
