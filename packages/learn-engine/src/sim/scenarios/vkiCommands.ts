import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The command table: one entry per command, and the checks processCommand runs before the handler ──
//
// Valkey 9.2.2 source. src/commands/get.json, set.json and del.json define each command: GET has arity 2, flags
// READONLY and FAST, handler getCommand; SET has arity -3, flags WRITE and DENYOOM, handler setCommand (plus
// setGetKeys, since its optional GET argument changes the key's flags); DEL has arity -2, flag WRITE only, handler
// delCommand, and the command tips REQUEST_POLICY:MULTI_SHARD and RESPONSE_POLICY:AGG_SUM. All three have one key
// spec beginning at index 1; GET and SET find keys with range lastkey 0 (one key), DEL with lastkey -1 (every
// argument to the end). utils/generate-command-code.py turns the JSON files into src/commands.def ("Automatically
// generated ... do not edit"), and populateCommandTable() (src/server.c) adds every entry to server.commands, a
// hashtable whose hash function is case-insensitive (dictSdsCaseHash).
// src/server.c, commandCheckArity: a positive arity must equal argc, a negative arity -N needs argc >= N; argc
// counts the command name. prepareCommandGeneric() does the lookup, the arity check and, in cluster mode, the slot
// "before calling processCommand()" and "can be done by I/O threads". processCommand() then rejects, in this order:
// NOAUTH, unknown command, wrong arity, protected DEBUG/MODULE, no_multi inside MULTI, NOPERM (ACL), cluster
// MOVED/ASK/CROSSSLOT, standalone -REDIRECT (clients that sent CLIENT CAPA redirect), OOM, MISCONF, NOREPLICAS,
// READONLY, the RESP2 Pub/Sub context, MASTERDOWN, LOADING, BUSY; then it queues the command (MULTI) or call()s it.
// The OOM rule: `if (out_of_memory && is_denyoom_command) rejectCommand(c, shared.oomerr, 1)`, where out_of_memory
// means performEvictions() returned EVICT_FAIL (over maxmemory and noeviction, or nothing left to evict). The
// READONLY rule: `server.primary_host && server.repl_replica_ro && !obey_client && is_write_command`.
// rejectCommand() increments cmd->rejected_calls, shown in INFO commandstats as rejected_calls ("errors prior
// command execution"), apart from calls and failed_calls. src/evict.c, isSafeToPerformEvictions: a replica with
// replica-ignore-maxmemory (default yes) returns EVICT_OK, so a replica never answers OOM. valkey.conf (9.2.2):
// maxmemory-policy noeviction is the default; replica-read-only yes; replica-ignore-maxmemory yes. Error strings
// from createSharedObjects(): "-OOM command not allowed when used memory > 'maxmemory'.", "-READONLY You can't
// write against a read only replica."; commandCheckArity: "wrong number of arguments for '%s' command".
//
// The story: an app sends one command to one standalone Valkey 9.2 node 1000 times a second (this example's rate),
// as the default user (+@all), without CLIENT CAPA redirect. The learner picks the command (GET, SET or DEL), how
// many arguments follow its name (0 to 3: GET page:1, SET page:1 <html> [NX], DEL page:1 [page:2 page:3]) and the
// node: a primary with memory to spare, a primary over maxmemory with noeviction, or a read-only replica.
// Simplifications, all this example's: every DEL names keys that exist; the node's memory state does not change while
// the model runs (on the full primary, DEL would bring memory back under maxmemory after a while); NOAUTH, ACL,
// cluster, MISCONF, NOREPLICAS, MASTERDOWN, LOADING and BUSY checks are listed but always pass; MULTI is not modelled.

export type VkcmdCommand = 'get' | 'set' | 'del'
export type VkcmdNode = 'primary' | 'full' | 'replica'
export interface VkcmdSetup { command: VkcmdCommand; args: number; node: VkcmdNode }
export type VkcmdRejection = 'arity' | 'oom' | 'readonly' | null

/** This example's request rate. */
export const VKCMD_RATE = 1000

