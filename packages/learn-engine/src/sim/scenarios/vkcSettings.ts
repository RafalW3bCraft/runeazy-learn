import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Settings customers may change: modifiable, immutable and protected configs behind a provider API ──
//
// Valkey 8.1 source, src/config.c: every config has flags. CONFIG SET refuses an IMMUTABLE_CONFIG (for example
// databases, default 16) with "can't set immutable config", and a PROTECTED_CONFIG (dir and dbfilename) with
// "can't set protected config" unless enable-protected-configs allows the calling connection: no (the default)
// blocks every connection, local allows only 127.0.0.1, ::1 and Unix sockets, yes allows any (allowProtectedAction).
// The error reads "CONFIG SET failed (possibly related to argument '<name>') - <reason>". A MODIFIABLE_CONFIG such as
// maxmemory-policy is applied at once: the CONFIG SET page says new values "take effect starting with the next
// command executed". CONFIG SET is in the @admin, @dangerous and @slow ACL categories; a user without it gets
// "NOPERM User <name> has no permissions to run the 'config|set' command" (src/acl.c). valkey.conf: configs that
// control the files the server writes (dir, dbfilename) are protected "to reduce the attack surface"; rename-command
// is deprecated in favour of ACLs. antirez, "A few things about Redis security": with CONFIG open, CONFIG SET dir and
// dbfilename plus SAVE write the dataset to any file the server can write, for example ~/.ssh/authorized_keys.
// CONFIG REWRITE is the only way a CONFIG SET reaches valkey.conf; otherwise a restart starts from the file again.
// Providers: Aiven for Valkey disables config, acl, debug and others for customers and takes settings through its
// own API (avn service update -c), where valkey_number_of_databases "will cause a restart of the Valkey service";
// Amazon ElastiCache restricts config and marks databases "Changes take effect: After Restart"; Memorystore for
// Valkey blocks CONFIG SET with NOPERM and lets databases be set only at creation.
//
// The story: a customer wants one setting changed on its Valkey node. The request goes either through the
// provider's API, which checks an allowlist and hands the change to the provider's agent on the node, or straight to
// Valkey with the customer's own CONFIG SET.
// Simplifications, all this example's: one node; the provider's allowlist is maxmemory-policy (applied with CONFIG
// SET by the agent over a local connection) and databases (written to valkey.conf, then a restart); a restart takes
// 20 s and drops the 200 client connections open at the time; the customer always connects remotely, so
// enable-protected-configs local behaves like no for it; the API's refusal text is this example's. Data loss on a
// restart, replicas, rolling restarts and the SAVE that would follow a successful CONFIG SET dir are described, not
// modelled.

export interface VksettingsSetup { setting: string; via: string; protected: string }

/** This example's: seconds one node needs to restart and load its data. */
export const VKSETTINGS_RESTART_S = 20
/** This example's: client connections open when the node restarts. */
export const VKSETTINGS_CONNECTIONS = 200

export const VKSETTINGS_SETTINGS: Record<string, { name: string; from: string; to: string; flag: 'MODIFIABLE' | 'IMMUTABLE' | 'PROTECTED'; allowlist: 'at once' | 'restart' | null }> = {
  policy: { name: 'maxmemory-policy', from: 'noeviction', to: 'allkeys-lru', flag: 'MODIFIABLE', allowlist: 'at once' },
  databases: { name: 'databases', from: '16', to: '32', flag: 'IMMUTABLE', allowlist: 'restart' },
  dir: { name: 'dir', from: '/var/lib/valkey', to: '/home/valkey/.ssh', flag: 'PROTECTED', allowlist: null },
}

export function vksettingsParams(params: Params): VksettingsSetup {
  return {
    setting: String(p(params, 'setting', 'policy')),
    via: String(p(params, 'via', 'api')),
    protected: String(p(params, 'protected', 'no')),
  }
}

