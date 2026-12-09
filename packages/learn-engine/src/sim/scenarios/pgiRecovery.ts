import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Crash recovery: where redo starts, how much WAL it replays, and torn pages ──
//
// PostgreSQL 19 docs 28.1 Reliability, 28.2 Data Checksums, 28.5 WAL Configuration, 28.6 WAL Internals and 19.5 Write
// Ahead Log; REL_19_STABLE xlog.c (CalculateCheckpointSegments, XLogCheckpointNeeded, CheckpointFlagsString),
// checkpointer.c (last_checkpoint_time is the checkpoint's start; IsCheckpointOnSchedule), xlogrecovery.c ("redo starts
// at", "redo done at"), xlogutils.c (XLogReadBufferForRedoExtended), elog.c and postmaster.c.
// A checkpoint is begun every checkpoint_timeout, or when the WAL since the last checkpoint's redo point reaches
// CheckPointSegments = floor(max_wal_size in 16 MB segments / (1 + checkpoint_completion_target)) segments, whichever
// comes first. Its writes are paced to finish at checkpoint_completion_target (0.9) of the interval, by time or by WAL.
// A crash just before the next checkpoint finishes is the worst case: redo starts at the redo point of the checkpoint
// before it, so it replays 1.9 checkpoint intervals of WAL. With full_page_writes on, the first change of each page
// after a checkpoint logs the whole page, and redo restores it whatever is on disk, so a page torn by the crash is
// repaired. With it off, redo reads the torn page; with data checksums (on by default for new clusters since
// PostgreSQL 18) the read fails, the ERROR becomes FATAL in the startup process, and the postmaster aborts startup.
// Without checksums the corruption may go unnoticed.
// Simplifications, all this example's: WAL is written at a steady 1.5 MB/s, also with full_page_writes off (in reality
// it writes less WAL then); redo replays 25 MB/s; the redo point is taken to sit at the start of its 16 MB segment;
// 3 data pages are being written when the power fails. Undo does not exist in PostgreSQL and is not modelled.

export type PgrecoveryMaxWal = '1GB' | '4GB' | '16GB'
export interface PgrecoverySetup { timeout: number; maxWal: PgrecoveryMaxWal; fpw: boolean }

export const PGRECOVERY_RATE = 1.5
export const PGRECOVERY_REPLAY = 25
export const PGRECOVERY_TARGET = 0.9
export const PGRECOVERY_TORN = 3
const SEG_MB = 16
const MAX_WAL_MB: Record<PgrecoveryMaxWal, number> = { '1GB': 1024, '4GB': 4096, '16GB': 16384 }
/** The redo point of the last completed checkpoint (this example's). */
const REDO_LSN = 0x3a1c000028
const TORN_BLOCKS = [4182, 4183, 9077]
const RELATION = 'base/16384/16402'

export function pgrecoveryParams(params: Params): PgrecoverySetup {
  return {
    timeout: Number(p(params, 'timeout', 5)),
    maxWal: p(params, 'maxWal', '1GB') as PgrecoveryMaxWal,
    fpw: Boolean(p(params, 'fpw', true)),
  }
}

/** CalculateCheckpointSegments in xlog.c: max_wal_size in segments over 1 + checkpoint_completion_target, rounded down. */
export function checkpointSegments(maxWalMb: number) {
  return Math.max(1, Math.floor(maxWalMb / SEG_MB / (1 + PGRECOVERY_TARGET)))
}

const hex8 = (n: number) => n.toString(16).toUpperCase().padStart(8, '0')
/** An LSN as PostgreSQL 19 prints it: %X/%08X. */
export const lsnText = (lsn: number) => `${Math.floor(lsn / 2 ** 32).toString(16).toUpperCase()}/${hex8(lsn % 2 ** 32)}`
/** WAL file name on timeline 1 for an LSN, with 16 MB segments. */
export const walFileOf = (lsn: number) => `00000001${hex8(Math.floor(lsn / 2 ** 32))}${hex8(Math.floor((lsn % 2 ** 32) / 2 ** 24))}`