/** The three entries, as src/commands/*.json (Valkey 9.2.2) define them. */
export const VKCMD_TABLE = {
  get: { name: 'get', arity: 2, flags: ['readonly', 'fast'], acl: ['@read', '@string', '@fast'], handler: 'getCommand', lastkey: 0, write: false, denyoom: false, words: ['page:1', 'page:2', 'page:3'] },
  set: { name: 'set', arity: -3, flags: ['write', 'denyoom'], acl: ['@write', '@string', '@slow'], handler: 'setCommand', lastkey: 0, write: true, denyoom: true, words: ['page:1', '<html>', 'NX'] },
  del: { name: 'del', arity: -2, flags: ['write'], acl: ['@keyspace', '@write', '@slow'], handler: 'delCommand', lastkey: -1, write: true, denyoom: false, words: ['page:1', 'page:2', 'page:3'] },
} as const

/** The checks this model shows, in processCommand's order (lookup and arity run in prepareCommand first). */
export const VKCMD_CHECKS = ['name lookup', 'arity', 'ACL', 'OOM', 'READONLY'] as const

const COMMANDS = new Set<VkcmdCommand>(['get', 'set', 'del'])
const NODES = new Set<VkcmdNode>(['primary', 'full', 'replica'])

export function vkcmdParams(params: Params): VkcmdSetup {
  const command = String(p(params, 'command', 'set')) as VkcmdCommand
  const node = String(p(params, 'node', 'primary')) as VkcmdNode
  const args = Math.round(Number(p(params, 'args', 2)))
  return {
    command: COMMANDS.has(command) ? command : 'set',
    args: Number.isFinite(args) ? Math.min(3, Math.max(0, args)) : 2,
    node: NODES.has(node) ? node : 'primary',
  }
}

export function vkcmdOutcome(s: VkcmdSetup) {
  const e = VKCMD_TABLE[s.command]
  const argc = 1 + s.args
  const line = [e.name.toUpperCase(), ...e.words.slice(0, s.args)].join(' ')
  /** commandCheckArity: positive = exactly, negative = at least; argc includes the name. */
  const arityOk = e.arity > 0 ? argc === e.arity : argc >= -e.arity
  /** Key specs: begin at index 1; lastkey 0 is one key, lastkey -1 runs to the last argument. */
  const keys = !arityOk ? 0 : e.lastkey === -1 ? s.args : 1
  /** performEvictions() fails only on a primary: replica-ignore-maxmemory yes skips eviction on a replica. */
  const outOfMemory = s.node === 'full'
  const oom = arityOk && outOfMemory && e.denyoom
  const readonly = arityOk && !oom && s.node === 'replica' && e.write
  const rejection: VkcmdRejection = !arityOk ? 'arity' : oom ? 'oom' : readonly ? 'readonly' : null
  const executed = rejection === null
  const passed = rejection === 'arity' ? 1 : rejection === 'oom' ? 3 : rejection === 'readonly' ? 4 : VKCMD_CHECKS.length
  const okPerSec = executed ? VKCMD_RATE : 0
  const rejectedPerSec = executed ? 0 : VKCMD_RATE
  const changedPerSec = !executed ? 0 : s.command === 'set' ? VKCMD_RATE : s.command === 'del' ? VKCMD_RATE * keys : 0
  const error = rejection === 'arity' ? `-ERR wrong number of arguments for '${e.name}' command`
    : rejection === 'oom' ? "-OOM command not allowed when used memory > 'maxmemory'."
      : rejection === 'readonly' ? "-READONLY You can't write against a read only replica."
        : null
  const reply = rejection === 'arity' ? '-ERR wrong number of arguments'
    : rejection === 'oom' ? '-OOM command not allowed'
      : rejection === 'readonly' ? "-READONLY You can't write"
        : s.command === 'get' ? 'bulk string: the page'
          : s.command === 'set' ? '+OK'
            : `:${keys} (keys removed)`
  const rejectedBy = rejection === 'arity' ? 'arity check' : rejection === 'oom' ? 'OOM check' : rejection === 'readonly' ? 'READONLY check' : 'none'
  const memory = s.node === 'replica' ? 'replica ignores maxmemory'
    : s.node === 'full' ? (executed && s.command === 'del' ? 'over maxmemory, DEL frees' : 'over maxmemory, noeviction')
      : 'below maxmemory'
  return {
    ...s,
    entry: e,
    argc,
    line,
    arityOk,
    keys,
    outOfMemory,
    rejection,
    executed,
    passed,
    okPerSec,
    rejectedPerSec,
    changedPerSec,
    error,
    reply,
    rejectedBy,
    memory,
    flags: e.flags.join(' '),
    arityText: e.arity > 0 ? `${e.arity}: exactly ${e.arity} words` : `${e.arity}: at least ${-e.arity} words`,
    role: s.node === 'replica' ? 'read-only replica' : 'primary',
  }
}

