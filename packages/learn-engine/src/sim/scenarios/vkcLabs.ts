import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Labs on demand: a throwaway Valkey per learner, or one numbered database each on a shared server ──
//
// What the docs say (read 2026-12-07):
// - Valkey docs, SELECT: Valkey provides 16 logical databases by default, 0 to 15; the number is the `databases`
//   setting, which must be set at startup and cannot be changed at runtime. Databases are a form of namespacing:
//   they share one RDB / AOF file. valkey.conf (9.0 branch): `databases 16`; since Valkey 9.0 cluster mode has
//   `cluster-databases` (default 1) instead.
// - Valkey docs, FLUSHDB: deletes all the keys of the currently selected database. FLUSHALL: deletes all the keys
//   of all the existing databases, not just the selected one; because it operates on every database the caller
//   must have ACL access to all databases (the alldbs rule).
// - Valkey docs, ACL, Database permissions (added in Valkey 9.1, "Database-level access control", #2309 in the
//   9.1 release notes): `db=<id>[,<id>...]` limits a user to the listed databases and clears alldbs; new users
//   start with alldbs. SELECT, SWAPDB, MOVE and COPY ... DB are checked against the list; FLUSHALL needs alldbs.
//   A denied command gets a NOPERM error and an ACL LOG entry with reason database. New connections start in
//   database 0 even when the user may not use it; the client must SELECT an allowed database first.
// - Valkey blog, Numbered Databases in Valkey 9.0 (2025-09-25): numbered databases are a form of namespacing and
//   provide no resource isolation; busy users of one server affect the others. Pooled clients may keep a SELECTed
//   database when a connection is reused.
// - valkey.conf: maxmemory is one limit for the whole server, not per database.
// - Testcontainers for Go docs (Valkey module, Garbage Collector) and the moby-ryuk README: a test starts its own
//   valkey/valkey container; Ryuk removes containers carrying the session's labels after the last client
//   connection closes and RYUK_RECONNECTION_TIMEOUT (default 10s) has passed.
//
// Simplifications, all this example's and not Valkey's: each Valkey process (server plus its container) costs
// 8 MB before any data, and each lab's seed data takes 4 MB; the per-database overhead the blog mentions is left
// out. Learners fill databases 0 to 15 of server 1, then server 2, and so on, so learner 7 always sits on server 1
// with database 7. Learner 7 runs FLUSHALL once; "Other labs wiped" counts the other learners' labs that lose
// their data. Memory pressure, CPU sharing and eviction between labs on one server are described, not modelled.

export type VklabMode = 'database' | 'container'
export interface VklabSetup { mode: VklabMode; labs: number; acl: boolean }

export const VKLAB_DATABASES = 16
/** This example's cost of one Valkey process with its container, before any data, in MB. */
export const VKLAB_PROCESS_MB = 8
/** This example's seed data per lab, in MB. */
export const VKLAB_SEED_MB = 4
export const VKLAB_LEARNER = 7

export function vklabParams(params: Params): VklabSetup {
  return {
    mode: p(params, 'mode', 'database') as VklabMode,
    labs: Number(p(params, 'labs', 16)),
    acl: Boolean(p(params, 'acl', false)),
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 })

export function vklabOutcome(s: VklabSetup) {
  const shared = s.mode === 'database'
  const processes = shared ? Math.ceil(s.labs / VKLAB_DATABASES) : s.labs
  // learner 7 is on server 1, which is full whenever there are 16 labs or more
  const perServer = shared ? Math.min(s.labs, VKLAB_DATABASES) : 1
  const fenced = !shared || s.acl
  const readable = fenced ? 0 : perServer - 1
  const wiped = fenced ? 0 : perServer - 1
  const reply = !shared ? 'OK, own lab only' : s.acl ? 'NOPERM' : `OK, all ${perServer} databases`
  const totalMb = processes * VKLAB_PROCESS_MB + s.labs * VKLAB_SEED_MB
  const perLabMb = round2(totalMb / s.labs)
  const cleanup = shared ? 'FLUSHDB in each lab database' : 'Ryuk removes the containers'
  const free = shared ? processes * VKLAB_DATABASES - s.labs : 0
  return { processes, perServer, readable, wiped, reply, totalMb, perLabMb, cleanup, free, fenced }
}

