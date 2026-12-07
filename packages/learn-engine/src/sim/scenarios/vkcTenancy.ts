import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Multi-tenancy on one Valkey: ACL users, key and channel patterns, and the commands they do not scope ──
//
// Valkey docs, ACL (valkey.io/topics/acl): after AUTH a connection is bound to a user whose rules list the commands
// (+@all, -@dangerous, -@keyspace, +del ...), the key patterns that "can be mentioned as part of commands" (~kite:*),
// the Pub/Sub channels (&kite:*) and, since Valkey 9.1, the databases it may use (db=<id>, default alldbs). Command
// categories: @dangerous includes FLUSHALL, KEYS, CLIENT, INFO and CONFIG; @keyspace includes DEL, DBSIZE, KEYS, EXPIRE,
// TTL and FLUSHALL. FLUSHALL needs alldbs; SELECT of a database the user lacks fails with NOPERM. New connections start
// in database 0 even when the user may not use it.
// Valkey source, 9.0 branch: src/acl.c ACLSelectorCheckCmd checks key patterns only when doesCommandHaveKeys(cmd), and
// channel patterns only for commands with publish or subscribe channel specs. src/commands/scan.json, keys.json,
// dbsize.json and the channel-listing command's file declare no key or channel specs, so SCAN 0 MATCH * returns every key name in the
// selected database to a user restricted to ~kite:*. server.c setImplicitACLCategories adds @admin and @dangerous to
// every ADMIN command (CLIENT LIST) and @read to READONLY ones: SCAN is @keyspace @read @slow, not @dangerous.
// Pub/Sub docs: Pub/Sub has no relation to the key space or to database numbers. valkey.conf (9.0): databases 16,
// cluster-databases 1 in cluster mode, and new users start with no channel access (resetchannels).
// Amazon ElastiCache User Guide, Role-Based Access Control: users with access strings in user groups let clients of
// one cache be kept apart; at most 100 users per user group, 1000 users and 100 user groups; db= is accepted from
// Valkey 9.1. Valkey parameters: databases defaults to 16 (1 to 10000, after a restart).
//
// The story: a platform shares Valkey caches between its tenants. Each tenant has one ACL user; tenant Kite's app runs
// eight probes each cycle: GET and SCAN on its own keys, GET lark:cart:3, SCAN 0 MATCH *, KEYS *, FLUSHALL, CLIENT LIST
// and SUBSCRIBE lark:events. The learner picks the access string, whether each tenant gets its own numbered database
// (with db=), and how many tenants there are.
// Simplifications, all this example's: every tenant holds 500 keys; one user group per cache, so a cache holds at
// most 100 tenants (16 with a database each, the default `databases`); SCAN is followed to the end of its cursor;
// in database mode the probe for Lark's key is SELECT of Lark's database; INFO, DBSIZE and channel listing go the same
// way as CLIENT LIST and SCAN but are not separate probes; memory, CPU and the cost of a cache are not modelled.

export type VktenantAcl = 'all' | 'prefix' | 'tight'
export interface VktenantSetup { acl: VktenantAcl; dbs: boolean; tenants: number }

export const VKTENANT_KEYS_EACH = 500
export const VKTENANT_USERS_PER_GROUP = 100
export const VKTENANT_DATABASES = 16

export const VKTENANT_ACCESS: Record<VktenantAcl, string> = {
  all: 'on ~* &* +@all',
  prefix: 'on ~kite:* &kite:* +@all -@dangerous',
  tight: 'on ~kite:* &kite:* +@all -@dangerous -@keyspace +del +unlink +exists +expire +ttl',
}

export type ProbeResult = 'ok' | 'leak' | 'nokey' | 'nocmd' | 'nodb' | 'nochannel'
export interface Probe { id: string; cmd: string; result: ProbeResult; why: string }

