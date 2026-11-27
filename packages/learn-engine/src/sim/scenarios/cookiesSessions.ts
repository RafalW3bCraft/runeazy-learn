import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Cookies and sessions: shop.example.com remembers who is signed in. HTTP itself forgets every request, so the
 * shop hands each shopper a cookie at sign-in, `sid=<long random id>`, and the browser sends it back on every
 * request. The id points at session data kept on the server side.
 *
 * Shoppers: 40 of them, each clicking about every 5 s, with one gap in 7 a long one of 20 to 50 s (reading
 * reviews, making tea). A click is a page request (GET /basket). If the server does not recognise the shopper,
 * it sends them to sign in, and they do (POST /login), which makes a new session. One click in 30 is a sign-out.
 *
 * Where the session lives ("store"):
 *   redis   a shared Redis that every app server asks; any server can answer anyone
 *   memory  each app server keeps its own sessions in memory, and HAProxy sends each request round robin: a
 *           request that lands on another server is not recognised ("Lost sessions")
 *   sticky  the same, but HAProxy pins each shopper to one server with a SERVERID cookie; if that server goes
 *           down, its sessions go with it
 *   jwt     no store: the cookie holds a signed token that any server checks by itself. Signing out only
 *           clears the cookie, so a stolen token keeps working until it expires
 *
 * The idle timeout ("idle") ends a session that has not been used for that long (sliding: every request
 * restarts the clock). With jwt it is the token's whole lifetime instead.
 *
 * Attacks ("attack"), one at a time:
 *   csrf   a page on evil.example, open in a signed-in shopper's browser, posts an order to the shop. The browser
 *          adds the shop's cookie only with SameSite=None. With Lax or Strict it leaves it off and the post fails
 *   xss    a script injected into a product review reads document.cookie and sends it to the attacker. HttpOnly
 *          hides the cookie from scripts
 *   sniff  one page request in 10 starts on plain http:// (an old link in an email), seen by someone on the café
 *          Wi-Fi. Without Secure the cookie rides along in clear text
 * A stolen session id is then used by the attacker ("Hijacked requests") until it ends.
 *
 * SameSite=Strict also leaves the cookie off when a shopper arrives from a link on another site (1 page request
 * in 10), so they land signed out. SameSite=None without Secure is refused by the browser altogether, as Chrome
 * has done since 2020: no cookie is kept at all.
 */
const SHOPPERS = 40
const SERVERS = ['app1', 'app2', 'app3']
const LOGOUT_SHARE = 1 / 30
const LONG_GAP_SHARE = 1 / 7
const LINK_SHARE = 0.1
const PLAIN_HTTP_SHARE = 0.1
const ATTACK_RATE = 0.5
const HIJACK_RATE = 0.5
const SIGNIN_DELAY = 0.8
const WINDOW = 60

type Store = 'redis' | 'memory' | 'sticky' | 'jwt'

interface Session {
  user: number
  /** Last time it was used (redis, memory) or the time it was issued (jwt). */
  last: number
  born: number
}

interface Shopper {
  user: number
  sid: string | null
  /** HAProxy's SERVERID cookie (sticky sessions). */
  srv: number | null
  next: number
  /** A sign-in is due at this time (after the server sent them to /login). */
  signInAt: number | null
}

interface S {
  shoppers: Shopper[]
  redis: Map<string, Session>
  memory: Map<string, Session>[]
  /** Tokens issued (jwt): the server keeps nothing, this is only to tell whether a token is still in date. */
  tokens: Map<string, Session>
  rr: number
  /** Ids whose sessions ended by the idle timeout: a cookie still carrying one counts as expired, not lost. */
  ended: string[]
  pages: boolean[]
  signIns: RateMeter
  lookups: RateMeter
  lost: number
  expired: number
  forged: number
  blocked: number
  stolen: string[]
  stolenTotal: number
  hijacked: number
  failed: number
  attackAcc: { t: number }
  hijackAcc: { t: number }
}

