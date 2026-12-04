import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'

export const SERVER_FOUNDATION_TOPICS = ['concurrency-models', 'stateless-stateful', 'connection-pooling', 'monolith-microservices', 'containers-kubernetes'] as const
export type ServerFoundationTopic = typeof SERVER_FOUNDATION_TOPICS[number]

interface ScheduledPhase { job: number; phase: 'start' | 'finish'; ready: number; order: number }
/** Four requests on one core: each is a CPU step, an I/O wait of `io` ms, another CPU step. Sync workers admit `workers` at a time; an event loop admits all four. */
export function concurrentBatch(eventLoop: boolean, workers: number, cpu: number, io: number) {
  const capacity = eventLoop ? 4 : workers
  const queue: ScheduledPhase[] = []
  const trace: { job: number; phase: string; start: number; end: number }[] = []
  let submitted = 0
  let order = 0
  let now = 0
  for (; submitted < Math.min(capacity, 4); submitted++) queue.push({ job: submitted, phase: 'start', ready: 0, order: order++ })
  while (queue.length) {
    queue.sort((a, b) => a.ready - b.ready || a.order - b.order)
    const task = queue.shift()!
    const start = Math.max(now, task.ready)
    now = start + cpu
    trace.push({ job: task.job, phase: task.phase, start, end: now })
    if (task.phase === 'start') queue.push({ job: task.job, phase: 'finish', ready: now + io, order: order++ })
    else if (submitted < 4) queue.push({ job: submitted++, phase: 'start', ready: now, order: order++ })
  }
  return { duration: now, trace }
}

/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

/** Most I/O waits (database queries) in progress at the same moment in a concurrentBatch trace. */
export function peakQueries(trace: { phase: string; end: number }[], io: number) {
  if (io <= 0) return 0
  const waits = trace.filter((step) => step.phase === 'start').map((step) => [step.end, step.end + io])
  return Math.max(0, ...waits.map(([at]) => waits.filter(([from, to]) => from <= at && at < to).length))
}

/** Animation seconds per simulated millisecond in the concurrency timeline. */
const MS = 0.3
const ORDER_IDS = [1041, 1042, 1043, 1044]

/**
 * Four GET /orders/:id requests reach one server at once on a 1-vCPU container. Each handler runs `cpu` ms of
 * Python or JavaScript, waits `io` ms for a PostgreSQL query, then runs `cpu` ms more. Gunicorn sync workers handle one
 * request per process; Node.js runs every handler on one event loop and overlaps the query waits. One core means only
 * one handler step runs at a time in either model (concurrentBatch).
 */
function concurrencyCycle(_k: number, ctx: SimContext) {
  const eventLoop = p(ctx.params, 'eventLoop', false), workers = p(ctx.params, 'workers', 1), cpu = p(ctx.params, 'cpu', 2), io = p(ctx.params, 'io', 8)
  const server = eventLoop ? 'node' : 'gunicorn'
  const batch = concurrentBatch(eventLoop, workers, cpu, io)
  const front = leg(ctx, 'clients', server), lead = front + 0.3
  ORDER_IDS.forEach((id, i) => ctx.emit({ hops: ['clients', server], color: COLORS.request, tag: i === 0 ? `GET /orders/${id}` : undefined, delay: i * 0.12 }))
  const query = leg(ctx, server, 'pg')
  for (const step of batch.trace) {
    const id = ORDER_IDS[step.job]
    if (step.phase === 'start' && io > 0) {
      const speed = Math.min(8, Math.max(0.6, (2 * query) / (io * MS)))
      ctx.emit({ hops: [server, 'pg'], color: COLORS.sync, tag: step.job === 0 ? 'SELECT' : undefined, delay: lead + step.end * MS, speed, back: true, backColor: COLORS.sync })
      ctx.log('pg', `LOG:  duration: ${io}.000 ms  statement: SELECT * FROM orders WHERE id = ${id}`, 'info')
    }
    if (step.phase === 'finish') {
      ctx.emit({ hops: [server, 'clients'], color: COLORS.hit, tag: `${step.end} ms`, tagTone: 'ok', reply: true, delay: lead + step.end * MS })
      ctx.log(server, eventLoop ? `GET /orders/${id} 200 512 - ${step.end}.000 ms` : `10.0.3.8 - - "GET /orders/${id} HTTP/1.1" 200 512 ${step.end}ms`, step.end > 30 ? 'warn' : 'ok')
    }
  }
  if (!eventLoop && workers < 4) ctx.log('gunicorn', `${4 - workers} request${4 - workers === 1 ? '' : 's'} waiting in the listen backlog: all ${workers} sync worker${workers === 1 ? ' is' : 's are'} busy`, 'warn')
  if (eventLoop && cpu >= 8) ctx.log('node', `event loop blocked ${cpu} ms per handler step: other requests wait`, 'warn')
  return lead + batch.duration * MS + front + 2.5
}

