import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A sliding window rate limiter on a Valkey sorted set: trim, add, count, and what each choice costs ──
//
// Valkey docs, Sorted Sets (valkey.io/topics/sorted-sets): members are unique strings ordered by a floating point
// score; rate limiters are a listed use ("a sliding-window rate limiter"); most operations are O(log(n)); caution with
// ZRANGE on large replies, O(log(n) + m). Command pages: ZADD O(log(N)) per item, updating an existing member's score
// rather than adding a copy; ZREMRANGEBYSCORE O(log(N)+M), M removed, min and max inclusive, replies with the number
// removed; ZCARD O(1); ZRANGE O(log(N)+M), M returned; EXPIRE deletes the key after the timeout. Transactions: the
// commands of a MULTI are serialized and run as one isolated operation. Scripting (topics/eval-intro): Valkey guarantees
// a script's atomic execution and blocks all server activities while it runs; scripts call commands with server.call().
// valkey.conf (9.2.2): zset-max-listpack-entries 128, zset-max-listpack-value 64. Source, valkey-io/valkey 9.2.2
// src/t_zset.c: zsetAdd converts a listpack to OBJ_ENCODING_BTREE when its length + 1 would pass
// zset_max_listpack_entries or the member is longer than zset_max_listpack_value; zremrangeGenericCommand deletes from
// the ordered index without converting back and deletes the key when it empties. Valkey 9.2 release notes: large sorted
// sets are backed by a B+ tree instead of a skiplist, OBJECT ENCODING reports btree (skiplist in 9.1 and earlier).
// The memory optimization page: the small encodings use up to 10 times less memory, 5 times on average.
//
// The limiter is ClassDojo's rolling-rate-limiter (ClassDojo Engineering, 2015; the module's README and src/index.ts):
// one sorted set per user, scored by the time of each attempt; in one MULTI it runs ZREMRANGEBYSCORE key 0 (now -
// interval), ZADD key now <uuid>, ZRANGE key 0 -1 WITHSCORES and EXPIRE key interval, then blocks the action when more
// than maxInInterval timestamps came back. Blocked actions are added too, so "if a user is continually attempting
// actions more quickly than the allowed rate, all of their actions will be blocked until they pause or slow their
// requests". The post's Express example uses interval 60000 and maxInInterval 100, the limit used here.
//
// The other way, this example's: an EVAL script that trims, counts with ZCARD and adds the attempt only when it is
// allowed. Simplifications, all this example's: one user sends requests evenly spaced at a steady rate; readings are
// the steady state after the first minute (in that first minute the first 100 attempts are allowed in every mode);
// members are 36-character UUIDs, so only the member count decides the encoding; the key starts empty, so a key that
// turned btree earlier and stays btree after trimming is described, not modelled; minDifference, network time and the
// command cost in microseconds are not modelled. "Members sent / min" counts the members (or the single integer) that
// the check returns to the API servers, not bytes.

export type VkzsetRead = 'zrange' | 'zcard'
export interface VkzsetSetup { rate: number; record: boolean; read: VkzsetRead }

/** The rolling-rate-limiter Express example's limit: maxInInterval 100 in an interval of 60000 ms. */
export const VKZSET_LIMIT = 100
export const VKZSET_WINDOW_S = 60
/** valkey.conf 9.2.2 defaults. */
export const VKZSET_LISTPACK_ENTRIES = 128
export const VKZSET_LISTPACK_VALUE = 64
/** rolling-rate-limiter stores a uuid() as each member: 36 characters. */
export const VKZSET_MEMBER_BYTES = 36

export function vkzsetParams(params: Params): VkzsetSetup {
  return {
    rate: Number(p(params, 'rate', 60)),
    record: p(params, 'record', true) !== false,
    read: String(p(params, 'read', 'zrange')) === 'zcard' ? 'zcard' : 'zrange',
  }
}

