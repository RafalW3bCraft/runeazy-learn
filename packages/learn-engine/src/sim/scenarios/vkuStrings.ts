import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Strings and counters: GET then SET against INCR, the EXPIRE that can be skipped, and INCREX ──
//
// What the docs and source say (Valkey 9.2, read 2026-12-15):
// - valkey.io/topics/strings: INCR "parses the string value as an integer, increments it by one, and finally sets the
//   obtained value as the new value"; it is atomic: it "will never happen that client 1 reads "10", client 2 reads
//   "10" at the same time, both increment to 11"; the read-increment-set runs "while all the other clients are not
//   executing a command at the same time". INCRBY, DECR and DECRBY are the same command internally.
// - valkey.io/commands/incr: a missing key counts as 0; the value is a base-10 64 bit signed integer stored in its
//   integer representation; a value that is not an integer is an error. Pattern "Rate limiter 2": INCR, then EXPIRE
//   only when the reply is 1; "If for some reason the client performs the INCR command but does not perform the
//   EXPIRE the key will be leaked"; the fix is a Lua script, or MULTI/EXEC as in pattern 1.
// - valkey.io/commands/set: "Any previous time to live associated with the key is discarded on successful SET
//   operation"; KEEPTTL retains it (since 6.0.0). valkey.io/commands/expire: INCR leaves the timeout untouched; SET
//   clears it.
// - valkey.io/commands/increx (since 9.2.0): increments and sets the expiration "in the same atomic operation";
//   EX sets the TTL on every applied increment unless ENX (only when the key has no TTL); with UBOUND an increment
//   that would pass the bound is rejected, the value is unchanged and the reply is [current_value, 0]; a skipped or
//   rejected call never changes the TTL. Its "Fixed-window rate limiter" pattern is INCREX key EX 1 ENX BYINT 1
//   UBOUND 10.
// - valkey-io/valkey 9.2.2 src/t_string.c: incrDecrCommand looks the key up, parses it with
//   getLongLongFromObjectOrReply ("value is not an integer or out of range"), refuses an overflow ("increment or
//   decrement would overflow"), adds and replies with the new value, all inside one command call; increxCommand
//   parses NX/XX, EX/PX/EXAT/PXAT/PERSIST, ENX, BYINT/BYFLOAT, LBOUND/UBOUND and SATURATE.
// - valkey.conf 9.2.2: "The server is mostly single threaded"; I/O threads (io-threads, off by default) thread the
//   socket reads, writes and protocol parsing.
//
// The story, all this example's numbers: an app limits invitations to 10 per user per 60 s window with one counter
// key, rate:user42, created by the window's first request (the docs' pattern 2, window 60 s instead of 1 s). User 42
// sends a burst of 30 requests in minute 1 and 10 more in minute 2. 1 to 6 app servers handle the burst at once.
// Three ways to count:
// - getset: GET, decide, then SET n+1; the first write is SET rate:user42 1 EX 60 and later writes use KEEPTTL so the
//   window survives. Simplification: the requests arrive in rounds of one per server and every server in a round reads
//   before any of them writes, the worst case; each round therefore stores the same n+1.
// - incr: INCR, compare the reply with the limit, and EXPIRE rate:user42 60 when the reply is 1. The counter keeps
//   counting rejected requests, as Figma's post notes for its counters.
// - increx: INCREX rate:user42 EX 60 ENX BYINT 1 UBOUND 10, one command.
// The crash toggle kills the app server that got reply 1 to INCR before it sends EXPIRE; its request counts as
// admitted. GET then SET writes the first value and its TTL in one SET, and INCREX is one command, so the crash
// takes nothing from them. Network time, replication, persistence and other users are not modelled.

export type VkstrMethod = 'getset' | 'incr' | 'increx'
export interface VkstrSetup { method: VkstrMethod; servers: number; crash: boolean }

/** This example's: requests allowed per user in one window. */
export const VKSTR_LIMIT = 10
/** This example's: window length in seconds (the EX / EXPIRE argument). */
export const VKSTR_WINDOW = 60
/** This example's: requests user 42 sends in minute 1 and in minute 2. */
export const VKSTR_BURST = 30
export const VKSTR_NEXT = 10

