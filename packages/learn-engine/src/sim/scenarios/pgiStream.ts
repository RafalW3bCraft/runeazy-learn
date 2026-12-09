import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Streaming replication: what a COMMIT waits for (synchronous_commit, synchronous_standby_names FIRST and ANY) ──
//
// PostgreSQL 19 docs, 26.2.5 and 26.2.8 (Log-Shipping Standby Servers): streaming replication is asynchronous by
// default, so a commit acknowledged by the primary may not have reached a standby, and the loss on failover is
// proportional to the replication delay. A walsender on the primary streams WAL to a walreceiver on each standby. With
// synchronous_standby_names set and synchronous_commit = on (the default), each commit waits until the synchronous
// standby(s) report the commit record flushed to durable storage; remote_write waits for it written to the standby's
// file system only; remote_apply waits until it is replayed and visible to queries there; local and off never wait for
// a standby (19.5.1 synchronous_commit; off does not even wait for the local flush, and the maximum delay before the
// commit is safe is three times wal_writer_delay, 200 ms by default). 19.6.2 synchronous_standby_names: FIRST num_sync
// (...) waits for the num_sync highest-priority connected and streaming standbys in list order, replacing one that
// disconnects with the next in the list; ANY num_sync (...) waits for any num_sync of the listed standbys. syncrep.c
// (REL_19_STABLE, SyncRepGetSyncRecPtr): for FIRST the released position is the oldest one among the chosen synchronous
// standbys, for ANY the num_sync-th latest among all candidates; with fewer candidates than num_sync nothing is
// released, so commits wait (wait event SyncRep), and a cancelled wait warns that the transaction "has already
// committed locally, but might not have been replicated to the standby". 26.2.8.4: commits "may never be completed"
// if the synchronous standbys crash. pg_receivewal docs: with --synchronous it flushes and replies at once, so it can
// be a synchronous standby, but it never applies WAL, so with remote_apply it looks like a standby that never catches
// up and commits block. 27.2.4 pg_stat_replication: sync_state is async, potential, sync or quorum; flush_lag is the
// time from the local flush until the standby reports the WAL written and flushed.
//
// The story: an app sends 1000 commits a second over 100 connections to a primary. s1 is a hot standby in another
// zone, s2 runs pg_receivewal --synchronous in a third zone (a WAL keeper that can count for a quorum, as the
// "WAL replica" of a managed service does). You choose synchronous_commit, synchronous_standby_names and a fault.
// Simplifications, all this example's: the local WAL flush takes 1 ms; the round trip is 2 ms to s1 and 4 ms to s2;
// writing to the standby's file system is free, a flush takes 1 ms (40 ms while s1's disk is slow) and s1 replays a
// commit 2 ms after flushing it; a standby that is down has already been noticed (a silent host keeps commits waiting
// until wal_sender_timeout, 60 s by default, ends its connection). "Lost if primary dies" counts acknowledged commits
// that are on no other server's disk at the moment the primary's host is lost: the commits of the last flush window of
// the quickest connected standby, plus the worst-case 600 ms of off. Standby catch-up, cascading and reads on s1 are
// left out.

export type PgstreamLevel = 'off' | 'local' | 'remote_write' | 'on' | 'remote_apply'
export type PgstreamNames = 'none' | 'first1' | 'any1' | 'first2'
export type PgstreamFault = 'none' | 'slow' | 's1down' | 'bothdown'
export interface PgstreamSetup { level: PgstreamLevel; names: PgstreamNames; fault: PgstreamFault }

export const PGSTREAM_RATE = 1000
export const PGSTREAM_CONNECTIONS = 100
export const PGSTREAM_LOCAL_FLUSH_MS = 1
/** Three times wal_writer_delay (200 ms by default): the most a synchronous_commit = off commit can wait to be flushed. */
export const PGSTREAM_OFF_WINDOW_MS = 600
const RTT = { s1: 2, s2: 4 } as const
const FLUSH_MS = 1
const SLOW_FLUSH_MS = 40
const REPLAY_MS = 2

