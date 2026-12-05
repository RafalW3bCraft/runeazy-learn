import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── A managed PostgreSQL service's backup schedule, retention and WAL archiving ──
//
// pgBackRest User Guide and Configuration Reference (2.60): a full backup copies the entire database cluster; an
// incremental backup copies only the files changed since the last backup and needs every prior backup back to the
// full to restore; restoring copies the files of the chosen backup and the unchanged files from the backups it
// depends on. The User Guide schedules backups with cron (full on Sunday, the others Monday to Saturday). With
// repo1-retention-full-type=count (the default), repo1-retention-full is the number of full backups kept; when a
// full backup expires, all differential and incremental backups that depend on it expire too, and archived WAL is
// kept only for backups that have not expired. Expiration runs after each successful backup, so with
// repo1-retention-full=2 there are three full backups for a moment before the oldest is expired. To restore to a
// time, pgBackRest picks a backup that ended before it; if none did it uses the latest, and recovery from a backup
// newer than the target ends with FATAL "recovery ended before configured recovery target was reached":
// PostgreSQL can only play forward.
// PostgreSQL 19 docs, 19.5 Write Ahead Log, archive_timeout: archive_command runs only for completed WAL segments
// (normally 16MB), so a server that writes little WAL can leave a transaction unarchived for a long time;
// archive_timeout forces a switch to a new segment when that much time has passed and there has been activity.
// Segments closed early are still full length, so a very short archive_timeout bloats archive storage; about a
// minute is usually reasonable. The default is 0, off.
// Crunchy Bridge docs (Backups, Disaster recovery): a full backup on Sunday in the maintenance hour, incremental
// backups Monday to Saturday at that hour plus a second one 12 hours later every day, WAL archived every 60
// seconds or 16MB, 10 days kept; restore time scales with the data size plus the WAL written since the backup.
//
// This example's numbers and simplifications: one tenant database of 100 GB. By day (08:00 to 20:00) it writes
// 2 GB of WAL an hour, so a segment fills about every 28 seconds and archive_timeout never fires; at night it
// writes one segment's worth every 30 minutes. Each incremental backup is 4 GB. Sizes are before compression
// (pgBackRest compresses, and mostly empty segments shrink a lot). Repository size is counted just before the
// next full backup, with repo1-retention-full complete cycles. The guaranteed restore window is the worst moment:
// just after a full backup has expired the oldest one. A restore copies the whole 100 GB in 10 minutes and replays
// the WAL written since the newest backup at 1 GB a minute; the worst case is a whole interval between backups,
// counted at the day's average WAL. Data loss counts only WAL not yet archived when the primary and its disk are
// lost at night; archive_command's own time and a standby are left out.

export type BackupSchedule = 'incr' | 'daily' | 'weekly'
export interface BackupSetup { schedule: BackupSchedule; keep: number; timeout: number }

export const BACKUP_DB_GB = 100
export const BACKUP_INCR_GB = 4
export const BACKUP_COPY_MIN = 10
/** WAL replayed per minute in a restore, GB (this example's). */
export const BACKUP_REPLAY_GB_MIN = 1
/** Segments filled by day: 2 GB an hour for 12 hours, 16 MB each. */
export const BACKUP_DAY_SEGMENTS = 1536
/** Minutes to fill one segment at night. */
export const BACKUP_NIGHT_FILL_MIN = 30
const NIGHT_MIN = 12 * 60
const SEG_GB = 16 / 1024
/** Customer request: fork to Friday 15:00, asked on Sunday at 02:30, 35.5 hours earlier. */
export const BACKUP_ASK_HOURS = 35.5

export const BACKUP_SCHEDULES: Record<BackupSchedule, { name: string; fullDays: number; intervalDays: number; incrPerCycle: number }> = {
  incr: { name: 'Full Sunday, incremental twice a day', fullDays: 7, intervalDays: 0.5, incrPerCycle: 13 },
  daily: { name: 'Full every day', fullDays: 1, intervalDays: 1, incrPerCycle: 0 },
  weekly: { name: 'Full Sunday only', fullDays: 7, intervalDays: 7, incrPerCycle: 0 },
}

