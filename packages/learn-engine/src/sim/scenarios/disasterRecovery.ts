import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, clock, every, p } from '../types'

/**
 * Disaster recovery: RPO and RTO.
 *
 * The shop, shop.example.com, runs in one cloud region, London: two app servers (A and B) and one PostgreSQL
 * database of 1 TB. It takes 120 orders an hour. A second region, Ireland, is where it recovers to. Backups of the
 * database go to object storage, either in the same account and region as the shop, or copied to another region
 * and another account and locked so nobody can delete them before 30 days are up.
 *
 * Time on the stage runs fast: one second of the simulation is TEN minutes of the story, so a six-hour restore
 * takes 36 seconds to watch. Every time below is in story minutes.
 *
 * The plan (the controls): a strategy, how often a backup is taken, how far the Ireland copy lags behind London
 * (asynchronous replication), where the backups live, and whether restores have been tested in a drill.
 *
 *   backup   Backup and restore: nothing runs in Ireland. Rebuild it, restore the newest backup, switch DNS.
 *   pilot    Pilot light: a replica of the database runs in Ireland; app servers are off until needed.
 *   warm     Warm standby: the replica and a small copy of the app run in Ireland; scale it up and switch.
 *   active   Active-active: both regions serve shoppers all the time; London's share moves to Ireland.
 *
 * A disaster (the Disaster control) is played out as an incident: it starts when the control is set, and starts
 * again whenever any part of the plan changes while it is on, so each plan is seen from the first minute.
 *
 *   region   London is lost. A replica in Ireland has everything but the last `lag` seconds. Backups kept in
 *            London are lost with it, so backup and restore with local backups never comes back.
 *   deleted  A script drops the orders table. Replication copies the drop to Ireland at once, so only a backup
 *            helps, whatever the strategy: restore it in place in London. Data since that backup is lost.
 *   account  An attacker takes over the cloud account and deletes everything in it, Ireland and same-account
 *            backups included. Only backups in another account, locked, survive: rebuild in a clean account.
 *
 * One server failing (App A or App B taken down) is not a disaster: the other server carries the shop.
 */
const STORY_MIN_PER_SEC = 10
const ORDERS_PER_HOUR = 120
const TAU = 1.2

type Strategy = 'backup' | 'pilot' | 'warm' | 'active'
type Disaster = 'none' | 'region' | 'deleted' | 'account'

const STRATEGY_NAME: Record<Strategy, string> = { backup: 'Backup and restore', pilot: 'Pilot light', warm: 'Warm standby', active: 'Active-active' }
/** What each strategy costs a month, on top of the $8,000 the shop costs in London. */
const COST: Record<Strategy, number> = { backup: 200, pilot: 1500, warm: 4000, active: 9000 }
const OFFSITE_COST = 100

/** The steps of a recovery, each with how many story minutes it takes. */
interface Step {
  name: string
  min: number
}

const settings = (ctx: SimContext) => ({
  strategy: p(ctx.params, 'strategy', 'backup') as Strategy,
  every: p(ctx.params, 'backupEvery', 24),
  lag: p(ctx.params, 'lag', 5),
  where: p(ctx.params, 'backups', 'same') as 'same' | 'offsite',
  tested: p(ctx.params, 'tested', false),
  disaster: p(ctx.params, 'disaster', 'none') as Disaster,
})
type Settings = ReturnType<typeof settings>

