import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── MULTI, EXEC and WATCH: optimistic check-and-set, retries under contention, and no rollback ──
//
// Valkey docs, Transactions (valkey.io/topics/transactions): MULTI starts a transaction, every later command
// replies QUEUED, and EXEC runs the queue as one isolated step, "A request sent by another client will never be
// served in the middle"; EXEC returns an array with one reply per queued command. WATCHed keys make EXEC
// conditional: "If at least one watched key is modified before the EXEC command, the whole transaction aborts, and
// EXEC returns a Null reply"; the docs' answer is to repeat the operation (optimistic locking). Modifications by
// other clients and by Valkey itself (expiration, eviction) count; commands inside the transaction do not. EXEC
// unwatches every key, aborted or not, and so do DISCARD and a closed connection; UNWATCH flushes them. Errors: a
// command that fails to queue (wrong number of arguments, wrong name, OOM) makes EXEC reply "-EXECABORT Transaction
// discarded because of previous errors."; a command that fails after EXEC (WRONGTYPE) does not stop the others:
// "Valkey does not support rollbacks of transactions". Valkey 9.2.0 added EXEC conditions (IFEQ, IFNE, NX, XX)
// that abort with the same Null reply without a WATCH round trip (valkey.io/commands/exec).
// Source, valkey-io/valkey 9.2.2 src/multi.c: touchWatchedKey sets dirty_cas on every client watching a modified
// key; execCommand checks dirty_exec first (EXECABORT) and dirty_cas second (null array), then
// checkExecConditions, then unwatchAllKeys and runs the queue; a queued command's error is only written into the
// reply array. src/server.c rejects WATCH inside MULTI (NO_MULTI) and queues every other command with QUEUED.
//
// The story, all this example's: acct:a holds 100 and acct:b 0. A burst of clients each want to move 30 from acct:a
// to acct:b: WATCH acct:a, GET acct:a, and if the balance is at least 30, MULTI, DECRBY acct:a 30,
// INCRBY acct:b 30, EXEC; if not, UNWATCH and decline. On a Null reply the client reads again and retries.
// Simplifications, this example's: every client starts at the same instant, and in each round all remaining
// clients read before the first EXEC arrives, so exactly one EXEC per round runs (the worst case for contention);
// clients never give up on retries (with 12 clients nobody needs more than 3 attempts); without WATCH every client
// reads 100 before any EXEC runs. In the "runtime" case acct:b was left holding a hash by a bug, so INCRBY fails
// with WRONGTYPE at EXEC; in the "queued" case the client sends INCRBY without its increment, which fails while
// queuing. A client that gets an error reply stops and does not retry.

export type VkwatchFault = 'valid' | 'runtime' | 'queued'
export interface VkwatchSetup { clients: number; watch: boolean; fault: VkwatchFault }

/** This example's: the starting balance of acct:a and the amount each client moves. */
export const VKWATCH_START = 100
export const VKWATCH_AMOUNT = 30

export function vkwatchParams(params: Params): VkwatchSetup {
  const f = String(p(params, 'fault', 'valid'))
  const clients = Math.max(1, Math.min(12, Math.round(Number(p(params, 'clients', 6)))))
  return {
    clients,
    watch: Boolean(p(params, 'watch', true)),
    fault: (f === 'runtime' || f === 'queued' ? f : 'valid') as VkwatchFault,
  }
}

export function vkwatchOutcome(s: VkwatchSetup) {
  const n = s.clients
  const fits = Math.floor(VKWATCH_START / VKWATCH_AMOUNT) // 3 withdrawals fit in 100
  let execCalls: number, nulls: number, ran: number, declined: number, rounds: number
  if (s.fault === 'queued') {
    // INCRBY fails to queue: every EXEC answers EXECABORT before any WATCH check matters, nothing runs.
    execCalls = n; nulls = 0; ran = 0; declined = 0; rounds = 1
  } else if (s.watch) {
    // One EXEC per round runs and touches acct:a; every other watcher gets a Null reply and retries.
    rounds = Math.min(n, fits)
    execCalls = 0
    for (let i = 0; i < rounds; i++) execCalls += n - i
    ran = rounds
    nulls = execCalls - ran
    declined = n - rounds
  } else {
    // Everyone read 100 and passed the check; nothing makes EXEC conditional, so every EXEC runs.
    execCalls = n; nulls = 0; ran = n; declined = 0; rounds = 1
  }
  const balanceA = VKWATCH_START - VKWATCH_AMOUNT * ran
  const creditedB = s.fault === 'valid' ? VKWATCH_AMOUNT * ran : 0
  const missing = VKWATCH_START - balanceA - creditedB
  const errors = s.fault === 'queued' ? n : s.fault === 'runtime' ? ran : 0
  return {
    ...s,
    fits,
    rounds,
    execCalls,
    nulls,
    ran,
    declined,
    errors,
    balanceA,
    overdrawn: Math.max(0, -balanceA),
    creditedB,
    missing,
    retriesPerSuccess: ran > 0 ? Math.round((nulls / ran) * 10) / 10 : 0,
    maxAttempts: s.watch && s.fault !== 'queued' ? rounds : 1,
  }
}