export function pgbackupParams(params: Params): BackupSetup {
  const schedule = String(p(params, 'schedule', 'incr')) as BackupSchedule
  return {
    schedule: schedule in BACKUP_SCHEDULES ? schedule : 'incr',
    keep: Math.max(1, Math.round(Number(p(params, 'keep', 2)))),
    timeout: Number(p(params, 'timeout', '60')),
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function pgbackupOutcome(s: BackupSetup) {
  const sc = BACKUP_SCHEDULES[s.schedule]
  // Night: a segment closes when it fills (30 min) or when archive_timeout forces a switch, whichever is first.
  const nightEvery = s.timeout > 0 ? Math.min(s.timeout / 60, BACKUP_NIGHT_FILL_MIN) : BACKUP_NIGHT_FILL_MIN
  const nightSegments = NIGHT_MIN / nightEvery
  const walFiles = BACKUP_DAY_SEGMENTS + nightSegments
  const archivedGbDay = walFiles * SEG_GB
  const writtenGbDay = (BACKUP_DAY_SEGMENTS + NIGHT_MIN / BACKUP_NIGHT_FILL_MIN) * SEG_GB
  const lossMin = nightEvery
  const cycleGb = BACKUP_DB_GB + sc.incrPerCycle * BACKUP_INCR_GB + sc.fullDays * archivedGbDay
  const repoGb = Math.round(s.keep * cycleGb)
  const backups = s.keep * (1 + sc.incrPerCycle)
  const windowDays = (s.keep - 1) * sc.fullDays
  const replayGb = sc.intervalDays * writtenGbDay
  const restoreMin = Math.round(BACKUP_COPY_MIN + replayGb / BACKUP_REPLAY_GB_MIN)
  const forkOk = windowDays * 24 >= BACKUP_ASK_HOURS
  return {
    walFiles, archivedGbDay: round1(archivedGbDay), writtenGbDay: round1(writtenGbDay), lossMin, repoGb, backups,
    windowDays, replayGb: round1(replayGb), restoreMin, forkOk, fullDays: sc.fullDays, scheduleName: sc.name,
  }
}

type Step = (ctx: SimContext) => void
const fmt = (n: number) => n.toLocaleString('en-GB')
const timeoutText = (t: number) => (t > 0 ? (t >= 120 ? `${t / 60} min` : `${t} s`) : 'off')

function pgbackupSteps(s: BackupSetup): Step[] {
  const o = pgbackupOutcome(s)
  const archive: Step = (ctx) => {
    ctx.emit({ hops: ['primary', 'agent'], color: COLORS.sync, tag: '16 MB segment' })
    ctx.emit({ hops: ['agent', 'repo'], color: COLORS.sync, tag: 'archive-push', delay: 0.6 })
    ctx.log('primary', s.timeout > 0
      ? `night: archive_timeout = ${s.timeout} switches the segment every ${timeoutText(s.timeout)}`
      : `night: archive_timeout = 0, a segment closes only when full, every ${BACKUP_NIGHT_FILL_MIN} min`, s.timeout > 0 ? 'info' : 'warn')
    ctx.log('agent', `archive-push: ${fmt(o.walFiles)} WAL files a day, ${o.archivedGbDay} GB before compression`, 'info')
  }
  const backup: Step = (ctx) => {
    const full = s.schedule !== 'incr'
    ctx.emit({ hops: ['agent', 'repo'], color: COLORS.request, tag: full ? 'full backup' : 'incr backup' })
    ctx.log('agent', full
      ? `pgbackrest --stanza=main --type=full backup   (${BACKUP_DB_GB} GB)`
      : `pgbackrest --stanza=main --type=incr backup   (${BACKUP_INCR_GB} GB of changed files)`, 'info')
  }
  const sunday: Step = (ctx) => {
    ctx.emit({ hops: ['agent', 'repo'], color: COLORS.request, tag: 'Sunday full backup' })
    ctx.log('agent', `Sunday 02:00 pgbackrest --type=full backup: new full, ${BACKUP_DB_GB} GB`, 'info')
    ctx.log('repo', `expire: repo1-retention-full=${s.keep}, the oldest full and its WAL removed`, 'info')
    ctx.log('repo', `${fmt(o.backups)} backups and their WAL kept, about ${fmt(o.repoGb)} GB before the next full`, 'info')
  }
  const fork: Step = (ctx) => {
    ctx.emit({ hops: ['console', 'restore'], color: COLORS.request, tag: 'fork to Friday 15:00' })
    ctx.emit({ hops: ['repo', 'restore'], color: o.forkOk ? COLORS.sync : COLORS.miss, tag: o.forkOk ? 'backup + WAL' : 'latest backup only', delay: 0.7 })
    ctx.log('restore', 'pgbackrest --type=time "--target=Friday 15:00" restore', 'info')
    if (o.forkOk) {
      ctx.log('restore', `a backup that ended before Friday 15:00 is restored; WAL replayed to the target`, 'ok')
    } else {
      ctx.log('restore', `oldest backup now starts ${o.windowDays === 0 ? 'Sunday 02:00' : 'Saturday 02:00'}: none ended before Friday 15:00`, 'warn')
      ctx.log('restore', 'FATAL:  recovery ended before configured recovery target was reached', 'err')
    }
  }
  const answer: Step = (ctx) => {
    ctx.emit({ hops: ['restore', 'console'], color: o.forkOk ? COLORS.hit : COLORS.error, tag: o.forkOk ? 'fork ready' : 'too old' })
    ctx.log('console', o.forkOk ? `fork ready; worst-case restore of the latest point: ${o.restoreMin} min` : `restore window right after Sunday's full: ${o.windowDays} days`, o.forkOk ? 'ok' : 'err')
  }
  return [archive, backup, sunday, fork, answer, () => {}]
}

/** One step per cycle: archive, back up, expire, then a customer's fork request. */
export function pgbackupCycle(round: number, ctx: SimContext) {
  const steps = pgbackupSteps(pgbackupParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgbackupStats(ctx: SimContext): Stat[] {
  const s = pgbackupParams(ctx.params)
  const o = pgbackupOutcome(s)
  return [
    { node: 'primary', label: 'Worst-case data loss', value: `${o.lossMin} min`, num: o.lossMin, tone: o.lossMin > 5 ? 'bad' : 'good' },
    { node: 'agent', label: 'WAL files archived / day', value: fmt(o.walFiles), num: o.walFiles },
    { node: 'repo', label: 'Repository size', value: `${o.repoGb} GB`, num: o.repoGb },
    { node: 'repo', label: 'Backups in repository', value: String(o.backups), num: o.backups },
    { node: 'console', label: 'Guaranteed restore window', value: `${o.windowDays} days`, num: o.windowDays, tone: o.windowDays > 0 ? 'good' : 'bad' },
    { node: 'restore', label: 'Restore time, worst case', value: `${o.restoreMin} min`, num: o.restoreMin, tone: o.restoreMin > 60 ? 'bad' : 'good' },
    { node: 'restore', label: 'Fork to Friday 15:00', value: o.forkOk ? 'Restored' : 'FATAL: too old', tone: o.forkOk ? 'good' : 'bad', failure: o.forkOk ? undefined : 'No backup ended before the target' },
  ]
}

export function pgbackupConfig(ctx: SimContext): ConfigFile[] {
  const s = pgbackupParams(ctx.params)
  const o = pgbackupOutcome(s)
  const cron = s.schedule === 'incr'
    ? ['0 2 * * 0     pgbackrest --stanza=main --type=full backup', '0 2 * * 1-6   pgbackrest --stanza=main --type=incr backup', '0 14 * * *    pgbackrest --stanza=main --type=incr backup']
    : s.schedule === 'daily'
      ? ['0 2 * * *     pgbackrest --stanza=main --type=full backup']
      : ['0 2 * * 0     pgbackrest --stanza=main --type=full backup']
  return [
    {
      node: 'primary',
      path: 'postgresql.conf (tenant primary)',
      text: [
        'archive_mode = on',
        "archive_command = 'pgbackrest --stanza=main archive-push %p'",
        `archive_timeout = ${s.timeout}${s.timeout ? '' : '   # the default: off'}`,
      ].join('\n'),
    },
    { node: 'agent', path: 'crontab (backup agent)', text: cron.join('\n') },
    {
      node: 'repo',
      path: 'pgbackrest.conf',
      text: [
        '[global]',
        'repo1-type=s3',
        `repo1-retention-full=${s.keep}`,
        '# repo1-retention-full-type=count (the default)',
        `# about ${fmt(o.repoGb)} GB before compression, ${o.backups} backups`,
      ].join('\n'),
    },
  ]
}
