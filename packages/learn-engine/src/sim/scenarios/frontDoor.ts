import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'

export const FRONT_DOOR_TOPICS = ['reverse-proxy', 'sticky-sessions', 'api-keys-signing', 'graceful-shutdown', 'feature-flags'] as const
export type FrontDoorTopic = typeof FRONT_DOOR_TOPICS[number]
const WORKERS = ['web1', 'web2', 'web3']
const PROXY_PATHS = ['/api/orders', '/api/cart', '/assets/app.js', '/']

/**
 * NGINX prefix locations: /api/ goes to the orders API, /assets/ to a MinIO bucket, everything else to the web app.
 * `proxy_pass http://orders_api/;` (a URI, the trailing slash) replaces the matched /api/ prefix with /; without it
 * the original path is passed on unchanged. The assets location always names a URI, so /assets/ becomes /shop-assets/.
 */
export function proxyRequests(rewrite: boolean, apiUp: boolean, failed: ReadonlySet<string> = new Set()) {
  return PROXY_PATHS.map((path) => {
    const target = path.startsWith('/api/') ? 'api' : path.startsWith('/assets/') ? 'assets' : 'web'
    const forwarded = target === 'api' ? (rewrite ? path.slice(4) : path) : target === 'assets' ? `/shop-assets/${path.slice(8)}` : path
    const endpointExists = target !== 'api' || ['/orders', '/cart'].includes(forwarded)
    const available = !failed.has(target) && (target !== 'api' || apiUp)
    return { path, target, forwarded, status: !available ? 502 : endpointExists ? 200 : 404 }
  })
}