export function vksettingsOutcome(s: VksettingsSetup) {
  const cfg = VKSETTINGS_SETTINGS[s.setting] ?? VKSETTINGS_SETTINGS.policy
  const set = `CONFIG SET ${cfg.name} ${cfg.to}`
  let applied = 0
  let restarts = 0
  let reply: string
  let refusedBy: 'none' | 'provider API' | 'ACL' | 'Valkey' = 'none'
  let kept: string
  let when: string
  let fileWrite = false
  if (s.via === 'api') {
    if (cfg.allowlist === null) {
      refusedBy = 'provider API'
      reply = `refused (HTTP 400): ${cfg.name} is not a customer setting`
    } else {
      applied = 1
      if (cfg.allowlist === 'restart') restarts = 1
      reply = cfg.allowlist === 'restart' ? 'accepted: restart scheduled' : 'accepted: applied'
    }
  } else if (s.via === 'denied') {
    refusedBy = 'ACL'
    reply = "-NOPERM User app has no permissions to run the 'config|set' command"
  } else if (cfg.flag === 'IMMUTABLE') {
    refusedBy = 'Valkey'
    reply = `-ERR CONFIG SET failed (possibly related to argument '${cfg.name}') - can't set immutable config`
  } else if (cfg.flag === 'PROTECTED' && s.protected !== 'yes') {
    // 'local' allows only 127.0.0.1, ::1 and Unix sockets; the customer connects from its own network.
    refusedBy = 'Valkey'
    reply = `-ERR CONFIG SET failed (possibly related to argument '${cfg.name}') - can't set protected config`
  } else {
    applied = 1
    reply = '+OK'
    fileWrite = cfg.flag === 'PROTECTED'
  }
  if (!applied) {
    kept = 'nothing changed'
    when = 'never'
  } else if (s.via === 'api') {
    kept = 'yes, in the service config'
    when = restarts ? 'after a restart' : 'next command'
  } else {
    kept = 'no, only in memory'
    when = 'next command'
  }
  const down = restarts * VKSETTINGS_RESTART_S
  const dropped = restarts * VKSETTINGS_CONNECTIONS
  return {
    name: cfg.name,
    flag: cfg.flag,
    set,
    value: applied ? cfg.to : cfg.from,
    from: cfg.from,
    to: cfg.to,
    applied,
    restarts,
    down,
    dropped,
    reply,
    refusedBy,
    kept,
    when,
    fileWrite,
    allowlist: s.via !== 'api' ? 'bypassed' : cfg.allowlist === null ? 'not allowed' : cfg.allowlist === 'restart' ? 'allowed, restart' : 'allowed, at once',
  }
}

type Step = (ctx: SimContext) => void

function vksettingsSteps(s: VksettingsSetup): Step[] {
  const o = vksettingsOutcome(s)
  const request: Step = (ctx) => {
    if (s.via === 'api') {
      ctx.emit({ hops: ['app', 'api'], color: COLORS.request, tag: `${o.name} = ${o.to}` })
      ctx.log('app', `avn service update -c ${o.name}=${o.to}`, 'info')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: o.set })
      ctx.log('app', `valkey-cli> ${o.set}`, 'info')
    }
  }
  const check: Step = (ctx) => {
    if (s.via === 'api') {
      if (o.applied) {
        ctx.emit({ hops: ['api', 'agent'], color: COLORS.sync, tag: o.restarts ? `${o.name} ${o.to}, restart` : `${o.name} ${o.to}` })
        ctx.log('api', `${o.name}: on the allowlist (${o.restarts ? 'needs a restart' : 'applied at once'})`, 'ok')
      } else {
        ctx.emit({ hops: ['app', 'api'], color: COLORS.request, tag: `${o.name} = ${o.to}`, back: true, backColor: COLORS.error, backTag: '400 refused' })
        ctx.log('api', `${o.name}: not on the allowlist, refused`, 'err')
      }
    } else if (s.via === 'denied') {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: o.set, back: true, backColor: COLORS.error, backTag: 'NOPERM' })
      ctx.log('valkey', 'ACL: user app lacks @admin and @dangerous', 'err')
    } else if (o.applied) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: o.set, back: true, backColor: COLORS.hit, backTag: '+OK' })
      ctx.log('valkey', `${o.name} is ${o.flag}: set, in effect from the next command`, o.fileWrite ? 'warn' : 'ok')
    } else {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: o.set, back: true, backColor: COLORS.error, backTag: o.flag === 'IMMUTABLE' ? 'immutable' : 'protected' })
      ctx.log('valkey', o.reply, 'err')
    }
  }
  const apply: Step = (ctx) => {
    if (s.via === 'api' && o.applied && !o.restarts) {
      ctx.emit({ hops: ['agent', 'valkey'], color: COLORS.sync, tag: o.set, back: true, backColor: COLORS.hit, backTag: '+OK' })
      ctx.log('agent', `${o.set} over the local socket: +OK`, 'ok')
      ctx.log('agent', 'stored in the service config for the next restart', 'info')
    } else if (s.via === 'api' && o.restarts) {
      ctx.emit({ hops: ['agent', 'valkey'], color: COLORS.miss, tag: 'restart valkey-server', dropAt: 1, dropTag: `down ${o.down} s` })
      ctx.emit({ hops: ['valkey', 'disk'], color: COLORS.sync, tag: 'read valkey.conf', delay: 0.4 })
      ctx.log('agent', `${o.name} is IMMUTABLE: wrote valkey.conf, restarting`, 'warn')
      ctx.log('valkey', `restart: ${o.dropped} client connections dropped`, 'err')
    } else if (o.fileWrite) {
      ctx.emit({ hops: ['valkey', 'disk'], color: COLORS.error, tag: `next SAVE: ${o.to}` })
      ctx.log('disk', `dir is now ${o.to}: the next SAVE writes the file there`, 'err')
    } else if (o.applied) {
      ctx.log('agent', `${o.name} changed behind the provider: the service config still says ${o.from}`, 'warn')
    } else {
      ctx.log('disk', `dir stays ${VKSETTINGS_SETTINGS.dir.from}`, 'info')
    }
  }
  const after: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET user:42', back: true, backColor: COLORS.hit })
    if (o.applied) ctx.log('valkey', `${o.name} ${o.value} (${o.when === 'after a restart' ? 'since the restart' : 'from the next command'})`, 'ok')
    else ctx.log('valkey', `${o.name} unchanged: ${o.from}`, 'info')
  }
  return [request, check, apply, after, () => {}]
}