export function pgrecoveryOutcome(s: PgrecoverySetup) {
  const maxWalMb = MAX_WAL_MB[s.maxWal]
  const segments = checkpointSegments(maxWalMb)
  const sizeMb = segments * SEG_MB
  const timeS = s.timeout * 60
  const sizeS = sizeMb / PGRECOVERY_RATE
  const byTime = timeS <= sizeS
  const intervalS = byTime ? timeS : sizeS
  const cycleMb = byTime ? timeS * PGRECOVERY_RATE : sizeMb
  // the crash comes just before the next checkpoint finishes: one interval plus 0.9 of the next
  const replayMb = Math.round(cycleMb * (1 + PGRECOVERY_TARGET))
  const recoveryS = Math.round(replayMb / PGRECOVERY_REPLAY)
  const repaired = s.fpw ? PGRECOVERY_TORN : 0
  const doneLsn = REDO_LSN + replayMb * 1048576 + 0x1a3b0
  return {
    maxWalMb, segments, sizeMb, byTime,
    every: Math.round(intervalS),
    trigger: byTime ? 'checkpoint_timeout' : 'max_wal_size',
    flag: byTime ? 'time' : 'wal',
    replayMb, recoveryS, repaired,
    torn: PGRECOVERY_TORN,
    ok: s.fpw,
    redo: lsnText(REDO_LSN),
    redoFile: walFileOf(REDO_LSN),
    done: lsnText(doneLsn),
  }
}

type Step = (ctx: SimContext) => void

function pgrecoverySteps(s: PgrecoverySetup): Step[] {
  const o = pgrecoveryOutcome(s)
  const steps: Step[] = [
    (ctx) => {
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit })
      ctx.emit({ hops: ['pg', 'wal'], color: COLORS.sync, tag: '1.5 MB/s of WAL', delay: 0.4 })
      ctx.log('app', 'UPDATE orders SET status = ... ; COMMIT;   (commit record flushed to WAL first)', 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['ckpt', 'data'], color: COLORS.sync, tag: 'dirty pages, paced' })
      ctx.emit({ hops: ['ckpt', 'wal'], color: COLORS.request, tag: `checkpoint: ${o.flag}`, delay: 0.5 })
      ctx.log('ckpt', `LOG:  checkpoint starting: ${o.flag}   (every ${o.every} s, by ${o.trigger})`, 'info')
      ctx.log('ckpt', `redo point ${o.redo}: replay after a crash would start here once this checkpoint completes`, 'info')
    },
    (ctx) => {
      for (let i = 0; i < 3; i++) ctx.emit({ hops: ['ckpt', 'data'], color: COLORS.error, tag: i === 0 ? '8 kB write cut off' : undefined, delay: i * 0.3 })
      ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'COMMIT', dropAt: 1, dropTag: 'power lost', delay: 0.6 })
      ctx.log('data', `power lost just before the next checkpoint finished: ${o.torn} pages half written (torn)`, 'warn')
    },
    (ctx) => {
      ctx.emit({ hops: ['pg', 'wal'], color: COLORS.request, tag: 'read pg_control', back: true, backColor: COLORS.hit, backTag: `redo ${o.redo}` })
      ctx.log('pg', 'LOG:  database system was interrupted; last known up at 2026-12-08 14:07:51 UTC', 'info')
      ctx.log('pg', 'LOG:  database system was not properly shut down; automatic recovery in progress', 'warn')
      ctx.log('pg', `LOG:  redo starts at ${o.redo}`, 'info')
    },
    (ctx) => {
      for (let i = 0; i < 3; i++) ctx.emit({ hops: ['wal', 'pg'], color: COLORS.sync, tag: i === 0 ? `${o.replayMb} MB of WAL` : undefined, delay: i * 0.3 })
      if (o.ok) {
        ctx.emit({ hops: ['pg', 'data'], color: COLORS.hit, tag: 'full-page image', delay: 0.8 })
        ctx.log('data', `${o.repaired} torn pages overwritten from their full-page images in WAL, then later records applied`, 'ok')
        if (o.recoveryS >= 10) ctx.log('pg', `LOG:  redo in progress, elapsed time: 10.00 s, current LSN: ${lsnText(REDO_LSN + 250 * 1048576)}`, 'info')
      } else {
        ctx.emit({ hops: ['pg', 'data'], color: COLORS.error, tag: 'checksum fails', delay: 0.8 })
        ctx.log('pg', `FATAL:  invalid page in block ${TORN_BLOCKS[0]} of relation "${RELATION}"`, 'err')
        ctx.log('pg', 'LOG:  startup process (PID 4811) exited with exit code 1', 'err')
        ctx.log('pg', 'LOG:  aborting startup due to startup process failure', 'err')
      }
    },
    (ctx) => {
      if (o.ok) {
        ctx.emit({ hops: ['ckpt', 'data'], color: COLORS.sync, tag: 'end-of-recovery checkpoint' })
        ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit, delay: 0.8 })
        ctx.log('pg', `LOG:  redo done at ${o.done} system usage: ... elapsed: ${o.recoveryS}.00 s`, 'info')
        ctx.log('ckpt', 'LOG:  checkpoint starting: end-of-recovery fast wait', 'info')
        ctx.log('pg', 'LOG:  database system is ready to accept connections', 'ok')
      } else {
        ctx.emit({ hops: ['app', 'pg'], color: COLORS.request, tag: 'connect', dropAt: 1, dropTag: 'server down' })
        ctx.log('app', 'no server: restore from a backup or promote a standby; ignore_checksum_failure only hides the damage', 'err')
      }
    },
    () => {},
  ]
  return steps
}

