import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Big keys and slow commands: DEL, UNLINK, lazyfree-lazy-user-del and the slow log ──
//
// What the Valkey docs and source say (valkey.io and valkey-io/valkey at tag 9.2.2, read 2026-12-15):
// - Topics, Diagnosing latency issues: Valkey executes commands one at a time on its main thread; when one request
//   is slow to serve, all the other clients wait for it.
// - DEL: O(M) for a key holding a list, set, sorted set or hash with M elements. UNLINK: O(1) per key, "then the
//   command does O(N) work in a different thread in order to reclaim memory".
// - valkey.conf (9.2.2), LAZY FREEING: deleting an aggregate value with millions of elements synchronously can block
//   the server "for a long time (even seconds)"; "Starting from Valkey 8.0, lazy freeing is enabled by default";
//   lazyfree-lazy-user-del yes decides whether DEL frees lazily; UNLINK always does. src/db.c: delCommand calls
//   delGenericCommand(c, server.lazyfree_lazy_user_del), unlinkCommand calls delGenericCommand(c, 1).
//   src/lazyfree.c: the free effort of a hash in a hashtable encoding is its number of fields; only an object with
//   an effort above LAZYFREE_THRESHOLD (64) goes to the background (bio) lazyfree thread, smaller ones are freed at
//   once. hash-max-listpack-entries is 512, so a hash this big is a hashtable.
// - valkey.conf and src/commandlog.c (8.1 and later): the slow log is now the SLOW type of the command log;
//   commandlog-execution-slower-than 10000 (microseconds, alias slowlog-log-slower-than) logs a command whose execution
//   time is at or above it, with commandlog-slow-execution-max-len 128 entries kept; the time excludes I/O.
//   commandlog-reply-larger-than 1048576 bytes logs a large reply. HGETALL is O(N) in the size of the hash.
//
// Simplifications, all this example's: freeing one field costs 1 microsecond, reading one field into an HGETALL
// reply 0.5 microseconds and an HGETALL reply takes 40 bytes per field; unlinking a key from the keyspace costs
// 10 microseconds on the main thread; the other clients send 10000 GETs a second and a GET itself takes no time.
// The background thread is taken to free at the same per-field cost as the main thread, with no effect on the main
// thread. The hash always has more than 64 fields (the slider starts at 100 thousand), so the listpack case and
// LAZYFREE_THRESHOLD are described, not modelled; the slow log threshold stays at its default.

export type VkbigCommand = 'del' | 'unlink' | 'hgetall'
export interface VkbigSetup { command: VkbigCommand; fields: number; lazy: boolean }

/** This example's: microseconds to free one hash field. */
export const VKBIG_FREE_US = 1
/** This example's: microseconds to add one field and its value to an HGETALL reply. */
export const VKBIG_READ_US = 0.5
/** This example's: microseconds on the main thread to unlink a key and hand its value to the lazyfree thread. */
export const VKBIG_UNLINK_US = 10
/** This example's: bytes of reply per field (field, value and RESP framing). */
export const VKBIG_REPLY_BYTES = 40
/** This example's: GET commands a second from the other clients. */
export const VKBIG_GETS = 10000
/** valkey.conf defaults (9.2.2). */
export const VKBIG_SLOW_US = 10000
export const VKBIG_LARGE_REPLY = 1048576
export const VKBIG_LAZYFREE_THRESHOLD = 64

export function vkbigParams(params: Params): VkbigSetup {
  const c = String(p(params, 'command', 'del'))
  const lazy: unknown = p(params, 'lazy', true)
  return {
    command: (c === 'unlink' || c === 'hgetall' ? c : 'del') as VkbigCommand,
    fields: Number(p(params, 'fields', 1000)),
    lazy: lazy === true || lazy === 'true',
  }
}

