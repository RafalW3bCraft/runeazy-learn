import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Labs on demand: copy a seed database, or branch it, and expire what learners leave behind ──
//
// What the docs say (read 2026-12-05):
// - PostgreSQL 19 docs, pg_restore: a dump is replayed by loading data, creating indexes and creating constraints;
//   --jobs runs those steps in parallel sessions. Every row of the seed is written again into the new database.
// - PostgreSQL 19 docs, CREATE DATABASE and 22.3 Template Databases: CREATE DATABASE copies an existing database.
//   STRATEGY WAL_LOG (the default) copies it block by block and writes each block to WAL; FILE_COPY copies the
//   directories and forces a checkpoint before and after. CREATE DATABASE fails if any other session is connected
//   to the source database when it starts, and new connections to it are prevented during the copy.
//   file_copy_method = CLONE lets FILE_COPY ask the kernel to share disk blocks on some file systems.
// - Neon docs, Branching: a branch is a copy-on-write clone; writes to a branch are saved as a delta; creating one
//   does not load the parent. Neon docs, Plans: a child branch initially consumes no storage, and its storage is
//   the minimum of the changes since creation and the logical data size.
// - Neon docs, Scale to zero and Compute lifecycle: a compute is suspended after 5 minutes with no activity and
//   reactivates in a few hundred milliseconds on the next connection; session state is lost.
// - Neon docs, Branch expiration: expires_at, at most 30 days ahead; a background process deletes the branch and
//   its computes when it passes; deletion is permanent. The Console offers 1 hour, 1 day or 7 days.
//
// Simplifications, all this example's and not PostgreSQL's or Neon's: a class of 30 learners starts at 09:00 and
// works for 90 minutes, each writing 50 MB; pg_restore loads 1 GB in 20 s and a WAL_LOG template copy 1 GB in 4 s;
// a branch with its compute is ready in about 1 s. Labs are made one per learner and timed one at a time. For the
// two copy methods the lab expiry is the platform's own sweeper running DROP DATABASE; for branches it is Neon's
// expires_at. Expiry is counted from creation, as Neon's is. "After 2 days" is the morning two days later.

export type PglabMethod = 'restore' | 'template' | 'branch'
export type PglabExpiry = 'none' | '1h' | '1d'
export interface PglabSetup { method: PglabMethod; size: number; expiry: PglabExpiry }

export const PGLAB_LEARNERS = 30
export const PGLAB_CLASS_MIN = 90
/** What each learner writes during the class, in GB (50 MB). */
export const PGLAB_WRITE_GB = 0.05
export const PGLAB_RESTORE_S_PER_GB = 20
export const PGLAB_TEMPLATE_S_PER_GB = 4
export const PGLAB_BRANCH_S = 1
const EXPIRY_MIN: Record<PglabExpiry, number> = { none: Infinity, '1h': 60, '1d': 24 * 60 }

