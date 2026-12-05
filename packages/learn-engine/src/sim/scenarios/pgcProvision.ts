import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Provisioning a PostgreSQL cluster on demand, and retrying the create safely ──
//
// CloudNativePG 1.30 docs (Quickstart, Bootstrap, Troubleshooting > Conditions, Storage, Service management,
// Connecting from an application) and cloudnative-pg main, internal/controller/cluster_controller.go and
// pkg/management/postgres/join.go; Kubernetes docs (Object Names and IDs, ObjectMeta, API conventions > Idempotency,
// kubectl wait, Declarative management with kubectl apply).
// A provider's CI script provisions a database for a customer by sending a CloudNativePG Cluster resource to the
// Kubernetes API, then runs `kubectl wait --for=condition=Ready cluster/NAME --timeout=Ts` and, when that wait times
// out, sends the create again: three attempts at most. The operator reconciles the Cluster: it creates a PVC and runs
// initdb for the first instance, waits for that primary to be ready, then creates the missing instances one at a time,
// each cloned from the primary with pg_basebackup in a join step ("Stop acting here if there are non-ready Pods ...
// Are there missing instances? Let's create one"). The Ready condition is True when the cluster has the number of
// instances asked for and the primary is ready. The operator creates one PVC per instance and a <name>-rw service
// that points to the primary.
// With metadata.generateName the API server makes up a new name for every create, so every retry is a new Cluster
// that the operator builds from scratch, and the earlier ones carry on to Ready with nobody holding their names.
// With metadata.name set from the request ID, a second create of the same name cannot make a second object
// (name idempotency: 409 AlreadyExists), and `kubectl apply` reports it unchanged, so the retry waits on the same
// Cluster, which has kept reconciling meanwhile.
// Simplifications: this example's timings, not CloudNativePG's: 60 s from the create to a ready primary (PVC, initdb
// job, first start) and 30 s for each further instance to join; the clusters do not slow each other down; the script
// gives up after its third wait; nothing deletes a cluster. "Orphaned" means a Cluster whose name no caller holds.

export type ProvNaming = 'generate' | 'fixed'
export interface ProvSetup { naming: ProvNaming; instances: number; timeout: number }

/** Seconds from the create to a ready primary: PVC, initdb job and first start (this example's). */
export const PROV_PRIMARY_S = 60
/** Seconds for each further instance to be cloned with pg_basebackup and become ready (this example's). */
export const PROV_JOIN_S = 30
/** The script sends the create at most this many times. */
export const PROV_ATTEMPTS = 3
/** Names the API server generates from generateName: db- plus a random suffix (this example's suffixes). */
export const PROV_GENERATED = ['db-x7k2p', 'db-m4q9d', 'db-t2v8n']
export const PROV_FIXED = 'db-req-7f3a'

export function pgprovParams(params: Params): ProvSetup {
  return {
    naming: p(params, 'naming', 'generate') as ProvNaming,
    instances: Math.max(1, Math.min(3, Math.round(Number(p(params, 'instances', 3))))),
    timeout: Math.max(30, Number(p(params, 'timeout', 60))),
  }
}

export function pgprovOutcome(s: ProvSetup) {
  /** Seconds from a Cluster's create to its Ready condition. */
  const ready = PROV_PRIMARY_S + PROV_JOIN_S * (s.instances - 1)
  let calls: number, clusters: number, ok: boolean, names: string[]
  if (s.naming === 'generate') {
    // every attempt is a fresh Cluster and needs the full time to Ready inside one wait
    ok = s.timeout >= ready
    calls = ok ? 1 : PROV_ATTEMPTS
    clusters = calls
    names = PROV_GENERATED.slice(0, clusters)
  } else {
    // the same Cluster keeps reconciling across waits: the waits add up
    const needed = Math.ceil(ready / s.timeout)
    ok = needed <= PROV_ATTEMPTS
    calls = Math.min(needed, PROV_ATTEMPTS)
    clusters = 1
    names = [PROV_FIXED]
  }
  const ran = ok ? ready : PROV_ATTEMPTS * s.timeout
  // a generated name the script never handed over is held by nobody; a request-ID name is found again by a rerun
  const orphans = s.naming === 'generate' ? clusters - (ok ? 1 : 0) : 0
  const handedOver = ok ? names[names.length - 1] : null
  return { ready, calls, clusters, ok, ran, orphans, pods: clusters * s.instances, pvcs: clusters * s.instances, names, handedOver }
}

type Step = (ctx: SimContext) => void

