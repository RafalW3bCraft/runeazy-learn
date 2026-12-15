import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Least privilege with ACL users: categories, key patterns, keyless commands, ACL LOG, TLS ──
//
// What the Valkey 9.2 documentation and the 9.2.2 source say (read 2026-12-15):
// valkey.io ACL topic: a new connection is the "default" user, "user default on nopass ~* &* +@all"; AUTH <user>
// <password> switches the connection to another user. A user made with ACL SETUSER starts off, with -@all, no key
// patterns and no channels. Rules apply left to right. ~<pattern> adds a glob pattern of keys "that can be mentioned
// as part of commands". Categories: @write includes FLUSHALL (keyspace, write, dangerous), @read includes KEYS and SCAN,
// @connection includes PING; -@dangerous removes FLUSHALL, KEYS, INFO, CONFIG and others. Commands that need no
// authentication (AUTH, HELLO, RESET) cannot be removed. Valkey 9.2 adds roles (ACL SETROLE, role=).
// src/commands.def (9.2.2): ping = CONNECTION|FAST; flushall = WRITE|CMD_ALL_DBS, DANGEROUS|KEYSPACE|SLOW|WRITE, no key
// specs; keys = DANGEROUS|KEYSPACE|READ|SLOW, no key specs; scan = KEYSPACE|READ|SLOW; unlink = FAST|KEYSPACE|WRITE.
// src/acl.c (9.2.2) ACLSelectorCheckCmd: the command bit is checked first (ACL_DENIED_CMD), then only the command's
// key arguments against the patterns (ACL_DENIED_KEY). So a key pattern never stops FLUSHALL or KEYS, and never filters
// the names SCAN or KEYS return. src/server.c processCommand: a denied command gets "-NOPERM User <u> has no
// permissions to run the '<cmd>' command" or "-NOPERM No permissions to access a key" and is added to the ACL LOG.
// src/acl.c addACLLogEntry: an entry is merged into one of the 10 newest entries with the same reason, context, object
// and username within ACL_LOG_GROUPING_MAX_TIME_DELTA (60000 ms), bumping its count; for a key denial the object is the
// key name itself, so every different key makes a new entry. The log is trimmed to acllog-max-len (valkey.conf: 128);
// the INFO counters acl_access_denied_cmd and acl_access_denied_key count every denial.
// valkey.io TLS topic and valkey.conf (9.2.2): tls-port with port 0 accepts TLS only; tls-auth-clients defaults to
// requiring a valid client certificate, which "doesn't by default authenticate the client as a user";
// tls-auth-clients-user CN|URI (off by default, in valkey.conf since 9.0.0) logs a client in as the user its
// certificate names; with no match the client stays the default user and the ACL LOG gets a tls-cert entry
// (src/networking.c clientAcceptHandler, src/tls.c tlsGetPeerUser).
//
// The story, all this example's: one Valkey 9.2 node over TLS holds 30000 cache:* keys of a product cache service and
// 20000 session:* keys of a login service. The cache service runs as ACL user cache-svc and sends 2000 commands a
// second (GET, SET, EXPIRE on cache:* keys) over 20 pooled connections, each sending a health check PING every
// second. A cleanup job uses the same credentials, or, with the toggle, its own user cleanup-job (~cache:* +scan
// +unlink). Once in the minute shown it makes one mistake: FLUSHALL meant for a test node, UNLINK of the 20000
// session:* keys one at a time after a SCAN (a wrong prefix), or KEYS *.
// Simplifications: readouts cover one minute; the PING denials of a quiet minute fold into one ACL LOG entry (count
// 1200); with 20000 key denials the log is simply full at 128 and the folding of PING entries is not tracked; the
// login service's own user (~session:*) and the TLS handshake are not checked, they always succeed; a failed health
// check is counted, not followed by what a given client library does next (many drop the connection).

export type VkaclRules = 'all' | 'rw' | 'nodanger' | 'least'
export type VkaclMistake = 'flushall' | 'unlink' | 'keys'
export interface VkaclSetup { rules: VkaclRules; mistake: VkaclMistake; jobUser: boolean }

/** This example's keyspace and traffic. */
export const VKACL_CACHE_KEYS = 30000
export const VKACL_SESSION_KEYS = 20000
export const VKACL_TOTAL_KEYS = VKACL_CACHE_KEYS + VKACL_SESSION_KEYS
export const VKACL_APP_CPS = 2000
export const VKACL_CONNECTIONS = 20
export const VKACL_WINDOW_S = 60
/** valkey.conf 9.2.2: acllog-max-len 128. */
export const VKACL_LOG_MAX = 128

