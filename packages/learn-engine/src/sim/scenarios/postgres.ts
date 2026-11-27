import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, every, p } from '../types'
import { POSTGRES_TOPICS, type PostgresTopic } from './postgresTopics'

interface Reading {
  label: string
  value: number
  detail: string
  inputs: number
  inputLabel: string
  trace: string[]
}
const reading = (label: string, value: number, detail: string, inputs: number, inputLabel: string, trace: string[]): Reading => ({ label, value, detail, inputs, inputLabel, trace })

/** Two complete scans through a bounded LRU buffer; tuple width includes its header. */
export function pageScans(rows: number, width: number, buffers: number) {
  const tuplesPerPage = Math.floor((8192 - 24) / (width + 4))
  const pages = Math.ceil(rows / tuplesPerPage)
  const resident: number[] = []
  let reads = 0
  const trace: string[] = []
  for (let scan = 1; scan <= 2; scan++) for (let page = 0; page < pages; page++) {
    const index = resident.indexOf(page)
    if (index < 0) reads++
    else resident.splice(index, 1)
    resident.push(page)
    if (resident.length > buffers) resident.shift()
    trace.push(`scan ${scan}, page ${page}: ${index < 0 ? 'read' : 'hit'}; buffer [${resident.join(',')}]`)
  }
  return { pages, tuplesPerPage, reads, trace }
}
interface TreePage { min: number; max: number; children: TreePage[] }
export function treeLookup(keys: number, leafSize: number) {
  let level: TreePage[] = []
  for (let min = 1; min <= keys; min += leafSize) level.push({ min, max: Math.min(keys, min + leafSize - 1), children: [] })
  while (level.length > 1) {
    const parents: TreePage[] = []
    for (let index = 0; index < level.length; index += 4) {
      const children = level.slice(index, index + 4)
      parents.push({ min: children[0].min, max: children.at(-1)!.max, children })
    }
    level = parents
  }
  const key = Math.ceil(keys / 2)
  let node = level[0]
  const trace: string[] = []
  while (node) {
    trace.push(`key ${key}: visit range ${node.min}..${node.max}`)
    if (!node.children.length) break
    node = node.children.find((child) => key >= child.min && key <= child.max)!
  }
  return { visited: trace.length, key, trace }
}
/** A tiny wait-for graph, traversed rather than inferred from a timeout. */
export function waitCycle(reverse: boolean, abort: boolean) {
  const graph: Record<string, string[]> = abort ? { A: [], B: [] } : reverse ? { A: ['B'], B: ['A'] } : { A: [], B: ['A'] }
  const active = new Set<string>()
  const done = new Set<string>()
  const visit = (id: string): boolean => {
    if (active.has(id)) return true
    if (done.has(id)) return false
    active.add(id)
    if (graph[id].some(visit)) return true
    active.delete(id)
    done.add(id)
    return false
  }
  return { cycle: Object.keys(graph).some(visit), graph }
}