export function vkzsetOutcome(s: VkzsetSetup) {
  const L = VKZSET_LIMIT
  // Recording every attempt: the window holds every attempt of the last 60 s, blocked or not.
  // Recording only allowed ones: the window never holds more than the limit.
  const kept = s.record ? s.rate : Math.min(s.rate, L)
  // With every attempt recorded, a steady rate above the limit keeps the count above it: nothing gets through.
  const allowed = s.record ? (s.rate <= L ? s.rate : 0) : Math.min(s.rate, L)
  const blocked = s.rate - allowed
  const lockedOut = s.record && s.rate > L
  const encoding = kept > VKZSET_LISTPACK_ENTRIES || VKZSET_MEMBER_BYTES > VKZSET_LISTPACK_VALUE ? 'btree' : 'listpack'
  const reply = s.read === 'zrange' ? kept : 1
  const sent = reply * s.rate
  // In the steady state each check trims the attempts that left the window since the last check.
  const addedPerMin = s.record ? s.rate : allowed
  return {
    ...s,
    limit: L,
    kept,
    allowed,
    blocked,
    lockedOut,
    encoding,
    reply,
    sent,
    over: Math.max(0, kept - L),
    addedPerMin,
    runsAs: s.record ? 'MULTI, 4 commands' : 'EVAL, 1 script',
    commands: s.record ? 4 : 1,
  }
}

type Step = (ctx: SimContext) => void

function vkzsetSteps(s: VkzsetSetup): Step[] {
  const o = vkzsetOutcome(s)
  const replyTag = s.read === 'zrange' ? `${o.reply} members` : `ZCARD ${o.kept}`
  const ask: Step = (ctx) => {
    ctx.emit({ hops: ['user', 'api'], color: COLORS.request, tag: 'POST /notify' })
    ctx.emit({ hops: ['api', 'valkey', 'zkey'], color: COLORS.request, tag: s.record ? 'MULTI ... EXEC' : 'EVAL limiter', delay: 0.4, back: true, backColor: COLORS.sync, backTag: replyTag })
    ctx.log('user', `one user sends ${s.rate} requests a minute; the limit is ${VKZSET_LIMIT} in ${VKZSET_WINDOW_S} s`, 'info')
    ctx.log('valkey', s.record
      ? 'MULTI; ZREMRANGEBYSCORE rl:42 0 <now-60s>; ZADD rl:42 <now> <uuid>; ' + (s.read === 'zrange' ? 'ZRANGE rl:42 0 -1 WITHSCORES' : 'ZCARD rl:42') + '; EXPIRE rl:42 60; EXEC'
      : 'EVAL: ZREMRANGEBYSCORE, ZCARD, then ZADD only if the count is under 100', 'info')
  }
  const trim: Step = (ctx) => {
    ctx.emit({ hops: ['valkey', 'zkey'], color: COLORS.sync, tag: 'ZREMRANGEBYSCORE', back: true, backColor: COLORS.sync, backTag: '(integer) 1' })
    ctx.log('zkey', `ZCARD rl:42 = ${o.kept}; OBJECT ENCODING rl:42 = ${o.encoding}`, o.encoding === 'btree' ? 'warn' : 'info')
    if (o.encoding === 'btree') ctx.log('zkey', `${o.kept} members > zset-max-listpack-entries ${VKZSET_LISTPACK_ENTRIES}: converted to a B+ tree`, 'warn')
  }
  const decide: Step = (ctx) => {
    if (o.allowed > 0) {
      ctx.emit({ hops: ['api', 'push'], color: COLORS.hit, tag: 'send push' })
      ctx.log('push', `${o.allowed} pushes a minute go out`, 'ok')
    }
    if (o.blocked > 0) {
      ctx.emit({ hops: ['user', 'api'], color: COLORS.request, tag: 'POST /notify', delay: 0.3, back: true, backColor: COLORS.error, backTag: '429' })
      ctx.log('api', o.lockedOut
        ? `count stays above ${VKZSET_LIMIT}: every request is blocked, and each one is still added`
        : `${o.blocked} a minute blocked; blocked requests are not added`, o.lockedOut ? 'err' : 'warn')
    } else ctx.log('api', 'count never passes the limit: nothing blocked', 'ok')
  }
  const reply: Step = (ctx) => {
    ctx.emit({ hops: ['zkey', 'valkey', 'api'], color: s.read === 'zrange' && o.reply > VKZSET_LIMIT ? COLORS.miss : COLORS.sync, tag: s.read === 'zrange' ? `${o.reply} members back` : '1 integer back' })
    ctx.log('valkey', `${o.sent} ${s.read === 'zrange' ? 'members' : 'integers'} a minute sent back to the API servers`, s.read === 'zrange' && o.sent > 20000 ? 'warn' : 'info')
  }
  return [ask, trim, decide, reply, () => {}]
}