/** Four adds to one cart across replicas a (cart1) and b (cart2): in each process's memory or in one shared store; a's memory is wiped before add 3 when `replaceOwner`. */
export function cartUpdates(shared: boolean, sticky: boolean, replaceOwner: boolean) {
  const local = { a: 0, b: 0 }
  let durable = 0
  const trace = Array.from({ length: 4 }, (_, index) => {
    if (replaceOwner && index === 2) local.a = 0
    const worker = sticky || index % 2 === 0 ? 'a' : 'b'
    const previous = shared ? durable : local[worker]
    if (shared) durable++
    else local[worker]++
    return { worker, previous, current: shared ? durable : local[worker], replaced: replaceOwner && index === 2 }
  })
  return { visible: trace.at(-1)!.current, local, durable, trace }
}

const CART_REPLICAS: Record<'a' | 'b', string> = { a: 'cart1', b: 'cart2' }
const CART_ADDR: Record<string, string> = { cart1: '10.0.4.11:8080', cart2: '10.0.4.12:8080' }
const SKUS = ['KB-104', 'MS-220', 'HD-310', 'CB-015']

/**
 * One shopper adds four items. NGINX sends each POST /cart/items to cart1 or cart2 (round robin, or `hash $cookie_cartid
 * consistent` to keep the shopper on cart1). The Go cart service keeps the cart in a map in process memory, or appends
 * to a Redis list with RPUSH (which returns the new length). cart1 restarts before the third add when `replace` is on.
 */
function cartCycle(_k: number, ctx: SimContext) {
  const shared = p(ctx.params, 'shared', false), sticky = p(ctx.params, 'sticky', false), replace = p(ctx.params, 'replace', false)
  const run = cartUpdates(shared, sticky, replace)
  const front = leg(ctx, 'shopper', 'nginx'), gap = 3.4
  run.trace.forEach((update, i) => {
    const replica = CART_REPLICAS[update.worker as 'a' | 'b']
    const at = i * gap, inner = leg(ctx, 'nginx', replica)
    const lost = update.current < i + 1
    if (update.replaced) {
      ctx.log('k8s', 'Normal  Killing  pod/cart1  Stopping container cart (rolling update to cart:v2)', 'info')
      ctx.log('cart1', `SIGTERM received, exiting${shared ? '' : ': in-memory carts are lost'}; replacement started with ${shared ? 'no local state' : 'an empty map'}`, shared ? 'info' : 'warn')
      ctx.emit({ hops: ['k8s', 'cart1'], color: COLORS.sync, tag: 'restart', delay: Math.max(0, at - 1.4), speed: 1.6 })
    }
    ctx.emit({ hops: ['shopper', 'nginx', replica], color: COLORS.request, tag: i === 0 ? 'POST /cart/items' : `add ${SKUS[i]}`, delay: at })
    let back = at + front + inner + 0.15
    if (shared) {
      const r = leg(ctx, replica, 'redis')
      ctx.emit({ hops: [replica, 'redis'], color: COLORS.sync, tag: 'RPUSH', delay: back, speed: 1.6, back: true, backColor: COLORS.sync, backTag: String(update.current) })
      back += (2 * r) / 1.6 + 0.1
      ctx.log('redis', `"RPUSH" "cart:u42" "${SKUS[i]}" -> (integer) ${update.current}`, 'info')
    }
    ctx.emit({ hops: [replica, 'nginx', 'shopper'], color: lost ? COLORS.miss : COLORS.hit, tag: `${update.current} item${update.current === 1 ? '' : 's'}`, tagTone: lost ? 'warn' : 'ok', reply: true, delay: back })
    ctx.log('nginx', `203.0.113.7 "POST /cart/items HTTP/1.1" 200 upstream=${CART_ADDR[replica]}`, 'info')
    ctx.log(replica, `POST /cart/items user=u42 sku=${SKUS[i]} items=${update.current} (${shared ? 'redis' : 'in memory'})`, lost ? 'warn' : 'ok')
  })
  return 4 * gap + 2 * front + (shared ? 6 : 4)
}

/** A pool of `poolSize` against a database that accepts `serverLimit` connections: how many open, how many requests hold one, how many wait. */
export function poolSnapshot(clients: number, poolSize: number, serverLimit: number) {
  const opened = Math.min(poolSize, serverLimit)
  const leased = Math.min(clients, opened)
  const assignments = Array.from({ length: clients }, (_, id) => ({ client: id, connection: id < leased ? id : null }))
  return { opened, leased, queued: clients - leased, refused: Math.max(0, poolSize - serverLimit), assignments }
}