export const PGSTREAM_NAMES_TEXT: Record<PgstreamNames, string> = {
  none: "''",
  first1: "'FIRST 1 (s1, s2)'",
  any1: "'ANY 1 (s1, s2)'",
  first2: "'FIRST 2 (s1, s2)'",
}

export function pgstreamParams(params: Params): PgstreamSetup {
  return {
    level: p(params, 'level', 'on') as PgstreamLevel,
    names: p(params, 'names', 'first1') as PgstreamNames,
    fault: p(params, 'fault', 'none') as PgstreamFault,
  }
}

type Name = 's1' | 's2'

export function pgstreamOutcome(s: PgstreamSetup) {
  const up: Record<Name, boolean> = { s1: s.fault !== 's1down' && s.fault !== 'bothdown', s2: s.fault !== 'bothdown' }
  const flush: Record<Name, number> = { s1: s.fault === 'slow' ? SLOW_FLUSH_MS : FLUSH_MS, s2: FLUSH_MS }
  // flush_lag as pg_stat_replication would show it: the round trip plus the standby's flush
  const flushLag: Record<Name, number | null> = { s1: up.s1 ? RTT.s1 + flush.s1 : null, s2: up.s2 ? RTT.s2 + flush.s2 : null }
  const remoteWait = (n: Name): number => {
    if (s.level === 'remote_write') return RTT[n]
    if (s.level === 'remote_apply') return n === 's2' ? Infinity : RTT[n] + flush[n] + REPLAY_MS
    return RTT[n] + flush[n]
  }
  const listed: Name[] = ['s1', 's2']
  const connected = listed.filter((n) => up[n])
  const num = s.names === 'first2' ? 2 : 1
  const method = s.names === 'none' ? null : s.names.startsWith('first') ? 'FIRST' : 'ANY'
  const state = (n: Name): string => {
    if (!up[n]) return 'not connected'
    if (!method) return 'async'
    if (method === 'ANY') return 'quorum'
    return connected.indexOf(n) < num ? 'sync' : 'potential'
  }
  const waits = method !== null && (s.level === 'remote_write' || s.level === 'on' || s.level === 'remote_apply')
  let remote = 0
  let blocked = false
  let waitsFor = s.level === 'off' ? 'nothing' : 'local flush'
  if (waits) {
    const stage = s.level === 'remote_write' ? 'write' : s.level === 'remote_apply' ? 'apply' : 'flush'
    if (method === 'FIRST') {
      const chosen = connected.slice(0, num)
      if (chosen.length < num) blocked = true
      else remote = Math.max(...chosen.map(remoteWait))
      waitsFor = `${chosen.join(' and ') || 'no standby'} ${stage}`
    } else {
      const sorted = connected.map(remoteWait).sort((a, b) => a - b)
      if (sorted.length < num) blocked = true
      else remote = sorted[num - 1]
      waitsFor = `quickest of s1, s2 ${stage}`
    }
    if (!Number.isFinite(remote)) blocked = true
  }
  const local = s.level === 'off' ? 0 : PGSTREAM_LOCAL_FLUSH_MS
  const latency = blocked ? null : local + remote
  const syncRep = blocked ? PGSTREAM_CONNECTIONS : Math.round((PGSTREAM_RATE * remote) / 1000)
  const completed = blocked ? 0 : PGSTREAM_RATE
  // Acknowledged commits on no other server's disk when the primary's host is lost.
  const windows = connected.map((n) => RTT[n] / 2 + flush[n])
  const exposure = waits ? 0 : windows.length ? Math.min(...windows) + (s.level === 'off' ? PGSTREAM_OFF_WINDOW_MS : 0) : null
  const lost = blocked ? 0 : exposure === null ? null : Math.round((PGSTREAM_RATE * exposure) / 1000)
  return {
    method,
    num,
    up,
    s1State: state('s1'),
    s2State: state('s2'),
    s1FlushLag: flushLag.s1,
    s2FlushLag: flushLag.s2,
    waits,
    waitsFor: blocked ? 'never satisfied' : waitsFor,
    blocked,
    latency,
    syncRep,
    completed,
    lost,
    /** With off, even a plain crash and restart of the primary can lose this many acknowledged commits. */
    offRisk: s.level === 'off' ? Math.round((PGSTREAM_RATE * PGSTREAM_OFF_WINDOW_MS) / 1000) : 0,
  }
}

