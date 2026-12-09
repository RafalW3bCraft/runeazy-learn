import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── The process model: one backend per connection, private work memory, and what one killed backend does ──
//
// PostgreSQL 18 docs 1.2 Architectural Fundamentals and 51.2 How Connections Are Established: the supervisor process
// (postmaster) starts ("forks") a new backend process for each connection; from then on the client talks to that
// backend directly; backends coordinate through shared memory and semaphores. 19.4.1 Memory: shared_buffers defaults
// to 128MB, with 25% of RAM "a reasonable starting value" on a dedicated server; work_mem (default 4MB) is the base
// limit for each sort or hash operation before it writes to temporary files, a complex query may run several at once
// and several sessions may do so concurrently; a hash table may use work_mem * hash_mem_multiplier (default 2.0).
// 18.4.4 Linux Memory Overcommit: under Linux's default overcommit the kernel's OOM killer may terminate a server
// process ("Out of Memory: Killed process 12345 (postgres)."); if a child process is killed PostgreSQL "will typically
// terminate all remaining connections" and recover if restart_after_crash is on (19.14: on by default); strict
// overcommit, vm.overcommit_memory=2, lowers the chance of the OOM killer, with vm.overcommit_ratio alongside.
// Linux overcommit-accounting: in mode 2 the commit limit is swap plus vm.overcommit_ratio (default 50) percent of RAM,
// and a process gets an error on allocation instead of being killed. REL_18_STABLE postmaster.c: CleanupBackend treats
// any exit other than 0 or 1 as a crash; HandleChildCrash logs "terminating any other active server processes" and
// sends SIGQUIT to every other child; once all are gone it logs "all server processes terminated; reinitializing",
// re-creates shared memory and starts crash recovery. postgres.c quickdie: each client is told "terminating connection
// because of crash of another server process". mcxt.c: a refused allocation is an ERROR, "out of memory", which ends
// only the current query.
//
// The story, all this example's: a 64 GB Linux host with no swap runs PostgreSQL with shared_buffers = 16GB and 2 GB
// for the OS and everything else. max_connections is 500, so no connection is refused (that is another lesson). At
// the hour's reporting peak every connected client runs the same report at once. Its plan has one Sort that needs
// 48 MB and one Hash that needs 120 MB; each uses what it needs up to its limit (work_mem, or work_mem * 2 for the
// hash) and spills the rest to temporary files. Each backend also has 2 MB of its own, the upper bound Andres Freund
// measured for an idle connection with huge_pages. In strict mode vm.overcommit_ratio is 90 (this example's), so the
// commit limit is 57.6 GB.
// Simplifications: memory is shared_buffers + 2 GB + per-backend memory, nothing else; shared memory is counted once
// as plain memory against both RAM and the commit limit (huge page reservations and the kernel's own accounting are
// left out); when demand passes RAM the OOM killer kills one client backend (it can pick the postmaster, which is
// described, not modelled); in strict mode queries are granted memory in turn and the rest fail; crash recovery's
// length and the clients reconnecting are not modelled.

export interface PgprocSetup { conns: number; workMem: number; strict: boolean }

export const PGPROC_RAM_MB = 65_536
export const PGPROC_SHARED_MB = 16_384
export const PGPROC_OS_MB = 2_048
export const PGPROC_BACKEND_MB = 2
export const PGPROC_SORT_MB = 48
export const PGPROC_HASH_MB = 120
export const PGPROC_HASH_MULT = 2
/** This example's vm.overcommit_ratio, percent of RAM. */
export const PGPROC_RATIO = 90
export const PGPROC_MAX_CONNECTIONS = 500

export function pgprocParams(params: Params): PgprocSetup {
  return {
    conns: Number(p(params, 'conns', 100)),
    workMem: Number(p(params, 'workMem', '64')),
    strict: Boolean(p(params, 'strict', false)),
  }
}

const gb = (mb: number) => Math.round((mb / 1024) * 10) / 10