export const VKACL_RULES: Record<VkaclRules, string> = {
  all: '+@all ~*',
  rw: '+@read +@write ~cache:*',
  nodanger: '+@read +@write -@dangerous ~cache:*',
  least: '+@read +@write +@connection -@dangerous ~cache:*',
}
export const VKACL_JOB_RULES = '~cache:* +scan +unlink'

const RULES = new Set<VkaclRules>(['all', 'rw', 'nodanger', 'least'])
const MISTAKES = new Set<VkaclMistake>(['flushall', 'unlink', 'keys'])

export function vkaclParams(params: Params): VkaclSetup {
  const rules = String(p(params, 'rules', 'all')) as VkaclRules
  const mistake = String(p(params, 'mistake', 'flushall')) as VkaclMistake
  return {
    rules: RULES.has(rules) ? rules : 'all',
    mistake: MISTAKES.has(mistake) ? mistake : 'flushall',
    jobUser: Boolean(p(params, 'jobUser', false)),
  }
}

type Cmd = 'get' | 'set' | 'expire' | 'ping' | 'flushall' | 'unlink' | 'keys' | 'scan'
const READ = new Set<Cmd>(['get', 'keys', 'scan'])
const WRITE = new Set<Cmd>(['set', 'expire', 'flushall', 'unlink'])
const DANGEROUS = new Set<Cmd>(['flushall', 'keys'])
const CONNECTION = new Set<Cmd>(['ping'])

/** The command bit of a rule set, as the categories in src/commands.def give it. 'job' is cleanup-job's own user. */
export function vkaclAllows(rules: VkaclRules | 'job', cmd: Cmd): boolean {
  if (rules === 'job') return cmd === 'scan' || cmd === 'unlink'
  if (rules === 'all') return true
  let ok = READ.has(cmd) || WRITE.has(cmd)
  if (rules === 'least' && CONNECTION.has(cmd)) ok = true
  if ((rules === 'nodanger' || rules === 'least') && DANGEROUS.has(cmd)) ok = false
  return ok
}

export function vkaclOutcome(s: VkaclSetup) {
  const jobAs = s.jobUser ? 'cleanup-job' : 'cache-svc'
  const jobRules: VkaclRules | 'job' = s.jobUser ? 'job' : s.rules
  const allKeys = (r: VkaclRules | 'job') => r === 'all'
  const appMayName = allKeys(s.rules) ? VKACL_TOTAL_KEYS : VKACL_CACHE_KEYS
  // the cache service's own traffic: GET, SET and EXPIRE on cache:* keys are allowed by every rule set here
  const pingOk = vkaclAllows(s.rules, 'ping')
  const healthDenied = pingOk ? 0 : VKACL_CONNECTIONS
  const pingDenials = healthDenied * VKACL_WINDOW_S
  // the job's mistake
  let mistakeDenied = 0
  let reason: 'none' | 'command' | 'key' = 'none'
  let cacheLost = 0
  let sessionLost = 0
  let namesListed = 0
  let reply: string
  let newest = 'none'
  if (s.mistake === 'flushall') {
    if (vkaclAllows(jobRules, 'flushall')) {
      cacheLost = VKACL_CACHE_KEYS
      sessionLost = VKACL_SESSION_KEYS
      reply = `+OK: ${VKACL_TOTAL_KEYS} keys gone`
    } else {
      mistakeDenied = 1
      reason = 'command'
      reply = "-NOPERM 'flushall' command"
      newest = `flushall by ${jobAs}`
    }
  } else if (s.mistake === 'keys') {
    if (vkaclAllows(jobRules, 'keys')) {
      namesListed = VKACL_SESSION_KEYS
      reply = `all ${VKACL_TOTAL_KEYS} key names`
    } else {
      mistakeDenied = 1
      reason = 'command'
      reply = "-NOPERM 'keys' command"
      newest = `keys by ${jobAs}`
    }
  } else {
    // SCAN has no key arguments: it lists every session:* name whatever the pattern; UNLINK names one key each
    namesListed = VKACL_SESSION_KEYS
    if (allKeys(jobRules)) {
      sessionLost = VKACL_SESSION_KEYS
      reply = `(integer) 1, ${VKACL_SESSION_KEYS} times`
    } else {
      mistakeDenied = VKACL_SESSION_KEYS
      reason = 'key'
      reply = `-NOPERM key, ${VKACL_SESSION_KEYS} times`
      newest = `key session:${VKACL_SESSION_KEYS - 1}`
    }
  }
  if (newest === 'none' && !pingOk) newest = 'ping by cache-svc'
  const lost = cacheLost + sessionLost
  const denied = pingDenials + mistakeDenied
  const rawEntries = (pingOk ? 0 : 1) + (reason === 'key' ? mistakeDenied : mistakeDenied ? 1 : 0)
  const logEntries = Math.min(VKACL_LOG_MAX, rawEntries)
  return {
    ...s,
    jobAs,
    rulesText: VKACL_RULES[s.rules],
    jobRulesText: s.jobUser ? VKACL_JOB_RULES : VKACL_RULES[s.rules],
    appMayName,
    appOk: VKACL_APP_CPS,
    pingOk,
    healthDenied,
    pingDenials,
    reason,
    reply,
    mistakeDenied,
    cacheLost,
    sessionLost,
    lost,
    sessionsLeft: VKACL_SESSION_KEYS - sessionLost,
    namesListed,
    denied,
    logEntries,
    logFull: rawEntries > VKACL_LOG_MAX,
    pingCount: pingOk ? 0 : pingDenials,
    newest,
  }
}