export function vkstrParams(params: Params): VkstrSetup {
  const m = String(p(params, 'method', 'incr'))
  return {
    method: (m === 'getset' || m === 'increx' ? m : 'incr') as VkstrMethod,
    servers: Math.max(1, Math.round(Number(p(params, 'servers', 3)))),
    crash: Boolean(p(params, 'crash', false)),
  }
}

/** GET then SET in rounds of `servers`: every round reads the same n and stores n + 1. */
function racedWindow(requests: number, servers: number) {
  const rounds = Math.ceil(requests / servers)
  let admitted = 0
  for (let r = 0; r < rounds; r++) {
    const size = Math.min(servers, requests - r * servers)
    if (r < VKSTR_LIMIT) admitted += size
  }
  return { counter: rounds, admitted }
}

export function vkstrOutcome(s: VkstrSetup) {
  let counter: number, admitted: number, ttl: number, allowed2: number, counter2: number
  if (s.method === 'getset') {
    const one = racedWindow(VKSTR_BURST, s.servers)
    const two = racedWindow(VKSTR_NEXT, s.servers)
    counter = one.counter; admitted = one.admitted; ttl = VKSTR_WINDOW
    allowed2 = two.admitted; counter2 = two.counter
  } else if (s.method === 'incr') {
    counter = VKSTR_BURST; admitted = VKSTR_LIMIT
    const leaked = s.crash
    ttl = leaked ? -1 : VKSTR_WINDOW
    // Without a TTL the window never ends: minute 2 starts from 30, so every reply is above the limit.
    allowed2 = leaked ? 0 : Math.min(VKSTR_NEXT, VKSTR_LIMIT)
    counter2 = leaked ? VKSTR_BURST + VKSTR_NEXT : VKSTR_NEXT
  } else {
    // UBOUND 10 rejects the 11th to 30th calls with [10, 0]: the counter stops at the bound.
    counter = Math.min(VKSTR_BURST, VKSTR_LIMIT); admitted = counter; ttl = VKSTR_WINDOW
    allowed2 = Math.min(VKSTR_NEXT, VKSTR_LIMIT); counter2 = allowed2
  }
  // Increments a client believed it stored: every GET then SET and every INCR; only applied INCREX calls.
  const believed = s.method === 'increx' ? admitted : VKSTR_BURST
  const lost = believed - counter
  const leaked = s.method === 'incr' && s.crash
  return {
    ...s,
    counter,
    admitted,
    rejected: VKSTR_BURST - admitted,
    over: Math.max(0, admitted - VKSTR_LIMIT),
    lost,
    ttl,
    leaked,
    allowed2,
    counter2,
    invites: admitted + allowed2,
    commands: s.method === 'getset' ? '2: GET and SET' : s.method === 'incr' ? '1, plus EXPIRE once' : '1: INCREX',
    rounds: s.method === 'getset' ? Math.ceil(VKSTR_BURST / s.servers) : VKSTR_BURST,
  }
}

const methodName: Record<VkstrMethod, string> = { getset: 'GET then SET', incr: 'INCR then EXPIRE', increx: 'INCREX' }

type Step = (ctx: SimContext) => void

