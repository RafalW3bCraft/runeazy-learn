import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A long Lua script in Valkey: atomic execution, busy-reply-threshold, BUSY, SCRIPT KILL and SHUTDOWN NOSAVE ──
//
// Valkey docs, "Scripting with Lua" / programmability (valkey.io/topics/programmability): "When running a script or a
// function, Valkey guarantees its atomic execution. The script's execution blocks all server activities during its
// entire time"; scripts are subject to a maximum execution time, five seconds by default, set by
// busy-reply-threshold. Past it the script is NOT stopped: the server logs it, starts accepting commands again and
// replies BUSY to normal commands; SCRIPT KILL / FUNCTION KILL can stop a script that has not written; after a single
// write only SHUTDOWN NOSAVE is left. valkey.conf (9.2.2): "busy-reply-threshold 5000", lua-time-limit is an alias,
// 0 disables the mechanism (uninterrupted execution). Source, valkey-io/valkey 9.2.2:
// src/script.c scriptInterrupt() returns at once while elapsed < busy_reply_threshold, or always when it is 0; past it
// it logs "Slow script detected", enters timed-out mode and calls processEventsWhileBlocked(); scriptKill() answers
// "-UNKILLABLE Sorry the script already executed write commands ..." when SCRIPT_WRITE_DIRTY is set; src/server.c
// rejects commands without the allow_busy flag with "-BUSY Valkey is busy running a script. You can only call SCRIPT
// KILL or SHUTDOWN NOSAVE."; src/modules/lua/script_lua.c installs the interrupt hook every 100000 Lua instructions.
// Eval scripts intro (valkey.io/topics/eval-intro): a script's writes go to replicas and the AOF wrapped in MULTI/EXEC
// when the script finishes (effects replication); the script cache is volatile, lost on restart, failover or SCRIPT
// FLUSH, and EVALSHA then answers "NOSCRIPT No matching script". Functions (valkey.io/topics/functions-intro) are part
// of the database, persisted and replicated.
//
// The story: a Valkey primary with one replica. Other clients send 1000 commands a second. A job runs one Lua script by
// EVALSHA: a rate-limit check (0.2 ms), a long loop over many keys (8 s) or a runaway loop that never ends; it may write keys in its
// loop. An operator watches for BUSY errors and acts 30 s after the first one: SCRIPT KILL, then SHUTDOWN NOSAVE if
// that answers UNKILLABLE.
// Simplifications, all this example's: the 1000 commands a second, the script run times and the operator's 30 s; BUSY
// replies start exactly at the threshold (the real check runs every 100000 Lua instructions); other clients never
// time out and every command they send in busy mode gets one BUSY error; SCRIPT KILL takes effect at once; the restart
// after SHUTDOWN NOSAVE is not timed and the data written since the last save is not counted.

export type VkluaScript = 'rate' | 'long' | 'runaway'
export interface VkluaSetup { script: VkluaScript; threshold: number; writes: boolean }

/** This example's: commands a second from the other clients. */
export const VKLUA_RATE = 1000
/** This example's: seconds from the first BUSY error until the operator acts. */
export const VKLUA_REACT = 30
/** This example's run time of each script, in seconds. */
export const VKLUA_RUN: Record<VkluaScript, number> = { rate: 0.0002, long: 8, runaway: Infinity }

export function vkluaParams(params: Params): VkluaSetup {
  const s = String(p(params, 'script', 'long'))
  return {
    script: (s === 'rate' || s === 'runaway' ? s : 'long') as VkluaScript,
    threshold: Number(p(params, 'threshold', 5)),
    writes: Boolean(p(params, 'writes', false)),
  }
}

export type VkluaEnd = 'finished' | 'killed' | 'shutdown' | 'never'

export function vkluaOutcome(s: VkluaSetup) {
  const run = VKLUA_RUN[s.script]
  const t = s.threshold
  // With 0 the script is never interrupted: no BUSY state, and SCRIPT KILL is never even read.
  const busyMode = t > 0 && run > t
  const actsAt = busyMode ? t + VKLUA_REACT : null
  let end: VkluaEnd
  let endsAt: number | null
  if (actsAt === null || run <= actsAt) {
    end = Number.isFinite(run) ? 'finished' : 'never'
    endsAt = Number.isFinite(run) ? run : null
  } else if (!s.writes) {
    end = 'killed'
    endsAt = actsAt
  } else {
    end = 'shutdown'
    endsAt = actsAt
  }
  /** How long other clients wait with no reply at all. */
  const silent = busyMode ? t : Number.isFinite(run) ? run : null
  const busySeconds = busyMode && endsAt !== null ? endsAt - t : 0
  const busyErrors = Math.round(busySeconds * VKLUA_RATE)
  const killReply = end === 'killed' ? 'OK' : end === 'shutdown' ? 'UNKILLABLE' : null
  const restarts = end === 'shutdown' ? 1 : 0
  return {
    ...s,
    run,
    busyMode,
    actsAt,
    end,
    endsAt,
    silent,
    busySeconds,
    busyErrors,
    killReply,
    restarts,
    /** Served again at, in seconds; null when only a restart (or killing the process) brings them back. */
    servedAt: end === 'finished' || end === 'killed' ? endsAt : null,
    /** The script's writes reach the replica and the AOF only as one MULTI/EXEC when it finishes. */
    replicaGets: end === 'finished' ? (s.writes || s.script === 'rate' ? 'MULTI/EXEC at the end' : 'nothing: read only') : end === 'killed' ? 'nothing: killed, no writes' : end === 'shutdown' ? 'nothing: never sent' : 'nothing yet',
    scriptCache: end === 'shutdown' ? 'empty: EVALSHA gets NOSCRIPT' : 'kept',
  }
}