/** Seconds a packet takes along one edge of the scene at normal speed. */
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((node) => node.id === from)?.pos, b = ctx.scene.nodes.find((node) => node.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

const UPSTREAM_ADDR: Record<string, string> = { api: '10.0.1.5:8080', assets: '10.0.1.7:9000', web: '10.0.1.9:3000' }

/** One round of the four requests through NGINX, as its access and error logs record them. */
function proxyCycle(k: number, ctx: SimContext) {
  const requests = proxyRequests(p(ctx.params, 'rewrite', true), p(ctx.params, 'apiUp', true), ctx.failed)
  const gap = 3.2, inbound = leg(ctx, 'browser', 'nginx')
  let end = 0
  requests.forEach((request, i) => {
    const at = i * gap, out = at + inbound + 0.1, up = leg(ctx, 'nginx', request.target)
    const color = request.status === 200 ? COLORS.hit : request.status === 404 ? COLORS.miss : COLORS.error
    ctx.emit({ hops: ['browser', 'nginx'], color: COLORS.request, tag: `GET ${request.path}`, delay: at })
    if (request.status === 502) {
      ctx.emit({ hops: ['nginx', request.target], color: COLORS.request, tag: request.forwarded, delay: out, dropAt: 1, dropTag: 'refused' })
      ctx.emit({ hops: ['nginx', 'browser'], color: COLORS.error, tag: '502', reply: true, delay: out + up + 0.2 })
      end = out + up + 0.2 + inbound
    } else {
      ctx.emit({ hops: ['nginx', request.target], color: COLORS.request, tag: request.forwarded, delay: out, back: true, backColor: color, backTag: String(request.status) })
      ctx.emit({ hops: ['nginx', 'browser'], color, tag: String(request.status), reply: true, delay: out + 2 * up + 0.1 })
      end = out + 2 * up + 0.1 + inbound
    }
    const second = String((k * 16 + i * 3) % 60).padStart(2, '0')
    if (request.status === 502) {
      ctx.log('nginx', `2026/11/23 10:15:${second} [error] 31#31: *${812 + k * 4 + i} connect() failed (111: Connection refused) while connecting to upstream, request: "GET ${request.path} HTTP/1.1", upstream: "http://${UPSTREAM_ADDR[request.target]}${request.forwarded}"`, 'err')
    }
    ctx.log('nginx', `203.0.113.7 "GET ${request.path} HTTP/1.1" ${request.status} upstream=${UPSTREAM_ADDR[request.target]}`, request.status === 200 ? 'info' : request.status === 404 ? 'warn' : 'err')
    if (request.target === 'api' && request.status !== 502) ctx.log('api', `"GET ${request.forwarded}" ${request.status} ${request.status === 404 ? 'no route' : '3ms'}`, request.status === 200 ? 'ok' : 'warn')
  })
  return end + 2
}

/**
 * HAProxy in front of three Node.js servers. A login on web1 created the session before these six reads. With cookie
 * persistence (cookie SERVERID insert) every read carries SERVERID=web1 back to web1; without it, roundrobin spreads
 * them. If web1 is down, option redispatch sends the read to the first live server. The session is found only where it
 * is stored: in web1's memory, or in Redis that every server reads.
 */
export function sessionReads(sticky: boolean, shared: boolean, ownerDown: boolean, failed: ReadonlySet<string> = new Set()) {
  const live = WORKERS.filter((node) => !failed.has(node) && !(ownerDown && node === 'web1'))
  return Array.from({ length: 6 }, (_, index) => {
    const preferred = sticky ? 'web1' : WORKERS[(index + 1) % WORKERS.length]
    const target = live.includes(preferred) ? preferred : live[0]
    return { target, found: Boolean(target) && (shared ? !failed.has('redis') : target === 'web1') }
  })
}

/** One login, then six cart reads, as HAProxy and the Node.js servers log them. */
function stickyCycle(k: number, ctx: SimContext) {
  const sticky = p(ctx.params, 'sticky', false), shared = p(ctx.params, 'shared', false), ownerDown = p(ctx.params, 'ownerDown', false)
  const reads = sessionReads(sticky, shared, ownerDown, ctx.failed)
  const sid = `sess:${(0x9f2c + k * 977).toString(16)}`
  const front = leg(ctx, 'shopper', 'haproxy')
  let at = 0
  if (!ownerDown && !ctx.failed.has('web1')) {
    ctx.emit({ hops: ['shopper', 'haproxy', 'web1'], color: COLORS.request, tag: 'POST /login', back: true, backColor: COLORS.hit, backTag: sticky ? 'SERVERID=web1' : 'Set-Cookie' })
    if (shared) ctx.emit({ hops: ['web1', 'redis'], color: COLORS.sync, tag: `SET ${sid}`, delay: front + leg(ctx, 'haproxy', 'web1') + 0.1, speed: 1.6 })
    ctx.log('haproxy', `web/web1 "POST /login HTTP/1.1" 302 ${sticky ? '--NI' : '----'}`, 'info')
    ctx.log('web1', `POST /login 302 session ${sid.slice(5)} stored in ${shared ? 'redis' : 'MemoryStore'}`, 'ok')
    at = 2 * (front + leg(ctx, 'haproxy', 'web1')) + 0.8
  } else {
    ctx.log('haproxy', 'Server web/web1 is DOWN, reason: Layer4 connection problem, info: "Connection refused"', 'err')
  }
  reads.forEach((read, i) => {
    const delay = at + i * 2.4
    if (!read.target) {
      ctx.emit({ hops: ['shopper', 'haproxy'], color: COLORS.request, tag: 'GET /cart', delay, dropAt: 1, dropTag: '503' })
      ctx.log('haproxy', 'web/<NOSRV> "GET /cart HTTP/1.1" 503', 'err')
      return
    }
    const to = leg(ctx, 'haproxy', read.target)
    ctx.emit({ hops: ['shopper', 'haproxy', read.target], color: COLORS.request, tag: i === 0 || !sticky ? 'GET /cart' : undefined, delay })
    let answer = delay + front + to + 0.1
    if (shared && !ctx.failed.has('redis')) {
      ctx.emit({ hops: [read.target, 'redis'], color: COLORS.sync, delay: answer, speed: 2.5, back: true, backColor: COLORS.sync })
      answer += (2 * leg(ctx, read.target, 'redis')) / 2.5 + 0.1
    }
    ctx.emit({ hops: [read.target, 'haproxy', 'shopper'], color: read.found ? COLORS.hit : COLORS.error, tag: read.found ? '200' : '302 /login', tagTone: read.found ? 'ok' : 'err', reply: true, delay: answer })
    const redispatched = sticky && read.target !== 'web1' && i === 0
    ctx.log('haproxy', `web/${read.target} "GET /cart HTTP/1.1" ${read.found ? 200 : 302} ${sticky ? (redispatched ? '--DI' : '--VN') : '----'}`, read.found ? 'info' : 'warn')
    if (!read.found) ctx.log(read.target, `GET /cart 302 -> /login: no session ${sid.slice(5)} in this process`, 'warn')
  })
  return at + 6 * 2.4 + 2 * front + (shared ? 8 : 4)
}

/**
 * The gateway's checks on an RFC 9421 signed request, in the order it runs them: look the key id up (revoked: 401),
 * recompute the HMAC over the signature base (mismatch: 401), check `created` is no more than 300 s old and not in the
 * future (401), record the nonce with SET NX (already there: a replay, 401), then check the key's scopes (403).
 * `stage` is the last part the request reached: keys, gateway, nonces or orders.
 */
export function signedRequestDecision(keyActive: boolean, signatureValid: boolean, age: number, nonceUsed: boolean, writeScope: boolean) {
  if (!keyActive) return { accepted: false, status: '401 key revoked', stage: 'keys' }
  if (!signatureValid) return { accepted: false, status: '401 signature mismatch', stage: 'gateway' }
  if (age < 0 || age > 300) return { accepted: false, status: '401 created outside window', stage: 'gateway' }
  if (nonceUsed) return { accepted: false, status: '401 nonce already seen', stage: 'nonces' }
  if (!writeScope) return { accepted: false, status: '403 orders:write required', stage: 'nonces' }
  return { accepted: true, status: '201 created', stage: 'orders' }
}

/** One signed POST /orders from a partner, checked by the gateway against Postgres (keys) and Redis (nonces). */
function signedCycle(k: number, ctx: SimContext) {
  const keyActive = p(ctx.params, 'keyActive', true), valid = p(ctx.params, 'signature', true), age = p(ctx.params, 'age', 120)
  const used = p(ctx.params, 'nonceUsed', false), scope = p(ctx.params, 'writeScope', true)
  const decision = signedRequestDecision(keyActive, valid, age, used, scope)
  const code = decision.status.slice(0, 3)
  const nonce = used ? 'q9x4m2c8va' : `n${(0x5f3a1 + k * 7919).toString(36)}`
  const front = leg(ctx, 'partner', 'gateway')
  let t = front + 0.1
  const refuse = (at: number) => ctx.emit({ hops: ['gateway', 'partner'], color: COLORS.error, tag: code, tagTone: 'err', reply: true, delay: at })
  ctx.emit({ hops: ['partner', 'gateway'], color: COLORS.request, tag: 'POST /orders' })
  ctx.emit({ hops: ['gateway', 'keys'], color: COLORS.request, tag: 'keyid ak_7Q', delay: t, back: true, backColor: keyActive ? COLORS.hit : COLORS.error, backTag: keyActive ? 'active' : 'revoked' })
  t += 2 * leg(ctx, 'gateway', 'keys') + 0.2
  const log = (tone: 'ok' | 'warn' | 'err') => ctx.log('gateway', `POST /orders ${decision.status} keyid=ak_7Q age=${age}s nonce=${nonce}`, tone)
  if (decision.stage === 'keys' || decision.stage === 'gateway') {
    refuse(t + (decision.stage === 'gateway' ? 0.6 : 0))
    log('err')
    return t + front + 4
  }
  ctx.emit({ hops: ['gateway', 'nonces'], color: COLORS.request, tag: 'SET NX', delay: t + 0.4, back: true, backColor: used ? COLORS.error : COLORS.hit, backTag: used ? '(nil)' : 'OK' })
  ctx.log('nonces', `SET nonce:ak_7Q:${nonce} 1 NX EX 300 -> ${used ? '(nil): replay' : 'OK'}`, used ? 'warn' : 'info')
  t += 0.4 + 2 * leg(ctx, 'gateway', 'nonces') + 0.2
  if (!decision.accepted) {
    refuse(t)
    log(code === '403' ? 'warn' : 'err')
    return t + front + 4
  }
  ctx.emit({ hops: ['gateway', 'orders'], color: COLORS.request, tag: 'POST /orders', delay: t, back: true, backColor: COLORS.hit, backTag: '201' })
  t += 2 * leg(ctx, 'gateway', 'orders') + 0.1
  ctx.emit({ hops: ['gateway', 'partner'], color: COLORS.hit, tag: '201', tagTone: 'ok', reply: true, delay: t })
  ctx.log('orders', `order ${5100 + k} created for partner ak_7Q`, 'ok')
  log('ok')
  return t + front + 3
}

/**
 * Deleting one pod of a Kubernetes Deployment behind Envoy. At t = 0 four requests are in flight on the old pod with
 * 1, 2, 4 and 8 s of work left. The kubelet runs the preStop hook (a sleep), then sends SIGTERM; the Go server's
 * Shutdown closes its listener and waits for in-flight requests. Envoy keeps sending one new request a second to the old
 * pod until the EndpointSlice change reaches it (`propagation`). A request that arrives after SIGTERM is refused; one
 * still running when terminationGracePeriodSeconds runs out is cut off by SIGKILL. Each accepted request takes 2 s.
 */
export function drainPlan(grace: number, preStop: number, propagation: number) {
  const sigterm = Math.min(preStop, grace)
  const jobs: { id: string; arrival: number; finish: number; outcome: 'completed' | 'refused' | 'killed' }[] = []
  for (const [index, finish] of [1, 2, 4, 8].entries()) jobs.push({ id: `inflight-${index + 1}`, arrival: 0, finish, outcome: finish <= grace ? 'completed' : 'killed' })
  for (let arrival = 1; arrival <= propagation; arrival++) {
    const refused = arrival > sigterm || arrival >= grace
    jobs.push({ id: `late-${arrival}`, arrival, finish: arrival + 2, outcome: refused ? 'refused' : arrival + 2 <= grace ? 'completed' : 'killed' })
  }
  const count = (outcome: string) => jobs.filter((job) => job.outcome === outcome).length
  const exit = Math.max(sigterm, ...jobs.filter((job) => job.outcome === 'completed').map((job) => job.finish))
  return { jobs, sigterm, refused: count('refused'), killed: count('killed'), completed: count('completed'), failed: count('refused') + count('killed'), exitAt: count('killed') ? grace : Math.min(exit, grace) }
}

/** Seconds of normal traffic shown before the pod is deleted in each loop of the graceful-shutdown animation. */
const LEAD = 3

/** One pod deletion, in real seconds from `kubectl delete pod`, as Kubernetes, Envoy and the Go server log it. */
function drainCycle(_k: number, ctx: SimContext) {
  const grace = p(ctx.params, 'grace', 5), preStop = p(ctx.params, 'preStop', 0), propagation = p(ctx.params, 'propagation', 2)
  const plan = drainPlan(grace, preStop, propagation)
  const front = leg(ctx, 'users', 'envoy'), toOld = leg(ctx, 'envoy', 'old')
  const reach = front + toOld
  for (const job of plan.jobs) {
    const sent = LEAD + job.arrival - (job.arrival === 0 ? reach : 0)
    const out = job.arrival === 0 ? Math.max(0, sent - 0.5) : sent - reach
    if (job.outcome === 'refused') {
      ctx.emit({ hops: ['users', 'envoy', 'old'], color: COLORS.request, tag: 'GET /orders', delay: out, dropAt: 2, dropTag: 'refused' })
      ctx.emit({ hops: ['envoy', 'users'], color: COLORS.error, tag: '503', tagTone: 'err', reply: true, delay: out + reach + 0.3 })
      continue
    }
    ctx.emit({ hops: ['users', 'envoy', 'old'], color: COLORS.request, tag: job.arrival === 0 ? (job.id === 'inflight-4' ? 'GET /export' : undefined) : 'GET /orders', delay: out })
    const end = LEAD + Math.min(job.finish, grace)
    if (job.outcome === 'completed') ctx.emit({ hops: ['old', 'envoy', 'users'], color: COLORS.hit, tag: job.id === 'inflight-4' ? '200 export' : '200', tagTone: 'ok', reply: true, delay: end })
    else ctx.emit({ hops: ['old', 'envoy', 'users'], color: COLORS.error, tag: '503 reset', tagTone: 'err', reply: true, delay: end })
  }
  ctx.emit({ hops: ['control', 'old'], color: COLORS.sync, tag: plan.sigterm > 0 ? 'preStop sleep' : 'SIGTERM', delay: LEAD - leg(ctx, 'control', 'old') })
  if (plan.sigterm > 0) ctx.emit({ hops: ['control', 'old'], color: COLORS.sync, tag: 'SIGTERM', delay: LEAD + plan.sigterm - leg(ctx, 'control', 'old') })
  if (plan.killed) ctx.emit({ hops: ['control', 'old'], color: COLORS.error, tag: 'SIGKILL', tagTone: 'err', delay: LEAD + grace - leg(ctx, 'control', 'old') })
  ctx.emit({ hops: ['control', 'envoy'], color: COLORS.sync, tag: 'EndpointSlice', delay: LEAD + propagation - leg(ctx, 'control', 'envoy') })
  const end = LEAD + Math.max(grace, propagation) + 4
  for (let t = LEAD + propagation + 0.5; t < end - 1; t += 1.5) {
    ctx.emit({ hops: ['users', 'envoy', 'new'], color: COLORS.request, delay: t - front, back: true, backColor: COLORS.hit })
  }
  for (let t = 0.5; t < LEAD; t += 1.5) ctx.emit({ hops: ['users', 'envoy', 'new'], color: COLORS.request, delay: t, back: true, backColor: COLORS.hit, speed: 1 })
  ctx.log('control', `Normal  Killing  pod/orders-7f9c4-x2kq9  Stopping container orders (grace ${grace}s${preStop ? `, preStop sleep ${preStop}s` : ''})`, 'info')
  ctx.log('old', `${plan.sigterm}s: SIGTERM received, Shutdown: listener closed, ${plan.jobs.filter((job) => job.arrival <= plan.sigterm && job.outcome !== 'refused' && job.finish > plan.sigterm).length} requests in flight`, 'info')
  if (plan.refused) ctx.log('envoy', `"GET /orders HTTP/1.1" 503 UF upstream_reset_before_response_started{connection_failure} x${plan.refused}`, 'err')
  if (plan.killed) {
    ctx.log('envoy', `"GET /export HTTP/1.1" 503 UC upstream_reset_before_response_started{connection_termination}`, 'err')
    ctx.log('control', `${grace}s: grace period over, SIGKILL: ${plan.killed} request${plan.killed === 1 ? '' : 's'} cut off`, 'err')
  } else ctx.log('old', `${plan.exitAt}s: all requests finished, exit 0`, 'ok')
  return end
}

/** MurmurHash3 (x86, 32-bit) of a string's UTF-8 bytes. tools/rollout/murmur.py is the same code. */
export function murmur3(key: string, seed = 0) {
  const data = new TextEncoder().encode(key)
  const c1 = 0xcc9e2d51, c2 = 0x1b873593, n = data.length & ~3
  let h = seed | 0
  for (let i = 0; i < n; i += 4) {
    let k = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
    k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2)
    h ^= k; h = (h << 13) | (h >>> 19); h = (Math.imul(h, 5) + 0xe6546b64) | 0
  }
  let k = 0
  const tail = data.length & 3
  if (tail >= 3) k ^= data[n + 2] << 16
  if (tail >= 2) k ^= data[n + 1] << 8
  if (tail >= 1) {
    k ^= data[n]; k = Math.imul(k, c1); k = (k << 15) | (k >>> 17); k = Math.imul(k, c2); h ^= k
  }
  h ^= data.length
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16
  return h >>> 0
}