type Step = (ctx: SimContext) => void

function pgstreamSteps(s: PgstreamSetup): Step[] {
  const o = pgstreamOutcome(s)
  const sendWal = (ctx: SimContext, n: Name, delay: number) => {
    if (!o.up[n]) {
      ctx.emit({ hops: ['primary', n], color: COLORS.sync, tag: 'WAL', dropAt: 1, dropTag: 'not connected', delay })
      return
    }
    const reply = n === 's2' && s.level === 'remote_apply' ? 'flushed, never applies' : n === 's1' && s.fault === 'slow' ? 'flushed after 40 ms' : 'write, flush, apply'
    ctx.emit({ hops: ['primary', n], color: COLORS.sync, tag: 'WAL from walsender', back: true, backColor: n === 's1' && s.fault === 'slow' ? COLORS.miss : COLORS.hit, backTag: reply, delay })
  }
  const commit: Step = (ctx) => {
    if (o.blocked) {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.miss, backTag: 'no answer: SyncRep' })
      ctx.log('primary', `synchronous_standby_names = ${PGSTREAM_NAMES_TEXT[s.names]}: not enough synchronous standbys`, 'err')
      ctx.log('app', `all ${PGSTREAM_CONNECTIONS} connections wait in COMMIT (wait_event SyncRep); nothing returns`, 'err')
    } else {
      ctx.emit({ hops: ['app', 'primary'], color: COLORS.request, tag: 'COMMIT', back: true, backColor: COLORS.hit, backTag: `COMMIT ok, ${o.latency} ms` })
      ctx.log('app', `COMMIT returned after ${o.latency} ms (waits for ${o.waitsFor})`, 'ok')
    }
  }
  const stream: Step = (ctx) => {
    sendWal(ctx, 's1', 0)
    sendWal(ctx, 's2', 0.3)
    ctx.log('primary', `walsender to s1: ${o.s1State}${o.s1FlushLag !== null ? `, flush_lag ${o.s1FlushLag} ms` : ''}`, o.up.s1 ? 'info' : 'err')
    ctx.log('primary', `walsender to s2: ${o.s2State}${o.s2FlushLag !== null ? `, flush_lag ${o.s2FlushLag} ms` : ''}`, o.up.s2 ? 'info' : 'err')
  }
  const verdict: Step = (ctx) => {
    if (o.blocked) {
      ctx.log('primary', 'WARNING:  canceling wait for synchronous replication due to user request', 'warn')
      ctx.log('primary', 'DETAIL:  The transaction has already committed locally, but might not have been replicated to the standby.', 'warn')
    } else if (o.waits) {
      ctx.log('primary', 'every acknowledged commit is on a synchronous standby too: losing the primary loses none', 'ok')
    } else if (o.lost === null) {
      ctx.log('primary', 'no standby connected: every commit since they went down exists only on the primary', 'err')
    } else {
      ctx.log('primary', `commits do not wait for a standby: losing the primary's host now loses about ${o.lost}`, 'warn')
      if (o.offRisk) ctx.log('primary', `synchronous_commit = off: even a crash and restart can lose up to ${o.offRisk}`, 'warn')
    }
  }
  return [commit, stream, verdict, () => {}]
}