type Step = (ctx: SimContext) => void

const MISTAKE_TAG: Record<VkaclMistake, string> = { flushall: 'FLUSHALL', unlink: 'UNLINK session:...', keys: 'KEYS *' }

function vkaclSteps(s: VkaclSetup): Step[] {
  const o = vkaclOutcome(s)
  const app: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'GET cache:product:42', back: true, backColor: o.cacheLost ? COLORS.miss : COLORS.hit, backTag: o.cacheLost ? '(nil)' : 'value' })
    ctx.log('app', `AUTH cache-svc over TLS; ${o.appOk} commands/s on cache:* keys answered`, 'ok')
    if (o.cacheLost) ctx.log('app', 'every cache:* key is gone: each GET misses and goes to the database', 'warn')
  }
  const ping: Step = (ctx) => {
    if (o.pingOk) {
      ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'PING (health check)', back: true, backColor: COLORS.hit, backTag: '+PONG' })
      ctx.log('app', `${VKACL_CONNECTIONS} health checks a second: +PONG`, 'ok')
      return
    }
    ctx.emit({ hops: ['app', 'valkey'], color: COLORS.request, tag: 'PING (health check)', back: true, backColor: COLORS.error, backTag: '-NOPERM ping' })
    ctx.log('app', "-NOPERM User cache-svc has no permissions to run the 'ping' command", 'err')
    ctx.log('valkey', `${o.healthDenied} PING denials a second: @connection is not granted by ${o.rulesText}`, 'warn')
  }
  const job: Step = (ctx) => {
    ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: `AUTH ${o.jobAs}`, back: true, backColor: COLORS.hit, backTag: '+OK' })
    if (s.mistake === 'unlink') ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: 'SCAN 0 MATCH session:*', back: true, backColor: COLORS.hit, backTag: 'session key names', delay: 0.3 })
    ctx.emit({ hops: ['job', 'valkey'], color: COLORS.request, tag: MISTAKE_TAG[s.mistake], back: true, backColor: o.mistakeDenied ? COLORS.error : o.lost ? COLORS.error : COLORS.hit, backTag: o.reply, delay: s.mistake === 'unlink' ? 0.7 : 0.3 })
    if (o.mistakeDenied) ctx.log('job', `${MISTAKE_TAG[s.mistake]} as ${o.jobAs}: ${o.reply}`, 'ok')
    else ctx.log('job', `${MISTAKE_TAG[s.mistake]} as ${o.jobAs}: ${o.reply}`, o.lost || o.namesListed ? 'err' : 'info')
    if (o.lost) ctx.log('valkey', `${o.lost} keys deleted by one job with ${o.jobRulesText}`, 'err')
  }
  const login: Step = (ctx) => {
    const gone = o.sessionLost > 0
    ctx.emit({ hops: ['login', 'valkey'], color: COLORS.request, tag: 'GET session:7f3a', back: true, backColor: gone ? COLORS.error : COLORS.hit, backTag: gone ? '(nil): signed out' : 'session' })
    ctx.log('login', gone ? `all ${VKACL_SESSION_KEYS} sessions gone: every user is signed out` : `${o.sessionsLeft} sessions intact`, gone ? 'err' : 'ok')
    if (o.namesListed) ctx.log('login', `${o.namesListed} session key names were listed to ${o.jobAs}`, 'warn')
  }
  const ops: Step = (ctx) => {
    ctx.emit({ hops: ['ops', 'valkey'], color: COLORS.request, tag: 'ACL LOG 10', back: true, backColor: o.logEntries ? COLORS.miss : COLORS.hit, backTag: o.logEntries ? `${o.logEntries} entries` : '(empty array)' })
    ctx.log('ops', o.logEntries ? `ACL LOG holds ${o.logEntries} entries${o.logFull ? ' (full: acllog-max-len 128)' : ''}; newest: ${o.newest}` : 'ACL LOG is empty: nothing was denied', o.logEntries ? 'warn' : 'info')
    ctx.log('ops', `INFO: ${o.denied} commands denied in the minute`, 'info')
  }
  return [app, ping, job, login, ops, () => {}]
}