const faultName: Record<VkwatchFault, string> = {
  valid: 'all queued commands valid',
  runtime: 'acct:b holds a hash: INCRBY fails at EXEC',
  queued: 'INCRBY sent without its increment',
}

type Step = (ctx: SimContext) => void

function vkwatchSteps(s: VkwatchSetup): Step[] {
  const o = vkwatchOutcome(s)
  const read: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'tx', 'a'], color: COLORS.request, tag: s.watch ? 'WATCH acct:a, GET' : 'GET acct:a', back: true, backColor: COLORS.hit, backTag: `"${VKWATCH_START}"` })
    ctx.log('app', `${s.clients} client${s.clients > 1 ? 's' : ''} read acct:a = ${VKWATCH_START} and each plans to move ${VKWATCH_AMOUNT}`, 'info')
    if (s.watch) ctx.log('tx', `${s.clients} connection${s.clients > 1 ? 's' : ''} watching acct:a`, 'info')
  }
  const queue: Step = (ctx) => {
    if (s.fault === 'queued') {
      ctx.emit({ hops: ['app', 'tx'], color: COLORS.request, tag: 'INCRBY acct:b', back: true, backColor: COLORS.error, backTag: 'ERR wrong number of arguments' })
      ctx.log('tx', "INCRBY acct:b -> ERR wrong number of arguments for 'incrby' command; the transaction is flagged", 'err')
      return
    }
    ctx.emit({ hops: ['app', 'tx'], color: COLORS.request, tag: 'MULTI, DECRBY, INCRBY', back: true, backColor: COLORS.hit, backTag: 'OK, QUEUED, QUEUED' })
    ctx.log('tx', 'MULTI -> OK; DECRBY acct:a 30 -> QUEUED; INCRBY acct:b 30 -> QUEUED', 'info')
  }
  const first: Step = (ctx) => {
    if (s.fault === 'queued') {
      ctx.emit({ hops: ['app', 'tx'], color: COLORS.request, tag: 'EXEC', back: true, backColor: COLORS.error, backTag: 'EXECABORT' })
      ctx.log('tx', `EXECABORT Transaction discarded because of previous errors. (x${s.clients}); nothing ran`, 'err')
      return
    }
    ctx.emit({ hops: ['app', 'tx', 'a'], color: COLORS.request, tag: 'EXEC: DECRBY acct:a 30', back: true, backColor: COLORS.hit, backTag: `${VKWATCH_START - VKWATCH_AMOUNT}` })
    if (s.fault === 'runtime') {
      ctx.emit({ hops: ['tx', 'b'], color: COLORS.request, tag: 'INCRBY acct:b 30', back: true, backColor: COLORS.error, backTag: 'WRONGTYPE', delay: 0.3 })
      ctx.log('b', 'INCRBY acct:b 30 -> WRONGTYPE Operation against a key holding the wrong kind of value', 'err')
      ctx.log('a', 'DECRBY already ran: no rollback, 30 left acct:a and arrived nowhere', 'warn')
    } else {
      ctx.emit({ hops: ['tx', 'b'], color: COLORS.sync, tag: 'INCRBY acct:b 30', back: true, backColor: COLORS.hit, backTag: '30', delay: 0.3 })
      ctx.log('tx', 'the first EXEC runs both commands in one step', 'ok')
    }
  }
  const rest: Step = (ctx) => {
    if (s.fault === 'queued') {
      ctx.log('a', `acct:a still ${o.balanceA}: an EXECABORT runs no command`, 'info')
      return
    }
    if (s.watch) {
      if (s.clients > 1) {
        ctx.emit({ hops: ['app', 'tx'], color: COLORS.request, tag: 'EXEC', back: true, backColor: COLORS.miss, backTag: '(nil): acct:a changed' })
        ctx.log('tx', `round 1: ${s.clients - 1} EXEC${s.clients > 2 ? 's' : ''} return a Null reply; the watched key was touched`, 'warn')
      } else ctx.log('tx', 'one client, no conflict: no Null reply', 'ok')
    } else {
      ctx.emit({ hops: ['app', 'tx', 'a'], color: COLORS.request, tag: 'EXEC: DECRBY acct:a 30', back: true, backColor: COLORS.hit, backTag: 'runs anyway' })
      ctx.log('a', `every EXEC runs on a stale check: acct:a = ${o.balanceA}`, o.overdrawn ? 'err' : 'info')
    }
  }
  const retry: Step = (ctx) => {
    if (s.fault === 'queued' || !s.watch) {
      ctx.log('app', s.fault === 'queued' ? `${o.errors} error replies, no retries` : `${o.ran} EXECs ran, 0 Null replies${o.overdrawn ? `, acct:a overdrawn by ${o.overdrawn}` : ''}`, o.overdrawn || o.errors ? 'err' : 'ok')
      return
    }
    if (o.rounds > 1) {
      ctx.emit({ hops: ['app', 'tx', 'a'], color: COLORS.request, tag: 'retry: WATCH, GET', back: true, backColor: COLORS.hit, backTag: `"${VKWATCH_START - VKWATCH_AMOUNT}"` })
      ctx.log('app', `the ${s.clients - 1} losers read again and retry; ${o.rounds} rounds, ${o.execCalls} EXEC calls in all`, 'info')
    }
    if (o.declined) {
      ctx.emit({ hops: ['app', 'tx'], color: COLORS.request, tag: 'UNWATCH', back: true, backColor: COLORS.hit, backTag: 'OK', delay: 0.4 })
      ctx.log('app', `${o.declined} client${o.declined > 1 ? 's' : ''} read ${o.balanceA}, below ${VKWATCH_AMOUNT}: UNWATCH and decline`, 'info')
    }
  }
  const summary: Step = (ctx) => {
    ctx.log('a', `acct:a = ${o.balanceA}`, o.overdrawn ? 'err' : 'ok')
    ctx.log('b', `acct:b credited ${o.creditedB}; missing ${o.missing}`, o.missing ? 'err' : 'ok')
  }
  return [read, queue, first, rest, retry, summary]
}