/** Milliseconds each request holds its connection: one SELECT and its transaction. */
export const POOL_QUERY_MS = 20
/** Requests served in rounds of `opened` connections: how many rounds, and when the last request gets its answer. */
export function poolRounds(clients: number, poolSize: number, serverLimit: number) {
  const { opened } = poolSnapshot(clients, poolSize, serverLimit)
  const rounds = opened ? Math.ceil(clients / opened) : 0
  return { rounds, slowest: rounds * POOL_QUERY_MS }
}

/**
 * `clients` requests reach a Spring Boot orders API at once. Each needs a connection from HikariCP (maximumPoolSize
 * `pool`) for one 20 ms query. PostgreSQL lets the orders role open at most `limit` connections (ALTER ROLE ... CONNECTION
 * LIMIT); Hikari's extra attempts are refused with FATAL 53300. Requests without a connection wait in Hikari's queue
 * and are served in rounds as connections come back.
 */
function poolCycle(_k: number, ctx: SimContext) {
  const clients = p(ctx.params, 'clients', 20), size = p(ctx.params, 'pool', 5), limit = p(ctx.params, 'limit', 10)
  const pool = poolSnapshot(clients, size, limit)
  const front = leg(ctx, 'requests', 'app'), toPool = leg(ctx, 'app', 'hikari'), toDb = leg(ctx, 'hikari', 'pg')
  const round = 2 * (toPool + toDb) + 0.5
  const shown = Math.min(clients, 24)
  for (let i = 0; i < shown; i++) ctx.emit({ hops: ['requests', 'app'], color: COLORS.request, tag: i === 0 ? 'GET /orders' : undefined, delay: (i % 6) * 0.12 })
  const start = front + 0.3
  for (let i = 0; i < shown; i++) {
    const wave = pool.opened ? Math.floor(i / pool.opened) : 0
    const slot = pool.opened ? i % pool.opened : 0
    const at = start + wave * round + slot * 0.06
    const answer = `${(wave + 1) * POOL_QUERY_MS} ms`
    if (wave === 0) {
      ctx.emit({ hops: ['app', 'hikari', 'pg'], color: COLORS.request, tag: i === 0 ? 'getConnection' : undefined, delay: at, back: true, backColor: COLORS.hit, backTag: i === 0 ? 'rows' : undefined })
      ctx.emit({ hops: ['app', 'requests'], color: COLORS.hit, tag: slot === 0 ? answer : undefined, tagTone: 'ok', reply: true, delay: at + 2 * (toPool + toDb) + 0.1 })
    } else {
      ctx.emit({ hops: ['app', 'hikari'], color: COLORS.miss, tag: i === pool.opened ? 'waiting' : undefined, tagTone: 'warn', delay: start + (i - pool.opened) * 0.08 })
      ctx.emit({ hops: ['hikari', 'pg'], color: COLORS.sync, tag: slot === 0 ? 'reused conn' : undefined, delay: at + toPool, back: true, backColor: COLORS.sync })
      ctx.emit({ hops: ['hikari', 'app', 'requests'], color: COLORS.miss, tag: slot === 0 ? answer : undefined, tagTone: 'warn', reply: true, delay: at + toPool + 2 * toDb + 0.1 })
    }
  }
  for (let i = 0; i < Math.min(pool.refused, 3); i++) {
    ctx.emit({ hops: ['hikari', 'pg'], color: COLORS.error, tag: i === 0 ? 'connect' : undefined, delay: 0.4 + i * 0.5, dropAt: 1, dropTag: 'FATAL 53300' })
  }
  if (pool.refused) {
    ctx.log('pg', `FATAL:  too many connections for role "orders" (${pool.refused} attempts)`, 'err')
    ctx.log('hikari', `HikariPool-1 - Failed to fill pool: ${pool.opened} of ${size} connections open, FATAL 53300 from PostgreSQL`, 'err')
  }
  const rounds = pool.opened ? Math.ceil(clients / pool.opened) : 0
  ctx.log('hikari', `HikariPool-1 - Pool stats (total=${pool.opened}/${size}, idle=${pool.opened - pool.leased}/${size}, active=${pool.leased}, waiting=${pool.queued})`, pool.queued ? 'warn' : 'info')
  ctx.log('app', `${clients} requests served in ${rounds} round${rounds === 1 ? '' : 's'} of ${pool.opened}; slowest ${rounds * POOL_QUERY_MS} ms`, pool.queued ? 'warn' : 'ok')
  return start + Math.max(1, rounds) * round + front + 2.5
}