function vkstrSteps(s: VkstrSetup): Step[] {
  const o = vkstrOutcome(s)
  const first: Step = (ctx) => {
    ctx.emit({ hops: ['user', 'app'], color: COLORS.request, tag: 'POST /invite x30' })
    if (s.method === 'getset') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET rate:user42', back: true, backColor: COLORS.hit, backTag: '(nil)', delay: 0.3 })
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'SET rate:user42 1 EX 60', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.8 })
      ctx.log('valkey', `"GET" "rate:user42" from ${s.servers} server${s.servers > 1 ? 's' : ''} at once: all read (nil)`, 'info')
    } else if (s.method === 'incr') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCR rate:user42', back: true, backColor: COLORS.hit, backTag: '(integer) 1', delay: 0.3 })
      if (s.crash) {
        ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'EXPIRE rate:user42 60', dropAt: 0.4, dropTag: 'server died', delay: 0.8 })
        ctx.log('app', 'app server 1 got (integer) 1 and died before sending EXPIRE', 'err')
      } else {
        ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'EXPIRE rate:user42 60', back: true, backColor: COLORS.hit, backTag: '(integer) 1', delay: 0.8 })
        ctx.log('valkey', '"INCR" "rate:user42" -> 1, then "EXPIRE" "rate:user42" "60"', 'info')
      }
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCREX rate:user42 EX 60 ENX', back: true, backColor: COLORS.hit, backTag: '[1, 1]', delay: 0.3 })
      ctx.log('valkey', '"INCREX" "rate:user42" "EX" "60" "ENX" "BYINT" "1" "UBOUND" "10" -> [1, 1], TTL 60', 'info')
      if (s.crash) ctx.log('app', 'a server dies after its first command: INCREX already set the TTL', 'ok')
    }
  }
  const burst: Step = (ctx) => {
    if (s.method === 'getset') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: `GET x${s.servers}: same value`, back: true, backColor: COLORS.hit, backTag: '"4"' })
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: `SET rate:user42 5 KEEPTTL x${s.servers}`, back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.6 })
      ctx.log('app', `${s.servers} server${s.servers > 1 ? 's' : ''} read "4", each stores 5: one increment kept per round`, s.servers > 1 ? 'warn' : 'info')
      if (s.crash) ctx.log('app', 'a server dies after a GET: its SET is never sent, the TTL was set by the first SET', 'info')
    } else if (s.method === 'incr') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCR rate:user42', back: true, backColor: COLORS.hit, backTag: '(integer) 5' })
      ctx.log('valkey', `"INCR" from ${s.servers} servers, one command at a time: replies 2, 3, 4, 5 ...`, 'info')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCREX rate:user42 EX 60 ENX', back: true, backColor: COLORS.hit, backTag: '[5, 1]' })
      ctx.log('valkey', 'ENX: the TTL stays as set by the first call, the window does not move', 'info')
    }
  }
  const limit: Step = (ctx) => {
    if (s.method === 'getset') {
      if (o.over > 0) {
        ctx.emit({ hops: ['app', 'mailer'], color: COLORS.request, tag: `send ${o.admitted} invites`, back: true, backColor: COLORS.hit, backTag: 'sent' })
        ctx.log('app', `the counter reads only ${o.counter} after ${VKSTR_BURST} requests: ${o.admitted} admitted, ${o.over} over the limit`, 'err')
      } else {
        ctx.emit({ hops: ['app', 'mailer'], color: COLORS.request, tag: `send ${o.admitted} invites`, back: true, backColor: COLORS.hit, backTag: 'sent' })
        ctx.emit({ hops: ['app', 'user'], color: COLORS.error, tag: `429 x${o.rejected}`, delay: 0.4 })
        ctx.log('app', `one server: no overlap, the counter reaches ${o.counter}`, 'ok')
      }
    } else if (s.method === 'incr') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCR rate:user42', back: true, backColor: COLORS.error, backTag: '(integer) 11: over' })
      ctx.emit({ hops: ['app', 'user'], color: COLORS.error, tag: '429 x20', delay: 0.5 })
      ctx.log('app', `replies 1 to ${VKSTR_LIMIT} admitted, 11 to ${VKSTR_BURST} rejected; the counter keeps counting to ${o.counter}`, 'info')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCREX ... UBOUND 10', back: true, backColor: COLORS.error, backTag: '[10, 0]: rejected' })
      ctx.emit({ hops: ['app', 'user'], color: COLORS.error, tag: '429 x20', delay: 0.5 })
      ctx.log('valkey', 'the 11th to 30th calls reply [10, 0]: value and TTL unchanged', 'info')
    }
  }
  const ttl: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.sync, tag: 'TTL rate:user42', back: true, backColor: o.leaked ? COLORS.error : COLORS.hit, backTag: o.leaked ? '(integer) -1' : '(integer) 60' })
    if (o.leaked) ctx.log('valkey', 'rate:user42 has no expire: TTL -1, the window never ends', 'err')
    else ctx.log('valkey', `rate:user42 expires ${VKSTR_WINDOW} s after the window's first request`, 'ok')
  }
  const next: Step = (ctx) => {
    ctx.emit({ hops: ['user', 'app'], color: COLORS.request, tag: 'POST /invite x10, minute 2' })
    if (o.leaked) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'INCR rate:user42', back: true, backColor: COLORS.error, backTag: '(integer) 31', delay: 0.3 })
      ctx.emit({ hops: ['app', 'user'], color: COLORS.error, tag: '429 x10', delay: 0.8 })
      ctx.log('app', 'minute 2: replies 31 to 40, every request rejected until someone deletes the key', 'err')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: s.method === 'increx' ? 'INCREX rate:user42 EX 60 ENX' : s.method === 'incr' ? 'INCR rate:user42' : 'GET rate:user42', back: true, backColor: COLORS.hit, backTag: s.method === 'increx' ? '[1, 1]' : s.method === 'incr' ? '(integer) 1' : '(nil)', delay: 0.3 })
      ctx.emit({ hops: ['app', 'mailer'], color: COLORS.request, tag: `send ${o.allowed2} invites`, back: true, backColor: COLORS.hit, backTag: 'sent', delay: 0.8 })
      ctx.log('app', `minute 2: a new window, ${o.allowed2} of ${VKSTR_NEXT} admitted`, 'ok')
    }
  }
  return [first, burst, limit, ttl, next, () => {}]
}