/** One step of the burst per cycle, then a pause before it repeats. */
export function vkwatchCycle(round: number, ctx: SimContext) {
  const steps = vkwatchSteps(vkwatchParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkwatchStats(ctx: SimContext): Stat[] {
  const s = vkwatchParams(ctx.params)
  const o = vkwatchOutcome(s)
  return [
    { node: 'app', label: 'EXECs that ran', value: String(o.ran), num: o.ran },
    { node: 'app', label: 'Declined: balance too low', value: String(o.declined), num: o.declined },
    { node: 'app', label: 'Error replies', value: String(o.errors), num: o.errors, tone: o.errors ? 'bad' : 'good' },
    { node: 'tx', label: 'EXEC calls', value: String(o.execCalls), num: o.execCalls },
    { node: 'tx', label: 'Null replies', value: String(o.nulls), num: o.nulls, tone: o.nulls ? 'neutral' : 'good' },
    { node: 'tx', label: 'Retries per success', value: o.ran ? String(o.retriesPerSuccess) : 'none ran', num: o.retriesPerSuccess },
    { node: 'a', label: 'Balance of acct:a', value: String(o.balanceA), num: o.balanceA, tone: o.balanceA < 0 ? 'bad' : 'good' },
    { node: 'a', label: 'Overdrawn by', value: String(o.overdrawn), num: o.overdrawn, tone: o.overdrawn ? 'bad' : 'good', failure: o.overdrawn ? 'acct:a went below zero on a stale check' : undefined },
    { node: 'b', label: 'Credited to acct:b', value: String(o.creditedB), num: o.creditedB },
    { node: 'b', label: 'Money missing', value: String(o.missing), num: o.missing, tone: o.missing ? 'bad' : 'good', failure: o.missing ? 'DECRBY ran, INCRBY failed: no rollback' : undefined },
  ]
}

export function vkwatchConfig(ctx: SimContext): ConfigFile[] {
  const s = vkwatchParams(ctx.params)
  const o = vkwatchOutcome(s)
  const incr = s.fault === 'queued' ? 'INCRBY acct:b' : 'INCRBY acct:b 30'
  return [{
    node: 'app',
    path: 'each client (valkey-cli syntax)',
    text: [
      ...(s.watch ? ['WATCH acct:a'] : []),
      'GET acct:a            # if below 30: UNWATCH, stop',
      'MULTI',
      'DECRBY acct:a 30',
      incr,
      `EXEC                  # ${s.watch ? '(nil): read again, retry' : 'no condition: always runs'}`,
    ].join('\n'),
  }, {
    node: 'tx',
    path: 'this example',
    text: [
      `clients at once: ${s.clients}`,
      `acct:a starts at ${VKWATCH_START}, acct:b at 0; each client moves ${VKWATCH_AMOUNT}`,
      `queued commands: ${faultName[s.fault]}`,
      `rounds: ${o.rounds}; EXEC calls: ${o.execCalls}; Null replies: ${o.nulls}`,
      `acct:a = ${o.balanceA}, acct:b = ${o.creditedB}`,
    ].join('\n'),
  }]
}