export function vkbigOutcome(s: VkbigSetup) {
  const n = s.fields * 1000
  const deletes = s.command !== 'hgetall'
  /** DEL follows lazyfree-lazy-user-del; UNLINK is always lazy. */
  const lazyPath = deletes && (s.command === 'unlink' || s.lazy)
  const freedMain = deletes && !lazyPath ? n : 0
  const freedBg = lazyPath ? n : 0
  const execUs = !deletes ? n * VKBIG_READ_US : lazyPath ? VKBIG_UNLINK_US : n * VKBIG_FREE_US
  const blockedMs = execUs / 1000
  const replyBytes = deletes ? 2 : n * VKBIG_REPLY_BYTES
  const slow = execUs >= VKBIG_SLOW_US ? 1 : 0
  const largeReply = replyBytes >= VKBIG_LARGE_REPLY ? 1 : 0
  return {
    ...s,
    n,
    deletes,
    lazyPath,
    freedMain,
    freedBg,
    execUs,
    blockedMs,
    bgMs: (freedBg * VKBIG_FREE_US) / 1000,
    replyBytes,
    replyMb: Math.round(replyBytes / 100000) / 10,
    slow,
    largeReply,
    heldGets: Math.round((blockedMs * VKBIG_GETS) / 1000),
    keyLeft: !deletes,
  }
}

const cmdName: Record<VkbigCommand, string> = { del: 'DEL', unlink: 'UNLINK', hgetall: 'HGETALL' }
const ms = (v: number) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 100) / 100))

type Step = (ctx: SimContext) => void

function vkbigSteps(s: VkbigSetup): Step[] {
  const o = vkbigOutcome(s)
  const cmd = `${cmdName[s.command]} big:hash`
  const normal: Step = (ctx) => {
    ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', back: true, backColor: COLORS.hit, backTag: 'value' })
    ctx.log('main', `big:hash is a hashtable with ${o.n} fields; the other clients send ${VKBIG_GETS} GETs a second`, 'info')
  }
  const send: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'main'], color: COLORS.request, tag: cmd })
    ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', delay: 0.3 })
    ctx.log('job', `the cleanup job sends ${cmd}`, 'info')
  }
  const run: Step = (ctx) => {
    if (o.lazyPath) {
      ctx.emit({ hops: ['main', 'lazyfree'], color: COLORS.sync, tag: `free ${o.n} fields` })
      ctx.emit({ hops: ['main', 'job'], color: COLORS.hit, tag: '(integer) 1', delay: 0.2 })
      ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', back: true, backColor: COLORS.hit, backTag: 'value', delay: 0.4 })
      ctx.log('main', `${cmdName[s.command]} unlinks the key in ${VKBIG_UNLINK_US} us; the value goes to the lazyfree thread`, 'ok')
    } else if (o.deletes) {
      ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', dropAt: 1, dropTag: `waits ${ms(o.blockedMs)} ms` })
      ctx.log('main', `lazyfree-lazy-user-del no: DEL frees ${o.n} fields on the main thread for ${ms(o.blockedMs)} ms`, 'err')
      ctx.log('others', `${o.heldGets} GETs queue behind the DEL`, 'warn')
    } else {
      ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', dropAt: 1, dropTag: `waits ${ms(o.blockedMs)} ms` })
      ctx.log('main', `HGETALL walks ${o.n} fields for ${ms(o.blockedMs)} ms and builds a ${o.replyMb} MB reply`, 'err')
    }
  }
  const after: Step = (ctx) => {
    if (o.lazyPath) {
      ctx.emit({ hops: ['lazyfree', 'main'], color: COLORS.sync, tag: `freed in ${ms(o.bgMs)} ms` })
      ctx.log('lazyfree', `the lazyfree thread frees ${o.n} fields in ${ms(o.bgMs)} ms while the main thread serves`, 'ok')
    } else {
      ctx.emit({ hops: ['main', 'job'], color: COLORS.miss, tag: o.deletes ? '(integer) 1' : `${o.replyMb} MB reply`, delay: 0.1 })
      ctx.emit({ hops: ['main', 'others'], color: COLORS.miss, tag: `value, ${ms(o.blockedMs)} ms late`, delay: 0.3 })
    }
  }
  const log: Step = (ctx) => {
    if (o.slow) {
      ctx.emit({ hops: ['main', 'log'], color: COLORS.error, tag: `slow: ${o.execUs} us` })
      ctx.log('log', `slow log entry: ${cmd}, ${o.execUs} microseconds`, 'warn')
    } else {
      ctx.log('log', `${o.execUs} us is under commandlog-execution-slower-than ${VKBIG_SLOW_US}: not logged`, 'info')
    }
    if (o.largeReply) {
      ctx.emit({ hops: ['main', 'log'], color: COLORS.error, tag: `large reply: ${o.replyMb} MB`, delay: 0.3 })
      ctx.log('log', `large-reply entry: ${o.replyBytes} bytes is over ${VKBIG_LARGE_REPLY}`, 'warn')
    }
    ctx.emit({ hops: ['others', 'main'], color: COLORS.request, tag: 'GET session:7', back: true, backColor: COLORS.hit, backTag: 'value', delay: 0.5 })
  }
  return [normal, send, run, after, log, () => {}]
}