type Step = (ctx: SimContext) => void

function vkcmdSteps(s: VkcmdSetup): Step[] {
  const o = vkcmdOutcome(s)
  const send: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'table'], color: COLORS.request, tag: o.line })
    ctx.log('app', `${o.line}  (${VKCMD_RATE} a second in this example)`, 'info')
    ctx.log('table', `lookup '${o.entry.name}': arity ${o.entry.arity}, flags ${o.flags}, handler ${o.entry.handler}`, 'info')
  }
  const arity: Step = (ctx) => {
    if (!o.arityOk) {
      ctx.emit({ hops: ['table', 'gate', 'app'], color: COLORS.error, tag: '-ERR wrong number', reply: true })
      ctx.log('table', `argc ${o.argc} does not fit arity ${o.entry.arity}: rejected before any other check`, 'err')
      ctx.log('gate', `rejected_calls of ${o.entry.name} +1`, 'warn')
      return
    }
    ctx.emit({ hops: ['table', 'gate'], color: COLORS.request, tag: `argc ${o.argc} fits ${o.entry.arity}` })
    ctx.log('table', `argc ${o.argc} fits arity ${o.entry.arity}; key spec finds ${o.keys} key${o.keys === 1 ? '' : 's'}`, 'ok')
  }
  const gate: Step = (ctx) => {
    if (!o.arityOk) return
    ctx.emit({ hops: ['gate', 'keyspace'], color: COLORS.sync, tag: o.outOfMemory ? 'used > maxmemory' : 'memory check', back: true, backColor: o.outOfMemory ? COLORS.miss : COLORS.hit })
    if (o.rejection === 'oom') {
      ctx.emit({ hops: ['gate', 'app'], color: COLORS.error, tag: '-OOM', reply: true, delay: 0.5 })
      ctx.log('gate', 'performEvictions() = EVICT_FAIL and the entry has denyoom: -OOM', 'err')
      return
    }
    if (o.rejection === 'readonly') {
      ctx.emit({ hops: ['gate', 'app'], color: COLORS.error, tag: '-READONLY', reply: true, delay: 0.5 })
      ctx.log('gate', 'replica-read-only yes and the entry has the write flag: -READONLY', 'err')
      return
    }
    if (o.outOfMemory) ctx.log('gate', `over maxmemory, but '${o.entry.name}' has no denyoom flag: allowed`, 'ok')
    else if (s.node === 'replica') ctx.log('gate', `replica, but '${o.entry.name}' has no write flag: allowed`, 'ok')
    else ctx.log('gate', `${VKCMD_CHECKS.length} of ${VKCMD_CHECKS.length} checks passed`, 'ok')
  }
  const run: Step = (ctx) => {
    if (!o.executed) {
      ctx.log('exec', `${o.entry.handler} never runs; calls stays the same`, 'warn')
      return
    }
    ctx.emit({ hops: ['gate', 'exec', 'keyspace'], color: s.command === 'get' ? COLORS.request : COLORS.sync, tag: `${o.entry.handler}()`, back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['gate', 'app'], color: COLORS.hit, tag: o.reply, reply: true, delay: 0.8 })
    ctx.log('exec', `call() -> ${o.entry.handler}; reply ${o.reply}`, 'ok')
  }
  return [send, arity, gate, run, () => {}]
}