const settings = (ctx: SimContext) => {
  const samesite = p(ctx.params, 'samesite', 'lax')
  const secure = p(ctx.params, 'secure', true)
  return {
    store: p(ctx.params, 'store', 'redis') as Store,
    idle: p(ctx.params, 'idle', 60),
    cookies: p(ctx.params, 'cookies', true),
    samesite,
    secure,
    httponly: p(ctx.params, 'httponly', true),
    attack: p(ctx.params, 'attack', 'none'),
    /** Whether the browser keeps the shop's cookies at all. */
    kept: p(ctx.params, 'cookies', true) && !(samesite === 'none' && !secure),
  }
}

const hex = (rand: () => number, n: number) => Array.from({ length: n }, () => Math.floor(rand() * 16).toString(16)).join('')
const short = (sid: string) => `${sid.slice(0, 6)}…`

function gap(ctx: SimContext) {
  const long = ctx.rand() < LONG_GAP_SHARE
  const g = long ? 20 + ctx.rand() * 30 : 2 + ctx.rand() * 6
  return g / Math.max(0.2, ctx.traffic)
}

const redisUp = (ctx: SimContext) => !ctx.failed.has('redis')

/** HAProxy picks a server: the pinned one with sticky sessions, else the next one round robin that is up. */
function route(s: S, ctx: SimContext, sh: Shopper | null, sticky: boolean): number | null {
  const up = SERVERS.map((_, i) => i).filter((i) => !ctx.failed.has(SERVERS[i]))
  if (!up.length) return null
  if (sticky && sh && sh.srv !== null && up.includes(sh.srv)) return sh.srv
  s.rr = (s.rr + 1) % SERVERS.length
  for (let k = 0; k < SERVERS.length; k++) {
    const i = (s.rr + k) % SERVERS.length
    if (up.includes(i)) {
      s.rr = i
      return i
    }
  }
  return up[0]
}

type Found = 'ok' | 'expired' | 'missing' | 'down'

/** Look a session id up where the sessions live, as server `srv` would. Restarts the idle clock on success. */
function lookup(s: S, ctx: SimContext, sid: string, srv: number): Found {
  const set = settings(ctx)
  if (set.store === 'jwt') {
    const t = s.tokens.get(sid)
    if (!t) return 'missing'
    return ctx.time - t.born >= set.idle ? 'expired' : 'ok'
  }
  let map: Map<string, Session>
  if (set.store === 'redis') {
    if (!redisUp(ctx)) return 'down'
    s.lookups.mark(ctx.time)
    map = s.redis
  } else map = s.memory[srv]
  const e = map.get(sid)
  if (!e) return s.ended.includes(sid) ? 'expired' : 'missing'
  if (ctx.time - e.last >= set.idle) {
    map.delete(sid)
    return 'expired'
  }
  e.last = ctx.time
  return 'ok'
}

function hops(ctx: SimContext, from: string[], srv: number) {
  const out = [...from, 'lb', SERVERS[srv]]
  if (settings(ctx).store === 'redis') out.push('redis')
  return out
}

function remember(s: S, signedIn: boolean) {
  s.pages.push(signedIn)
  if (s.pages.length > WINDOW) s.pages.shift()
}

function signIn(s: S, ctx: SimContext, sh: Shopper) {
  sh.signInAt = null
  const set = settings(ctx)
  const srv = route(s, ctx, sh, false)
  if (srv === null) {
    s.failed++
    ctx.emit({ hops: ['shoppers', 'lb'], color: COLORS.write, dropAt: 1 })
    return
  }
  const path = hops(ctx, ['shoppers'], srv)
  if (set.store === 'redis' && !redisUp(ctx)) {
    s.failed++
    ctx.emit({ hops: path, color: COLORS.write, dropAt: path.length - 1 })
    ctx.log(SERVERS[srv], 'POST /login 500: could not save the session: Redis connection refused', 'err')
    return
  }
  const sid = hex(() => ctx.rand(), 32)
  const sess = { user: sh.user, last: ctx.time, born: ctx.time }
  if (set.store === 'redis') s.redis.set(sid, sess)
  else if (set.store === 'jwt') s.tokens.set(sid, sess)
  else s.memory[srv].set(sid, sess)
  s.signIns.mark(ctx.time)
  ctx.emit({ hops: path, color: COLORS.write, back: true, backColor: COLORS.write })
  ctx.log(SERVERS[srv], `POST /login 302 user=${sh.user} new session ${short(sid)}`)
  if (set.kept) {
    sh.sid = sid
    sh.srv = set.store === 'sticky' ? srv : null
  } else {
    sh.sid = null
    ctx.log('shoppers', set.cookies ? 'Set-Cookie refused by the browser: SameSite=None needs Secure' : 'cookies are blocked: the Set-Cookie header is ignored', 'warn')
  }
}