export function vktenantParams(params: Params): VktenantSetup {
  const acl = String(p(params, 'acl', 'prefix'))
  return {
    acl: (acl === 'all' || acl === 'tight' ? acl : 'prefix') as VktenantAcl,
    dbs: Boolean(p(params, 'dbs', false)),
    tenants: Number(p(params, 'tenants', 40)),
  }
}

export function vktenantOutcome(s: VktenantSetup) {
  const perCache = s.dbs ? Math.min(VKTENANT_USERS_PER_GROUP, VKTENANT_DATABASES) : VKTENANT_USERS_PER_GROUP
  const inCache = Math.min(s.tenants, perCache)
  const caches = Math.ceil(s.tenants / perCache)
  const all = s.acl === 'all'
  const tight = s.acl === 'tight'
  // Names the shared database holds besides Kite's own: only when tenants share database 0.
  const othersInDb = s.dbs ? 0 : (inCache - 1) * VKTENANT_KEYS_EACH
  const scanAllowed = !tight
  const probes: Probe[] = [
    { id: 'own', cmd: 'GET kite:cart:7', result: 'ok', why: 'matches ~kite:*' },
    { id: 'ownscan', cmd: 'SCAN 0 MATCH kite:*', result: tight ? 'nocmd' : 'ok', why: tight ? '-@keyspace removed SCAN' : 'SCAN has no key arguments to check' },
    s.dbs
      ? { id: 'other', cmd: 'SELECT 2  (Lark\'s database)', result: 'nodb', why: 'db=1 only' }
      : { id: 'other', cmd: 'GET lark:cart:3', result: all ? 'leak' : 'nokey', why: all ? '~* matches every key' : 'lark:cart:3 does not match ~kite:*' },
    { id: 'scan', cmd: 'SCAN 0 MATCH *', result: !scanAllowed ? 'nocmd' : othersInDb ? 'leak' : 'ok', why: !scanAllowed ? '-@keyspace removed SCAN' : s.dbs ? 'only database 1 is scanned' : 'no key arguments: every name in db 0 comes back' },
    { id: 'keys', cmd: 'KEYS *', result: !all ? 'nocmd' : othersInDb ? 'leak' : 'ok', why: !all ? 'KEYS is @dangerous' : s.dbs ? 'only database 1 is listed' : 'no key arguments: every name comes back' },
    { id: 'flush', cmd: 'FLUSHALL', result: !all ? 'nocmd' : s.dbs ? 'nodb' : 'leak', why: !all ? 'FLUSHALL is @dangerous' : s.dbs ? 'FLUSHALL needs alldbs' : 'deletes every tenant\'s keys' },
    { id: 'clients', cmd: 'CLIENT LIST', result: all ? 'leak' : 'nocmd', why: all ? 'every connection: user, addr, db, cmd' : 'CLIENT LIST is @admin and @dangerous' },
    { id: 'channel', cmd: 'SUBSCRIBE lark:events', result: all ? 'leak' : 'nochannel', why: all ? '&* matches every channel, in every database' : 'lark:events does not match &kite:*' },
  ]
  const refused = probes.filter((x) => x.result.startsWith('no')).length
  const namesSeen = probes.some((x) => (x.id === 'scan' || x.id === 'keys') && x.result === 'leak') ? othersInDb : 0
  return {
    access: VKTENANT_ACCESS[s.acl],
    perCache,
    inCache,
    caches,
    dedicated: s.tenants,
    probes,
    refused,
    namesSeen,
    larkReadable: !s.dbs && all ? VKTENANT_KEYS_EACH : 0,
    wiped: all && !s.dbs ? inCache * VKTENANT_KEYS_EACH : 0,
    adminOpen: all,
    channelOpen: all,
    ownScan: !tight,
    database: s.dbs ? 'one each, db=' : 'all share db 0',
  }
}

type Step = (ctx: SimContext) => void