/** Checkout's latency: 2 ms of its own work plus two 2 ms dependencies; split out, each call adds `rtt`, and parallel calls cost only the slower. */
export function serviceCriticalPath(separate: boolean, parallel: boolean, rtt: number) {
  const rootWork = 2
  const dependencyWork = 2
  const callTime = dependencyWork + (separate ? rtt : 0)
  const duration = rootWork + (separate && parallel ? callTime : 2 * callTime)
  return { duration, calls: separate ? 2 : 0, rootWork, callTime }
}

/**
 * POST /checkout on a Go checkout service: 2 ms of its own work, then a price quote and a stock reservation, 2 ms of work
 * each. In the monolith they are function calls in the same process; split into services they are gRPC calls that each
 * add `rtt` ms of network, serialisation and proxy time, made one after the other or both at once (errgroup).
 */
function checkoutCycle(k: number, ctx: SimContext) {
  const separate = p(ctx.params, 'separate', false), parallel = separate && p(ctx.params, 'parallel', false), rtt = p(ctx.params, 'rtt', 5)
  const path = serviceCriticalPath(separate, parallel, rtt)
  const front = leg(ctx, 'shopper', 'checkout')
  const order = 7301 + k
  ctx.emit({ hops: ['shopper', 'checkout'], color: COLORS.request, tag: 'POST /checkout' })
  let t = front + 0.6
  if (separate) {
    const toPricing = 2 * leg(ctx, 'checkout', 'pricing') + 0.2, toInventory = 2 * leg(ctx, 'checkout', 'inventory') + 0.2
    ctx.emit({ hops: ['checkout', 'pricing'], color: COLORS.sync, tag: 'Quote', delay: t, back: true, backColor: COLORS.sync, backTag: '$84.00' })
    const second = parallel ? t : t + toPricing
    ctx.emit({ hops: ['checkout', 'inventory'], color: COLORS.sync, tag: 'Reserve', delay: second, back: true, backColor: COLORS.sync, backTag: 'held' })
    t = parallel ? t + Math.max(toPricing, toInventory) : second + toInventory
    ctx.log('pricing', `grpc: /pricing.v1.Pricing/Quote OK ${2 + rtt}ms`, 'info')
    ctx.log('inventory', `grpc: /inventory.v1.Inventory/Reserve OK ${2 + rtt}ms`, 'info')
  } else {
    ctx.log('pricing', 'pricing.Quote(cart): 2ms, in-process function call', 'info')
    ctx.log('inventory', 'inventory.Reserve(cart): 2ms, in-process function call', 'info')
  }
  ctx.emit({ hops: ['checkout', 'shopper'], color: COLORS.hit, tag: `201 in ${path.duration} ms`, tagTone: 'ok', reply: true, delay: t + 0.3 })
  ctx.log('checkout', `POST /checkout 201 order=${order} ${path.duration}ms (${separate ? `${path.calls} gRPC calls, ${parallel ? 'parallel' : 'sequential'}` : 'one process'})`, path.duration > 20 ? 'warn' : 'ok')
  return t + front + 2.5
}

/**
 * Three nodes with 4 CPUs allocatable each; every pod requests `cpuRequest` CPUs. The scheduler puts each pod on the
 * node with the most room left (least allocated, then the lowest index). Nodes 1 to `failedNodes` fail: their pods are
 * lost. With a Deployment (`reconcile`) its ReplicaSet creates replacements; bare pods are not recreated. Pods that fit
 * nowhere stay Pending.
 */
export function reconcilePods(desired: number, failedNodes: number, cpuRequest: number, reconcile: boolean) {
  const capacity = Math.floor(4 / cpuRequest)
  const place = (counts: number[], from: number) => {
    let best = -1
    for (let node = from; node < 3; node++) if (counts[node] < capacity && (best < 0 || counts[node] < counts[best])) best = node
    return best
  }
  const initial = [0, 0, 0]
  let pending = 0
  for (let pod = 0; pod < desired; pod++) {
    const node = place(initial, 0)
    if (node < 0) pending++
    else initial[node]++
  }
  const placement = initial.map((count, node) => node < failedNodes ? 0 : count)
  const lost = initial.slice(0, failedNodes).reduce((sum, count) => sum + count, 0)
  if (reconcile) pending += lost
  for (let node = place(placement, failedNodes); pending > 0 && node >= 0; node = place(placement, failedNodes)) {
    placement[node]++
    pending--
  }
  return { initial, placement, ready: placement.reduce((sum, count) => sum + count, 0), pending, lost: reconcile ? 0 : lost, capacityPerNode: capacity }
}

