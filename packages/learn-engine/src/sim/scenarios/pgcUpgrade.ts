import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A major-version upgrade, PostgreSQL 17 to 19: pg_upgrade --copy, pg_upgrade --link, or logical replication ──
//
// PostgreSQL 19 docs: pg_upgrade, 18.6 Upgrading a PostgreSQL Cluster, 29.7 Replicating Sequences, 29.9 Restrictions;
// PostgreSQL 17 docs 29.7 Restrictions; REL_19_STABLE src/bin/pg_upgrade (relfilenumber.c, controldata.c, check.c);
// PgBouncer usage (PAUSE, RESUME).
// pg_upgrade creates new system catalogs and reuses the old user data files. Both servers are stopped while it runs,
// so writes stop for the whole run. Copy mode (the default) copies every data file and leaves the old cluster
// unmodified: it can simply be restarted. Link mode uses hard links instead, so there is no file copying, but once the
// new cluster has started it writes to shared files and the old one cannot be used: rollback means a backup or a
// standby left on the old version. Logical replication supports replication between major versions: a PostgreSQL 19
// subscriber copies the tables while the 17 publisher keeps serving, and the switchover costs only seconds. It does not
// carry DDL or large objects, and on a 17 publisher sequence data is not replicated at all: the subscriber's sequence
// still shows its start value, so after the switchover nextval('orders_id_seq') returns 1 and every INSERT into orders
// fails with a duplicate key until the sequences are set from the publisher. ALTER SUBSCRIPTION ... REFRESH SEQUENCES
// would do that, but it needs a PostgreSQL 19 publisher.
// Simplifications, this example's numbers rather than PostgreSQL's: pg_upgrade's checks, schema dump and restore and
// sync take a fixed 120 s; copy mode moves data at 400 MB/s; link mode's time does not grow with data; the logical
// initial copy runs at 100 MB/s; the switchover is a PgBouncer PAUSE, 3 s to let the subscriber catch up, 1 s to set
// the sequences when chosen, and 2 s to repoint PgBouncer and RESUME. The shop writes 50 orders a second and the
// highest orders.id is 48,000,000. Standbys, extensions, statistics and reverse replication are left out.

export type UpgradeMethod = 'copy' | 'link' | 'logical'
export interface UpgradeSetup { method: UpgradeMethod; size: number; seqs: boolean }

export const UPGRADE_FIXED_S = 120
export const UPGRADE_COPY_MBS = 400
export const UPGRADE_LOGICAL_MBS = 100
export const UPGRADE_DRAIN_S = 3
export const UPGRADE_SEQ_S = 1
export const UPGRADE_REPOINT_S = 2
export const UPGRADE_WRITES_S = 50
export const UPGRADE_MAX_ID = 48_000_000

export function pgupgradeParams(params: Params): UpgradeSetup {
  return {
    method: p(params, 'method', 'copy') as UpgradeMethod,
    size: Number(p(params, 'size', 500)),
    seqs: Boolean(p(params, 'seqs', false)),
  }
}

const fmt = (n: number) => n.toLocaleString('en-GB')

export function pgupgradeOutcome(s: UpgradeSetup) {
  if (s.method === 'logical') {
    const online = s.size * 1000 / UPGRADE_LOGICAL_MBS
    const downtime = UPGRADE_DRAIN_S + (s.seqs ? UPGRADE_SEQ_S : 0) + UPGRADE_REPOINT_S
    const nextId = s.seqs ? UPGRADE_MAX_ID + 1 : 1
    return {
      downtime,
      online,
      totalMin: Math.round((online + downtime) / 60),
      copied: s.size,
      failed: s.seqs ? 0 : UPGRADE_WRITES_S * 60,
      nextId,
      rollback: 'Intact, misses new writes',
      rollbackOk: true,
      cutover: 'PAUSE, repoint, RESUME',
    }
  }
  const copy = s.method === 'copy'
  const downtime = UPGRADE_FIXED_S + (copy ? s.size * 1000 / UPGRADE_COPY_MBS : 0)
  return {
    downtime,
    online: 0,
    totalMin: Math.round(downtime / 60),
    copied: copy ? s.size : 0,
    failed: 0,
    nextId: UPGRADE_MAX_ID + 1,
    rollback: copy ? 'Intact: restart 17' : 'Unsafe once 19 starts',
    rollbackOk: copy,
    cutover: 'Writes stopped',
  }
}

type Step = (ctx: SimContext) => void