type Step = (ctx: SimContext) => void

function vklabSteps(s: VklabSetup): Step[] {
  const o = vklabOutcome(s)
  const shared = s.mode === 'database'
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['learners', 'platform'], color: COLORS.request, tag: 'start lab 7' })
    ctx.log('platform', `class of ${s.labs}: learner 7 asks for a lab`, 'info')
  }
  const make: Step = (ctx) => {
    if (!shared) {
      ctx.emit({ hops: ['platform', 'valkey'], color: COLORS.request, tag: 'docker run valkey/valkey' })
      ctx.log('valkey', `${o.processes} containers, one Valkey each; lab 7 gets its own server and its own 16 databases`, 'info')
    } else if (s.acl) {
      ctx.emit({ hops: ['platform', 'valkey'], color: COLORS.request, tag: 'ACL SETUSER lab7 db=7' })
      ctx.log('valkey', 'ACL SETUSER lab7 on >... ~* &* db=7 +@all -@admin   (only database 7)', 'ok')
    } else {
      ctx.emit({ hops: ['platform', 'valkey'], color: COLORS.request, tag: 'assign database 7' })
      ctx.log('valkey', `server 1 holds ${o.perServer} labs in databases 0 to ${o.perServer - 1}; every learner may SELECT any of them`, 'warn')
    }
    if (shared && o.processes > 1) ctx.log('platform', `${s.labs} labs need ${o.processes} servers: databases is 16 and cannot change at runtime`, 'info')
  }
  const work: Step = (ctx) => {
    ctx.emit({ hops: ['learners', 'valkey'], color: COLORS.request, tag: shared ? 'SELECT 7, SET, LPUSH' : 'SET, LPUSH', back: true, backColor: COLORS.hit })
    ctx.emit({ hops: ['valkey', 'host'], color: COLORS.sync, tag: `${VKLAB_SEED_MB} MB of seed data`, delay: 0.8 })
    ctx.log('learners', 'learner 7 loads the seed data and works through the exercises', 'info')
  }
  const flush: Step = (ctx) => {
    if (!shared) {
      ctx.emit({ hops: ['learners', 'valkey'], color: COLORS.request, tag: 'FLUSHALL', back: true, backColor: COLORS.hit })
      ctx.log('valkey', 'FLUSHALL: lab 7 is empty; it was the only lab in this server', 'ok')
    } else if (s.acl) {
      ctx.emit({ hops: ['learners', 'valkey'], color: COLORS.request, tag: 'FLUSHALL', back: true, backColor: COLORS.error })
      ctx.log('valkey', 'NOPERM: FLUSHALL needs access to all databases; ACL LOG records reason database', 'ok')
      ctx.log('learners', 'FLUSHDB still works: it empties database 7 only', 'info')
    } else {
      ctx.emit({ hops: ['learners', 'valkey'], color: COLORS.request, tag: 'FLUSHALL', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['valkey', 'host'], color: COLORS.error, tag: `${o.wiped} other labs emptied`, delay: 0.6 })
      ctx.log('valkey', `FLUSHALL deletes the keys of every database: ${o.wiped} other learners lose their work`, 'err')
    }
  }
  const memory: Step = (ctx) => {
    ctx.emit({ hops: ['valkey', 'host'], color: COLORS.sync, tag: `${fmt(o.totalMb)} MB in use` })
    ctx.log('host', `${o.processes} Valkey process${o.processes === 1 ? '' : 'es'} x ${VKLAB_PROCESS_MB} MB + ${s.labs} labs x ${VKLAB_SEED_MB} MB = ${fmt(o.totalMb)} MB`, 'info')
  }
  const cleanup: Step = (ctx) => {
    if (shared) {
      ctx.emit({ hops: ['cleanup', 'valkey'], color: COLORS.miss, tag: 'SELECT n, FLUSHDB' })
      ctx.log('cleanup', `class over: the sweeper runs FLUSHDB in each of the ${s.labs} lab databases; the servers stay up`, 'info')
    } else {
      ctx.emit({ hops: ['cleanup', 'valkey'], color: COLORS.miss, tag: 'remove labelled containers' })
      ctx.log('cleanup', `session over: 10 s after the last connection closes, Ryuk removes the ${s.labs} containers`, 'ok')
    }
  }
  return [start, make, work, flush, memory, cleanup, () => {}]
}