/** The recovery for a disaster under a plan: its steps, and how much data is lost. Null steps: it never comes back. */
function plan(set: Settings, disaster: Disaster) {
  const untested = (name: string, min: number): Step[] => (set.tested ? [] : [{ name, min }])
  const backupLoss = set.every * 60
  if (disaster === 'deleted') {
    return {
      steps: [
        { name: 'Find the newest good backup', min: 30 },
        ...untested('Restore fails: retry by hand', 240),
        { name: 'Restore 1 TB into London', min: 180 },
        { name: 'Check the data, reopen', min: 30 },
      ],
      lostMin: backupLoss,
      why: 'replication copied the drop',
    }
  }
  if (disaster === 'account' || (disaster === 'region' && set.strategy === 'backup')) {
    if (set.where === 'same') return { steps: null, lostMin: Infinity, why: disaster === 'account' ? 'backups deleted with the account' : 'backups lost with London' }
    return {
      steps: [
        { name: disaster === 'account' ? 'Rebuild in a clean account' : 'Rebuild servers in Ireland', min: 120 },
        ...untested('Restore fails: retry by hand', 360),
        { name: 'Restore 1 TB from backup', min: 210 },
        { name: 'Switch DNS to Ireland', min: 30 },
      ],
      lostMin: backupLoss,
      why: 'orders since the last backup',
    }
  }
  const lostMin = set.lag / 60
  if (set.strategy === 'pilot')
    return {
      steps: [{ name: 'Promote the Ireland replica', min: 5 }, { name: 'Start and scale app servers', min: 30 }, ...untested('Runbook stale: fix by hand', 60), { name: 'Switch DNS to Ireland', min: 10 }],
      lostMin,
      why: 'replication lag',
    }
  if (set.strategy === 'warm')
    return {
      steps: [{ name: 'Promote the Ireland replica', min: 3 }, { name: 'Scale up the small app copy', min: 5 }, ...untested('Runbook stale: fix by hand', 30), { name: 'Switch DNS to Ireland', min: 2 }],
      lostMin,
      why: 'replication lag',
    }
  return {
    steps: [{ name: 'Health checks drop London', min: 1 }, ...untested('Ireland overloaded: scale up', 4)],
    lostMin,
    why: 'replication lag',
  }
}

const totalMin = (steps: Step[] | null) => (steps ? steps.reduce((a, s) => a + s.min, 0) : Infinity)

/** 45 min, 6 h, 12 h 30 min, never. */
function duration(min: number) {
  if (!Number.isFinite(min)) return 'never'
  if (min < 1) return `${Math.round(min * 60)} s`
  if (min < 60) return `${Math.round(min)} min`
  const h = Math.floor(min / 60)
  const m = Math.round(min - h * 60)
  return m ? `${h} h ${m} min` : `${h} h`
}
const money = (n: number) => `$${n.toLocaleString('en-GB')}`

interface S {
  shopAcc: { t: number }
  syncAcc: { t: number }
  logAcc: { t: number }
  /** The incident: when it started (sim seconds) and the plan it is played under. */
  key: string
  start: number
  served: number
  started: boolean
  /** Index of the last recovery step logged. */
  logged: number
  rr: number
}

function incidentKey(set: Settings) {
  return set.disaster === 'none' ? 'none' : JSON.stringify(set)
}

/** Where the incident is now. */
function state(s: S, ctx: SimContext) {
  const set = settings(ctx)
  const down = new Set([...ctx.failed])
  const disaster = set.disaster
  const elapsed = disaster === 'none' ? 0 : Math.max(0, (ctx.time - s.start) * STORY_MIN_PER_SEC)
  const pl = plan(set, disaster === 'none' ? 'region' : disaster)
  const rto = totalMin(pl.steps)
  const recovered = disaster !== 'none' && elapsed >= rto
  let step = ''
  if (disaster !== 'none' && pl.steps && !recovered) {
    let t = 0
    for (const st of pl.steps) {
      t += st.min
      if (elapsed < t) {
        step = st.name
        break
      }
    }
  }
  // Where shoppers are served from.
  let site: 'london' | 'ireland' | 'both' | 'none' = set.strategy === 'active' ? 'both' : 'london'
  if (disaster === 'region') site = recovered ? 'ireland' : 'none'
  if (disaster === 'deleted') site = recovered ? (set.strategy === 'active' ? 'both' : 'london') : 'none'
  if (disaster === 'account') site = recovered ? 'ireland' : 'none'
  if (disaster === 'region' && set.strategy === 'active' && !recovered) site = 'ireland'
  const londonApps = ['appA', 'appB'].filter((x) => !down.has(x) && disaster !== 'region' && disaster !== 'account')
  // Active-active during the first minute of losing London: half the shoppers still go there and fail.
  let served = site === 'none' ? 0 : 1
  if (disaster === 'region' && set.strategy === 'active' && !recovered) served = 0.5
  if ((site === 'london' || site === 'both') && londonApps.length === 0) served = site === 'both' ? 0.5 : 0
  return { set, disaster, elapsed, pl, rto, recovered, step, site, served, londonApps }
}