/** One step per cycle: the app's traffic, its health check, the job, the login service and the operator. */
export function vkaclCycle(round: number, ctx: SimContext) {
  const steps = vkaclSteps(vkaclParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkaclStats(ctx: SimContext): Stat[] {
  const o = vkaclOutcome(vkaclParams(ctx.params))
  return [
    { node: 'app', label: 'App commands OK/s', value: String(o.appOk), num: o.appOk, tone: 'good' },
    { node: 'app', label: 'Health checks denied/s', value: String(o.healthDenied), num: o.healthDenied, tone: o.healthDenied ? 'bad' : 'good' },
    { node: 'job', label: 'Job logs in as', value: o.jobAs },
    { node: 'job', label: 'Mistaken command gets', value: o.reply, tone: o.mistakeDenied ? 'good' : 'bad' },
    { node: 'valkey', label: 'Keys lost', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good', failure: o.lost ? 'Keys deleted by a mistaken command' : undefined },
    { node: 'valkey', label: 'Keys cache-svc may name', value: String(o.appMayName), num: o.appMayName, tone: o.appMayName > VKACL_CACHE_KEYS ? 'bad' : 'good' },
    { node: 'valkey', label: 'Denied in one minute', value: String(o.denied), num: o.denied },
    { node: 'login', label: 'Session keys left', value: String(o.sessionsLeft), num: o.sessionsLeft, tone: o.sessionLost ? 'bad' : 'good' },
    { node: 'login', label: 'Session names listed', value: String(o.namesListed), num: o.namesListed, tone: o.namesListed ? 'bad' : 'good' },
    { node: 'ops', label: 'ACL LOG entries', value: String(o.logEntries), num: o.logEntries },
    { node: 'ops', label: 'Newest denial', value: o.newest },
  ]
}

export function vkaclConfig(ctx: SimContext): ConfigFile[] {
  const st = vkaclParams(ctx.params)
  const o = vkaclOutcome(st)
  const acl = [
    'user default off resetpass -@all',
    `user cache-svc on #<sha256 of its password> ${o.rulesText}`,
    'user login-svc on #<sha256 of its password> +@read +@write +@connection -@dangerous ~session:*',
  ]
  if (st.jobUser) acl.push(`user cleanup-job on #<sha256 of its password> ${VKACL_JOB_RULES}`)
  else acl.push('# the cleanup job reuses cache-svc and its password')
  const conf = [
    'port 0                       # no plaintext port',
    'tls-port 6379',
    'tls-cert-file /etc/valkey/valkey.crt',
    'tls-key-file /etc/valkey/valkey.key',
    'tls-ca-cert-file /etc/valkey/ca.crt',
    '# tls-auth-clients yes       (default: client certificate required)',
    'aclfile /etc/valkey/users.acl',
    'acllog-max-len 128           # the default',
  ]
  const log = o.logEntries
    ? [
      `ACL LOG holds ${o.logEntries} entries${o.logFull ? `, the newest 128 of ${o.mistakeDenied + (o.pingOk ? 0 : 1)} or more` : ''}`,
      `newest: ${o.newest}`,
      ...(o.pingOk ? [] : [`ping by cache-svc: ${o.pingDenials} denials in the minute`]),
      `INFO acl_access_denied_cmd + _key: ${o.denied}`,
    ]
    : ['ACL LOG: (empty array)', 'INFO acl_access_denied_cmd + _key: 0']
  return [
    { node: 'valkey', path: '/etc/valkey/users.acl', text: acl.join('\n') },
    { node: 'valkey', path: '/etc/valkey/valkey.conf (TLS and ACL lines)', text: conf.join('\n') },
    { node: 'ops', path: 'ACL LOG and INFO after one minute', text: log.join('\n') },
    {
      node: 'job',
      path: 'this example',
      text: [
        `${VKACL_CACHE_KEYS} cache:* keys, ${VKACL_SESSION_KEYS} session:* keys on one node`,
        `cache-svc: ${VKACL_APP_CPS} commands/s, ${VKACL_CONNECTIONS} connections, PING each second`,
        `cleanup job as ${o.jobAs}: ${MISTAKE_TAG[st.mistake]} -> ${o.reply}`,
        `keys lost: ${o.lost}; session names listed: ${o.namesListed}`,
      ].join('\n'),
    },
  ]
}