export function pgprocOutcome(s: PgprocSetup) {
  const sortMb = Math.min(PGPROC_SORT_MB, s.workMem)
  const hashMb = Math.min(PGPROC_HASH_MB, s.workMem * PGPROC_HASH_MULT)
  const spilling = (PGPROC_SORT_MB > s.workMem ? 1 : 0) + (PGPROC_HASH_MB > s.workMem * PGPROC_HASH_MULT ? 1 : 0)
  const perQuery = sortMb + hashMb
  const perBackend = PGPROC_BACKEND_MB + perQuery
  const fixed = PGPROC_SHARED_MB + PGPROC_OS_MB
  const needMb = fixed + s.conns * perBackend
  const limitMb = s.strict ? (PGPROC_RAM_MB * PGPROC_RATIO) / 100 : PGPROC_RAM_MB
  const over = needMb > limitMb
  // strict overcommit: queries get their memory in turn until the commit limit; the rest get ERROR: out of memory
  const fit = s.strict ? Math.min(s.conns, Math.floor((limitMb - fixed - s.conns * PGPROC_BACKEND_MB) / perQuery)) : s.conns
  const oom = !s.strict && over
  const failed = oom ? s.conns : s.conns - fit
  const dropped = oom ? s.conns : 0
  return {
    conns: s.conns,
    workMem: s.workMem,
    sortMb,
    hashMb,
    perQuery,
    perBackend,
    spilling,
    needMb,
    need: gb(needMb),
    limit: gb(limitMb),
    over,
    oom,
    failed,
    dropped,
    worstPerQuery: s.workMem * (1 + PGPROC_HASH_MULT),
    state: oom ? 'reinitializing' : 'running',
  }
}

type Step = (ctx: SimContext) => void

function pgprocSteps(s: PgprocSetup): Step[] {
  const o = pgprocOutcome(s)
  const connect: Step = (ctx) => {
    ctx.emit({ hops: ['clients', 'postmaster'], color: COLORS.request, tag: 'startup packet' })
    ctx.emit({ hops: ['postmaster', 'backends'], color: COLORS.sync, tag: 'fork()', delay: 0.4 })
    ctx.log('postmaster', `${o.conns} connections: ${o.conns} client backends forked, one each`, 'info')
    ctx.log('backends', `each backend: ${PGPROC_BACKEND_MB} MB of its own, shared_buffers mapped from shared memory`, 'info')
  }
  const query: Step = (ctx) => {
    ctx.emit({ hops: ['clients', 'backends'], color: COLORS.request, tag: 'report query' })
    ctx.emit({ hops: ['backends', 'shmem'], color: COLORS.sync, tag: 'read pages', delay: 0.3, back: true, backColor: COLORS.hit })
    ctx.log('backends', `Sort ${o.sortMb} MB + Hash ${o.hashMb} MB = ${o.perQuery} MB per query (work_mem ${o.workMem}MB)`, 'info')
    if (o.spilling) ctx.log('backends', `${o.spilling} of 2 nodes over their limit: the rest goes to temporary files`, 'warn')
  }
  const alloc: Step = (ctx) => {
    if (!o.over) {
      ctx.emit({ hops: ['backends', 'kernel'], color: COLORS.request, tag: `${o.conns} x ${o.perQuery} MB`, back: true, backColor: COLORS.hit, backTag: 'granted' })
      ctx.log('kernel', `${o.need} GB needed of ${o.limit} GB${s.strict ? ' commit limit' : ' RAM'}`, 'ok')
    } else if (o.oom) {
      ctx.emit({ hops: ['backends', 'kernel'], color: COLORS.request, tag: `${o.conns} x ${o.perQuery} MB`, back: true, backColor: COLORS.error, backTag: 'SIGKILL' })
      ctx.log('kernel', `${o.need} GB needed, ${o.limit} GB of RAM and no swap`, 'err')
      ctx.log('kernel', 'Out of Memory: Killed process 4242 (postgres).', 'err')
    } else {
      ctx.emit({ hops: ['backends', 'kernel'], color: COLORS.request, tag: `${o.conns} x ${o.perQuery} MB`, back: true, backColor: COLORS.miss, backTag: 'ENOMEM' })
      ctx.log('kernel', `commit limit ${o.limit} GB reached: ${o.failed} allocations refused`, 'warn')
    }
  }
  const after: Step = (ctx) => {
    if (o.oom) {
      ctx.emit({ hops: ['backends', 'postmaster'], color: COLORS.error, tag: 'exit: signal 9' })
      ctx.emit({ hops: ['postmaster', 'backends'], color: COLORS.error, tag: 'SIGQUIT to all', delay: 0.4 })
      ctx.emit({ hops: ['backends', 'clients'], color: COLORS.error, tag: 'connection closed', delay: 0.8 })
      ctx.log('postmaster', 'LOG:  client backend (PID 4242) was terminated by signal 9: Killed', 'err')
      ctx.log('postmaster', 'LOG:  terminating any other active server processes', 'err')
      ctx.log('clients', `${o.dropped} sessions: terminating connection because of crash of another server process`, 'err')
    } else if (o.failed) {
      ctx.emit({ hops: ['backends', 'clients'], color: COLORS.error, tag: 'ERROR: out of memory' })
      ctx.emit({ hops: ['backends', 'clients'], color: COLORS.hit, tag: 'report rows', delay: 0.4 })
      ctx.log('clients', `${o.failed} queries: ERROR:  out of memory; their sessions stay open`, 'warn')
      ctx.log('clients', `${o.conns - o.failed} reports finished`, 'ok')
    } else {
      ctx.emit({ hops: ['backends', 'clients'], color: COLORS.hit, tag: 'report rows' })
      ctx.log('clients', `all ${o.conns} reports finished${o.spilling ? ', some of their sorting on disk' : ''}`, 'ok')
    }
  }
  const reinit: Step = (ctx) => {
    if (o.oom) {
      ctx.emit({ hops: ['postmaster', 'shmem'], color: COLORS.miss, tag: 'reinitialize' })
      ctx.log('postmaster', 'LOG:  all server processes terminated; reinitializing', 'warn')
      ctx.log('postmaster', 'restart_after_crash = on: crash recovery from WAL, then connections again', 'info')
    } else {
      ctx.emit({ hops: ['clients', 'backends'], color: COLORS.request, tag: 'next query' })
      ctx.log('postmaster', `server running: ${o.conns} client backends`, 'ok')
    }
  }
  return [connect, query, alloc, after, reinit, () => {}]
}