function signOut(s: S, ctx: SimContext, sh: Shopper) {
  const set = settings(ctx)
  const srv = route(s, ctx, sh, set.store === 'sticky')
  if (srv === null || !sh.sid) return
  if (set.store === 'redis') {
    if (redisUp(ctx)) s.redis.delete(sh.sid)
  } else if (set.store === 'memory' || set.store === 'sticky') s.memory[srv].delete(sh.sid)
  ctx.emit({ hops: hops(ctx, ['shoppers'], srv), color: COLORS.write, back: true, backColor: COLORS.write })
  ctx.log(SERVERS[srv], `POST /logout 302 session ${short(sh.sid)} ${set.store === 'jwt' ? 'cookie cleared; the token itself stays valid until it expires' : 'deleted, cookie cleared with Max-Age=0'}`)
  sh.sid = null
  sh.srv = null
}

function click(s: S, ctx: SimContext, sh: Shopper) {
  const set = settings(ctx)
  if (sh.sid && ctx.rand() < LOGOUT_SHARE) {
    signOut(s, ctx, sh)
    return
  }
  const fromLink = ctx.rand() < LINK_SHARE
  const plain = set.attack === 'sniff' && ctx.rand() < PLAIN_HTTP_SHARE
  // The browser decides whether the cookie goes with this request.
  let sid = set.kept ? sh.sid : null
  if (sid && fromLink && set.samesite === 'strict') sid = null
  if (plain) {
    if (sid && !set.secure) {
      steal(s, ctx, sid, 'read in clear text on the café Wi-Fi')
      ctx.emit({ hops: ['shoppers', 'lb'], color: COLORS.request, back: true, backColor: COLORS.request, tag: 'GET http://', backTag: '301 https://' })
    } else ctx.emit({ hops: ['shoppers', 'lb'], color: COLORS.request, back: true, backColor: COLORS.request })
  }
  const srv = route(s, ctx, sh, set.store === 'sticky' && set.kept)
  if (srv === null) {
    s.failed++
    remember(s, false)
    ctx.emit({ hops: ['shoppers', 'lb'], color: COLORS.request, dropAt: 1 })
    return
  }
  if (set.store === 'sticky' && set.kept) sh.srv = srv
  const path = hops(ctx, ['shoppers'], srv)
  if (!sid) {
    remember(s, false)
    ctx.emit({ hops: ['shoppers', 'lb', SERVERS[srv]], color: COLORS.request, back: true, backColor: COLORS.miss })
    // Strict left the cookie off on arrival from another site: the shopper is still signed in for the next click.
    if (!sh.sid || !set.kept) sh.signInAt = ctx.time + SIGNIN_DELAY
    return
  }
  const found = lookup(s, ctx, sid, srv)
  if (found === 'down') {
    s.failed++
    remember(s, false)
    ctx.emit({ hops: path, color: COLORS.request, dropAt: path.length - 1 })
    ctx.log(SERVERS[srv], 'GET /basket 500: session store unreachable (Redis 10.0.2.30:6379 refused)', 'err')
    return
  }
  if (found === 'ok') {
    remember(s, true)
    ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.hit })
    return
  }
  remember(s, false)
  if (found === 'expired') {
    s.expired++
    ctx.log(SERVERS[srv], `GET /basket 302 /login: session ${short(sid)} expired after ${set.idle} s ${set.store === 'jwt' ? 'from sign-in' : 'idle'}`, 'warn')
  } else {
    s.lost++
    ctx.log(SERVERS[srv], `GET /basket 302 /login: no session ${short(sid)} on this server`, 'err')
  }
  ctx.emit({ hops: path, color: COLORS.request, back: true, backColor: COLORS.miss })
  sh.sid = null
  sh.signInAt = ctx.time + SIGNIN_DELAY
}