function pgprovSteps(s: ProvSetup): Step[] {
  const o = pgprovOutcome(s)
  const gen = s.naming === 'generate'
  const steps: Step[] = []
  for (let a = 0; a < o.calls; a++) {
    const name = gen ? PROV_GENERATED[a] : PROV_FIXED
    const t0 = a * s.timeout
    steps.push((ctx) => {
      ctx.emit({ hops: ['script', 'api'], color: a === 0 ? COLORS.request : COLORS.miss, tag: gen ? 'kubectl create' : 'kubectl apply', back: true, backColor: COLORS.hit, backTag: gen || a === 0 ? 'created' : 'unchanged' })
      ctx.log('script', `t=${t0} s  attempt ${a + 1}: ${gen ? 'kubectl create -f cluster.yaml' : 'kubectl apply -f cluster.yaml'}`, 'info')
      ctx.log('api', `cluster.postgresql.cnpg.io/${name} ${gen || a === 0 ? 'created' : 'unchanged'}`, gen && a > 0 ? 'warn' : 'info')
    })
    if (gen || a === 0) {
      steps.push((ctx) => {
        ctx.emit({ hops: ['api', 'operator'], color: COLORS.sync, tag: `new Cluster ${name}` })
        ctx.emit({ hops: ['operator', 'pods'], color: COLORS.request, tag: 'PVC + initdb', delay: 0.6 })
        ctx.log('operator', `${name}: Setting up primary (PVC ${name}-1, job ${name}-1-initdb)`, 'info')
        if (gen && a > 0) ctx.log('operator', `${PROV_GENERATED.slice(0, a).join(', ')} still reconciling: nothing deletes them`, 'warn')
      })
    }
    steps.push((ctx) => {
      const failed = !o.ok || a < o.calls - 1
      if (failed) {
        ctx.emit({ hops: ['script', 'api'], color: COLORS.error, tag: `wait ${s.timeout} s`, dropAt: 1, dropTag: 'timed out' })
        ctx.log('script', `t=${t0 + s.timeout} s  error: timed out waiting for the condition on clusters/${name}`, 'warn')
      } else {
        ctx.emit({ hops: ['operator', 'pods'], color: COLORS.sync, tag: s.instances > 1 ? 'join: pg_basebackup' : 'primary ready' })
        ctx.emit({ hops: ['pods', 'endpoint'], color: COLORS.hit, tag: `${name}-rw`, delay: 0.6 })
        ctx.log('operator', `${name}: Cluster in healthy state, ${s.instances}/${s.instances} ready at t=${o.ready} s`, 'ok')
        ctx.log('script', `t=${o.ready} s  cluster.postgresql.cnpg.io/${name} condition met`, 'ok')
      }
    })
  }
  steps.push((ctx) => {
    if (o.ok) {
      ctx.emit({ hops: ['endpoint', 'pods'], color: COLORS.request, tag: 'SELECT 1', back: true, backColor: COLORS.hit })
      ctx.log('endpoint', `${o.handedOver}-rw:5432  credentials in secret ${o.handedOver}-app`, 'ok')
    } else {
      ctx.log('script', `t=${o.ran} s  giving up after ${PROV_ATTEMPTS} attempts: create FAILED`, 'err')
    }
    if (o.orphans) {
      ctx.emit({ hops: ['operator', 'pods'], color: COLORS.error, tag: `${o.orphans} orphaned` })
      ctx.log('pods', `${o.orphans} Cluster(s) nobody holds: ${o.names.filter((n) => n !== o.handedOver).join(', ')}, ${o.orphans * s.instances} pods, ${o.orphans * s.instances} PVCs`, 'err')
    } else if (!o.ok) {
      ctx.emit({ hops: ['pods', 'endpoint'], color: COLORS.miss, tag: `${PROV_FIXED}-rw`, delay: 0.4 })
      ctx.log('operator', `${PROV_FIXED}: Cluster in healthy state at t=${o.ready} s; a rerun of the script finds it`, 'info')
    }
  })
  steps.push(() => {})
  return steps
}

/** One step of the create, wait and retry sequence per cycle, then a pause before it repeats. */
export function pgprovCycle(round: number, ctx: SimContext) {
  const steps = pgprovSteps(pgprovParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgprovStats(ctx: SimContext): Stat[] {
  const s = pgprovParams(ctx.params)
  const o = pgprovOutcome(s)
  return [
    { node: 'script', label: 'Create calls', value: String(o.calls), num: o.calls, tone: o.calls > 1 ? 'bad' : 'good' },
    { node: 'script', label: 'Script ran for', value: `${o.ran} s`, num: o.ran, tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'Create script gave up' },
    { node: 'api', label: 'Clusters created', value: String(o.clusters), num: o.clusters, tone: o.clusters > 1 ? 'bad' : 'good' },
    { node: 'operator', label: 'Time to Ready', value: `${o.ready} s`, num: o.ready },
    { node: 'pods', label: 'Orphaned clusters', value: String(o.orphans), num: o.orphans, tone: o.orphans ? 'bad' : 'good', failure: o.orphans ? 'Clusters left running' : undefined },
    { node: 'pods', label: 'Instance pods', value: String(o.pods), num: o.pods },
    { node: 'endpoint', label: 'Endpoint handed over', value: o.handedOver ? `${o.handedOver}-rw` : 'none', tone: o.ok ? 'good' : 'bad' },
  ]
}

export function pgprovConfig(ctx: SimContext): ConfigFile[] {
  const s = pgprovParams(ctx.params)
  const o = pgprovOutcome(s)
  const gen = s.naming === 'generate'
  return [
    {
      node: 'script',
      path: 'create-db.sh',
      text: [
        `for attempt in 1 2 ${PROV_ATTEMPTS}; do`,
        gen ? '  name=$(kubectl create -f cluster.yaml -o name)' : '  kubectl apply -f cluster.yaml',
        gen ? '  kubectl wait --for=condition=Ready "$name" \\' : `  kubectl wait --for=condition=Ready cluster/${PROV_FIXED} \\`,
        `    --timeout=${s.timeout}s && exit 0`,
        'done',
        'exit 1',
      ].join('\n'),
    },
    {
      node: 'api',
      path: 'cluster.yaml',
      text: [
        'apiVersion: postgresql.cnpg.io/v1',
        'kind: Cluster',
        'metadata:',
        gen ? '  generateName: db-        # a new name on every create' : `  name: ${PROV_FIXED}      # from the request ID`,
        'spec:',
        `  instances: ${s.instances}`,
        '  storage:',
        '    size: 1Gi',
      ].join('\n'),
    },
    {
      node: 'pods',
      path: 'kubectl get clusters',
      text: [
        'NAME          INSTANCES  READY  STATUS',
        ...o.names.map((n) => `${n.padEnd(14)}${String(s.instances).padEnd(11)}${String(s.instances).padEnd(7)}Cluster in healthy state${gen && n !== o.handedOver ? '  (no owner)' : ''}`),
      ].join('\n'),
    },
  ]
}