/** One step per cycle: commits, a checkpoint, the crash, the restart, redo and its end; then a pause. */
export function pgrecoveryCycle(round: number, ctx: SimContext) {
  const steps = pgrecoverySteps(pgrecoveryParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function pgrecoveryStats(ctx: SimContext): Stat[] {
  const o = pgrecoveryOutcome(pgrecoveryParams(ctx.params))
  return [
    { node: 'app', label: 'WAL written', value: `${PGRECOVERY_RATE} MB/s`, num: PGRECOVERY_RATE },
    { node: 'ckpt', label: 'Checkpoint every', value: `${o.every} s`, num: o.every },
    { node: 'ckpt', label: 'Checkpoints started by', value: o.trigger },
    { node: 'wal', label: 'WAL to replay, worst case', value: `${o.replayMb} MB`, num: o.replayMb },
    { node: 'pg', label: 'Recovery time', value: o.ok ? `${o.recoveryS} s` : 'none: startup aborted', num: o.ok ? o.recoveryS : undefined, tone: o.ok ? undefined : 'bad' },
    { node: 'pg', label: 'After the crash', value: o.ok ? 'Ready for connections' : 'Startup aborted', tone: o.ok ? 'good' : 'bad', failure: o.ok ? undefined : 'Torn page: invalid page in block' },
    { node: 'data', label: 'Torn pages', value: String(o.torn), num: o.torn },
    { node: 'data', label: 'Torn pages repaired', value: String(o.repaired), num: o.repaired, tone: o.ok ? 'good' : 'bad' },
  ]
}

export function pgrecoveryConfig(ctx: SimContext): ConfigFile[] {
  const s = pgrecoveryParams(ctx.params)
  const o = pgrecoveryOutcome(s)
  return [
    {
      node: 'pg',
      path: 'postgresql.conf',
      text: [
        `checkpoint_timeout = ${s.timeout}min${s.timeout === 5 ? '            # the default' : ''}`,
        `max_wal_size = ${s.maxWal}${s.maxWal === '1GB' ? '                 # the default' : ''}`,
        'checkpoint_completion_target = 0.9   # the default',
        `full_page_writes = ${s.fpw ? 'on' : 'off'}${s.fpw ? '               # the default' : ''}`,
        `# a checkpoint every ${o.every} s, by ${o.trigger}; size trigger ${o.segments} segments, ${o.sizeMb} MB`,
      ].join('\n'),
    },
    {
      node: 'wal',
      path: 'pg_controldata (before the restart)',
      text: [
        'Database cluster state:               in production',
        `Latest checkpoint's REDO location:    ${o.redo}`,
        `Latest checkpoint's REDO WAL file:    ${o.redoFile}`,
        `Latest checkpoint's full_page_writes: ${s.fpw ? 'on' : 'off'}`,
        'Data page checksum version:           1',
      ].join('\n'),
    },
  ]
}