export const NODES = ['node1', 'node2', 'node3']
const POD_IDS = ['k2x8p', 'm7qzt', 'r4vns', 'w9ld2', 'b3hfc', 'x6tpe', 'j8cwa', 'q5ngu', 'd2rym', 'h7kxe', 'z4bvo', 'p9fls']

/**
 * A Deployment of `replicas` web pods, each requesting `request` CPUs, on three nodes with 4 CPUs allocatable. The
 * scheduler fills node1, then node2, then node3. Nodes 1 to `failedNodes` stop reporting; with a Deployment the
 * ReplicaSet controller creates replacements that the scheduler places where requests still fit, the rest stay Pending.
 * Bare pods (no Deployment) are not recreated (reconcilePods).
 */
function podsCycle(_k: number, ctx: SimContext) {
  const replicas = p(ctx.params, 'replicas', 4), failedNodes = p(ctx.params, 'failedNodes', 0), request = p(ctx.params, 'request', 2), managed = p(ctx.params, 'reconcile', true)
  const pods = reconcilePods(replicas, failedNodes, request, managed)
  const apply = leg(ctx, 'kubectl', 'control')
  ctx.emit({ hops: ['kubectl', 'control'], color: COLORS.request, tag: managed ? 'apply web' : 'create pods' })
  let t = apply + 0.3, n = 0
  pods.initial.forEach((count, node) => {
    for (let i = 0; i < count; i++, n++) ctx.emit({ hops: ['control', NODES[node]], color: COLORS.request, tag: i === 0 ? `bind web-${POD_IDS[n]}` : undefined, delay: t + n * 0.25, back: true, backColor: COLORS.hit, backTag: i === 0 ? 'Running' : undefined })
  })
  t += n * 0.25 + 2 * leg(ctx, 'control', 'node2') + 0.6
  for (let node = 0; node < 3; node++) {
    const down = node < failedNodes
    ctx.emit({ hops: [NODES[node], 'control'], color: down ? COLORS.error : COLORS.hit, tag: down ? undefined : 'Ready', delay: t + node * 0.2, ...(down ? { dropAt: 1, dropTag: 'NotReady' } : {}) })
    if (down) ctx.log('control', `Normal  NodeNotReady  node/${NODES[node]}  Node ${NODES[node]} status is now: NodeNotReady`, 'err')
  }
  t += leg(ctx, 'node1', 'control') + 0.8
  const lost = pods.initial.slice(0, failedNodes).reduce((sum, count) => sum + count, 0)
  if (lost && managed) {
    let made = 0
    for (let node = failedNodes; node < 3; node++) {
      const added = pods.placement[node] - pods.initial[node]
      for (let i = 0; i < added; i++, made++) ctx.emit({ hops: ['control', NODES[node]], color: COLORS.sync, tag: made === 0 ? 'replacement' : undefined, delay: t + made * 0.3, back: true, backColor: COLORS.hit, backTag: made === 0 ? 'Running' : undefined })
    }
    ctx.log('control', `Normal  SuccessfulCreate  replicaset/web-7c9d  Created ${lost} replacement pod${lost === 1 ? '' : 's'}`, 'info')
  }
  if (lost && !managed) ctx.log('control', `${lost} bare pod${lost === 1 ? '' : 's'} on failed nodes deleted; no controller recreates them`, 'warn')
  if (pods.pending) {
    ctx.emit({ hops: ['control', 'kubectl'], color: COLORS.miss, tag: `${pods.pending} Pending`, tagTone: 'warn', reply: true, delay: t + 0.6 })
    ctx.log('control', `Warning  FailedScheduling  pod/web-7c9d-${POD_IDS[Math.min(replicas, POD_IDS.length) - 1]}  0/3 nodes are available: ${3 - failedNodes} Insufficient cpu${failedNodes ? `, ${failedNodes} node(s) had untolerated taint {node.kubernetes.io/unreachable: }` : ''}`, 'warn')
  } else ctx.emit({ hops: ['control', 'kubectl'], color: COLORS.hit, tag: `${pods.ready}/${replicas} ready`, tagTone: 'ok', reply: true, delay: t + 0.6 })
  for (let node = failedNodes; node < 3; node++) ctx.log(NODES[node], `kubelet: ${pods.placement[node]} pod${pods.placement[node] === 1 ? '' : 's'} Running, ${pods.placement[node] * request} of 4 CPU requested`, 'info')
  const end = t + apply + 3.5
  // Node leases: every kubelet renews its lease every few seconds; a failed node's renewals never arrive.
  for (let at = 0.8; at < end - 1; at += 2.6) {
    for (let node = 0; node < 3; node++) {
      if (at > t - 2 && at < t + 1.5) continue
      const down = node < failedNodes && at >= t
      ctx.emit({ hops: [NODES[node], 'control'], color: down ? COLORS.error : COLORS.hit, delay: at + node * 0.3, speed: 1.3, ...(down ? { dropAt: 1 } : {}) })
    }
  }
  return end
}