/** One step of a lab's life per cycle, then a pause before it repeats. */
export function vklabCycle(round: number, ctx: SimContext) {
  const steps = vklabSteps(vklabParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vklabStats(ctx: SimContext): Stat[] {
  const s = vklabParams(ctx.params)
  const o = vklabOutcome(s)
  return [
    { node: 'learners', label: 'FLUSHALL reply', value: o.reply, tone: o.wiped ? 'bad' : 'good' },
    { node: 'learners', label: 'Other labs readable', value: String(o.readable), num: o.readable, tone: o.readable ? 'bad' : 'good' },
    { node: 'platform', label: 'Valkey processes', value: String(o.processes), num: o.processes },
    { node: 'platform', label: 'Labs per Valkey', value: String(o.perServer), num: o.perServer },
    { node: 'valkey', label: 'Other labs wiped', value: String(o.wiped), num: o.wiped, tone: o.wiped ? 'bad' : 'good', failure: o.wiped ? 'One FLUSHALL emptied other learners\' labs' : undefined },
    { node: 'valkey', label: 'Databases per server', value: String(VKLAB_DATABASES), num: VKLAB_DATABASES },
    { node: 'host', label: 'Memory for all labs', value: `${fmt(o.totalMb)} MB`, num: o.totalMb },
    { node: 'host', label: 'Memory per lab', value: `${fmt(o.perLabMb)} MB`, num: o.perLabMb },
    { node: 'cleanup', label: 'Cleanup after class', value: o.cleanup },
  ]
}

export function vklabConfig(ctx: SimContext): ConfigFile[] {
  const s = vklabParams(ctx.params)
  const o = vklabOutcome(s)
  const make = s.mode === 'container'
    ? ['# one container per lab, labelled with the session', 'docker run -d --label org.testcontainers.sessionId=<id> \\', '  valkey/valkey:9.1', '# Ryuk removes it 10 s after the session disconnects']
    : s.acl
      ? ['# valkey.conf: databases 16 (startup only)', 'ACL SETUSER lab7 on >learner7-secret ~* &* \\', '  db=7 +@all -@admin', '# FLUSHALL, SELECT 3 -> NOPERM; FLUSHDB in db 7 -> OK']
      : ['# valkey.conf: databases 16 (startup only)', '# learner 7 connects as default and runs SELECT 7', '# nothing stops SELECT 3 or FLUSHALL']
  return [
    { node: 'platform', path: 'lab service: create lab 7', text: make.join('\n') },
    {
      node: 'host',
      path: 'memory for the class',
      text: [
        `${o.processes} Valkey process${o.processes === 1 ? '' : 'es'} x ${VKLAB_PROCESS_MB} MB = ${o.processes * VKLAB_PROCESS_MB} MB`,
        `${s.labs} labs x ${VKLAB_SEED_MB} MB of seed data = ${s.labs * VKLAB_SEED_MB} MB`,
        `total ${fmt(o.totalMb)} MB, ${fmt(o.perLabMb)} MB per lab`,
        s.mode === 'database' ? `unused databases: ${o.free}` : 'every lab has its own maxmemory',
      ].join('\n'),
    },
  ]
}