function upgradeSteps(s: UpgradeSetup): Step[] {
  const o = pgupgradeOutcome(s)
  const traffic: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'pooler', 'old'], color: COLORS.request, tag: 'INSERT order', back: true, backColor: COLORS.hit })
    ctx.log('app', `INSERT INTO orders ... RETURNING id;   -- ${UPGRADE_WRITES_S} a second`, 'info')
  }
  if (s.method === 'logical') {
    return [
      (ctx) => {
        traffic(ctx)
        ctx.emit({ hops: ['ops', 'new'], color: COLORS.request, tag: 'CREATE SUBSCRIPTION', delay: 0.4 })
        ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: `copy ${fmt(s.size)} GB`, delay: 0.9 })
        ctx.log('ops', 'pg_dump --schema-only shop | psql -h pg19 shop   -- no rows, no sequence values', 'info')
        ctx.log('new', `CREATE SUBSCRIPTION upgrade ... PUBLICATION upgrade;   -- copy_data = true`, 'info')
      },
      (ctx) => {
        traffic(ctx)
        ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: 'INSERT, streamed', delay: 0.5 })
        ctx.log('new', `initial copy done after ${Math.round(o.online / 60)} min, online; now streaming changes`, 'ok')
        ctx.log('new', `SELECT last_value FROM orders_id_seq;   -- 1: the start value`, s.seqs ? 'info' : 'warn')
      },
      (ctx) => {
        ctx.emit({ hops: ['ops', 'pooler'], color: COLORS.request, tag: 'PAUSE shop' })
        ctx.emit({ hops: ['old', 'new'], color: COLORS.sync, tag: 'last changes', delay: 0.6 })
        ctx.log('pooler', 'PAUSE shop;   -- waits for running transactions, holds new ones', 'info')
        ctx.log('ops', `subscriber caught up after ${UPGRADE_DRAIN_S} s`, 'info')
      },
      (ctx) => {
        if (s.seqs) {
          ctx.emit({ hops: ['ops', 'new'], color: COLORS.request, tag: 'setval(orders_id_seq)' })
          ctx.log('new', `SELECT setval('orders_id_seq', ${UPGRADE_MAX_ID});   -- read from 17`, 'ok')
        } else {
          ctx.log('ops', 'sequences not copied: the subscriber still has the start values', 'warn')
        }
        ctx.emit({ hops: ['ops', 'pooler'], color: COLORS.request, tag: 'host=pg19, RESUME', delay: 0.5 })
        ctx.log('pooler', `RELOAD; RESUME shop;   -- writes held for ${o.downtime} s`, 'info')
      },
      (ctx) => {
        if (s.seqs) {
          ctx.emit({ hops: ['app', 'pooler', 'new'], color: COLORS.request, tag: 'INSERT order', back: true, backColor: COLORS.hit, backTag: `id ${fmt(o.nextId)}` })
          ctx.log('new', `INSERT 0 1   -- id ${fmt(o.nextId)}`, 'ok')
        } else {
          ctx.emit({ hops: ['app', 'pooler', 'new'], color: COLORS.request, tag: 'INSERT order', dropAt: 2, dropTag: 'duplicate key' })
          ctx.log('new', 'ERROR:  duplicate key value violates unique constraint "orders_pkey"', 'err')
          ctx.log('new', 'DETAIL:  Key (id)=(1) already exists.', 'err')
        }
      },
      () => {},
    ]
  }
  const link = s.method === 'link'
  return [
    (ctx) => {
      traffic(ctx)
      ctx.emit({ hops: ['ops', 'old'], color: COLORS.request, tag: `pg_upgrade --check${link ? ' --link' : ''}`, delay: 0.5 })
      ctx.log('ops', 'Performing Consistency Checks on Old Live Server ... *Clusters are compatible*', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['ops', 'pooler'], color: COLORS.request, tag: 'stop writes' })
      ctx.emit({ hops: ['app', 'pooler'], color: COLORS.request, tag: 'INSERT order', dropAt: 1, dropTag: 'down', delay: 0.6 })
      ctx.log('ops', 'pg_ctl -D /var/lib/postgresql/17/main stop   -- the outage starts', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['ops', 'old'], color: COLORS.request, tag: `pg_upgrade${link ? ' --link' : ''}` })
      ctx.emit({ hops: ['old', 'new'], color: link ? COLORS.hit : COLORS.sync, tag: link ? 'hard links' : `copy ${fmt(s.size)} GB`, delay: 0.5 })
      ctx.log('ops', 'Restoring database schemas in the new cluster  ok', 'info')
      ctx.log('ops', link ? 'Linking user relation files  ok' : `Copying user relation files  ok   (${fmt(Math.round(s.size * 1000 / UPGRADE_COPY_MBS))} s)`, 'info')
      if (link) ctx.log('old', 'Adding ".old" suffix to old "global/pg_control"  ok', 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['ops', 'new'], color: COLORS.request, tag: 'pg_ctl start' })
      ctx.log('ops', `Upgrade Complete   -- writes were down ${fmt(o.downtime)} s`, 'ok')
      ctx.log('old', link
        ? 'old cluster cannot be safely started once the new one has been'
        : 'old cluster unmodified: it can be restarted', link ? 'warn' : 'ok')
    },
    (ctx) => {
      ctx.emit({ hops: ['app', 'pooler', 'new'], color: COLORS.request, tag: 'INSERT order', back: true, backColor: COLORS.hit, backTag: `id ${fmt(o.nextId)}` })
      ctx.log('ops', 'vacuumdb --all --analyze-in-stages --missing-stats-only', 'info')
    },
    () => {},
  ]
}