export function pglabParams(params: Params): PglabSetup {
  return {
    method: p(params, 'method', 'restore') as PglabMethod,
    size: Number(p(params, 'size', 20)),
    expiry: p(params, 'expiry', 'none') as PglabExpiry,
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) => n.toLocaleString('en-GB', { maximumFractionDigits: 2 })

export function pglabOutcome(s: PglabSetup) {
  const ready = s.method === 'restore' ? s.size * PGLAB_RESTORE_S_PER_GB : s.method === 'template' ? s.size * PGLAB_TEMPLATE_S_PER_GB : PGLAB_BRANCH_S
  // a copy holds the whole seed plus the learner's writes; a branch holds only its delta, capped at the data size
  const perLab = round2(s.method === 'branch' ? Math.min(PGLAB_WRITE_GB, s.size) : s.size + PGLAB_WRITE_GB)
  const classGb = round2(perLab * PGLAB_LEARNERS)
  const expiry = EXPIRY_MIN[s.expiry]
  const lost = expiry < PGLAB_CLASS_MIN ? PGLAB_LEARNERS : 0
  const left = expiry === Infinity ? PGLAB_LEARNERS : 0
  const leftGb = round2(left * perLab)
  const source = s.method === 'restore' ? 'pg_dump file' : s.method === 'template' ? 'Template database' : 'Parent branch'
  const copied = s.method === 'branch' ? 0 : s.size
  const idle = s.method === 'branch' ? 'Suspended after 5 min' : 'Lab server stays on'
  return { ready, perLab, classGb, lost, left, leftGb, source, copied, idle }
}

type Step = (ctx: SimContext) => void

function pglabSteps(s: PglabSetup): Step[] {
  const o = pglabOutcome(s)
  const start: Step = (ctx) => {
    ctx.emit({ hops: ['learners', 'platform'], color: COLORS.request, tag: 'start lab 17' })
    ctx.log('platform', `09:00 POST /labs learner=17 seed=course (${s.size} GB)`, 'info')
  }
  const make: Step = (ctx) => {
    if (s.method === 'restore') {
      ctx.emit({ hops: ['seed', 'labs'], color: COLORS.miss, tag: `pg_restore ${s.size} GB` })
      ctx.log('labs', `createdb lab_17 && pg_restore -j 4 -d lab_17 course.dump   (${o.ready} s: rows, indexes, constraints)`, 'warn')
    } else if (s.method === 'template') {
      ctx.emit({ hops: ['platform', 'labs'], color: COLORS.request, tag: 'CREATE DATABASE' })
      ctx.emit({ hops: ['seed', 'labs'], color: COLORS.sync, tag: `copy ${s.size} GB of blocks`, delay: 0.5 })
      ctx.log('labs', `CREATE DATABASE lab_17 TEMPLATE course STRATEGY WAL_LOG;   (${o.ready} s, every block written to WAL)`, 'info')
    } else {
      ctx.emit({ hops: ['platform', 'labs'], color: COLORS.request, tag: 'create branch' })
      ctx.emit({ hops: ['seed', 'labs'], color: COLORS.hit, tag: 'share pages at an LSN', delay: 0.5 })
      ctx.log('platform', 'neon branches create --name lab-17 --parent course --expires-at ...', 'info')
      ctx.log('labs', 'branch lab-17 created: copy-on-write, 0 GB of its own; compute ready in about 1 s', 'ok')
    }
  }
  const store: Step = (ctx) => {
    ctx.emit({ hops: ['labs', 'storage'], color: s.method === 'branch' ? COLORS.hit : COLORS.sync, tag: s.method === 'branch' ? '0 GB new' : `${s.size} GB new` })
    ctx.log('storage', s.method === 'branch' ? 'lab-17: no pages of its own yet; reads go to the shared parent pages' : `lab_17: ${s.size} GB written, a full copy of the seed`, s.method === 'branch' ? 'ok' : 'warn')
  }
  const work: Step = (ctx) => {
    ctx.emit({ hops: ['platform', 'learners'], color: COLORS.hit, tag: `ready after ${fmt(o.ready)} s` })
    ctx.emit({ hops: ['learners', 'labs'], color: COLORS.request, tag: 'UPDATE, INSERT', back: true, backColor: COLORS.hit, delay: 0.8 })
    ctx.emit({ hops: ['labs', 'storage'], color: COLORS.sync, tag: '50 MB of changes', delay: 1.4 })
    ctx.log('learners', `learner 17 works for ${PGLAB_CLASS_MIN} minutes and writes about 50 MB`, 'info')
  }
  const midClass: Step = (ctx) => {
    if (o.lost) {
      ctx.emit({ hops: ['platform', 'labs'], color: COLORS.error, tag: '10:00 expired: delete' })
      ctx.emit({ hops: ['learners', 'labs'], color: COLORS.request, tag: 'SELECT', dropAt: 1, dropTag: 'lab gone', delay: 0.9 })
      ctx.log('platform', `10:00 lab-17 expired 60 min after creation, 30 min before the class ends: deleted with its data`, 'err')
      ctx.log('learners', 'connection to lab-17 failed: the lab no longer exists', 'err')
    } else {
      ctx.emit({ hops: ['learners', 'labs'], color: COLORS.request, tag: 'last query, 10:30', back: true, backColor: COLORS.hit })
      ctx.log('learners', '10:30 class ends; learner 17 closes the tab without deleting the lab', 'info')
    }
  }
  const after: Step = (ctx) => {
    ctx.log('labs', s.method === 'branch' ? '10:35 no activity for 5 minutes: compute suspended, storage kept' : 'the lab database stays on the lab server, which keeps running', s.method === 'branch' ? 'ok' : 'info')
    if (o.lost) return
    if (s.expiry === '1d') {
      ctx.emit({ hops: ['platform', 'labs'], color: COLORS.hit, tag: 'next day 09:00: delete' })
      ctx.log('platform', `next day 09:00: ${PGLAB_LEARNERS} labs passed their expiry and were deleted`, 'ok')
    } else {
      ctx.emit({ hops: ['labs', 'storage'], color: COLORS.miss, tag: `${fmt(o.leftGb)} GB still kept` })
      ctx.log('platform', `two days later: ${PGLAB_LEARNERS} labs nobody uses, ${fmt(o.leftGb)} GB, no expiry set`, 'warn')
    }
  }
  return [start, make, store, work, midClass, after, () => {}]
}

/** One step of a lab's life per cycle, then a pause before it repeats. */
export function pglabCycle(round: number, ctx: SimContext) {
  const steps = pglabSteps(pglabParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pglabStats(ctx: SimContext): Stat[] {
  const s = pglabParams(ctx.params)
  const o = pglabOutcome(s)
  return [
    { node: 'learners', label: 'Time to a ready lab', value: `${fmt(o.ready)} s`, num: o.ready, tone: o.ready > 60 ? 'bad' : 'good' },
    { node: 'platform', label: 'Labs deleted mid-class', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good', failure: o.lost ? 'Labs expired while learners worked' : undefined },
    { node: 'seed', label: 'Copied per new lab', value: `${fmt(o.copied)} GB`, num: o.copied },
    { node: 'seed', label: 'Lab source', value: o.source },
    { node: 'labs', label: 'Labs left after 2 days', value: String(o.left), num: o.left, tone: o.left ? 'bad' : 'good' },
    { node: 'labs', label: 'Idle lab compute', value: o.idle },
    { node: 'storage', label: 'Storage per lab', value: `${fmt(o.perLab)} GB`, num: o.perLab },
    { node: 'storage', label: 'Storage for 30 labs', value: `${fmt(o.classGb)} GB`, num: o.classGb },
  ]
}

export function pglabConfig(ctx: SimContext): ConfigFile[] {
  const s = pglabParams(ctx.params)
  const o = pglabOutcome(s)
  const expires = s.expiry === 'none' ? '' : s.expiry === '1h' ? '2026-12-07T10:00:00Z' : '2026-12-08T09:00:00Z'
  const make = s.method === 'restore'
    ? ['createdb lab_17', 'pg_restore --jobs=4 --dbname=lab_17 /seed/course.dump']
    : s.method === 'template'
      ? ['psql -d postgres -c "CREATE DATABASE lab_17', '  TEMPLATE course STRATEGY WAL_LOG"', '# fails if any session is connected to course']
      : ['neon branches create --name lab-17 --parent course \\', expires ? `  --expires-at ${expires}` : '  # no --expires-at: the branch never expires']
  const sweep = s.method === 'branch'
    ? (expires ? [`# Neon deletes lab-17 and its compute at ${expires}`] : ['# nothing deletes lab-17 unless someone does'])
    : (expires ? [`# sweeper, every minute: labs older than ${s.expiry === '1h' ? '1 hour' : '1 day'}`, 'DROP DATABASE lab_17 WITH (FORCE);'] : ['# no sweeper: lab_17 stays until someone drops it'])
  return [
    { node: 'platform', path: 'lab service: create lab 17', text: [...make, '', ...sweep].join('\n') },
    {
      node: 'storage',
      path: 'storage after class',
      text: [
        `per lab: ${fmt(o.perLab)} GB (${s.method === 'branch' ? 'the delta only' : 'the seed plus the changes'})`,
        `30 labs: ${fmt(o.classGb)} GB`,
        `left two days later: ${o.left} labs, ${fmt(o.leftGb)} GB`,
      ].join('\n'),
    },
  ]
}