/** A bucket from 0 to 99 for flag key + targeting key: |hash as int32| / MaxInt32 * 100, as flagd's fractional did. */
export function flagBucket(key: string) {
  return Math.min(99, Math.floor((Math.abs(murmur3(key) | 0) / 2147483647) * 100))
}
const FLAG_KEY = 'pricing-v2'
const targetingKey = (index: number, unstable: boolean, request: number) => (unstable ? `req-${index}-${request}` : `user-${index}`)
/** 100 shoppers, each evaluated twice. Disabled: flagd treats the flag as missing and the SDK returns the code default, off. */
export function flagAssignments(percent: number, kill: boolean, unstable: boolean) {
  const first = Array.from({ length: 100 }, (_, index) => !kill && flagBucket(FLAG_KEY + targetingKey(index, unstable, 1)) < percent)
  const second = Array.from({ length: 100 }, (_, index) => !kill && flagBucket(FLAG_KEY + targetingKey(index, unstable, 2)) < percent)
  return { first, second, enabled: first.filter(Boolean).length, switched: first.filter((value, index) => value !== second[index]).length }
}

/** Four shoppers, two requests each: checkout asks flagd for pricing-v2 and calls the pricing service it names. */
function flagCycle(k: number, ctx: SimContext) {
  const percent = p(ctx.params, 'percent', 25), kill = p(ctx.params, 'kill', false), unstable = p(ctx.params, 'unstable', false)
  const result = flagAssignments(percent, kill, unstable)
  const front = leg(ctx, 'shoppers', 'checkout'), ask = 2 * leg(ctx, 'checkout', 'flagd') + 0.2
  if (k === 0) ctx.emit({ hops: ['config', 'flagd'], color: COLORS.sync, tag: 'flags.json', speed: 1.4 })
  for (let n = 0; n < 4; n++) {
    const index = (k * 4 + n) % 100
    for (const request of [1, 2]) {
      const on = (request === 1 ? result.first : result.second)[index]
      const at = (n * 2 + request - 1) * 1.7
      const flipped = request === 2 && result.first[index] !== result.second[index]
      ctx.emit({ hops: ['shoppers', 'checkout'], color: COLORS.request, tag: `user-${index}`, delay: at })
      ctx.emit({ hops: ['checkout', 'flagd'], color: COLORS.request, delay: at + front, back: true, backColor: on ? COLORS.hit : COLORS.sync, backTag: on ? 'on' : 'off', speed: 1.4 })
      ctx.emit({ hops: ['checkout', on ? 'v2' : 'v1'], color: flipped ? COLORS.miss : on ? COLORS.hit : COLORS.sync, tag: flipped ? 'flipped' : undefined, delay: at + front + ask / 1.4 })
      ctx.log('flagd', `ResolveBoolean flag=${FLAG_KEY} targetingKey=${targetingKey(index, unstable, request)} ${kill ? 'flag disabled: SDK default false' : `value=${on} variant=${on ? 'on' : 'off'} reason=TARGETING_MATCH`}`, kill ? 'warn' : 'info')
    }
  }
  return 8 * 1.7 + front + 3
}