export const disasterRecovery: Scenario<S> = {
  init: () => ({ shopAcc: { t: 0 }, syncAcc: { t: 0 }, logAcc: { t: 0 }, key: 'none', start: 0, served: 1, started: false, logged: -1, rr: 0 }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    const key = incidentKey(set)
    if (key !== s.key) {
      s.key = key
      s.start = ctx.time
      s.logged = -1
      if (set.disaster !== 'none') ctx.log('shoppers', `${clock(ctx.time)} INCIDENT: ${set.disaster === 'region' ? 'London region lost' : set.disaster === 'deleted' ? 'orders table dropped by a script' : 'cloud account taken over, resources deleted'}. Plan: ${STRATEGY_NAME[set.strategy]}`, 'err')
    }
    const st = state(s, ctx)
    s.served = !s.started ? st.served : s.served + (st.served - s.served) * Math.min(1, dt / TAU)
    s.started = true

    // Shoppers' requests, a few drawn as samples.
    every(s.shopAcc, 3 * Math.min(ctx.traffic, 2), dt, () => {
      const toIreland = st.site === 'ireland' || (st.site === 'both' && ctx.rand() < 0.5)
      if (st.site === 'none') {
        const tag = st.disaster === 'region' ? 'region down' : st.disaster === 'deleted' ? 'table missing' : 'deleted'
        if (st.disaster === 'deleted') ctx.emit({ hops: ['shoppers', 'appA', 'db1'], color: COLORS.request, dropAt: 2, dropTag: tag })
        else ctx.emit({ hops: ['shoppers', 'appA'], color: COLORS.request, dropAt: 1, dropTag: tag })
        return
      }
      if (toIreland) {
        ctx.emit({ hops: ['shoppers', 'app2', 'db2'], color: COLORS.request, back: true, backColor: COLORS.hit })
        return
      }
      if (st.londonApps.length === 0) {
        ctx.emit({ hops: ['shoppers', 'appA'], color: COLORS.request, dropAt: 1, dropTag: 'no server' })
        return
      }
      const app = st.londonApps[s.rr++ % st.londonApps.length]
      ctx.emit({ hops: ['shoppers', app, 'db1'], color: COLORS.request, back: true, backColor: COLORS.hit })
    })

    // Background: replication to Ireland, backups, and the restore.
    every(s.syncAcc, 0.8, dt, () => {
      const londonUp = st.disaster === 'none' || (st.disaster === 'deleted')
      if (londonUp && st.set.strategy !== 'backup') ctx.emit({ hops: ['db1', 'db2'], color: COLORS.sync, speed: 0.6 })
      if (londonUp && ctx.rand() < 0.4) ctx.emit({ hops: ['db1', 'backups'], color: COLORS.sync, speed: 0.6 })
      if (st.step.startsWith('Restore 1 TB from')) ctx.emit({ hops: ['backups', 'db2'], color: COLORS.miss })
      if (st.step.startsWith('Restore 1 TB into')) ctx.emit({ hops: ['backups', 'db1'], color: COLORS.miss })
      if (st.step.startsWith('Restore fails')) ctx.emit({ hops: ['backups', st.disaster === 'deleted' ? 'db1' : 'db2'], color: COLORS.miss, dropAt: 1, dropTag: 'restore failed' })
      if (st.step.startsWith('Switch DNS') || st.step.startsWith('Health checks')) ctx.emit({ hops: ['shoppers', 'dns'], color: COLORS.dns, back: true })
    })

    // Log lines: each recovery step as it starts, and a calm heartbeat.
    if (st.disaster !== 'none' && st.pl.steps) {
      let t = 0
      st.pl.steps.forEach((step, i) => {
        if (i > s.logged && st.elapsed >= t) {
          s.logged = i
          ctx.log(step.name.startsWith('Restore') || step.name.startsWith('Rebuild') ? 'backups' : step.name.startsWith('Switch DNS') || step.name.startsWith('Health') ? 'dns' : 'app2', `${clock(ctx.time)} T+${duration(t) === '0 s' ? '0 min' : duration(t)} ${step.name}`, step.name.includes('fail') || step.name.includes('stale') ? 'err' : 'info')
        }
        t += step.min
      })
      if (st.recovered && s.logged < st.pl.steps.length) {
        s.logged = st.pl.steps.length
        ctx.log('shoppers', `${clock(ctx.time)} RECOVERED after ${duration(st.rto)}. Data lost: ${duration(st.pl.lostMin)} of orders`, 'ok')
      }
    }
    every(s.logAcc, 0.4, dt, () => {
      const t = clock(ctx.time)
      if (st.disaster === 'none' || st.disaster === 'deleted') ctx.log('db1', `${t} LOG:  archived backup base_${String(Math.floor(ctx.time) % 100).padStart(2, '0')} ok, next in ${st.set.every} h`, 'ok')
      if (st.set.strategy !== 'backup' && (st.disaster === 'none' || st.disaster === 'deleted')) ctx.log('db2', `${t} LOG:  replica in Ireland, replay lag ${st.set.lag} s`, st.set.lag > 60 ? 'warn' : 'ok')
      if (st.disaster !== 'none' && !st.pl.steps) ctx.log('backups', `${t} ERROR: no backup reachable (${st.pl.why})`, 'err')
    })
  },

  stats(s, ctx) {
    const st = state(s, ctx)
    const out: Stat[] = []
    const served = s.served
    out.push({ node: 'shoppers', label: 'Shoppers served', value: `${Math.round(served * 100)}%`, num: Math.round(served * 100), tone: served > 0.95 ? 'good' : served < 0.5 ? 'bad' : 'neutral' })
    const downFor = st.disaster === 'none' ? 0 : Math.min(st.elapsed, st.rto)
    out.push({ node: 'shoppers', label: 'Down for', value: st.disaster === 'none' ? '0 min' : duration(downFor), num: Math.round(downFor), tone: st.disaster === 'none' ? 'good' : st.recovered ? 'neutral' : 'bad' })
    const lost = st.disaster === 'none' ? 0 : st.pl.lostMin
    out.push({
      node: 'shoppers',
      label: 'Data lost',
      value: st.disaster === 'none' ? 'none' : Number.isFinite(lost) ? `${duration(lost)} of orders` : 'every order',
      ...(Number.isFinite(lost) ? { num: Math.round(lost * 100) / 100 } : {}),
      tone: lost === 0 ? 'good' : lost > 15 ? 'bad' : 'neutral',
    })
    const answers = st.site === 'ireland' ? 'Ireland' : st.site === 'both' ? 'London and Ireland' : st.site === 'none' ? (st.disaster === 'deleted' ? 'London (broken)' : 'London (gone)') : 'London'
    out.push({ node: 'dns', label: 'Answers with', value: answers })

    const set = st.set
    const regionPlan = plan(set, st.disaster === 'none' ? 'region' : st.disaster)
    const rpo = regionPlan.lostMin
    const rto = totalMin(regionPlan.steps)
    const londonOrders = st.site === 'london' && st.londonApps.length ? ORDERS_PER_HOUR : st.site === 'both' && st.londonApps.length ? ORDERS_PER_HOUR / 2 : 0
    out.push({ node: 'db1', label: 'Orders / h', value: String(londonOrders), num: londonOrders })
    out.push({ node: 'db2', label: 'Expected RPO', value: Number.isFinite(rpo) ? duration(rpo) : 'everything', ...(Number.isFinite(rpo) ? { num: Math.round(rpo * 100) / 100 } : {}), tone: rpo <= 15 ? 'good' : 'bad' })
    out.push({ node: 'db2', label: 'Behind London', value: set.strategy === 'backup' ? 'no copy' : `${set.lag} s`, num: set.strategy === 'backup' ? 0 : set.lag })
    out.push({ node: 'app2', label: 'Expected RTO', value: duration(rto), ...(Number.isFinite(rto) ? { num: rto } : {}), tone: rto <= 60 ? 'good' : 'bad' })
    const cost = COST[set.strategy] + (set.where === 'offsite' ? OFFSITE_COST : 0)
    out.push({ node: 'app2', label: 'DR cost / month', value: money(cost), num: cost })
    out.push({ node: 'app2', label: 'Recovery step', value: st.disaster === 'none' ? 'standing by' : st.recovered ? 'done' : st.pl.steps ? st.step : 'none possible' })
    out.push({ node: 'backups', label: 'Backup every', value: `${set.every} h`, num: set.every })
    out.push({ node: 'backups', label: 'Kept in', value: set.where === 'offsite' ? 'other account, locked' : 'same account, London' })
    return out
  },

  loads(s) {
    return { shoppers: 1 - s.served }
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'app2',
        path: '/dr/plan.yaml',
        text: [
          '# The shop\'s disaster recovery plan',
          'targets:            # set by the business',
          '  rpo: 15m          # lose at most 15 minutes of orders',
          '  rto: 1h           # be back within an hour',
          `strategy: ${set.strategy}   # ${STRATEGY_NAME[set.strategy]}`,
          'primary: london',
          'recovery: ireland',
          set.strategy === 'backup' ? 'ireland: nothing running' : set.strategy === 'pilot' ? 'ireland: database replica only, app servers off' : set.strategy === 'warm' ? 'ireland: replica + 1 small app server' : 'ireland: full copy, serving half of shoppers',
          `dns_ttl: 60s`,
          `last_drill: ${set.tested ? '2026-10-14 (restore and failover, passed)' : 'never'}`,
        ].join('\n'),
      },
      {
        node: 'backups',
        path: '/backups/policy.json',
        text: [
          '{',
          `  "schedule": "every ${set.every} h",`,
          set.where === 'offsite'
            ? '  "copy_to": "ireland, backup account 2222",\n  "object_lock": { "mode": "COMPLIANCE", "days": 30 },\n  "who_can_delete": "nobody, until 30 days are up"'
            : '  "copy_to": null,\n  "object_lock": null,\n  "who_can_delete": "any admin of the shop account"',
          '}',
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    const st = state(s, ctx)
    const set = st.set
    if (cmd === 'dig') {
      ctx.print(st.site === 'ireland' ? '203.0.113.80' : st.site === 'both' ? '198.51.100.20\n203.0.113.80' : '198.51.100.20')
      ctx.print(st.site === 'ireland' ? '# Ireland now; old answers are cached for up to the 60 s TTL' : st.site === 'none' ? '# still London, which cannot answer' : '# London', 'info')
      return
    }
    if (cmd === 'backups') {
      if (st.disaster !== 'none' && !st.pl.steps) {
        ctx.print('An error occurred (AccessDenied or NoSuchBucket): the backups are gone', 'err')
        ctx.print(`# ${st.pl.why}`, 'warn')
        return
      }
      ctx.print(`2026-11-17 00:00   1.0 TiB base_backup.tar.zst`)
      ctx.print(`2026-11-16 00:00   1.0 TiB base_backup.tar.zst`)
      ctx.print(`# one every ${set.every} h, ${set.where === 'offsite' ? 'in another account, locked for 30 days' : 'in the shop\'s own account, in London'}`, set.where === 'offsite' ? 'ok' : 'warn')
      return
    }
    if (cmd === 'lag') {
      if (set.strategy === 'backup') {
        ctx.print('psql: error: could not connect to server "db.ireland": no such host', 'err')
        ctx.print('# backup and restore keeps nothing running in Ireland', 'info')
        return
      }
      ctx.print(' replay_lag')
      ctx.print('------------')
      ctx.print(` 00:00:${String(Math.min(59, set.lag)).padStart(2, '0')}${set.lag >= 60 ? ` (${set.lag} s)` : ''}`)
      ctx.print(`# lose London now and the last ${set.lag} s of orders are lost`, set.lag > 60 ? 'warn' : 'info')
      return
    }
    if (cmd === 'drill') {
      const pl = plan(set, 'region')
      ctx.print(`Drill: lose London, plan ${STRATEGY_NAME[set.strategy]}`)
      for (const step of pl.steps ?? []) ctx.print(`  ${step.name.padEnd(34)} ${duration(step.min)}`, step.name.includes('fail') || step.name.includes('stale') ? 'err' : 'ok')
      if (!pl.steps) ctx.print('  no backup outside London: nothing to restore', 'err')
      ctx.print(`RTO ${duration(totalMin(pl.steps))}, RPO ${Number.isFinite(pl.lostMin) ? duration(pl.lostMin) : 'everything'} (targets: 1 h and 15 min)`, totalMin(pl.steps) <= 60 && pl.lostMin <= 15 ? 'ok' : 'warn')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