export function postgresReading(topic: PostgresTopic, params: Params): Reading {
  switch (POSTGRES_TOPICS[topic]) {
    case 'constraints': {
      const accepted: { id: number; qty: number }[] = []
      const trace = [[1, 5], [1, 3], [2, -1], [3, 2]].map(([id, qty]) => {
        const reject = (p(params, 'unique', true) && accepted.some((row) => row.id === id)) || (p(params, 'check', true) && qty <= 0)
        if (!reject) accepted.push({ id, qty })
        return `id=${id} qty=${qty}: ${reject ? 'rejected' : 'accepted'}`
      })
      return reading('Accepted inserts', accepted.length, `${4 - accepted.length} rejected`, 4, 'Candidate inserts', trace)
    }
    case 'planner': {
      const estimated = 3 + 4 * p(params, 'estimate', 5) * 10
      const index = p(params, 'index', true) && estimated < 1000
      const actual = index ? 3 + 4 * p(params, 'actual', 5) * 10 : 1000
      return reading('Actual work units', actual, index ? 'Index path selected' : 'Sequential scan selected', 1000, 'Table rows', [`estimated index work=${estimated}; seq=1000`, `selected=${index ? 'index' : 'sequential scan'}`, `actual work=${actual}; arbitrary teaching units`])
    }
    case 'migration': {
      const concurrent = p(params, 'concurrent', false)
      const writer = p(params, 'writer', true)
      const compatible = concurrent || !writer
      return reading('Compatible lock modes', Number(compatible), compatible ? 'Modes compatible; not finished' : 'SHARE waits for writer', writer ? 1 : 0, 'Active writers', [`writer RowExclusive=${writer}`, `build lock=${concurrent ? 'ShareUpdateExclusive' : 'Share'}`, compatible ? 'lock modes compatible; later waits still possible' : 'build must wait'])
    }
    case 'pool': {
      const clients = p(params, 'clients', 20)
      const capacity = Math.min(p(params, 'pool', 5), p(params, 'limit', 10))
      const active = Math.min(clients, capacity)
      return reading('Queued clients', clients - active, `${active} leased server sessions`, clients, 'Lease requests', Array.from({ length: clients }, (_, i) => `client ${i + 1}: ${i < active ? `lease ${i + 1}` : 'waiting for lease'}`))
    }
    case 'backup': {
      const physical = p(params, 'physical', true)
      const target = p(params, 'target', 10)
      const archive = p(params, 'archive', 12)
      const reached = physical && archive >= target
      return reading('Recovery target reached', Number(reached), !physical ? 'Logical dump is not WAL base' : reached ? `Replayed through ${target}` : `Missing WAL after ${archive}`, target - 4, 'WAL records required', ['base backup at record 4', ...Array.from({ length: Math.max(0, Math.min(target, archive) - 4) }, (_, i) => physical ? `replay record ${i + 5}` : `record ${i + 5}: cannot replay onto dump`), reached ? 'target reached; stop recovery' : 'target unavailable'])
    }
    case 'rank': {
      const queries = [{ id: 'Q1', calls: p(params, 'calls', 10000), mean: 1 }, { id: 'Q2', calls: 10, mean: 100 }, { id: 'Q3', calls: 100, mean: 25 }]
      const byTotal = p(params, 'total', true)
      queries.sort((a, b) => byTotal ? b.calls * b.mean - a.calls * a.mean : b.mean - a.mean)
      const winner = queries[0]
      return reading('Top query total ms', winner.calls * winner.mean, `${winner.id}: ${byTotal ? 'total' : 'mean'} time rank`, queries.reduce((sum, q) => sum + q.calls, 0), 'Observed query calls', queries.map((q) => `${q.id}: calls=${q.calls} mean=${q.mean} total=${q.mean * q.calls} ms`))
    }
    case 'replica': {
      const applied = p(params, 'applied', 4)
      const replica = p(params, 'replica', true)
      return reading('Visible committed records', replica ? applied : 12, replica ? 'Read routed to replica' : 'Read routed to primary', 12, 'Primary committed records', ['primary commits through 12', `replica applies through ${applied}`, `read sees ${replica ? applied : 12} committed records`])
    }
    case 'partition': {
      const span = p(params, 'span', 1)
      const prune = p(params, 'prune', true)
      const scanned = Array.from({ length: 12 }, (_, i) => !prune || i < span)
      return reading('Partitions scanned', scanned.filter(Boolean).length, prune ? 'Compatible bounds prune' : 'No usable pruning bounds', 12, 'Monthly partitions', scanned.map((scan, i) => `month ${i + 1}: ${scan ? 'scan' : 'pruned'}`))
    }
    case 'process': {
      const clients = p(params, 'connections', 12)
      const backends = p(params, 'pool', false) ? Math.min(clients, p(params, 'size', 4)) : clients
      return reading('Client backends', backends, 'Auxiliary processes excluded', clients, 'Client connections', [`clients=${clients}`, `server sessions=${backends}`, 'Each server connection has a dedicated backend'])
    }
    case 'buffers': {
      const scans = pageScans(p(params, 'rows', 200), p(params, 'width', 128), p(params, 'buffers', 2))
      return reading('Example page reads', scans.reads, `${scans.pages} pages; two scans`, p(params, 'rows', 200), 'Heap rows', scans.trace)
    }
    case 'visibility': {
      const snapshot = p(params, 'snapshot', 6)
      const visible = p(params, 'committed', true) && snapshot > 8 ? 2 : 1
      return reading('Visible version', visible, `Snapshot cutoff ${snapshot}`, 2, 'Stored tuple versions', ['v1 xmin=2 xmax=8', 'v2 xmin=8 xmax=0', `transaction 8 committed=${p(params, 'committed', true)}`, `snapshot cutoff=${snapshot}; return v${visible}`])
    }
    case 'tree': {
      const tree = treeLookup(p(params, 'keys', 32), p(params, 'leaf', 4))
      return reading('Index pages visited', tree.visited, `Lookup key ${tree.key}`, p(params, 'keys', 32), 'Indexed keys', tree.trace)
    }
    case 'redo': {
      const checkpoint = p(params, 'checkpoint', 4)
      const durable = p(params, 'durable', 12)
      const trace = Array.from({ length: durable - checkpoint }, (_, i) => `replay logical record ${checkpoint + i + 1}`)
      return reading('Redo records', trace.length, `${checkpoint}..${durable} durable prefix`, durable, 'Durable WAL position', trace)
    }
    case 'vacuum': {
      const dead = p(params, 'dead', 12)
      const oldest = p(params, 'oldest', 6)
      const trace = Array.from({ length: dead }, (_, i) => ({ id: i + 1, reclaim: p(params, 'run', true) && i + 1 < oldest }))
      return reading('Reclaimed versions', trace.filter((entry) => entry.reclaim).length, `Retention boundary ${oldest}`, dead, 'Committed dead versions', trace.map((entry) => `deleted by ${entry.id}: ${entry.reclaim ? 'reclaim' : 'retain'}`))
    }
    case 'deadlock': {
      const graph = waitCycle(p(params, 'reverse', true), p(params, 'abort', false))
      return reading('Wait cycles', Number(graph.cycle), graph.cycle ? 'A waits B; B waits A' : 'Wait graph is acyclic', 2, 'Transactions', Object.entries(graph.graph).map(([id, waits]) => `${id} waits for [${waits.join(',')}]`))
    }
    case 'stream': {
      const sent = p(params, 'sent', 12)
      const applied = p(params, 'applied', 4)
      return reading('Replay lag records', sent - applied, `Primary ${sent}; applied ${applied}`, sent, 'Primary durable position', Array.from({ length: sent }, (_, i) => `record ${i + 1}: ${i < applied ? 'applied' : 'not applied'}`))
    }
    case 'slot': {
      const end = p(params, 'end', 12)
      const confirmed = p(params, 'confirmed', 4)
      return reading('Retained WAL records', end - confirmed, `Consumer confirmed ${confirmed}`, end, 'WAL end position', Array.from({ length: end }, (_, i) => `record ${i + 1}: ${i < confirmed ? 'acknowledged prefix' : 'retained by example'}`))
    }
    case 'provision': {
      const servers = new Set<string>()
      const trace: string[] = []
      for (let attempt = 1; attempt <= 2; attempt++) {
        const key = p(params, 'idempotent', false) ? 'request-42' : `attempt-${attempt}`
        servers.add(key)
        trace.push(`${key}: ensure host and disk`)
        if (attempt === 1) {
          trace.push('user setup fails; retry needed')
          if (p(params, 'compensate', false)) { servers.delete(key); trace.push('remove failed allocation') }
        } else trace.push('database ready')
      }
      return reading('Extra servers', servers.size - 1, `${servers.size} allocated server(s)`, 2, 'Create attempts', trace)
    }
    case 'tenant': {
      const requests = [{ reader: 'A', owner: 'A' }, { reader: 'A', owner: 'B' }, { reader: 'B', owner: 'A' }]
      let crossReads = 0
      const trace = requests.map(({ reader, owner }) => {
        const allowed = !p(params, 'enforce', true) || reader === owner
        if (allowed && reader !== owner) crossReads++
        return `${reader} reads ${owner}: ${allowed ? 'returned' : 'denied'}`
      })
      return reading('Cross-tenant reads', crossReads, 'Trusted owner-label example', requests.length, 'Read attempts', trace)
    }
    case 'ha': {
      const replacement = p(params, 'dcs', true)
      const oldWritable = p(params, 'oldAlive', false) && !p(params, 'fence', true)
      return reading('Writable primaries', Number(replacement) + Number(oldWritable), oldWritable ? 'Fault: old leader unfenced' : 'Old lease expired / fenced', 2, 'Candidate database nodes', ['old leader lease expires', `old writer active=${oldWritable}`, `DCS authorizes replacement=${replacement}`])
    }
    case 'upgrade': {
      const stopped = p(params, 'oldStopped', false)
      const promoted = stopped && p(params, 'ready', false) && p(params, 'promote', false)
      return reading('Writable endpoints', Number(!stopped) + Number(promoted), promoted ? 'Replacement promoted' : stopped ? 'No writable endpoint' : 'Old writer serves', 2, 'Version candidates', [`old fenced=${stopped}`, `candidate ready=${p(params, 'ready', false)}`, `promotion guard passed=${promoted}`])
    }
    case 'quota': {
      const capacity = p(params, 'capacity', 8)
      const a = Math.min(capacity, p(params, 'limitA', 8), 8)
      const b = Math.min(4, capacity - a)
      return reading('Tenant B admitted work', b, `A admitted ${a}; B ${b}`, 12, 'Requested work slots', [`capacity=${capacity}`, `A requests 8; admitted ${a}`, `B requests 4; admitted ${b}`])
    }
    case 'storage': {
      const volume = p(params, 'volume', 10)
      const filesystem = Math.min(volume, p(params, 'filesystem', 10))
      return reading('Free database GiB', filesystem - 8, `Usable file system ${filesystem} GiB`, 8, 'Used database GiB', [`backing volume=${volume} GiB`, `usable file system=${filesystem} GiB`, 'used=8 GiB', `free=${filesystem - 8} GiB`])
    }
    case 'protections': {
      const checks = ['tls', 'rest', 'private'].map((key) => ({ key, enabled: p(params, key, true) }))
      return reading('Enabled controls', checks.filter((check) => check.enabled).length, 'Checklist, not security score', checks.length, 'Independent controls', checks.map((check) => `${check.key}: ${check.enabled ? 'enabled' : 'disabled'}`))
    }
    case 'monitor': {
      const errors = p(params, 'errors', 2)
      const requests = p(params, 'aggregate', false) ? 8 : 4
      return reading('Observed error percent', errors / requests * 100, `${errors} failures / ${requests} requests`, requests, 'Observed requests', ['A: 4 requests', `A: ${errors} failures`, 'B: 4 requests, 0 failures', `selected denominator=${requests}`])
    }
    case 'billing': {
      const storage = p(params, 'storage', 10)
      const hours = p(params, 'hours', 4)
      return reading('Storage GiB-hours', storage * hours, 'One usage unit; no price', hours, 'Observed hours', Array.from({ length: hours }, (_, i) => `hour ${i + 1}: add ${storage} GiB-hours; cumulative=${(i + 1) * storage}`))
    }
    case 'labs': {
      const expired = p(params, 'age', 90) >= p(params, 'ttl', 60)
      const live = !expired || p(params, 'lease', false)
      return reading('Live sandboxes', Number(live), live ? 'Retained by age or lease' : 'Eligible for idle cleanup', 1, 'Provisioned sandboxes', [`age=${p(params, 'age', 90)} minutes`, `TTL=${p(params, 'ttl', 60)} minutes`, `active lease=${p(params, 'lease', false)}`, live ? 'retain sandbox' : 'mark eligible for cleanup'])
    }
  }
}

