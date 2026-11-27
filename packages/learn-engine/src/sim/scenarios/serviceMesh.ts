import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Service discovery and service mesh: the shop's checkout service takes about 3 orders a second, and for each one
 * calls the inventory service (2 instances) and the payment service (2 instances of v1 and a v2 canary) at once.
 *
 * The truth: every instance has an IP address. "Instance churn" replaces instances (a deploy, a reschedule): the
 * old one deregisters from Consul, keeps serving for DRAIN seconds while it drains, then stops; its replacement
 * boots for BOOT seconds on a NEW address and registers. Churn never takes the last serving v1 or inventory instance,
 * and leaves the single canary alone.
 * A part the learner fails has crashed: its address is still there but refuses connections, until Consul's health
 * check (every CHECK s, critical after FALLS failures) marks it critical. A call to an address with nothing behind
 * it waits for the connect timeout (1 s in the app's HTTP client, 250 ms in Envoy); a refused one fails at once.
 *
 * Where the caller gets its addresses ("Discovery"):
 *   static    the list written into its config at deploy time. It never changes.
 *   dns       Consul DNS answers only passing instances, and the caller caches each answer for TTL seconds.
 *   registry  a blocking query on Consul's health API: the caller's list follows the catalog WATCH s later.
 *   mesh      the Envoy sidecar gets the same list pushed over xDS (PUSH s later), and adds what the app never had:
 *             retries to another host within a retry budget, outlier ejection after EJECT_AFTER failures in a row,
 *             mTLS on every call, and a weighted split for the payment canary. Each call pays two sidecar hops.
 * Without a mesh the caller balances by count, so the canary gets one call in three whatever the split says.
 * Discovery lag is how long after an address changed (stopped answering, or started) the caller's list caught up.
 * Latencies are those of the real system; the packets on the stage are slowed down to be seen.
 */
type Svc = 'inventory' | 'payment'
type Mode = 'static' | 'dns' | 'registry' | 'mesh'
const IDS = ['inv1', 'inv2', 'pay1', 'pay2', 'pay3'] as const
const SVC: Record<string, Svc> = { inv1: 'inventory', inv2: 'inventory', pay1: 'payment', pay2: 'payment', pay3: 'payment' }
const NAME: Record<string, string> = { inv1: 'inventory-1', inv2: 'inventory-2', pay1: 'payment-1', pay2: 'payment-2', pay3: 'payment-v2-1' }
/** Instances that stand in for each other. The single v2 canary is never replaced by churn. */
const GROUP: Record<string, string> = { inv1: 'inventory', inv2: 'inventory', pay1: 'payment-v1', pay2: 'payment-v1', pay3: 'payment-v2' }
const RPS = 3
const [CHECK, FALLS, FIRST_CHECK, WATCH, PUSH, TTL, DRAIN, BOOT] = [5, 2, 1, 1, 1, 30, 2, 3]
const [EJECT_AFTER, EJECT_FOR, TRIES] = [3, 30, 3]
const [APP_CONNECT_MS, ENVOY_CONNECT_MS] = [1000, 250]
const [FAST, LAG_WINDOW, P99_WINDOW, SHARE_WINDOW] = [2.5, 15, 10, 15]

interface Inst { id: string; ip: string; state: 'up' | 'draining' | 'starting'; until: number; nextIp: string; checkAt: number; fails: number; unregistered: boolean }
interface Entry { id: string; ip: string; passing: boolean }
interface Change { t: number; id: string; ip: string; gone: boolean; crash?: boolean; seen?: number }
interface Order { pending: number; failed: boolean; ms: number }
interface Call { order: Order; svc: Svc; id: string; ip: string; tried: string[]; ms: number; mtls: boolean }
interface S {
  acc: { t: number }; mode: Mode; hosts: number; nextChurn: number | null
  inst: Record<string, Inst>
  catalog: Record<string, Entry>; index: number
  view: { id: string; ip: string }[]; refreshAt: number | null; version: number
  dns: Partial<Record<Svc, { list: { id: string; ip: string }[]; expires: number }>>
  eject: Record<string, { fails: number; until: number }>
  changes: Change[]; down: Set<string>
  orders: { t: number; ms: number }[]; calls: { t: number; id: string; svc: Svc; mtls: boolean }[]; added: { t: number; ms: number }[]
  retried: number
  m: Record<'orders' | 'failed' | 'dead' | 'retries' | 'lookups', RateMeter>; served: Record<string, RateMeter>
}

const ip = (n: number) => `10.0.${n < 300 ? 1 : 2}.${(n % 250) + 2}`
const stamp = (t: number) => `2026-11-17T${clock(t)}.${String(Math.floor((t % 1) * 1000)).padStart(3, '0')}Z`
const serving = (s: S, ctx: SimContext, id: string, addr: string) => {
  const i = s.inst[id]
  return i.ip === addr && i.state !== 'starting' && !ctx.failed.has(id)
}
const passing = (s: S, svc?: Svc) => Object.values(s.catalog).filter((e) => e.passing && (!svc || SVC[e.id] === svc)).map(({ id, ip }) => ({ id, ip }))
const mode = (ctx: SimContext) => p(ctx.params, 'mode', 'static') as Mode

/** The addresses the caller would use for a service right now: its list, or for DNS its cache (or a fresh answer). */
function known(s: S, ctx: SimContext, svc: Svc) {
  if (s.mode !== 'dns') return s.view.filter((e) => SVC[e.id] === svc)
  const c = s.dns[svc]
  if (c && ctx.time < c.expires) return c.list
  return ctx.failed.has('consul') ? (c?.list ?? []) : passing(s, svc)
}

/** Consul's catalog changed: a blocking query (registry) or an xDS push (mesh) brings it to the caller shortly. */
function changed(s: S, ctx: SimContext) {
  s.index++
  if ((s.mode === 'registry' || s.mode === 'mesh') && s.refreshAt === null) s.refreshAt = ctx.time + (s.mode === 'mesh' ? PUSH : WATCH)
}
function note(s: S, ctx: SimContext, id: string, addr: string, gone: boolean, crash = false) {
  s.changes.push({ t: ctx.time, id, ip: addr, gone, crash })
  if (s.changes.length > 60) s.changes.shift()
}
function register(s: S, ctx: SimContext, i: Inst) {
  if (ctx.failed.has('consul')) return void (i.unregistered = true)
  i.unregistered = false
  s.catalog[i.id] = { id: i.id, ip: i.ip, passing: false }
  i.checkAt = ctx.time + FIRST_CHECK
  i.fails = 0
  changed(s, ctx)
  ctx.emit({ hops: [i.id, 'consul'], color: COLORS.write, speed: FAST, meta: { kind: 'reg' } })
  ctx.log('consul', `${stamp(ctx.time)} [INFO]  agent: Synced service: service=${NAME[i.id]} address=${i.ip}:8080`, 'info')
}

function start(s: S, ctx: SimContext, svc: Svc, order: Order) {
  const call: Call = { order, svc, id: '', ip: '', tried: [], ms: 0, mtls: s.mode === 'mesh' && p(ctx.params, 'mtls', true) }
  send(s, ctx, call)
}

/** Pick an instance and send one attempt of a call. */
function send(s: S, ctx: SimContext, call: Call) {
  const mesh = s.mode === 'mesh'
  if (mesh && ctx.failed.has('envoy')) {
    ctx.emit({ hops: ['checkout', 'envoy'], color: COLORS.error, speed: FAST, dropAt: 1, meta: { kind: 'nosidecar' } })
    ctx.log('checkout', `${clock(ctx.time)} Error: connect ECONNREFUSED 127.0.0.1:15001 (sidecar)`, 'err')
    return finish(s, ctx, call, false)
  }
  if (s.mode === 'dns') {
    const c = s.dns[call.svc]
    if (!c || ctx.time >= c.expires) {
      if (ctx.failed.has('consul')) {
        // The lookup fails. Most resolvers then have nothing to offer, unless they serve the expired answer.
        if (!c?.list.length) {
          ctx.log('checkout', `${clock(ctx.time)} Error: queryA ESERVFAIL ${call.svc}.service.consul`, 'err')
          return finish(s, ctx, call, false)
        }
      } else {
        s.dns[call.svc] = { list: passing(s, call.svc), expires: ctx.time + TTL }
        s.m.lookups.mark(ctx.time)
        ctx.emit({ hops: ['checkout', 'consul'], color: COLORS.dns, speed: FAST, back: true, backColor: COLORS.dns, meta: { kind: 'dns' } })
      }
    }
  }
  let list = known(s, ctx, call.svc)
  if (mesh) {
    const live = list.filter((e) => !((s.eject[e.id]?.until ?? 0) > ctx.time))
    if (live.length) list = live // all ejected: Envoy's panic mode uses them all
  }
  const fresh = list.filter((e) => !call.tried.includes(e.id))
  if (fresh.length) list = fresh
  if (!list.length) {
    ctx.log(mesh ? 'envoy' : 'checkout', mesh ? `[${stamp(ctx.time)}] "POST /v1/${call.svc} HTTP/2" 503 UH no_healthy_upstream` : `${clock(ctx.time)} Error: no address for ${call.svc}`, 'err')
    return finish(s, ctx, call, false)
  }
  // Without a mesh the client balances by count. Envoy follows the weights of the canary split.
  const weight = (id: string) => (mesh && call.svc === 'payment' ? (id === 'pay3' ? p(ctx.params, 'canary', 10) : 100 - p(ctx.params, 'canary', 10)) / (id === 'pay3' ? 1 : Math.max(1, list.filter((e) => e.id !== 'pay3').length)) : 1)
  const total = list.reduce((a, e) => a + weight(e.id), 0)
  let r = ctx.rand() * total
  const pick = list.find((e) => (r -= weight(e.id)) < 0) ?? list[list.length - 1]
  const retry = call.tried.length > 0
  call.id = pick.id
  call.ip = pick.ip
  call.tried.push(pick.id)
  const ok = serving(s, ctx, pick.id, pick.ip)
  const hops = mesh ? (retry ? ['envoy', pick.id] : ['checkout', 'envoy', pick.id]) : ['checkout', pick.id]
  s.calls.push({ t: ctx.time, id: pick.id, svc: call.svc, mtls: call.mtls })
  ctx.emit({
    hops, color: retry ? COLORS.miss : call.mtls ? COLORS.sync : COLORS.request, back: ok, backColor: COLORS.hit, speed: FAST,
    dropAt: ok ? undefined : hops.length - 1, meta: { kind: 'call', call },
  })
}

function finish(s: S, ctx: SimContext, call: Call, ok: boolean) {
  const o = call.order
  o.ms = Math.max(o.ms, call.ms)
  if (!ok) o.failed = true
  if (--o.pending > 0) return
  s.orders.push({ t: ctx.time, ms: o.ms })
  if (o.failed) s.m.failed.mark(ctx.time)
  ctx.emit({ hops: ['checkout', 'shoppers'], color: o.failed ? COLORS.error : COLORS.hit, speed: FAST, reply: true, meta: { kind: 'answer' } })
}

/** What one attempt cost: the service's own time, the network, and in a mesh two sidecar hops (with mTLS). */
function cost(s: S, ctx: SimContext, call: Call, ok: boolean, refused: boolean) {
  const mesh = s.mode === 'mesh'
  let side = 0
  if (mesh) {
    side = 2 * (0.35 + 0.4 * ctx.rand()) + (call.mtls ? 0.3 : 0)
    s.added.push({ t: ctx.time, ms: side })
  }
  if (!ok) return side + (refused ? 1 : mesh ? ENVOY_CONNECT_MS : APP_CONNECT_MS)
  const base = call.svc === 'inventory' ? 3 + 6 * ctx.rand() : 12 + 18 * ctx.rand()
  const tail = call.svc === 'payment' && ctx.rand() < 0.015 ? 40 + 40 * ctx.rand() : 0
  return base + tail + 0.5 + side
}

export const serviceMesh: Scenario<S> = {
  init(_scene, params) {
    const inst: Record<string, Inst> = {}
    const catalog: Record<string, Entry> = {}
    IDS.forEach((id, k) => {
      inst[id] = { id, ip: ip(11 + k), state: 'up', until: 0, nextIp: '', checkAt: 1 + k, fails: 0, unregistered: false }
      catalog[id] = { id, ip: inst[id].ip, passing: true }
    })
    const m = (params.mode as Mode) ?? 'static'
    return {
      acc: { t: 0 }, mode: m, nextChurn: null, hosts: 40, inst, catalog, index: 5,
      view: IDS.map((id) => ({ id, ip: inst[id].ip })), refreshAt: null, version: 1, dns: {}, eject: {},
      changes: [], down: new Set(), orders: [], calls: [], added: [], retried: 0,
      m: { orders: new RateMeter(), failed: new RateMeter(), dead: new RateMeter(), retries: new RateMeter(), lookups: new RateMeter() },
      served: Object.fromEntries(IDS.map((id) => [id, new RateMeter()])),
    }
  },

  tick(s, ctx, dt) {
    const now = ctx.time
    const m = mode(ctx)
    if (m !== s.mode) {
      // A redeploy of the checkout service with the new way of finding its dependencies.
      s.mode = m
      s.view = m === 'static' ? IDS.map((id) => ({ id, ip: s.inst[id].ip })) : passing(s)
      Object.assign(s, { dns: {}, eject: {}, refreshAt: null })
      if (m === 'mesh') s.version++
      ctx.log('checkout', `${clock(now)} restarted with discovery=${m}`, 'info')
    }

    // The learner crashes an instance, or brings it back.
    for (const id of IDS) {
      const isDown = ctx.failed.has(id)
      if (isDown === s.down.has(id)) continue
      if (isDown) {
        s.down.add(id)
        note(s, ctx, id, s.inst[id].ip, true, true)
        ctx.log(id, `${clock(now)} process exited (signal 9); ${s.inst[id].ip}:8080 refuses connections`, 'err')
      } else {
        s.down.delete(id)
        if (s.inst[id].state !== 'starting') note(s, ctx, id, s.inst[id].ip, false)
        ctx.log(id, `${clock(now)} restarted, listening on ${s.inst[id].ip}:8080`, 'ok')
      }
    }

    // Churn: one instance at a time is replaced, never the last one serving its group (a rolling replacement).
    // Replacements come churn times a minute on average, each 0.5 to 1.5 gaps after the one before.
    const churn = p(ctx.params, 'churn', 0)
    if (churn <= 0) s.nextChurn = null
    else if (s.nextChurn === null) s.nextChurn = now + (60 / churn) * (0.5 + ctx.rand())
    if (s.nextChurn !== null && now >= s.nextChurn) {
      s.nextChurn = now + (60 / churn) * (0.5 + ctx.rand())
      const serves = (id: string) => s.inst[id].state === 'up' && !ctx.failed.has(id)
      const pool = IDS.filter((id) => serves(id) && IDS.filter((o) => o !== id && GROUP[o] === GROUP[id] && serves(o)).length >= 1)
      const i = pool.length ? s.inst[pool[Math.floor(ctx.rand() * pool.length)]] : undefined
      if (i) {
        Object.assign(i, { state: 'draining', until: now + DRAIN, nextIp: ip(s.hosts++ + 20) })
        if (s.catalog[i.id] && !ctx.failed.has('consul')) {
          delete s.catalog[i.id]
          changed(s, ctx)
          ctx.log('consul', `${stamp(now)} [INFO]  agent: Deregistered service: service=${NAME[i.id]}`, 'info')
        }
        note(s, ctx, i.id, i.ip, true)
        ctx.log(i.id, `${clock(now)} SIGTERM received: deregistered, draining for ${DRAIN}s`, 'warn')
      }
    }

    for (const id of IDS) {
      const i = s.inst[id]
      if (i.state === 'draining' && now >= i.until) {
        ctx.log(id, `${clock(now)} drained, exited. Replacement booting on ${i.nextIp}`, 'info')
        Object.assign(i, { state: 'starting', until: now + BOOT, ip: i.nextIp })
      } else if (i.state === 'starting' && now >= i.until) {
        i.state = 'up'
        if (ctx.failed.has(id)) {
          // The replacement crashed while booting: it never registers until it is back.
          i.unregistered = true
          ctx.log(id, `${clock(now)} exited during startup on ${i.ip}`, 'err')
        } else {
          note(s, ctx, id, i.ip, false)
          ctx.log(id, `${clock(now)} listening on ${i.ip}:8080`, 'ok')
          register(s, ctx, i)
        }
      }
      if (i.unregistered && i.state === 'up' && !ctx.failed.has(id)) register(s, ctx, i)
      // Consul's health check: an HTTP GET /health every CHECK s, run by the agent next to the instance.
      const entry = s.catalog[id]
      if (!entry || now < i.checkAt || ctx.failed.has('consul')) continue
      i.checkAt = now + CHECK
      const ok = serving(s, ctx, id, entry.ip)
      ctx.emit({ hops: ['consul', id], color: COLORS.write, speed: FAST * 1.5, back: ok, backColor: COLORS.write, dropAt: ok ? undefined : 1, meta: { kind: 'check' } })
      if (ok) {
        i.fails = 0
        if (!entry.passing) {
          entry.passing = true
          changed(s, ctx)
          ctx.log('consul', `${stamp(now)} [INFO]  agent: Check is now passing: check=service:${NAME[id]}`, 'ok')
        }
      } else if (++i.fails >= FALLS && entry.passing) {
        entry.passing = false
        changed(s, ctx)
        ctx.log('consul', `${stamp(now)} [WARN]  agent: Check is now critical: check=service:${NAME[id]}`, 'warn')
      }
    }

    // The blocking query returns, or the xDS push arrives: the caller's list is the catalog again.
    if (s.refreshAt !== null && now >= s.refreshAt) {
      s.refreshAt = null
      if (s.mode === 'registry' || s.mode === 'mesh') {
        s.view = passing(s)
        if (s.mode === 'mesh') {
          s.version++
          if (!ctx.failed.has('envoy')) {
            ctx.emit({ hops: ['consul', 'envoy'], color: COLORS.dns, speed: FAST, meta: { kind: 'xds' } })
            ctx.log('envoy', `[${stamp(now)}][info][upstream] cds: added/updated 2 cluster(s), version_info=${s.version}`, 'info')
          }
        } else ctx.emit({ hops: ['consul', 'checkout'], color: COLORS.dns, speed: FAST, meta: { kind: 'watch' } })
      }
    }

    every(s.acc, RPS * ctx.traffic, dt, () => ctx.emit({ hops: ['shoppers', 'checkout'], color: COLORS.request, speed: FAST, meta: { kind: 'order' } }))

    // Discovery lag: an open change is caught up once the caller's list agrees with it.
    for (const c of s.changes) {
      if (c.seen !== undefined) continue
      // Caught up, or no longer true: a crashed process is back, or a new address is already gone again.
      const has = known(s, ctx, SVC[c.id]).some((e) => e.id === c.id && e.ip === c.ip)
      const answers = serving(s, ctx, c.id, c.ip)
      if (c.gone ? !has || (c.crash && answers) : has || !answers) c.seen = now
    }
    s.changes = s.changes.filter((c) => c.seen === undefined || now - c.seen <= LAG_WINDOW)
    s.orders = s.orders.filter((o) => now - o.t <= P99_WINDOW)
    s.calls = s.calls.filter((c) => now - c.t <= SHARE_WINDOW)
    s.added = s.added.filter((a) => now - a.t <= P99_WINDOW)
  },

  onArrive(s, trip, ctx, dropped) {
    const meta = trip.meta ?? {}
    if (meta.kind === 'order') {
      s.m.orders.mark(ctx.time)
      const order: Order = { pending: 2, failed: false, ms: 0 }
      start(s, ctx, 'inventory', order)
      start(s, ctx, 'payment', order)
      return
    }
    if (meta.kind !== 'call') return
    const call = meta.call as Call
    const mesh = s.mode === 'mesh'
    if (!dropped) {
      call.ms += cost(s, ctx, call, true, false)
      s.served[call.id].mark(ctx.time)
      if (s.eject[call.id]) s.eject[call.id].fails = 0
      return
    }
    // Nothing answers at that address: a stale one (connect timeout), or a crashed process (refused).
    const refused = s.inst[call.id].ip === call.ip
    call.ms += cost(s, ctx, call, false, refused)
    s.m.dead.mark(ctx.time)
    const why = refused ? 'ECONNREFUSED' : 'ETIMEDOUT'
    if (!mesh) ctx.log('checkout', `${clock(ctx.time)} Error: connect ${why} ${call.ip}:8080 (${call.svc})`, 'err')
    if (!mesh) return finish(s, ctx, call, false)
    ctx.log('envoy', `[${stamp(ctx.time)}] "POST /v1/${call.svc} HTTP/2" 503 UF upstream=${call.ip}:8080 ${why.toLowerCase()}`, 'warn')
    const e = (s.eject[call.id] ??= { fails: 0, until: 0 })
    if (++e.fails >= EJECT_AFTER && e.until <= ctx.time) {
      const ejected = IDS.filter((id) => SVC[id] === call.svc && (s.eject[id]?.until ?? 0) > ctx.time).length
      const hosts = IDS.filter((id) => SVC[id] === call.svc).length
      if (ejected < Math.max(1, Math.floor(hosts / 2))) {
        e.until = ctx.time + EJECT_FOR
        e.fails = 0
        ctx.log('envoy', `[${stamp(ctx.time)}][info][upstream] outlier: ejecting ${call.ip}:8080 from ${call.svc}: consecutive_gateway_failure, for ${EJECT_FOR}s`, 'warn')
      }
    }
    // Retry on another host, if the budget allows: retries may add at most budget % to the calls.
    const budget = p(ctx.params, 'budget', 20) / 100
    const calls = s.calls.filter((c) => ctx.time - c.t <= 3).length
    if (budget > 0 && call.tried.length < TRIES && s.m.retries.count(ctx.time) < Math.max(1, budget * calls)) {
      s.m.retries.mark(ctx.time)
      s.retried++
      return send(s, ctx, call)
    }
    finish(s, ctx, call, false)
  },

  onReturn(s, trip, ctx) {
    if (trip.meta?.kind === 'call') finish(s, ctx, trip.meta.call as Call, true)
  },

  stats(s, ctx) {
    const now = ctx.time
    const mesh = s.mode === 'mesh'
    const rate = (k: keyof S['m']) => s.m[k].rate(now)
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    const p99 = (xs: number[]) => {
      if (!xs.length) return 0
      const sorted = [...xs].sort((a, b) => a - b)
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))]
    }
    const orderP99 = Math.round(p99(s.orders.map((o) => o.ms)))
    const added = p99(s.added.map((a) => a.ms))
    const recent = s.changes.filter((c) => c.seen === undefined || now - c.seen <= LAG_WINDOW)
    const lag = recent.length ? recent.reduce((a, c) => a + ((c.seen ?? now) - c.t), 0) / recent.length : 0
    const plain = s.calls.filter((c) => now - c.t <= P99_WINDOW)
    const plainPct = plain.length ? Math.round((100 * plain.filter((c) => !c.mtls).length) / plain.length) : 0
    const pays = s.calls.filter((c) => c.svc === 'payment')
    const canary = pays.length ? Math.round((100 * pays.filter((c) => c.id === 'pay3').length) / pays.length) : 0
    const healthy = Object.values(s.catalog).filter((e) => e.passing).length
    const ejected = IDS.filter((id) => (s.eject[id]?.until ?? 0) > now && s.view.some((e) => e.id === id)).length
    const status = (id: string) => {
      const i = s.inst[id]
      if (ctx.failed.has(id)) return 'crashed'
      return i.state === 'starting' ? 'booting' : i.state
    }
    return [
      perSec('checkout', 'Orders / s', rate('orders')),
      perSec('checkout', 'Failed orders / s', rate('failed'), true),
      { node: 'checkout', label: 'Order p99', value: s.orders.length ? `${orderP99} ms` : '–', num: orderP99, tone: orderP99 > 500 ? 'bad' : undefined },
      perSec('checkout', 'Dead-address calls / s', rate('dead'), true),
      { node: 'checkout', label: 'Plaintext calls', value: `${plainPct}%`, num: plainPct, tone: plainPct > 0 ? 'bad' : 'good' },
      { node: 'consul', label: 'Healthy instances', value: `${healthy} of 5`, num: healthy, tone: healthy < 5 ? 'bad' : undefined },
      { node: 'consul', label: 'Discovery lag', value: `${num(lag)} s`, num: Math.round(lag * 10) / 10, tone: lag > 5 ? 'bad' : undefined },
      { node: 'consul', label: 'Catalog index', value: String(s.index), num: s.index },
      perSec('consul', 'DNS lookups / s', rate('lookups')),
      { node: 'envoy', label: 'Added by sidecars', value: mesh && s.added.length ? `${num(added, 1)} ms` : '–', num: mesh ? Math.round(added * 10) / 10 : 0 },
      perSec('envoy', 'Retries / s', rate('retries')),
      { node: 'envoy', label: 'Retried calls', value: String(s.retried), num: s.retried },
      { node: 'envoy', label: 'Hosts ejected', value: String(ejected), num: ejected, tone: ejected > 0 ? 'bad' : undefined },
      { node: 'envoy', label: 'Config version', value: mesh ? `v${s.version}` : '–', num: mesh ? s.version : 0 },
      ...IDS.flatMap((id): Stat[] => [
        perSec(id, 'Calls / s', s.served[id].rate(now)),
        { node: id, label: 'Status', value: status(id), tone: ctx.failed.has(id) ? 'bad' : undefined },
      ]),
      { node: 'pay3', label: 'Canary share', value: `${canary}%`, num: canary },
    ]
  },

  config(s, ctx) {
    const files: ConfigFile[] = []
    const m = s.mode
    const list = (svc: Svc) => s.view.filter((e) => SVC[e.id] === svc).map((e) => `    - http://${e.ip}:8080`).join('\n')
    if (m === 'static')
      files.push({ node: 'checkout', path: '/srv/checkout/config/upstreams.yaml', text: `# Written at deploy time. Nothing updates it.\ninventory:\n  endpoints:\n${list('inventory')}\npayment:\n  endpoints:\n${list('payment')}\nhttp:\n  connectTimeoutMs: ${APP_CONNECT_MS}\n  retries: 0\n` })
    else if (m === 'dns')
      files.push({ node: 'checkout', path: '/srv/checkout/config/upstreams.yaml', text: `# Resolved through Consul DNS; answers are cached for their TTL.\ninventory:\n  url: http://inventory.service.consul:8080\npayment:\n  url: http://payment.service.consul:8080\nresolver:\n  servers: [127.0.0.1:8600]\n  cacheTtlSeconds: ${TTL}   # from the answer\nhttp:\n  connectTimeoutMs: ${APP_CONNECT_MS}\n  retries: 0\n` })
    else if (m === 'registry')
      files.push({ node: 'checkout', path: '/srv/checkout/config/upstreams.yaml', text: `# Client-side discovery: a blocking query per service.\ninventory:\n  watch: /v1/health/service/inventory?passing&index=${s.index}\npayment:\n  watch: /v1/health/service/payment?passing&index=${s.index}\nbalancer: round-robin\nhttp:\n  connectTimeoutMs: ${APP_CONNECT_MS}\n  retries: 0\n` })
    else
      files.push({ node: 'checkout', path: '/srv/checkout/config/upstreams.yaml', text: `# Mesh: the app calls its sidecar on localhost.\ninventory:\n  url: http://127.0.0.1:9191\npayment:\n  url: http://127.0.0.1:9192\nhttp:\n  retries: 0   # the sidecar retries\n` })
    files.push({
      node: 'consul',
      path: '/etc/consul.d/inventory.hcl',
      text: `service {\n  name = "inventory"\n  port = 8080\n  check {\n    http     = "http://localhost:8080/health"\n    interval = "${CHECK}s"\n    timeout  = "1s"\n    failures_before_critical = ${FALLS}\n  }\n${m === 'mesh' ? '  connect { sidecar_service {} }\n' : ''}}\n\n# /etc/consul.d/dns.hcl\ndns_config {\n  only_passing = true\n  service_ttl { "*" = "${TTL}s" }\n}\n`,
    })
    if (m === 'mesh') {
      const canary = p(ctx.params, 'canary', 10)
      const budget = p(ctx.params, 'budget', 20)
      const tls = p(ctx.params, 'mtls', true)
      files.push({
        node: 'envoy',
        path: '/etc/envoy/clusters.yaml',
        text: `# Pushed by the control plane over xDS, version ${s.version}\nclusters:\n- name: payment\n  connect_timeout: ${ENVOY_CONNECT_MS / 1000}s\n  outlier_detection:\n    consecutive_gateway_failure: ${EJECT_AFTER}\n    base_ejection_time: ${EJECT_FOR}s\n    max_ejection_percent: 50\n${tls ? '  transport_socket:\n    name: tls   # mTLS, cert for spiffe://shop/ns/default/dc/dc1/svc/checkout\n' : '  # no transport_socket: plain text\n'}routes:\n- match: { prefix: /v1/payment }\n  route:\n    weighted_clusters:\n      clusters:\n      - { name: payment-v1, weight: ${100 - canary} }\n      - { name: payment-v2, weight: ${canary} }\n    timeout: 2s\n    retry_policy:\n      retry_on: connect-failure,refused-stream,unavailable\n      num_retries: ${budget > 0 ? TRIES - 1 : 0}\n      retry_host_predicate: [{ name: envoy.retry_host_predicates.previous_hosts }]\n${budget > 0 ? `      retry_budget: { budget_percent: { value: ${budget} } }\n` : ''}`,
      })
    } else files.push({ node: 'envoy', path: '/etc/envoy/clusters.yaml', text: `# No sidecar is injected in "${m}" mode.\n# The checkout service opens its own connections\n# to the addresses it found, in plain text.\n` })
    return files
  },

  onCommand(s, id, ctx) {
    if (id === 'dig') {
      if (ctx.failed.has('consul')) {
        ctx.print(';; communications error to 127.0.0.1#8600: connection refused', 'err')
        ctx.print(';; no servers could be reached', 'err')
        return
      }
      const list = passing(s, 'payment')
      if (!list.length) ctx.print('; no answer: no passing payment instance', 'warn')
      for (const e of list) ctx.print(`payment.service.consul.\t${TTL}\tIN\tA\t${e.ip}`, 'info')
      const cached = s.dns.payment
      if (s.mode === 'dns' && cached) {
        const left = Math.max(0, Math.round(cached.expires - ctx.time))
        ctx.print(`# the checkout service's cache, ${left} s left: ${cached.list.map((e) => e.ip).join(', ') || 'empty'}`, 'info')
        const stale = cached.list.filter((e) => !serving(s, ctx, e.id, e.ip))
        if (stale.length) ctx.print(`# in the cache but not answering: ${stale.map((e) => e.ip).join(', ')}`, 'err')
      } else ctx.print(`# Consul answers only passing instances (only_passing = true), cached for ${TTL} s`, 'info')
    } else if (id === 'health') {
      if (ctx.failed.has('consul')) return void ctx.print('curl: (7) Failed to connect to localhost port 8500: Connection refused', 'err')
      const list = passing(s, 'inventory')
      if (!list.length) ctx.print('(empty: no passing inventory instance)', 'warn')
      for (const e of list) ctx.print(e.ip, 'info')
      const critical = Object.values(s.catalog).filter((e) => SVC[e.id] === 'inventory' && !e.passing)
      for (const e of critical) ctx.print(`# ${e.ip} is registered but critical, so ?passing leaves it out`, 'warn')
      ctx.print(`# X-Consul-Index: ${s.index}`, 'info')
    } else if (id === 'clusters') {
      if (s.mode !== 'mesh') {
        ctx.print('curl: (7) Failed to connect to localhost port 19000: Connection refused', 'err')
        ctx.print(`# No sidecar in "${s.mode}" mode. Set Discovery to the service mesh.`, 'info')
        return
      }
      if (ctx.failed.has('envoy')) return void ctx.print('curl: (7) Failed to connect to localhost port 19000: Connection refused', 'err')
      for (const e of s.view) {
        const svc = SVC[e.id] === 'payment' ? (e.id === 'pay3' ? 'payment-v2' : 'payment-v1') : 'inventory'
        const ej = (s.eject[e.id]?.until ?? 0) > ctx.time
        ctx.print(`${svc}::${e.ip}:8080::health_flags::${ej ? '/failed_outlier_check' : 'healthy'}`, ej ? 'err' : 'info')
        ctx.print(`${svc}::${e.ip}:8080::cx_active::${Math.round(s.served[e.id].rate(ctx.time) * 2)}`, 'info')
      }
      ctx.print(`# config version ${s.version}, pushed by the control plane`, 'info')
    }
  },
}