interface State { signature: string; elapsed: number; next: number; emitted: number; cycleAt: number }
/** Topics rebuilt around their real system: each runs one round of its flow, then says how many seconds until the next. */
const CYCLES: Record<ServerFoundationTopic, (k: number, ctx: SimContext) => number> = { 'concurrency-models': concurrencyCycle, 'stateless-stateful': cartCycle, 'connection-pooling': poolCycle, 'monolith-microservices': checkoutCycle, 'containers-kubernetes': podsCycle }

export function serverFoundationScenario(topic: ServerFoundationTopic): Scenario<State> {
  return {
    init: () => ({ signature: '', elapsed: 0, next: 0, emitted: 0, cycleAt: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify([ctx.params, [...ctx.failed].sort()])
      if (signature !== state.signature) {
        state.signature = signature
        state.elapsed = 0
        state.next = 0
        state.emitted = 0
      }
      state.elapsed += dt
      if (state.elapsed >= state.next) {
        state.cycleAt = state.elapsed
        state.next = state.elapsed + CYCLES[topic](state.emitted++, ctx)
      }
    },
    stats(_state, ctx): Stat[] {
      if (topic === 'concurrency-models') {
        const eventLoop = p(ctx.params, 'eventLoop', false), workers = p(ctx.params, 'workers', 1), cpu = p(ctx.params, 'cpu', 2), io = p(ctx.params, 'io', 8)
        const batch = concurrentBatch(eventLoop, workers, cpu, io)
        const busy = Math.round((8 * cpu * 100) / batch.duration)
        const waiting = eventLoop ? 0 : Math.max(0, 4 - workers)
        const server = eventLoop ? 'node' : 'gunicorn', idle = eventLoop ? 'gunicorn' : 'node'
        return [
          { node: 'clients', label: 'Batch completion', value: `${batch.duration} ms`, num: batch.duration },
          { node: server, label: 'CPU busy', value: `${busy}%`, num: busy },
          { node: server, label: 'Waiting at start', value: String(waiting), num: waiting, tone: waiting ? 'bad' : 'neutral' },
          { node: idle, label: 'Serving', value: 'idle' },
          { node: 'pg', label: 'Queries at once', value: String(peakQueries(batch.trace, io)), num: peakQueries(batch.trace, io) },
        ]
      }
      if (topic === 'stateless-stateful') {
        const shared = p(ctx.params, 'shared', false), sticky = p(ctx.params, 'sticky', false), replace = p(ctx.params, 'replace', false)
        const run = cartUpdates(shared, sticky, replace)
        const lost = 4 - run.visible
        return [
          { node: 'shopper', label: 'Cart items shown', value: String(run.visible), num: run.visible, tone: lost ? 'bad' : 'good', ...(lost ? { failure: `${lost} of 4 added items missing from the cart` } : {}) },
          { node: 'nginx', label: 'Balancing', value: sticky ? 'hash' : 'rr' },
          { node: 'cart1', label: 'Items in memory', value: String(run.local.a), num: run.local.a },
          { node: 'cart1', label: 'Restarts', value: String(replace ? 1 : 0), num: replace ? 1 : 0, tone: replace ? 'bad' : 'neutral' },
          { node: 'cart2', label: 'Items in memory', value: String(run.local.b), num: run.local.b },
          { node: 'redis', label: 'List length', value: String(run.durable), num: run.durable },
          { node: 'k8s', label: 'Replicas', value: '2', num: 2 },
        ]
      }
      if (topic === 'connection-pooling') {
        const clients = p(ctx.params, 'clients', 20), limit = p(ctx.params, 'limit', 10)
        const pool = poolSnapshot(clients, p(ctx.params, 'pool', 5), limit)
        const rounds = poolRounds(clients, p(ctx.params, 'pool', 5), limit)
        return [
          { node: 'requests', label: 'Queued clients', value: String(pool.queued), num: pool.queued, tone: pool.queued ? 'bad' : 'good' },
          { node: 'app', label: 'Slowest request', value: `${rounds.slowest} ms`, num: rounds.slowest },
          { node: 'hikari', label: 'Active', value: String(pool.leased), num: pool.leased },
          { node: 'hikari', label: 'Idle', value: String(pool.opened - pool.leased), num: pool.opened - pool.leased },
          { node: 'pg', label: 'Connections', value: `${pool.opened}`, num: pool.opened },
          { node: 'pg', label: 'Refused', value: String(pool.refused), num: pool.refused, tone: pool.refused ? 'bad' : 'neutral', ...(pool.refused ? { failure: `PostgreSQL refused ${pool.refused} pool connections: too many connections for role` } : {}) },
        ]
      }
      if (topic === 'monolith-microservices') {
        const separate = p(ctx.params, 'separate', false), parallel = separate && p(ctx.params, 'parallel', false), rtt = p(ctx.params, 'rtt', 5)
        const path = serviceCriticalPath(separate, parallel, rtt)
        const network = separate ? (parallel ? 1 : 2) * rtt : 0
        return [
          { node: 'shopper', label: 'Checkout latency', value: `${path.duration} ms`, num: path.duration },
          { node: 'checkout', label: 'Remote calls', value: String(path.calls), num: path.calls },
          { node: 'checkout', label: 'Network wait', value: `${network} ms`, num: network },
          { node: 'pricing', label: 'Runs as', value: separate ? 'service' : 'module' },
          { node: 'inventory', label: 'Runs as', value: separate ? 'service' : 'module' },
        ]
      }
      const replicas = p(ctx.params, 'replicas', 4), failedNodes = p(ctx.params, 'failedNodes', 0), request = p(ctx.params, 'request', 2)
      const pods = reconcilePods(replicas, failedNodes, request, p(ctx.params, 'reconcile', true))
      return [
        { node: 'kubectl', label: 'Desired', value: String(replicas), num: replicas },
        { node: 'control', label: 'Ready pods', value: String(pods.ready), num: pods.ready, tone: pods.ready < replicas ? 'bad' : 'good', ...(pods.ready < replicas ? { failure: `${pods.ready} of ${replicas} web pods ready` } : {}) },
        { node: 'control', label: 'Pending pods', value: String(pods.pending), num: pods.pending, tone: pods.pending ? 'bad' : 'neutral' },
        ...NODES.map((node, index): Stat => index < failedNodes ? { node, label: 'Pods', value: 'NotReady', tone: 'bad' } : { node, label: 'Pods', value: String(pods.placement[index]), num: pods.placement[index] }),
      ]
    },
    config(_state, ctx) {
      if (topic === 'concurrency-models') {
        const workers = p(ctx.params, 'workers', 1), cpu = p(ctx.params, 'cpu', 2), io = p(ctx.params, 'io', 8)
        const trace = concurrentBatch(p(ctx.params, 'eventLoop', false), workers, cpu, io).trace
        return [
          { node: 'gunicorn', path: 'gunicorn.conf.py', text: `bind = "0.0.0.0:8000"\nworker_class = "sync"   # one request per process\nworkers = ${workers}            # docs suggest 2 x cores + 1\ntimeout = 30\naccesslog = "-"\naccess_log_format = '%(h)s "%(r)s" %(s)s %(b)s %(M)sms'` },
          { node: 'node', path: 'server.js', text: `import express from 'express'\nimport pg from 'pg'\nconst pool = new pg.Pool({ max: 10 })\nconst app = express()\n\napp.get('/orders/:id', async (req, res) => {\n  const id = parse(req.params.id)       // ${cpu} ms of JavaScript\n  const { rows } = await pool.query(    // ${io} ms in PostgreSQL:\n    'SELECT * FROM orders WHERE id = $1', [id]) // loop is free\n  res.json(render(rows[0]))             // ${cpu} ms of JavaScript\n})\napp.listen(8000)` },
          { node: 'clients', path: 'timeline (one core)', text: trace.map((step) => `order ${ORDER_IDS[step.job]} ${step.phase === 'start' ? 'parse ' : 'render'} CPU ${String(step.start).padStart(2)}-${String(step.end).padStart(2)} ms`).join('\n') },
        ]
      }
      if (topic === 'stateless-stateful') {
        const shared = p(ctx.params, 'shared', false), sticky = p(ctx.params, 'sticky', false)
        return [
          { node: 'nginx', path: '/etc/nginx/conf.d/cart.conf', text: `upstream cart {\n${sticky ? '    hash $cookie_cartid consistent;  # same shopper, same replica\n' : '    # round robin (the default)\n'}    server 10.0.4.11:8080;  # cart1\n    server 10.0.4.12:8080;  # cart2\n}\n\nserver {\n    listen 80;\n    location /cart/ { proxy_pass http://cart; }\n}` },
          { node: 'cart1', path: 'cart.go', text: shared ? `// stateless: the cart lives in Redis\nfunc addItem(w http.ResponseWriter, r *http.Request) {\n\tuser, sku := userID(r), r.FormValue("sku")\n\tn, err := rdb.RPush(r.Context(), "cart:"+user, sku).Result()\n\tif err != nil { http.Error(w, "cart unavailable", 503); return }\n\tfmt.Fprintf(w, \`{"items": %d}\`, n)\n}` : `// stateful: the cart lives in this process\nvar (\n\tmu    sync.Mutex\n\tcarts = map[string][]string{}\n)\n\nfunc addItem(w http.ResponseWriter, r *http.Request) {\n\tuser, sku := userID(r), r.FormValue("sku")\n\tmu.Lock()\n\tcarts[user] = append(carts[user], sku)\n\tn := len(carts[user])\n\tmu.Unlock()\n\tfmt.Fprintf(w, \`{"items": %d}\`, n)\n}` },
        ]
      }
      if (topic === 'monolith-microservices') {
        const separate = p(ctx.params, 'separate', false), parallel = p(ctx.params, 'parallel', false)
        return [{ node: 'checkout', path: 'checkout.go', text: !separate ? `// one process: pricing and inventory are packages\nfunc Checkout(ctx context.Context, cart Cart) (Order, error) {\n\tvalidate(cart)                       // 2 ms\n\tprice := pricing.Quote(cart)         // 2 ms, a function call\n\thold := inventory.Reserve(cart)      // 2 ms, a function call\n\treturn place(cart, price, hold)\n}` : parallel ? `func Checkout(ctx context.Context, cart Cart) (Order, error) {\n\tvalidate(cart)\n\tctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)\n\tdefer cancel()\n\tvar price *pb.Quote\n\tvar hold *pb.Hold\n\tg, ctx := errgroup.WithContext(ctx)\n\tg.Go(func() (err error) { price, err = pricingClient.Quote(ctx, req(cart)); return })\n\tg.Go(func() (err error) { hold, err = inventoryClient.Reserve(ctx, hreq(cart)); return })\n\tif err := g.Wait(); err != nil {\n\t\treturn Order{}, err // either call failed or timed out\n\t}\n\treturn place(cart, price, hold)\n}` : `func Checkout(ctx context.Context, cart Cart) (Order, error) {\n\tvalidate(cart)\n\tctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)\n\tdefer cancel()\n\tprice, err := pricingClient.Quote(ctx, req(cart))    // gRPC\n\tif err != nil { return Order{}, err }\n\thold, err := inventoryClient.Reserve(ctx, hreq(cart)) // gRPC, after\n\tif err != nil { return Order{}, err }\n\treturn place(cart, price, hold)\n}` }]
      }
      if (topic === 'connection-pooling') return [
        { node: 'app', path: 'application.yml', text: `spring:\n  datasource:\n    url: jdbc:postgresql://10.0.5.20:5432/shop\n    username: orders\n    hikari:\n      maximum-pool-size: ${p(ctx.params, 'pool', 5)}\n      minimum-idle: ${p(ctx.params, 'pool', 5)}        # fixed-size pool, as HikariCP advises\n      connection-timeout: 30000   # ms a request may wait for a connection\n      max-lifetime: 1800000\nserver:\n  tomcat:\n    threads:\n      max: 200   # ${p(ctx.params, 'clients', 20)} requests in flight now` },
        { node: 'pg', path: 'psql', text: `ALTER ROLE orders CONNECTION LIMIT ${p(ctx.params, 'limit', 10)};\n\nSELECT count(*) FROM pg_stat_activity WHERE usename = 'orders';\n count\n-------\n    ${poolSnapshot(p(ctx.params, 'clients', 20), p(ctx.params, 'pool', 5), p(ctx.params, 'limit', 10)).opened}` },
      ]
      const managed = p(ctx.params, 'reconcile', true), request = p(ctx.params, 'request', 2)
      const container = `containers:\n  - name: web\n    image: registry.example.com/web:2.14.0\n    ports:\n    - containerPort: 8080\n    resources:\n      requests:\n        cpu: "${request}"        # the scheduler places by this\n        memory: 512Mi\n      limits:\n        memory: 512Mi    # over it: OOMKilled`
      const indent = (text: string, by: string) => text.split('\n').map((line) => by + line).join('\n')
      return [{ node: 'control', path: managed ? 'deployment.yaml' : 'pod.yaml (one of several)', text: managed
        ? `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: ${p(ctx.params, 'replicas', 4)}\n  selector:\n    matchLabels: { app: web }\n  template:\n    metadata:\n      labels: { app: web }\n    spec:\n${indent(container, '      ')}`
        : `apiVersion: v1\nkind: Pod        # no controller: nothing recreates it\nmetadata:\n  name: web-1\n  labels: { app: web }\nspec:\n${indent(container, '  ')}` }]
    },
  }
}