/** One step of the change per cycle, then a pause before it repeats. */
export function vksettingsCycle(round: number, ctx: SimContext) {
  const steps = vksettingsSteps(vksettingsParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksettingsStats(ctx: SimContext): Stat[] {
  const s = vksettingsParams(ctx.params)
  const o = vksettingsOutcome(s)
  return [
    { node: 'app', label: 'Reply to the customer', value: o.reply.length > 40 ? o.reply.replace(/^-ERR CONFIG SET failed .* - /, '-ERR ').replace(/^-NOPERM .*/, '-NOPERM config|set') : o.reply, tone: o.applied ? 'good' : 'bad' },
    { node: 'api', label: 'Allowlist check', value: o.allowlist, tone: o.allowlist === 'not allowed' ? 'bad' : 'neutral' },
    { node: 'agent', label: 'Kept after a restart', value: o.kept, tone: o.kept.startsWith('no') ? 'bad' : 'neutral' },
    { node: 'valkey', label: 'Changes applied', value: String(o.applied), num: o.applied, tone: o.applied ? 'good' : 'neutral' },
    { node: 'valkey', label: 'Downtime for the change', value: `${o.down} s`, num: o.down, tone: o.down ? 'bad' : 'good' },
    { node: 'valkey', label: 'Connections dropped', value: String(o.dropped), num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'valkey', label: 'Config flag', value: `${o.name}: ${o.flag}` },
    { node: 'disk', label: 'Customer can write files', value: o.fileWrite ? 'anywhere valkey can' : 'no', tone: o.fileWrite ? 'bad' : 'good', failure: o.fileWrite ? 'Customer controls dir: files can be written anywhere' : undefined },
  ]
}

export function vksettingsConfig(ctx: SimContext): ConfigFile[] {
  const s = vksettingsParams(ctx.params)
  const o = vksettingsOutcome(s)
  const conf = (name: string) => {
    const c = Object.values(VKSETTINGS_SETTINGS).find((x) => x.name === name)!
    if (name !== o.name || !o.applied) return c.from
    return o.kept.startsWith('yes') ? c.to : `${c.from}   # running value ${c.to}, lost at restart`
  }
  return [
    {
      node: 'valkey',
      path: '/etc/valkey/valkey.conf (written by the provider)',
      text: [
        `enable-protected-configs ${s.protected}`,
        `dir ${conf('dir')}`,
        'dbfilename dump.rdb',
        `databases ${conf('databases')}`,
        `maxmemory-policy ${conf('maxmemory-policy')}`,
        'user app on >*** ~* &* +@all -@admin -@dangerous' + (s.via === 'allowed' ? ' +config|set' : ''),
      ].join('\n'),
    },
    {
      node: 'api',
      path: 'provider allowlist (this example)',
      text: [
        'maxmemory-policy: CONFIG SET by the agent, at once',
        'databases: valkey.conf, then restart the node',
        'dir, dbfilename: not customer settings',
        `this request: ${o.allowlist}`,
      ].join('\n'),
    },
    {
      node: 'app',
      path: 'reply',
      text: [o.reply, `when it takes effect: ${o.when}`, `restart: ${o.restarts ? `${o.down} s, ${o.dropped} connections dropped` : 'none'}`].join('\n'),
    },
  ]
}