function steal(s: S, ctx: SimContext, sid: string, how: string) {
  if (!s.stolen.includes(sid)) {
    s.stolen.push(sid)
    if (s.stolen.length > 20) s.stolen.shift()
    s.stolenTotal++
  }
  ctx.emit({ hops: ['shoppers', 'evil'], color: COLORS.dns, tag: `sid=${short(sid)}` })
  ctx.log('evil', `got sid=${short(sid)}: ${how}`, 'err')
}

function attack(s: S, ctx: SimContext) {
  const set = settings(ctx)
  const signedIn = s.shoppers.filter((x) => x.sid)
  if (!signedIn.length || set.attack === 'none' || set.attack === 'sniff') return
  const sh = signedIn[Math.floor(ctx.rand() * signedIn.length)]
  if (set.attack === 'xss') {
    if (set.httponly) {
      ctx.log('shoppers', 'review script ran: document.cookie has no sid (HttpOnly)', 'ok')
      return
    }
    steal(s, ctx, sh.sid!, 'a script in a review read document.cookie')
    return
  }
  // csrf: the attacker's page makes this shopper's browser post to the shop.
  const srv = route(s, ctx, sh, set.store === 'sticky')
  if (srv === null) return
  const sid = set.samesite === 'none' ? sh.sid : null
  const to = ['evil', 'shoppers', 'lb', SERVERS[srv]]
  if (!sid) {
    s.blocked++
    ctx.emit({ hops: to, color: COLORS.dns, dropAt: 3, tag: 'POST /orders', dropTag: 'no cookie: 401' })
    ctx.log(SERVERS[srv], 'POST /orders 401 Origin: https://evil.example, no session cookie (SameSite)', 'ok')
    return
  }
  const found = lookup(s, ctx, sid, srv)
  if (found === 'ok') {
    s.forged++
    ctx.emit({ hops: to, color: COLORS.dns, back: true, backColor: COLORS.dns, tag: 'POST /orders', backTag: '201 order placed', tagTone: 'err' })
    ctx.log(SERVERS[srv], `POST /orders 201 user=${sh.user} Origin: https://evil.example session ${short(sid)}`, 'err')
  } else ctx.emit({ hops: to, color: COLORS.dns, dropAt: 3, tag: 'POST /orders', dropTag: '401' })
}

function hijack(s: S, ctx: SimContext) {
  if (!s.stolen.length) return
  const sid = s.stolen[Math.floor(ctx.rand() * s.stolen.length)]
  const srv = route(s, ctx, null, false)
  if (srv === null) return
  const found = lookup(s, ctx, sid, srv)
  const path = ['evil', 'lb', SERVERS[srv]]
  if (found === 'ok') {
    s.hijacked++
    ctx.emit({ hops: path, color: COLORS.dns, back: true, backColor: COLORS.dns, tag: 'GET /account', backTag: '200 OK', tagTone: 'err' })
    ctx.log(SERVERS[srv], `GET /account 200 session ${short(sid)} from 192.0.2.66, not the shopper's address`, 'err')
  } else {
    s.stolen = s.stolen.filter((x) => x !== sid)
    ctx.emit({ hops: path, color: COLORS.dns, dropAt: 2, tag: 'GET /account', dropTag: '302 /login' })
  }
}

function sweep(s: S, ctx: SimContext) {
  const { idle, store } = settings(ctx)
  const clear = (m: Map<string, Session>, by: 'last' | 'born') => {
    for (const [k, v] of m)
      if (ctx.time - v[by] >= idle) {
        m.delete(k)
        s.ended.push(k)
        if (s.ended.length > 200) s.ended.shift()
      }
  }
  if (store === 'jwt') clear(s.tokens, 'born')
  else {
    clear(s.redis, 'last')
    s.memory.forEach((m) => clear(m, 'last'))
  }
}

const cookieLine = (ctx: SimContext, sid: string) => {
  const set = settings(ctx)
  const parts = [`sid=${sid}`, 'Path=/', `Max-Age=${set.idle}`]
  if (set.httponly) parts.push('HttpOnly')
  if (set.secure) parts.push('Secure')
  parts.push(`SameSite=${set.samesite === 'none' ? 'None' : set.samesite === 'strict' ? 'Strict' : 'Lax'}`)
  return parts.join('; ')
}