/** One step per cycle: a COMMIT, the WAL stream and standby replies, what a crash would lose; then a pause. */
export function pgstreamCycle(round: number, ctx: SimContext) {
  const steps = pgstreamSteps(pgstreamParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function pgstreamStats(ctx: SimContext): Stat[] {
  const o = pgstreamOutcome(pgstreamParams(ctx.params))
  const lag = (v: number | null): Pick<Stat, 'value' | 'num'> => (v === null ? { value: 'none' } : { value: `${v} ms`, num: v })
  return [
    o.latency === null
      ? { node: 'app', label: 'Commit latency', value: 'never returns', tone: 'bad', failure: 'Commits wait for synchronous standbys' }
      : { node: 'app', label: 'Commit latency', value: `${o.latency} ms`, num: o.latency, tone: o.latency > 10 ? 'bad' : 'neutral' },
    { node: 'app', label: 'Commits completed / s', value: String(o.completed), num: o.completed, tone: o.completed ? 'good' : 'bad' },
    o.lost === null
      ? { node: 'primary', label: 'Lost if primary dies', value: 'all since both went down', tone: 'bad' }
      : { node: 'primary', label: 'Lost if primary dies', value: String(o.lost), num: o.lost, tone: o.lost ? 'bad' : 'good' },
    { node: 'primary', label: 'Waiting on SyncRep', value: String(o.syncRep), num: o.syncRep, tone: o.blocked ? 'bad' : 'neutral' },
    { node: 'primary', label: 'Commit waits for', value: o.waitsFor },
    { node: 's1', label: 's1 sync_state', value: o.s1State, tone: o.up.s1 ? 'neutral' : 'bad' },
    { node: 's1', label: 's1 flush_lag', ...lag(o.s1FlushLag), tone: o.s1FlushLag !== null && o.s1FlushLag > 10 ? 'bad' : 'neutral' },
    { node: 's2', label: 's2 sync_state', value: o.s2State, tone: o.up.s2 ? 'neutral' : 'bad' },
    { node: 's2', label: 's2 flush_lag', ...lag(o.s2FlushLag) },
  ]
}

export function pgstreamConfig(ctx: SimContext): ConfigFile[] {
  const s = pgstreamParams(ctx.params)
  const o = pgstreamOutcome(s)
  const row = (n: Name, state: string, lag: number | null, prio: number) =>
    `${n.padEnd(17)}| ${state.padEnd(10)}| ${String(prio).padEnd(14)}| ${lag === null ? '' : `00:00:00.${String(lag).padStart(3, '0')}`}`
  const rows: string[] = []
  const prio = (n: Name) => (o.method === 'FIRST' ? (n === 's1' ? 1 : 2) : o.method === 'ANY' ? 1 : 0)
  if (o.up.s1) rows.push(row('s1', o.s1State, o.s1FlushLag, prio('s1')))
  if (o.up.s2) rows.push(row('s2', o.s2State, o.s2FlushLag, prio('s2')))
  return [
    {
      node: 'primary',
      path: 'postgresql.conf (primary)',
      text: [
        `synchronous_standby_names = ${PGSTREAM_NAMES_TEXT[s.names]}`,
        `synchronous_commit = ${s.level}${s.level === 'on' ? '   # the default' : ''}`,
        'wal_sender_timeout = 60s          # the default',
        'wal_writer_delay = 200ms          # the default',
      ].join('\n'),
    },
    {
      node: 'primary',
      path: 'SELECT application_name, sync_state, sync_priority, flush_lag FROM pg_stat_replication',
      text: [
        'application_name | sync_state | sync_priority | flush_lag',
        ...(rows.length ? rows : ['(0 rows)']),
      ].join('\n'),
    },
    {
      node: 's2',
      path: 'this example',
      text: [
        'pg_receivewal -D /wal --synchronous -d "application_name=s2 ..."',
        '# flushes each WAL write and replies at once; never applies WAL',
        `workload: ${PGSTREAM_RATE} commits/s over ${PGSTREAM_CONNECTIONS} connections; local flush 1 ms`,
        'round trip: s1 2 ms, s2 4 ms; standby flush 1 ms (s1 slow: 40 ms); s1 replay 2 ms',
      ].join('\n'),
    },
  ]
}