/** One step of the upgrade per cycle, then a pause before it repeats. */
export function pgupgradeCycle(round: number, ctx: SimContext) {
  const steps = upgradeSteps(pgupgradeParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgupgradeStats(ctx: SimContext): Stat[] {
  const s = pgupgradeParams(ctx.params)
  const o = pgupgradeOutcome(s)
  return [
    { node: 'app', label: 'Write downtime', value: `${o.downtime} s`, num: o.downtime, tone: o.downtime > 60 ? 'bad' : 'good' },
    { node: 'app', label: 'Failed INSERTs a minute', value: fmt(o.failed), num: o.failed, tone: o.failed ? 'bad' : 'good', failure: o.failed ? 'Duplicate keys after the switchover' : undefined },
    { node: 'pooler', label: 'Cutover', value: o.cutover },
    { node: 'old', label: 'Rollback to 17', value: o.rollback, tone: o.rollbackOk ? (s.method === 'copy' ? 'good' : 'neutral') : 'bad' },
    { node: 'new', label: 'Data copied', value: `${o.copied} GB`, num: o.copied },
    { node: 'new', label: 'Next orders.id', value: String(o.nextId), num: o.nextId, tone: o.nextId === 1 ? 'bad' : 'neutral' },
    { node: 'ops', label: 'Total job time', value: `${o.totalMin} min`, num: o.totalMin },
  ]
}

export function pgupgradeConfig(ctx: SimContext): ConfigFile[] {
  const s = pgupgradeParams(ctx.params)
  if (s.method === 'logical') {
    return [
      { node: 'old', path: 'PostgreSQL 17 (publisher)', text: ['# postgresql.conf', 'wal_level = logical', '-- in psql', 'CREATE PUBLICATION upgrade FOR ALL TABLES;'].join('\n') },
      {
        node: 'new',
        path: 'PostgreSQL 19 (subscriber)',
        text: [
          "CREATE SUBSCRIPTION upgrade CONNECTION 'host=pg17 dbname=shop'",
          '  PUBLICATION upgrade;   -- copy_data = true',
          s.seqs ? `SELECT setval('orders_id_seq', ${UPGRADE_MAX_ID});   -- at switchover` : '-- orders_id_seq left at its start value',
        ].join('\n'),
      },
      { node: 'pooler', path: 'pgbouncer.ini', text: ['[databases]', 'shop = host=pg19 port=5432 dbname=shop   ; was host=pg17', '; PAUSE shop, edit, RELOAD, RESUME shop'].join('\n') },
    ]
  }
  const flag = s.method === 'link' ? ' --link' : ''
  return [{
    node: 'ops',
    path: 'upgrade.sh',
    text: [
      `pg_upgrade --check${flag} -p 5432 -b /usr/lib/postgresql/17/bin \\`,
      '  -d /var/lib/postgresql/17/main -D /var/lib/postgresql/19/main',
      'pg_ctl -D /var/lib/postgresql/17/main stop',
      `pg_upgrade${flag} -b /usr/lib/postgresql/17/bin \\`,
      '  -d /var/lib/postgresql/17/main -D /var/lib/postgresql/19/main',
      'pg_ctl -D /var/lib/postgresql/19/main start',
    ].join('\n'),
  }]
}