/** One step per cycle: connect, the report query, its memory, the outcome, then a pause before it repeats. */
export function pgprocCycle(round: number, ctx: SimContext) {
  const steps = pgprocSteps(pgprocParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgprocStats(ctx: SimContext): Stat[] {
  const s = pgprocParams(ctx.params)
  const o = pgprocOutcome(s)
  return [
    { node: 'clients', label: 'Sessions dropped', value: String(o.dropped), num: o.dropped, tone: o.dropped ? 'bad' : 'good' },
    { node: 'clients', label: 'Queries failed', value: String(o.failed), num: o.failed, tone: o.failed ? 'bad' : 'good' },
    { node: 'postmaster', label: 'Client backends', value: String(o.conns), num: o.conns },
    { node: 'postmaster', label: 'Server state', value: o.state, tone: o.oom ? 'bad' : 'good', failure: o.oom ? 'A backend was killed: every session reset' : undefined },
    { node: 'backends', label: 'Memory per query', value: `${o.perQuery} MB`, num: o.perQuery },
    { node: 'backends', label: 'Nodes spilling to disk', value: String(o.spilling), num: o.spilling, tone: o.spilling ? 'bad' : 'neutral' },
    { node: 'shmem', label: 'shared_buffers', value: '16 GB', num: 16 },
    { node: 'kernel', label: 'Peak memory needed', value: `${o.need} GB`, num: o.need, tone: o.over ? 'bad' : 'good' },
    { node: 'kernel', label: 'Memory limit', value: `${o.limit} GB`, num: o.limit },
  ]
}

export function pgprocConfig(ctx: SimContext): ConfigFile[] {
  const s = pgprocParams(ctx.params)
  const o = pgprocOutcome(s)
  return [
    {
      node: 'postmaster',
      path: 'postgresql.conf',
      text: [
        `max_connections = ${PGPROC_MAX_CONNECTIONS}`,
        'shared_buffers = 16GB          # 25% of the 64 GB host',
        `work_mem = ${s.workMem}MB${s.workMem === 4 ? '                # the default' : ''}`,
        'hash_mem_multiplier = 2.0      # the default',
        'restart_after_crash = on       # the default',
      ].join('\n'),
    },
    {
      node: 'kernel',
      path: '/etc/sysctl.d/30-postgresql.conf',
      text: s.strict
        ? ['vm.overcommit_memory = 2', `vm.overcommit_ratio = ${PGPROC_RATIO}   # limit = 0 swap + 90% of 64 GB`].join('\n')
        : ['# vm.overcommit_memory = 0 (the kernel default:', '#   heuristic overcommit, OOM killer when RAM runs out)'].join('\n'),
    },
    {
      node: 'backends',
      path: 'this example',
      text: [
        `report plan: Sort needs ${PGPROC_SORT_MB} MB, Hash needs ${PGPROC_HASH_MB} MB`,
        `limits: Sort ${s.workMem} MB, Hash ${s.workMem * PGPROC_HASH_MULT} MB (work_mem x 2.0)`,
        `per backend: ${PGPROC_BACKEND_MB} MB + ${o.perQuery} MB = ${o.perBackend} MB`,
        `peak: 16 GB + 2 GB + ${o.conns} x ${o.perBackend} MB = ${o.need} GB`,
      ].join('\n'),
    },
  ]
}