/** One step of a limiter check per cycle, then a pause before it repeats. */
export function vkzsetCycle(round: number, ctx: SimContext) {
  const steps = vkzsetSteps(vkzsetParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkzsetStats(ctx: SimContext): Stat[] {
  const s = vkzsetParams(ctx.params)
  const o = vkzsetOutcome(s)
  return [
    { node: 'user', label: 'Requests sent / min', value: String(s.rate), num: s.rate },
    { node: 'api', label: 'Blocked / min', value: String(o.blocked), num: o.blocked, tone: o.lockedOut ? 'bad' : o.blocked ? 'neutral' : 'good', failure: o.lockedOut ? 'The user is locked out while it keeps sending' : undefined },
    { node: 'api', label: 'Reply per check', value: s.read === 'zrange' ? `${o.reply} members` : '1 integer', num: o.reply, tone: o.reply > VKZSET_LIMIT ? 'bad' : 'neutral' },
    { node: 'api', label: 'Check runs as', value: o.runsAs },
    { node: 'valkey', label: 'Members sent / min', value: String(o.sent), num: o.sent, tone: o.sent > 20000 ? 'bad' : 'neutral' },
    { node: 'valkey', label: 'Key expires', value: `${VKZSET_WINDOW_S} s after the last add` },
    { node: 'zkey', label: 'Members kept', value: String(o.kept), num: o.kept, tone: o.kept > VKZSET_LIMIT ? 'bad' : 'good' },
    { node: 'zkey', label: 'Encoding', value: o.encoding, tone: o.encoding === 'btree' ? 'bad' : 'good' },
    { node: 'zkey', label: 'Over the limit by', value: String(o.over), num: o.over },
    { node: 'push', label: 'Allowed / min', value: String(o.allowed), num: o.allowed, tone: o.lockedOut ? 'bad' : 'good' },
  ]
}

export function vkzsetConfig(ctx: SimContext): ConfigFile[] {
  const s = vkzsetParams(ctx.params)
  const o = vkzsetOutcome(s)
  const read = s.read === 'zrange' ? 'ZRANGE rl:42 0 -1 WITHSCORES' : 'ZCARD rl:42'
  return [{
    node: 'zkey',
    path: 'valkey.conf',
    text: [
      '# Sorted sets use listpacks when they have a small number of entries,',
      '# and the biggest member does not exceed the following limits:',
      `zset-max-listpack-entries ${VKZSET_LISTPACK_ENTRIES}`,
      `zset-max-listpack-value ${VKZSET_LISTPACK_VALUE}`,
    ].join('\n'),
  }, {
    node: 'api',
    path: 'this example: one limiter check',
    text: (s.record
      ? ['MULTI', 'ZREMRANGEBYSCORE rl:42 0 <now - 60 s>', 'ZADD rl:42 <now> <uuid>', read, 'EXPIRE rl:42 60', 'EXEC', `blocked if more than ${VKZSET_LIMIT} came back`]
      : ['EVAL <limiter script> 1 rl:42 <now> 60000 100 <uuid>', '  ZREMRANGEBYSCORE rl:42 0 <now - 60 s>', '  ZCARD rl:42', `  if count < ${VKZSET_LIMIT}: ZADD rl:42 <now> <uuid>, PEXPIRE 60000`, `  return ${s.read === 'zrange' ? 'ZRANGE rl:42 0 -1 WITHSCORES' : 'the count'}`]
    ).concat([`window: ${o.kept} members, ${o.encoding}`]).join('\n'),
  }]
}