const scriptName: Record<VkluaScript, string> = { rate: 'rate-limit check', long: 'long loop', runaway: 'runaway loop' }

function runText(s: VkluaScript) {
  return s === 'rate' ? '0.2 ms' : s === 'long' ? '8 s' : 'never ends'
}

type Step = (ctx: SimContext) => void

function vkluaSteps(s: VkluaSetup): Step[] {
  const o = vkluaOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'vk'], color: COLORS.request, tag: `EVALSHA ${scriptName[s.script]}` })
    ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, backTag: 'reply', delay: 0.5 })
    ctx.log('vk', `t=0  EVALSHA starts the ${scriptName[s.script]} (${runText(s.script)}${s.writes ? ', writes keys' : ''})`, 'info')
    ctx.log('vk', `busy-reply-threshold ${s.threshold * 1000}`, 'info')
  }
  const blocked: Step = (ctx) => {
    if (s.script === 'rate') {
      ctx.emit({ hops: ['vk', 'job'], color: COLORS.hit, tag: '{ current, expires_at }' })
      ctx.emit({ hops: ['vk', 'rep'], color: COLORS.sync, tag: 'MULTI ... EXEC', delay: 0.3 })
      ctx.log('vk', 'the script ends long before any threshold: nobody notices the wait', 'ok')
      return
    }
    ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', dropAt: 1, dropTag: 'no reply yet' })
    ctx.log('app', `other clients get no reply at all while the script runs${o.busyMode ? `, for ${s.threshold} s` : ''}`, 'warn')
  }
  const busy: Step = (ctx) => {
    if (s.script === 'rate') {
      ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, backTag: 'reply' })
      return
    }
    if (!o.busyMode) {
      if (o.end === 'never') {
        ctx.emit({ hops: ['ops', 'vk'], color: COLORS.request, tag: 'SCRIPT KILL', dropAt: 1, dropTag: 'never read' })
        ctx.log('vk', 'busy-reply-threshold 0: the script is never interrupted; no command is read', 'err')
      } else {
        ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', dropAt: 1, dropTag: 'still waiting' })
        ctx.log('app', `the script finishes at ${o.endsAt} s before any BUSY reply`, 'info')
      }
      return
    }
    ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.error, backTag: 'BUSY' })
    ctx.log('vk', `t=${s.threshold}  Slow script detected: still in execution after ${s.threshold * 1000} milliseconds.`, 'warn')
    ctx.log('app', '-BUSY Valkey is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.', 'err')
  }
  const act: Step = (ctx) => {
    if (o.end === 'killed') {
      ctx.emit({ hops: ['ops', 'vk'], color: COLORS.request, tag: 'SCRIPT KILL', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.emit({ hops: ['vk', 'job'], color: COLORS.error, tag: 'Script killed by user', delay: 0.4 })
      ctx.log('ops', `t=${o.actsAt}  SCRIPT KILL: OK (the script had not written)`, 'ok')
    } else if (o.end === 'shutdown') {
      ctx.emit({ hops: ['ops', 'vk'], color: COLORS.request, tag: 'SCRIPT KILL', back: true, backColor: COLORS.error, backTag: 'UNKILLABLE' })
      ctx.emit({ hops: ['ops', 'vk'], color: COLORS.request, tag: 'SHUTDOWN NOSAVE', delay: 0.5 })
      ctx.log('ops', `t=${o.actsAt}  -UNKILLABLE Sorry the script already executed write commands`, 'err')
      ctx.log('vk', 'SHUTDOWN NOSAVE: the process exits without saving; the script\'s writes never reach disk', 'err')
    } else if (o.end === 'finished' && s.script !== 'rate') {
      ctx.emit({ hops: ['vk', 'job'], color: COLORS.hit, tag: 'script result' })
      if (s.writes) ctx.emit({ hops: ['vk', 'rep'], color: COLORS.sync, tag: 'MULTI ... EXEC', delay: 0.3 })
      ctx.log('vk', `t=${o.endsAt}  the script finishes by itself`, 'ok')
    } else if (o.end === 'never') {
      ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', dropAt: 1, dropTag: 'no reply' })
      ctx.log('ops', 'only killing the process from the host stops it', 'err')
    } else {
      ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, backTag: 'reply' })
    }
  }
  const after: Step = (ctx) => {
    if (o.end === 'shutdown') {
      ctx.emit({ hops: ['job', 'vk'], color: COLORS.request, tag: 'EVALSHA after restart', back: true, backColor: COLORS.error, backTag: 'NOSCRIPT' })
      ctx.log('job', 'after the restart the script cache is empty: NOSCRIPT No matching script', 'warn')
    } else if (o.servedAt !== null) {
      ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit, backTag: 'reply' })
      ctx.log('app', `served again from ${o.servedAt < 1 ? 'at once' : `${o.servedAt} s`}; BUSY errors: ${o.busyErrors}`, o.busyErrors ? 'warn' : 'ok')
    } else {
      ctx.emit({ hops: ['app', 'vk'], color: COLORS.request, tag: 'GET user:42', dropAt: 1, dropTag: 'no reply' })
    }
  }
  return [start, blocked, busy, act, after, () => {}]
}