// ── Migrations without downtime: lock queues, lock_timeout and CREATE INDEX CONCURRENTLY on a busy table ──

export type MigrationOp = 'alter' | 'index' | 'concurrent'
export const MIG_START = 5
export const MIG_BUILD = 20
export const MIG_RETRY = 5
export const MIG_SECONDS = 60
export const MIG_RATE = 10
interface Block { from: number; to: number; writesOnly: boolean; attempt: number; failed: boolean }
/**
 * Sixty seconds of an orders table under load: the API sends 10 queries a second, alternately a SELECT and an UPDATE.
 * A report transaction holds ACCESS SHARE on the table from 0 s for `report` seconds. At 5 s the deploy job runs the
 * migration. ALTER TABLE needs ACCESS EXCLUSIVE: it queues behind the report, and every later query queues behind it.
 * With lock_timeout (`timeout` s, 0 = off) it gives up after that long and retries 5 s later. CREATE INDEX takes SHARE
 * at once (compatible with the report) and blocks writes for its 20 s build. CREATE INDEX CONCURRENTLY blocks nothing,
 * scans twice (40 s) and cannot finish before the older report transaction ends. Build times are this example's.
 */
export function migrationRun(op: MigrationOp, report: number, timeout: number) {
  const blocks: Block[] = []
  let done = MIG_START, attempts = 1
  if (op === 'alter') {
    let t = MIG_START
    for (;;) {
      if (t >= report) { done = t; break }
      if (!timeout || t + timeout >= report) { blocks.push({ from: t, to: report, writesOnly: false, attempt: attempts, failed: false }); done = report; break }
      blocks.push({ from: t, to: t + timeout, writesOnly: false, attempt: attempts, failed: true })
      t += timeout + MIG_RETRY
      attempts++
    }
  } else if (op === 'index') {
    blocks.push({ from: MIG_START, to: MIG_START + MIG_BUILD, writesOnly: true, attempt: 1, failed: false })
    done = MIG_START + MIG_BUILD
  } else done = Math.max(MIG_START + 2 * MIG_BUILD, report)
  const queries = Array.from({ length: MIG_SECONDS * MIG_RATE }, (_, i) => {
    const t = i / MIG_RATE, write = i % 2 === 1
    const block = blocks.find((b) => t >= b.from && t < b.to && (!b.writesOnly || write))
    return { t, write, wait: block ? Math.round((block.to - t) * 10) / 10 : 0 }
  })
  const stalled = queries.filter((q) => q.wait > 0)
  const queue = Math.max(0, ...blocks.map((b) => queries.filter((q) => q.t >= b.from && q.t < b.to && (!b.writesOnly || q.write)).length))
  return { blocks, done, attempts, stalled: stalled.length, worst: Math.max(0, ...stalled.map((q) => q.wait)), queue, failures: blocks.filter((b) => b.failed).length }
}
function migParams(params: Params) {
  return [p(params, 'op', 'alter') as MigrationOp, p(params, 'report', 30), p(params, 'timeout', 0)] as const
}
const MIG_SQL: Record<MigrationOp, string> = { alter: 'ALTER TABLE', index: 'CREATE INDEX', concurrent: 'CREATE INDEX CONCURRENTLY' }
function migLeg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}
/** One simulated second per cycle (0.6 s on screen), then a pause before the minute repeats. */
function migrationCycle(round: number, ctx: SimContext) {
  const [op, report, timeout] = migParams(ctx.params)
  const run = migrationRun(op, report, timeout)
  const t = round % (MIG_SECONDS + 2)
  if (t >= MIG_SECONDS) return 1
  if (t === 0 && report > 0) {
    ctx.emit({ hops: ['report', 'pg'], color: COLORS.sync, tag: 'BEGIN; SELECT' })
    ctx.log('report', `BEGIN; SELECT sum(total) FROM orders ...  (runs ${report} s, holds ACCESS SHARE)`, 'info')
  }
  if (t === report && report > 0) ctx.emit({ hops: ['report', 'pg'], color: COLORS.sync, tag: 'COMMIT' })
  for (const b of run.blocks) {
    if (t === b.from) {
      ctx.emit({ hops: ['deploy', 'pg'], color: COLORS.request, tag: op === 'alter' ? 'ALTER' : 'CREATE INDEX' })
      ctx.log('deploy', `${MIG_SQL[op]} ...  attempt ${b.attempt}${timeout && op === 'alter' ? `  (lock_timeout = ${timeout}s)` : ''}`, 'info')
      if (op === 'alter' && b.from < report) ctx.log('pg', 'LOG:  process 4242 still waiting for AccessExclusiveLock on relation "orders" after 1000.000 ms', 'warn')
    }
    if (t === Math.ceil(b.to) && b.failed) {
      ctx.emit({ hops: ['pg', 'deploy'], color: COLORS.error, tag: 'lock timeout', reply: true })
      ctx.log('deploy', 'ERROR:  canceling statement due to lock timeout', 'err')
    }
  }
  if (op !== 'alter' && t === MIG_START && !run.blocks.length) {
    ctx.emit({ hops: ['deploy', 'pg'], color: COLORS.request, tag: 'CONCURRENTLY' })
    ctx.log('deploy', 'CREATE INDEX CONCURRENTLY orders_customer_idx ON orders (customer_id);', 'info')
  }
  if (t === run.done) {
    ctx.emit({ hops: ['pg', 'deploy'], color: COLORS.hit, tag: op === 'alter' ? 'ALTER TABLE' : 'CREATE INDEX', reply: true })
    ctx.log('deploy', `${MIG_SQL[op]} done at ${run.done} s`, 'ok')
  }
  // two of the API's ten queries this second, a SELECT and an UPDATE
  const there = migLeg(ctx, 'app', 'pg')
  for (const write of [false, true]) {
    const block = run.blocks.find((b) => t >= b.from && t < b.to && (!b.writesOnly || write))
    ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: t % 3 === 0 ? (write ? 'UPDATE' : 'SELECT') : undefined, delay: write ? 0.25 : 0, back: !block, backColor: COLORS.hit })
    if (block) ctx.emit({ hops: ['pg', 'app'], color: COLORS.miss, tag: t % 3 === 1 && write ? 'waiting' : undefined, reply: true, delay: (write ? 0.25 : 0) + there + 0.2 })
  }
  if (run.blocks.some((b) => t === b.from + 2 && b.to - b.from > 2)) ctx.log('app', `${op === 'index' ? 'UPDATE' : 'SELECT and UPDATE'} on orders waiting on Lock: relation  (${run.queue} queued at peak)`, 'err')
  return 0.6
}
function migrationStats(ctx: SimContext): Stat[] {
  const [op, report, timeout] = migParams(ctx.params)
  const run = migrationRun(op, report, timeout)
  return [
    { node: 'app', label: 'Stalled queries', value: String(run.stalled), num: run.stalled, tone: run.stalled ? 'bad' : 'good' },
    { node: 'app', label: 'Worst wait', value: `${run.worst} s`, num: run.worst },
    { node: 'pg', label: 'Lock queue peak', value: String(run.queue), num: run.queue },
    { node: 'deploy', label: 'Attempts', value: String(run.attempts), num: run.attempts },
    { node: 'deploy', label: 'Done at', value: `${run.done} s`, num: run.done },
    { node: 'report', label: 'Holds lock', value: `${report} s`, num: report },
  ]
}
function migrationConfig(ctx: SimContext): ConfigFile[] {
  const [op, report, timeout] = migParams(ctx.params)
  const run = migrationRun(op, report, timeout)
  const sql = op === 'alter' ? 'ALTER TABLE orders ADD COLUMN gift_note text;' : op === 'index' ? 'CREATE INDEX orders_customer_idx ON orders (customer_id);' : 'CREATE INDEX CONCURRENTLY orders_customer_idx\n  ON orders (customer_id);'
  return [
    { node: 'deploy', path: 'migrations/0042.sql', text: `${timeout ? `SET lock_timeout = '${timeout}s';\n` : '-- no lock_timeout: wait for the lock forever\n'}${sql}${timeout && op === 'alter' ? '\n-- the deploy job retries 5 s after a lock timeout' : ''}` },
    { node: 'pg', path: 'pg_stat_activity (at the worst moment)', text: `pid   wait           query\n3001                 SELECT sum(total) FROM orders ...\n${run.blocks.length ? `4242  ${op === 'alter' ? 'Lock:relation' : '             '}  ${op === 'alter' ? 'ALTER TABLE orders ...' : 'CREATE INDEX ...'}\n5101  Lock:relation  UPDATE orders SET ...  (+${run.queue - 1} more)` : '(no query waits on a lock)'}` },
  ]
}
interface MigrationState { signature: string; cursor: number; elapsed: number; next: number }
function migrationScenario(): Scenario<MigrationState> {
  return {
    init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
      state.elapsed += dt
      if (state.elapsed >= state.next) state.next = state.elapsed + migrationCycle(state.cursor++, ctx)
    },
    stats: (_state, ctx) => migrationStats(ctx),
    config: (_state, ctx) => migrationConfig(ctx),
  }
}