/** One step of the command per cycle, then a pause before it repeats. */
export function vkbigCycle(round: number, ctx: SimContext) {
  const steps = vkbigSteps(vkbigParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkbigStats(ctx: SimContext): Stat[] {
  const s = vkbigParams(ctx.params)
  const o = vkbigOutcome(s)
  return [
    { node: 'job', label: 'Command sent', value: `${cmdName[s.command]} big:hash` },
    { node: 'job', label: 'Key after the command', value: o.keyLeft ? 'still there' : 'gone' },
    { node: 'others', label: "Other clients' worst wait", value: `${ms(o.blockedMs)} ms`, num: o.blockedMs, tone: o.slow ? 'bad' : 'good' },
    { node: 'others', label: 'GETs held up', value: String(o.heldGets), num: o.heldGets, tone: o.heldGets ? 'bad' : 'good' },
    { node: 'main', label: 'Main thread blocked', value: `${ms(o.blockedMs)} ms`, num: o.blockedMs, tone: o.slow ? 'bad' : 'good', failure: o.blockedMs >= 100 ? 'The main thread is stuck in one command' : undefined },
    { node: 'main', label: 'Freed on main thread', value: String(o.freedMain), num: o.freedMain, tone: o.freedMain ? 'bad' : 'neutral' },
    { node: 'main', label: 'Free effort of big:hash', value: `${o.n} fields`, num: o.n },
    { node: 'lazyfree', label: 'Freed in background', value: String(o.freedBg), num: o.freedBg, tone: o.freedBg ? 'good' : 'neutral' },
    { node: 'lazyfree', label: 'Background free time', value: `${ms(o.bgMs)} ms`, num: o.bgMs },
    { node: 'log', label: 'Slow log entries', value: String(o.slow), num: o.slow, tone: o.slow ? 'bad' : 'good' },
    { node: 'log', label: 'Logged execution time', value: o.slow ? `${o.execUs} us` : 'not logged', num: o.slow ? o.execUs : 0 },
    { node: 'log', label: 'Large-reply entries', value: String(o.largeReply), num: o.largeReply, tone: o.largeReply ? 'bad' : 'good' },
  ]
}

export function vkbigConfig(ctx: SimContext): ConfigFile[] {
  const s = vkbigParams(ctx.params)
  const o = vkbigOutcome(s)
  return [{
    node: 'main',
    path: 'valkey.conf',
    text: [
      `lazyfree-lazy-user-del ${s.lazy ? 'yes' : 'no'}`,
      'lazyfree-lazy-server-del yes',
      'hash-max-listpack-entries 512',
      `commandlog-execution-slower-than ${VKBIG_SLOW_US}`,
      'commandlog-slow-execution-max-len 128',
      `commandlog-reply-larger-than ${VKBIG_LARGE_REPLY}`,
    ].join('\n'),
  }, {
    node: 'job',
    path: 'this example',
    text: [
      `command: ${cmdName[s.command]} big:hash, ${o.n} fields`,
      `freeing a field: ${VKBIG_FREE_US} us, reading one: ${VKBIG_READ_US} us`,
      `other clients: ${VKBIG_GETS} GETs a second`,
      o.lazyPath ? 'value freed by the lazyfree thread' : o.deletes ? 'value freed on the main thread' : 'value read on the main thread',
    ].join('\n'),
  }]
}