interface State {
  signature: string
  elapsed: number
  next: number
  emitted: number
  cycleAt: number
}
/** Each topic runs one round of its real system's flow, then says how many seconds until the next round starts. */
const CYCLES: Record<FrontDoorTopic, (k: number, ctx: SimContext) => number> = { 'reverse-proxy': proxyCycle, 'sticky-sessions': stickyCycle, 'api-keys-signing': signedCycle, 'graceful-shutdown': drainCycle, 'feature-flags': flagCycle }
export function frontDoorScenario(topic: FrontDoorTopic): Scenario<State> {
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
    stats(state, ctx): Stat[] {
      if (topic === 'feature-flags') {
        const kill = p(ctx.params, 'kill', false), unstable = p(ctx.params, 'unstable', false)
        const result = flagAssignments(p(ctx.params, 'percent', 25), kill, unstable)
        return [
          { node: 'shoppers', label: 'Users on v2', value: String(result.enabled), num: result.enabled },
          { node: 'checkout', label: 'Users who flip', value: String(result.switched), num: result.switched, tone: result.switched ? 'bad' : 'good', ...(result.switched ? { failure: `${result.switched} of 100 shoppers switch pricing between requests` } : {}) },
          { node: 'config', label: 'Flag state', value: kill ? 'DISABLED' : 'ENABLED', tone: kill ? 'bad' : 'neutral' },
          { node: 'flagd', label: 'Bucketed by', value: unstable ? 'request' : 'user' },
        ]
      }
      if (topic === 'graceful-shutdown') {
        const grace = p(ctx.params, 'grace', 5), plan = drainPlan(grace, p(ctx.params, 'preStop', 0), p(ctx.params, 'propagation', 2))
        const since = state.elapsed - state.cycleAt - LEAD
        const done = plan.jobs.filter((job) => job.outcome === 'completed' && since >= job.finish).length
        const phase = since < 0 ? 'running' : since < plan.sigterm ? 'preStop' : since < plan.exitAt ? 'draining' : plan.killed ? 'killed' : 'exited'
        const routed = since < p(ctx.params, 'propagation', 2) ? 2 : 1
        return [
          { node: 'users', label: 'Failed requests', value: String(plan.failed), num: plan.failed, tone: plan.failed ? 'bad' : 'good', ...(plan.failed ? { failure: `${plan.refused} refused after SIGTERM, ${plan.killed} cut off by SIGKILL` } : {}) },
          { node: 'old', label: 'Pod phase', value: phase, tone: phase === 'killed' ? 'bad' : 'neutral' },
          { node: 'old', label: 'Completed requests', value: String(done), num: done },
          { node: 'envoy', label: 'Endpoints', value: String(routed), num: routed },
          { node: 'control', label: 'Grace period', value: `${grace} s`, num: grace },
        ]
      }
      if (topic === 'api-keys-signing') {
        const keyActive = p(ctx.params, 'keyActive', true), age = p(ctx.params, 'age', 120), used = p(ctx.params, 'nonceUsed', false)
        const decision = signedRequestDecision(keyActive, p(ctx.params, 'signature', true), age, used, p(ctx.params, 'writeScope', true))
        const ok = decision.accepted ? 1 : 0
        const reachedNonces = decision.stage === 'nonces' || decision.stage === 'orders'
        return [
          { node: 'partner', label: 'Accepted requests', value: String(ok), num: ok, tone: ok ? 'good' : 'bad', ...(ok ? {} : { failure: `POST /orders refused: ${decision.status}` }) },
          { node: 'gateway', label: 'Response', value: decision.status.slice(0, 3), tone: ok ? 'good' : 'bad' },
          { node: 'gateway', label: 'Request age', value: `${age} s`, num: age, tone: age >= 0 && age <= 300 ? 'neutral' : 'bad' },
          { node: 'keys', label: 'Key status', value: keyActive ? 'active' : 'revoked', tone: keyActive ? 'good' : 'bad' },
          { node: 'nonces', label: 'Replays blocked', value: String(reachedNonces && used ? 1 : 0), num: reachedNonces && used ? 1 : 0 },
          { node: 'orders', label: 'Orders created', value: String(ok), num: ok },
        ]
      }
      if (topic === 'sticky-sessions') {
        const sticky = p(ctx.params, 'sticky', false), shared = p(ctx.params, 'shared', false), ownerDown = p(ctx.params, 'ownerDown', false)
        const reads = sessionReads(sticky, shared, ownerDown, ctx.failed)
        const failed = reads.filter((read) => !read.found).length
        const served = (node: string) => reads.filter((read) => read.target === node).length
        return [
          { node: 'shopper', label: 'Failed session reads', value: String(failed), num: failed, tone: failed ? 'bad' : 'good', ...(failed ? { failure: `${failed} of 6 cart reads sent to /login` } : {}) },
          { node: 'haproxy', label: 'Persistence', value: sticky ? 'cookie' : 'off' },
          { node: 'web1', label: 'Reads on web1', value: ownerDown ? 'down' : String(served('web1')), ...(ownerDown ? { tone: 'bad' as const } : { num: served('web1') }) },
          { node: 'web2', label: 'Reads on web2', value: String(served('web2')), num: served('web2') },
          { node: 'web3', label: 'Reads on web3', value: String(served('web3')), num: served('web3') },
          { node: 'redis', label: 'Session keys', value: String(shared ? 1 : 0), num: shared ? 1 : 0 },
        ]
      }
      if (topic === 'reverse-proxy') {
        const requests = proxyRequests(p(ctx.params, 'rewrite', true), p(ctx.params, 'apiUp', true), ctx.failed)
        const count = (status: number) => requests.filter((request) => request.status === status).length
        const status = (target: string) => String(requests.find((request) => request.target === target)!.status)
        return [
          { node: 'browser', label: 'Correct responses', value: String(count(200)), num: count(200), tone: count(200) === 4 ? 'good' : 'bad' },
          { node: 'nginx', label: 'Bad gateway (502)', value: String(count(502)), num: count(502), tone: count(502) ? 'bad' : 'good', ...(count(502) ? { failure: 'NGINX: connect() failed, upstream refused' } : {}) },
          { node: 'api', label: 'Not found (404)', value: String(count(404)), num: count(404), tone: count(404) ? 'bad' : 'good' },
          { node: 'assets', label: 'Asset status', value: status('assets') },
          { node: 'web', label: 'Page status', value: status('web') },
        ]
      }
      return []
    },
    config(_state, ctx) {
      if (topic === 'reverse-proxy') return [{ node: 'nginx', path: '/etc/nginx/conf.d/shop.conf', text: `log_format upstream '$remote_addr "$request" $status '\n                    'upstream=$upstream_addr';\n\nupstream orders_api { server 10.0.1.5:8080; }\nupstream web_app    { server 10.0.1.9:3000; }\n\nserver {\n  listen 443 ssl;\n  server_name shop.example.com;\n  access_log /var/log/nginx/shop.log upstream;\n\n  location /api/ {\n    proxy_pass http://orders_api${p(ctx.params, 'rewrite', true) ? '/' : ''};${p(ctx.params, 'rewrite', true) ? '  # /api/orders -> /orders' : '  # path passed unchanged'}\n    proxy_set_header Host $host;\n    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n  }\n  location /assets/ {\n    proxy_pass http://10.0.1.7:9000/shop-assets/;\n  }\n  location / {\n    proxy_pass http://web_app;\n  }\n}` }]
      if (topic === 'sticky-sessions') {
        const sticky = p(ctx.params, 'sticky', false), shared = p(ctx.params, 'shared', false)
        return [{ node: 'haproxy', path: '/etc/haproxy/haproxy.cfg', text: `frontend shop\n    bind :443 ssl crt /etc/haproxy/shop.pem\n    default_backend web\n\nbackend web\n    balance roundrobin\n    option redispatch\n${sticky ? '    cookie SERVERID insert indirect nocache\n' : ''}    server web1 10.0.2.11:3000 check${sticky ? ' cookie web1' : ''}\n    server web2 10.0.2.12:3000 check${sticky ? ' cookie web2' : ''}\n    server web3 10.0.2.13:3000 check${sticky ? ' cookie web3' : ''}` },
          { node: 'web1', path: 'server.js', text: shared ? `const RedisStore = require('connect-redis').RedisStore\nconst redis = createClient({ url: 'redis://10.0.2.20:6379' })\n\napp.use(session({\n  store: new RedisStore({ client: redis }), // sess:<id>\n  secret: process.env.SESSION_SECRET,\n  resave: false,\n  saveUninitialized: false,\n}))` : `app.use(session({\n  // no store: express-session's MemoryStore,\n  // one Map inside this Node.js process\n  secret: process.env.SESSION_SECRET,\n  resave: false,\n  saveUninitialized: false,\n}))` }]
      }
      if (topic === 'api-keys-signing') return [{ node: 'gateway', path: 'POST /orders (as received)', text: `POST /orders HTTP/1.1\nHost: api.example.com\nContent-Type: application/json\nContent-Digest: sha-256=:iWBtaq694ZAo5V2WIqsYwDUPNk54wWVYDOl5S8YS66I=:\nSignature-Input: sig1=("@method" "@authority" "@path" \\\n    "content-digest" "content-type");created=${1763900000 - p(ctx.params, 'age', 120)};\\\n    keyid="ak_7Q";nonce="${p(ctx.params, 'nonceUsed', false) ? 'q9x4m2c8va' : 'q9x4m2c8va'}";alg="hmac-sha256"\nSignature: sig1=:<base64 HMAC-SHA256 of the signature base>:\n# gateway's recomputed HMAC ${p(ctx.params, 'signature', true) ? 'matches' : 'does NOT match'}\n\n{"sku":"KB-104","qty":2}` }]
      if (topic === 'feature-flags') {
        const percent = p(ctx.params, 'percent', 25)
        return [{ node: 'config', path: 'flags.json (flagd)', text: `{\n  "$schema": "https://flagd.dev/schema/v0/flags.json",\n  "flags": {\n    "pricing-v2": {\n      "state": "${p(ctx.params, 'kill', false) ? 'DISABLED' : 'ENABLED'}",\n      "variants": { "on": true, "off": false },\n      "defaultVariant": "off",\n      "targeting": {\n        "fractional": [\n${p(ctx.params, 'unstable', false) ? '          { "cat": [{ "var": "$flagd.flagKey" }, { "var": "requestId" }] },\n' : ''}          ["on", ${percent}],\n          ["off", ${100 - percent}]\n        ]\n      }\n    }\n  }\n}` },
          { node: 'checkout', path: 'pricing.go', text: `client := openfeature.NewClient("checkout")\nevalCtx := openfeature.NewEvaluationContext(\n\t${p(ctx.params, 'unstable', false) ? 'requestID, // a new key every request' : 'user.ID, // targeting key: stable per user'}\n\tmap[string]any{"plan": user.Plan})\nuseV2, _ := client.BooleanValue(ctx, "pricing-v2",\n\tfalse, evalCtx) // false if flagd says nothing\nif useV2 {\n\treturn pricingV2.Quote(ctx, cart)\n}\nreturn pricingV1.Quote(ctx, cart)` }]
      }
      if (topic === 'graceful-shutdown') {
        const preStop = p(ctx.params, 'preStop', 0)
        return [{ node: 'control', path: 'deployment.yaml (pod template)', text: `spec:\n  terminationGracePeriodSeconds: ${p(ctx.params, 'grace', 5)}\n  containers:\n  - name: orders\n    image: registry.example.com/orders:1.42\n    ports:\n    - containerPort: 8080\n    readinessProbe:\n      httpGet: { path: /healthz, port: 8080 }\n` + (preStop ? `    lifecycle:\n      preStop:\n        sleep:\n          seconds: ${preStop}  # keep serving while\n                      # endpoints update` : '    # no preStop hook: SIGTERM at once') },
          { node: 'old', path: 'main.go', text: 'sig := make(chan os.Signal, 1)\nsignal.Notify(sig, syscall.SIGTERM)\n<-sig\n// close the listener, wait for in-flight requests\nctx, cancel := context.WithTimeout(context.Background(),\n\tgrace-time.Second)\ndefer cancel()\nif err := srv.Shutdown(ctx); err != nil {\n\tlog.Printf("shutdown: %v", err)\n}' }]
      }
      return []
    },
  }
}