/** One stage of a command's way through the node per cycle, then a pause before the next command. */
export function vkcmdCycle(round: number, ctx: SimContext) {
  const steps = vkcmdSteps(vkcmdParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 1.6 : 1.2
}

export function vkcmdStats(ctx: SimContext): Stat[] {
  const o = vkcmdOutcome(vkcmdParams(ctx.params))
  const bad = !o.executed
  return [
    { node: 'app', label: 'Commands OK/s', value: String(o.okPerSec), num: o.okPerSec, tone: bad ? 'bad' : 'good', failure: bad ? `Every ${o.entry.name.toUpperCase()} is refused` : undefined },
    { node: 'app', label: 'Reply', value: o.reply, tone: bad ? 'bad' : 'good' },
    { node: 'table', label: 'Arity', value: o.arityText },
    { node: 'table', label: 'Command flags', value: o.flags },
    { node: 'table', label: 'Keys by key spec', value: String(o.keys), num: o.keys },
    { node: 'gate', label: 'Rejected by', value: o.rejectedBy, tone: bad ? 'bad' : 'good' },
    { node: 'gate', label: 'Checks passed', value: `${o.passed} of ${VKCMD_CHECKS.length}`, num: o.passed, tone: bad ? 'bad' : 'good' },
    { node: 'gate', label: 'rejected_calls/s', value: String(o.rejectedPerSec), num: o.rejectedPerSec, tone: bad ? 'bad' : 'neutral' },
    { node: 'exec', label: 'Handler', value: o.executed ? `${o.entry.handler} runs` : 'never called', tone: bad ? 'bad' : 'good' },
    { node: 'exec', label: 'calls/s', value: String(o.okPerSec), num: o.okPerSec },
    { node: 'keyspace', label: 'Node role', value: o.role },
    { node: 'keyspace', label: 'Used memory', value: o.memory, tone: o.outOfMemory ? 'bad' : 'neutral' },
    { node: 'keyspace', label: 'Keys changed/s', value: String(o.changedPerSec), num: o.changedPerSec },
  ]
}

export function vkcmdConfig(ctx: SimContext): ConfigFile[] {
  const s = vkcmdParams(ctx.params)
  const o = vkcmdOutcome(s)
  const e = o.entry
  const conf = s.node === 'replica'
    ? ['replicaof 10.0.1.5 6379', 'replica-read-only yes        # the default', 'replica-ignore-maxmemory yes # the default']
    : ['maxmemory 2gb', 'maxmemory-policy noeviction  # the default', s.node === 'full' ? '# used_memory is over maxmemory' : '# used_memory is under maxmemory']
  const files: ConfigFile[] = [{ node: 'keyspace', path: '/etc/valkey/valkey.conf', text: conf.join('\n') }]
  files.push({
    node: 'table',
    path: `src/commands/${e.name}.json (9.2.2, abridged)`,
    text: [
      `"${e.name.toUpperCase()}": {`,
      `  "arity": ${e.arity},`,
      `  "function": "${e.handler}",`,
      `  "command_flags": [${e.flags.map((f) => `"${f.toUpperCase()}"`).join(', ')}],`,
      `  "key_specs": [{ "begin_search": { "index": { "pos": 1 } },`,
      `    "find_keys": { "range": { "lastkey": ${e.lastkey}, "step": 1, "limit": 0 } } }]`,
      '}',
    ].join('\n'),
  })
  files.push({
    node: 'app',
    path: 'valkey-cli',
    text: [
      `> ${o.line}`,
      o.error ? `(error) ${o.error.slice(1)}` : s.command === 'get' ? '"<html>..."' : s.command === 'set' ? 'OK' : `(integer) ${o.keys}`,
      `> INFO commandstats`,
      `cmdstat_${e.name}:calls=${o.okPerSec},...,rejected_calls=${o.rejectedPerSec},failed_calls=0`,
      '# after one second of this example\'s traffic',
    ].join('\n'),
  })
  return files
}