/** One step of the two minutes per cycle, then a pause before it repeats. */
export function vkstrCycle(round: number, ctx: SimContext) {
  const steps = vkstrSteps(vkstrParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkstrStats(ctx: SimContext): Stat[] {
  const s = vkstrParams(ctx.params)
  const o = vkstrOutcome(s)
  return [
    { node: 'user', label: 'Requests sent', value: `${VKSTR_BURST} in minute 1`, num: VKSTR_BURST },
    { node: 'user', label: 'Allowed in minute 2', value: String(o.allowed2), num: o.allowed2, tone: o.allowed2 ? 'good' : 'bad', failure: o.leaked ? 'rate:user42 has no TTL: user 42 is blocked for good' : undefined },
    { node: 'app', label: 'Servers at once', value: String(s.servers), num: s.servers },
    { node: 'app', label: 'Admitted, minute 1', value: String(o.admitted), num: o.admitted, tone: o.over ? 'bad' : 'good' },
    { node: 'app', label: 'Rejected, minute 1', value: String(o.rejected), num: o.rejected },
    { node: 'app', label: 'Let through over limit', value: String(o.over), num: o.over, tone: o.over ? 'bad' : 'good' },
    { node: 'valkey', label: 'Final counter', value: String(o.counter), num: o.counter },
    { node: 'valkey', label: 'Lost increments', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'valkey', label: 'Counter TTL', value: o.ttl < 0 ? '-1: never expires' : `${o.ttl} s from first request`, num: o.ttl, tone: o.ttl < 0 ? 'bad' : 'good' },
    { node: 'valkey', label: 'Commands per request', value: o.commands },
    { node: 'mailer', label: 'Invites sent', value: `${o.invites} in 2 minutes`, num: o.invites },
  ]
}

export function vkstrConfig(ctx: SimContext): ConfigFile[] {
  const s = vkstrParams(ctx.params)
  const o = vkstrOutcome(s)
  const code = s.method === 'getset'
    ? ['n = GET rate:user42', 'if n >= 10: reject', 'if n is nil: SET rate:user42 1 EX 60', 'else:        SET rate:user42 n+1 KEEPTTL']
    : s.method === 'incr'
      ? ['n = INCR rate:user42', 'if n == 1: EXPIRE rate:user42 60', 'if n > 10: reject']
      : ['n, applied = INCREX rate:user42 EX 60 ENX BYINT 1 UBOUND 10', 'if applied == 0: reject']
  return [{
    node: 'app',
    path: `limiter: ${methodName[s.method]}`,
    text: code.join('\n'),
  }, {
    node: 'valkey',
    path: 'this example',
    text: [
      `limit: ${VKSTR_LIMIT} requests per ${VKSTR_WINDOW} s window, key rate:user42`,
      `minute 1: ${VKSTR_BURST} requests from ${s.servers} app server${s.servers > 1 ? 's' : ''} at once`,
      `final counter ${o.counter}, lost increments ${o.lost}, admitted ${o.admitted}`,
      o.leaked ? 'a server died between INCR and EXPIRE: TTL -1' : `TTL ${VKSTR_WINDOW} s from the first request`,
      `minute 2: ${o.allowed2} of ${VKSTR_NEXT} admitted`,
    ].join('\n'),
  }]
}