/** One step of the script's life per cycle, then a pause before it repeats. */
export function vkluaCycle(round: number, ctx: SimContext) {
  const steps = vkluaSteps(vkluaParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

const endText: Record<VkluaEnd, string> = {
  finished: 'finished by itself',
  killed: 'killed by SCRIPT KILL',
  shutdown: 'stopped by SHUTDOWN NOSAVE',
  never: 'still running',
}

export function vkluaStats(ctx: SimContext): Stat[] {
  const s = vkluaParams(ctx.params)
  const o = vkluaOutcome(s)
  const recovery = o.end === 'killed' ? 'SCRIPT KILL: OK'
    : o.end === 'shutdown' ? 'UNKILLABLE: SHUTDOWN NOSAVE'
      : o.end === 'never' ? 'none: commands not read' : 'none needed'
  return [
    { node: 'app', label: 'BUSY errors', value: String(o.busyErrors), num: o.busyErrors, tone: o.busyErrors ? 'bad' : 'good' },
    o.silent === null
      ? { node: 'app', label: 'Silent wait for others', value: 'until the process dies', tone: 'bad', failure: 'The server reads no commands' }
      : { node: 'app', label: 'Silent wait for others', value: o.silent < 1 ? '0.2 ms' : `${o.silent} s`, num: o.silent, tone: o.silent >= 1 ? 'bad' : 'good' },
    o.servedAt === null
      ? { node: 'app', label: 'Others served again at', value: o.end === 'shutdown' ? 'after a restart' : 'never', tone: 'bad' }
      : { node: 'app', label: 'Others served again at', value: o.servedAt < 1 ? '0.2 ms' : `${o.servedAt} s`, num: o.servedAt, tone: o.servedAt > 1 ? 'neutral' : 'good' },
    { node: 'job', label: 'Script run time', value: runText(s.script), num: Number.isFinite(o.run) ? o.run : undefined },
    { node: 'job', label: 'Script cache', value: o.scriptCache, tone: o.end === 'shutdown' ? 'bad' : 'good' },
    { node: 'vk', label: 'Script end', value: endText[o.end], tone: o.end === 'finished' ? 'good' : 'bad' },
    { node: 'vk', label: 'Threshold in ms', value: String(s.threshold * 1000), num: s.threshold * 1000 },
    { node: 'vk', label: 'Server restarts', value: String(o.restarts), num: o.restarts, tone: o.restarts ? 'bad' : 'good' },
    { node: 'ops', label: 'Recovery path', value: recovery, tone: o.end === 'killed' ? 'neutral' : o.end === 'finished' ? 'good' : 'bad' },
    { node: 'ops', label: 'Operator acts at', value: o.actsAt === null ? 'not needed' : o.end === 'finished' ? 'not needed' : `${o.actsAt} s`, num: o.actsAt !== null && o.end !== 'finished' ? o.actsAt : undefined },
    { node: 'rep', label: 'Replica receives', value: o.replicaGets },
  ]
}

export function vkluaConfig(ctx: SimContext): ConfigFile[] {
  const s = vkluaParams(ctx.params)
  const o = vkluaOutcome(s)
  return [{
    node: 'vk',
    path: 'valkey.conf',
    text: [
      `busy-reply-threshold ${s.threshold * 1000}`,
      '# lua-time-limit is an alias of the same setting',
      '# 0 = never interrupt a script (no BUSY state)',
    ].join('\n'),
  }, {
    node: 'job',
    path: 'this example',
    text: [
      `script: ${scriptName[s.script]}, ${runText(s.script)}${s.writes ? ', writes keys' : ', reads only'}`,
      `other clients: ${VKLUA_RATE} commands a second`,
      `operator acts ${VKLUA_REACT} s after the first BUSY error`,
      `result: ${endText[o.end]}${o.endsAt !== null && o.endsAt >= 1 ? ` at ${o.endsAt} s` : ''}`,
    ].join('\n'),
  }]
}