interface State { signature: string; timer: { t: number }; cursor: number }
export function postgresScenario(topic: PostgresTopic): Scenario<State> {
  if (topic === 'pg-use-migrations-without-downtime') return migrationScenario() as unknown as Scenario<State>
  return {
    init: () => ({ signature: '', timer: { t: 0 }, cursor: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (state.signature !== signature) { state.signature = signature; state.cursor = 0; state.timer.t = 0 }
      const result = postgresReading(topic, ctx.params)
      every(state.timer, ctx.traffic * 2, dt, () => {
        if (state.cursor >= result.trace.length) return
        const part = ['a', 'b', 'c'][state.cursor % 3]
        ctx.emit({ hops: ['client', 'control', part, 'result'], color: COLORS.request, tag: result.trace[state.cursor].slice(0, 60) })
        state.cursor++
      })
    },
    stats(_state, ctx): Stat[] {
      const result = postgresReading(topic, ctx.params)
      return [
        { node: 'result', label: result.label, value: String(result.value), num: result.value },
        { node: 'control', label: 'Model state', value: result.detail, failure: POSTGRES_TOPICS[topic] === 'backup' && !result.value ? 'Recovery target unreachable · ' + result.detail : undefined },
        { node: 'client', label: result.inputLabel, value: String(result.inputs), num: result.inputs },
      ]
    },
    config(_state, ctx) {
      const result = postgresReading(topic, ctx.params)
      return [{ node: 'control', path: '/example/postgresql-trace.txt', text: `Bounded teaching example, not a PostgreSQL server\n${Object.entries(ctx.params).map(([key, value]) => `${key}=${value}`).join('\n')}\n\n${result.trace.join('\n')}\n\n${result.label}=${result.value}` }]
    },
  }
}