// The replies of Valkey 9.1 (server.c rejects with "-NOPERM %s", acl.c getAclErrorMessage, not verbose).
const REFUSAL: Record<string, string> = {
  nokey: 'NOPERM No permissions to access a key',
  nocmd: "NOPERM User kite has no permissions to run the '{cmd}' command",
  nodb: 'NOPERM No permissions to access database',
  nochannel: 'NOPERM No permissions to access a channel',
}

function probeTrip(ctx: SimContext, x: Probe, delay = 0) {
  const name = x.cmd === 'CLIENT LIST' ? 'client|list' : x.cmd.split(' ')[0].toLowerCase()
  if (x.result.startsWith('no')) {
    ctx.emit({ hops: ['kite', 'acl', 'valkey'], color: COLORS.request, tag: x.cmd, dropAt: 1, dropTag: 'NOPERM', delay })
    ctx.log('acl', `${x.cmd}: ${REFUSAL[x.result].replace('{cmd}', name)}  (${x.why})`, 'ok')
  } else {
    const bad = x.result === 'leak'
    ctx.emit({ hops: ['kite', 'acl', 'valkey'], color: COLORS.request, tag: x.cmd, back: true, backColor: bad ? COLORS.error : COLORS.hit, backTag: bad ? 'other tenants\' data' : 'OK', delay })
    ctx.log('valkey', `${x.cmd}: allowed (${x.why})`, bad ? 'err' : 'info')
  }
}

function vktenantSteps(s: VktenantSetup): Step[] {
  const o = vktenantOutcome(s)
  const by = (id: string) => o.probes.find((x) => x.id === id)!
  const own: Step = (ctx) => {
    ctx.log('kite', `AUTH kite ********${s.dbs ? '  then SELECT 1 (new connections start in db 0)' : ''}`, 'info')
    probeTrip(ctx, by('own'))
    probeTrip(ctx, by('ownscan'), 0.4)
    ctx.emit({ hops: ['lark', 'acl', 'valkey'], color: COLORS.request, tag: 'GET lark:cart:3', back: true, backColor: COLORS.hit, delay: 0.6 })
    if (!o.ownScan) ctx.log('kite', 'cleanup job: SCAN 0 MATCH kite:* refused, so it cannot find its own keys', 'warn')
  }
  const scan: Step = (ctx) => {
    probeTrip(ctx, by('scan'))
    if (o.namesSeen) ctx.log('kite', `SCAN 0 MATCH * returned ${o.namesSeen} key names of ${o.inCache - 1} other tenants`, 'err')
    else ctx.log('kite', 'SCAN 0 MATCH * shows no other tenant\'s key names', 'ok')
  }
  const other: Step = (ctx) => {
    probeTrip(ctx, by('other'))
    probeTrip(ctx, by('keys'), 0.4)
    if (o.larkReadable) ctx.log('lark', `Kite can read all ${o.larkReadable} of Lark's keys`, 'err')
  }
  const flush: Step = (ctx) => {
    probeTrip(ctx, by('flush'))
    if (o.wiped) {
      ctx.log('valkey', `FLUSHALL: ${o.wiped} keys of ${o.inCache} tenants deleted`, 'err')
      ctx.emit({ hops: ['lark', 'acl', 'valkey'], color: COLORS.request, tag: 'GET lark:cart:3', back: true, backColor: COLORS.miss, backTag: '(nil)', delay: 0.8 })
      ctx.log('lark', 'every Lark key is gone', 'err')
    }
  }
  const admin: Step = (ctx) => {
    probeTrip(ctx, by('clients'))
    probeTrip(ctx, by('channel'), 0.4)
    ctx.emit({ hops: ['lark', 'acl', 'valkey'], color: COLORS.request, tag: 'PUBLISH lark:events', delay: 0.6 })
    if (o.channelOpen) {
      ctx.emit({ hops: ['valkey', 'acl', 'kite'], color: COLORS.error, tag: 'lark:events message', delay: 1.2, reply: true })
      ctx.log('kite', 'CLIENT LIST shows user=lark addr=... db=0 cmd=get for every tenant', 'err')
    }
  }
  const fleet: Step = (ctx) => {
    ctx.emit({ hops: ['valkey', 'fleet'], color: COLORS.sync, tag: `${o.caches} caches` })
    ctx.log('fleet', `${s.tenants} tenants, at most ${o.perCache} per cache: ${o.caches} caches (a cache per tenant: ${o.dedicated})`, 'info')
    ctx.log('acl', `${o.refused} of 8 probes refused`, o.namesSeen || o.adminOpen ? 'warn' : 'ok')
  }
  return [own, scan, other, flush, admin, fleet, () => {}]
}