export const cookiesSessions: Scenario<S> = {
  init: () => ({
    shoppers: Array.from({ length: SHOPPERS }, (_, i) => ({ user: 1001 + i, sid: null, srv: null, next: (i / SHOPPERS) * 3, signInAt: null })),
    redis: new Map(),
    memory: SERVERS.map(() => new Map()),
    tokens: new Map(),
    rr: 0,
    ended: [],
    pages: [],
    signIns: new RateMeter(),
    lookups: new RateMeter(),
    lost: 0,
    expired: 0,
    forged: 0,
    blocked: 0,
    stolen: [],
    stolenTotal: 0,
    hijacked: 0,
    failed: 0,
    attackAcc: { t: 0 },
    hijackAcc: { t: 0 },
  }),

  tick(s, ctx, dt) {
    // A server that goes down loses what it held in memory; a Redis that goes down loses nothing here (it would
    // reload its snapshot), but nobody can reach it.
    SERVERS.forEach((id, i) => {
      if (ctx.failed.has(id) && s.memory[i].size) {
        ctx.log('lb', `server ${id} is DOWN: its ${s.memory[i].size} in-memory sessions are gone`, 'err')
        s.memory[i].clear()
      }
    })
    sweep(s, ctx)
    for (const sh of s.shoppers) {
      if (sh.signInAt !== null && ctx.time >= sh.signInAt) signIn(s, ctx, sh)
      if (ctx.time >= sh.next) {
        sh.next = ctx.time + gap(ctx)
        if (sh.signInAt === null) click(s, ctx, sh)
      }
    }
    every(s.attackAcc, ATTACK_RATE, dt, () => attack(s, ctx))
    every(s.hijackAcc, s.stolen.length ? HIJACK_RATE : 0, dt, () => hijack(s, ctx))
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const share = s.pages.length ? s.pages.filter(Boolean).length / s.pages.length : 0
    const out: Stat[] = [
      { node: 'shoppers', label: 'Signed-in requests', value: s.pages.length ? `${Math.round(share * 100)}%` : '–', num: Math.round(share * 100), tone: share > 0.8 ? 'good' : share < 0.5 ? 'bad' : 'neutral' },
      { node: 'shoppers', label: 'Sign-ins / s', value: num(s.signIns.rate(ctx.time)), num: s.signIns.rate(ctx.time) },
      { node: 'shoppers', label: 'Lost sessions', value: String(s.lost), num: s.lost, tone: s.lost ? 'bad' : 'good' },
      { node: 'shoppers', label: 'Expired sessions', value: String(s.expired), num: s.expired },
    ]
    if (set.store === 'redis') {
      out.push({ node: 'redis', label: 'Sessions', value: String(s.redis.size), num: s.redis.size })
      out.push({ node: 'redis', label: 'Lookups / s', value: num(s.lookups.rate(ctx.time)), num: s.lookups.rate(ctx.time) })
    }
    if (set.store === 'memory' || set.store === 'sticky')
      SERVERS.forEach((id, i) => {
        if (!ctx.failed.has(id)) out.push({ node: id, label: 'Sessions held', value: String(s.memory[i].size), num: s.memory[i].size })
      })
    out.push({ node: 'evil', label: 'Forged orders', value: String(s.forged), num: s.forged, tone: s.forged ? 'bad' : 'good' })
    out.push({ node: 'evil', label: 'Forged posts refused', value: String(s.blocked), num: s.blocked })
    out.push({ node: 'evil', label: 'Cookies stolen', value: String(s.stolenTotal), num: s.stolenTotal, tone: s.stolenTotal ? 'bad' : 'good' })
    out.push({ node: 'evil', label: 'Hijacked requests', value: String(s.hijacked), num: s.hijacked, tone: s.hijacked ? 'bad' : 'good' })
    if (s.failed) out.push({ node: 'lb', label: 'Failed requests', value: String(s.failed), num: s.failed, tone: 'bad' })
    return out
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const store = {
      redis: "store: redis   # sessions in Redis at 10.0.2.30, shared by all three servers",
      memory: 'store: memory  # each server keeps its own sessions',
      sticky: 'store: memory  # each server keeps its own; HAProxy pins each shopper to one',
      jwt: 'store: none    # the cookie holds a signed token (JWT); nothing is kept',
    }[set.store]
    const files: ConfigFile[] = [
      {
        node: 'app1',
        path: '/srv/shop/config/session.yml',
        text: [
          '# How shop.example.com remembers who is signed in (same file on app1, app2, app3)',
          store,
          'cookie:',
          '  name: sid',
          '  path: /',
          `  http_only: ${set.httponly}${set.httponly ? '   # page scripts cannot read it' : '   # document.cookie shows it to any script'}`,
          `  secure: ${set.secure}${set.secure ? '      # sent over HTTPS only' : '      # also sent over plain http://'}`,
          `  same_site: ${set.samesite}`,
          `idle_timeout_seconds: ${set.idle}${set.store === 'jwt' ? '   # the token lifetime, from sign-in' : '   # restarts on every request'}`,
        ].join('\n'),
      },
      {
        node: 'lb',
        path: '/etc/haproxy/haproxy.cfg',
        text: [
          'frontend shop',
          '    bind :80',
          '    bind :443 ssl crt /etc/haproxy/certs/shop.example.com.pem',
          '    http-request redirect scheme https unless { ssl_fc }',
          '    default_backend app',
          '',
          'backend app',
          '    balance roundrobin',
          ...(set.store === 'sticky' ? ['    cookie SERVERID insert indirect nocache'] : []),
          ...SERVERS.map((id, i) => `    server ${id} 10.0.2.${11 + i}:3000 check${set.store === 'sticky' ? ` cookie ${id}` : ''}`),
        ].join('\n'),
      },
    ]
    if (set.store === 'redis')
      files.push({
        node: 'redis',
        path: '/etc/redis/redis.conf',
        text: ['bind 10.0.2.30', 'port 6379', 'maxmemory 1gb', 'maxmemory-policy volatile-ttl   # every session key has a TTL', 'appendonly yes   # sessions survive a restart'].join('\n'),
      })
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    const you = s.shoppers[0]
    if (cmd === 'login') {
      const sid = you.sid ?? 'b7e41c09a3f2d8566c0e19ab47d2f310'
      ctx.print('HTTP/2 302')
      ctx.print('location: /basket')
      ctx.print(`set-cookie: ${cookieLine(ctx, sid)}`, 'ok')
      if (set.store === 'sticky') ctx.print('set-cookie: SERVERID=app1; path=/', 'ok')
      if (!set.cookies) ctx.print('# this browser blocks cookies: it will not send sid back, so the shop forgets you', 'warn')
      else if (set.samesite === 'none' && !set.secure) ctx.print('# Chrome refuses this cookie: SameSite=None needs Secure', 'warn')
      return
    }
    if (cmd === 'session') {
      if (set.store !== 'redis') {
        ctx.print('Could not connect to Redis at 10.0.2.30:6379: Connection refused', 'err')
        ctx.print(set.store === 'jwt' ? '# no session store: the cookie itself is a signed token' : '# sessions are in each app server\'s memory now, not in Redis', 'info')
        return
      }
      if (!redisUp(ctx)) {
        ctx.print('Could not connect to Redis at 10.0.2.30:6379: Connection refused', 'err')
        ctx.print('# every request that needs a session fails while Redis is down', 'warn')
        return
      }
      const e = you.sid ? s.redis.get(you.sid) : undefined
      if (!you.sid || !e) {
        ctx.print('(nil)', 'warn')
        ctx.print('# you are signed out: no session for user 1001', 'info')
        return
      }
      ctx.print(`"{\\"userId\\":${you.user},\\"basket\\":[42],\\"signedInAt\\":${Math.round(e.born)}}"`, 'ok')
      ctx.print(`TTL sess:${short(you.sid)} -> (integer) ${Math.max(0, Math.ceil(set.idle - (ctx.time - e.last)))}`)
      ctx.print('# the TTL starts again from the idle timeout on every request', 'info')
      return
    }
    if (cmd === 'count') {
      if (set.store !== 'redis' || !redisUp(ctx)) {
        ctx.print('Could not connect to Redis at 10.0.2.30:6379: Connection refused', 'err')
        ctx.print(`# sessions held now: ${set.store === 'jwt' ? 'none on the server' : s.memory.map((m, i) => `${SERVERS[i]} ${m.size}`).join(', ')}`, 'info')
        return
      }
      ctx.print(`(integer) ${s.redis.size}`)
      ctx.print(`# ${s.redis.size} live sessions for ${SHOPPERS} shoppers`, 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