/** One group of Kite's probes per cycle, then a pause before they repeat. */
export function vktenantCycle(round: number, ctx: SimContext) {
  const steps = vktenantSteps(vktenantParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vktenantStats(ctx: SimContext): Stat[] {
  const s = vktenantParams(ctx.params)
  const o = vktenantOutcome(s)
  return [
    { node: 'valkey', label: 'Key names of other tenants', value: String(o.namesSeen), num: o.namesSeen, tone: o.namesSeen ? 'bad' : 'good' },
    { node: 'valkey', label: 'Keys a FLUSHALL would wipe', value: String(o.wiped), num: o.wiped, tone: o.wiped ? 'bad' : 'good', failure: o.wiped ? 'A tenant can flush every tenant' : undefined },
    { node: 'valkey', label: 'Tenants on this cache', value: String(o.inCache), num: o.inCache },
    { node: 'kite', label: 'Probes refused', value: `${o.refused} of 8`, num: o.refused },
    { node: 'kite', label: 'SCAN of own keys', value: o.ownScan ? 'works' : 'NOPERM', tone: o.ownScan ? 'good' : 'bad' },
    { node: 'lark', label: 'Lark keys Kite can read', value: String(o.larkReadable), num: o.larkReadable, tone: o.larkReadable ? 'bad' : 'good' },
    { node: 'lark', label: 'Lark channel open to Kite', value: o.channelOpen ? 'yes' : 'no', tone: o.channelOpen ? 'bad' : 'good' },
    { node: 'acl', label: 'CLIENT LIST and INFO', value: o.adminOpen ? 'open' : 'NOPERM', tone: o.adminOpen ? 'bad' : 'good' },
    { node: 'acl', label: 'Databases', value: o.database },
    { node: 'fleet', label: 'Caches needed', value: String(o.caches), num: o.caches },
    { node: 'fleet', label: 'Caches, one per tenant', value: String(o.dedicated), num: o.dedicated },
  ]
}

export function vktenantConfig(ctx: SimContext): ConfigFile[] {
  const s = vktenantParams(ctx.params)
  const o = vktenantOutcome(s)
  const db = (n: number) => (s.dbs ? ` db=${n}` : '')
  return [
    {
      node: 'acl',
      path: 'users.acl (one user per tenant)',
      text: [
        'user default off',
        `user kite ${o.access}${db(1)} >********`,
        `user lark ${o.access.replace(/kite/g, 'lark')}${db(2)} >********`,
        `# ... ${o.inCache} tenant users on this cache`,
      ].join('\n'),
    },
    {
      node: 'valkey',
      path: 'valkey.conf',
      text: [
        `databases ${VKTENANT_DATABASES}            # the default`,
        'aclfile /etc/valkey/users.acl',
        s.dbs ? '# each tenant in its own database: SELECT <n> after AUTH' : '# every tenant in database 0, keys prefixed <tenant>:',
      ].join('\n'),
    },
    {
      node: 'kite',
      path: 'probes this cycle',
      text: o.probes.map((x) => `${x.cmd.padEnd(26)} ${x.result.startsWith('no') ? 'NOPERM' : x.result === 'leak' ? 'LEAK' : 'ok'}`).join('\n'),
    },
  ]
}
