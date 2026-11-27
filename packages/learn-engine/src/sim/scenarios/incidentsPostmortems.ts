import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, every, p } from '../types'

/**
 * Incident response, played out on the clock. One simulated second is one minute of the incident.
 *
 * shop.example.com's checkout takes CHECKOUTS orders a minute (times the Spike factor). At minute 0 something goes
 * wrong, chosen with the Incident control:
 *   deploy    v42 of checkout goes out and breaks payments with saved cards: 30% of checkouts fail with a 500.
 *   feature   the new recommendations feature is switched on by a flag; its query fills the database's CPU and
 *             40% of checkouts time out.
 *   db        the primary database's disk fails: every checkout fails until the replica is promoted.
 *
 * The team's response is set by the other controls, and decides when each moment of the incident happens:
 *   detect    ALERT_DETECT minutes with the alert on error rate; CUSTOMER_DETECT when nobody is paged and the
 *             first sign is customers writing to support (the alert off, or Prometheus down).
 *   ack       ACK minutes after the page, the on-call engineer acknowledges it.
 *   declare   at once at the acknowledgement, or LATE_DECLARE minutes later after trying alone.
 *   decide    once declared, the team spends DIAGNOSE (roles) or DIAGNOSE_ALONE (no roles: the one engineer also
 *             answers everyone's questions) minutes before the first move.
 *   mitigate  the first move takes LEVER[move] minutes. The right lever for the incident ends the impact. The wrong
 *             one does nothing; the team then needs RETHINK minutes and the right lever. Digging for the root cause
 *             first takes ROOT_DIG minutes, then a hotfix of HOTFIX minutes.
 *   resolve   WATCH minutes after the impact ends, the incident is declared resolved.
 * Customers: with status page updates on, comms posts the first update UPDATE_ROLES (roles) or UPDATE_ALONE minutes
 * after the declaration. Until then 20% of failed checkouts become support tickets; after it, 2%.
 *
 * Changing any control, or the Incident, replays the incident from minute 0 with the new response, so two runs can
 * be compared. A part the learner takes down: Prometheus down means no alert; the status page down means no updates;
 * checkout or the primary database down fails every checkout until it is back.
 */
const CHECKOUTS = 200
const ALERT_DETECT = 2
const CUSTOMER_DETECT = 12
const ACK = 3
const LATE_DECLARE = 20
const DIAGNOSE = 8
const DIAGNOSE_ALONE = 16
const RETHINK = 5
const ROOT_DIG = 35
const HOTFIX = 10
const WATCH = 15
const UPDATE_ROLES = 4
const UPDATE_ALONE = 15
const TICKETS_UNTOLD = 0.2
const TICKETS_TOLD = 0.02

type Incident = 'none' | 'deploy' | 'feature' | 'db'
type Move = 'rollback' | 'flag' | 'failover' | 'rootcause'

const FAILING: Record<Incident, number> = { none: 0, deploy: 0.3, feature: 0.4, db: 1 }
const SEVERITY: Record<Incident, string> = { none: '', deploy: 'SEV2', feature: 'SEV2', db: 'SEV1' }
const RIGHT: Record<Exclude<Incident, 'none'>, Lever> = { deploy: 'rollback', feature: 'flag', db: 'failover' }
type Lever = Exclude<Move, 'rootcause'>
const LEVER: Record<Lever, number> = { rollback: 5, flag: 1, failover: 3 }
const MOVE_NAME: Record<Move, string> = { rollback: 'roll back to v41', flag: 'turn off recommendations', failover: 'fail over to the replica', rootcause: 'find the root cause' }

const settings = (ctx: SimContext) => ({
  incident: p(ctx.params, 'incident', 'deploy') as Incident,
  alert: p(ctx.params, 'alert', true) && !ctx.failed.has('monitor'),
  declare: p(ctx.params, 'declare', 'early'),
  roles: p(ctx.params, 'roles', true),
  move: p(ctx.params, 'move', 'rollback') as Move,
  status: p(ctx.params, 'status', true) && !ctx.failed.has('status'),
})
type Settings = ReturnType<typeof settings>

/** One action of the team, from `at` to `end` (minutes), and whether it ends the impact. */
interface Action {
  what: string
  at: number
  end: number
  works: boolean
}

/** When each moment of the incident happens, in minutes from its start. */
interface Plan {
  detect: number
  ack: number
  declare: number
  decide: number
  update: number
  mitigate: number
  resolve: number
  actions: Action[]
}

function plan(set: Settings): Plan {
  const detect = set.alert ? ALERT_DETECT : CUSTOMER_DETECT
  const ack = detect + ACK
  const declare = ack + (set.declare === 'late' ? LATE_DECLARE : 0)
  const decide = declare + (set.roles ? DIAGNOSE : DIAGNOSE_ALONE)
  const update = set.status ? declare + (set.roles ? UPDATE_ROLES : UPDATE_ALONE) : Infinity
  const actions: Action[] = []
  if (set.incident !== 'none') {
    const right = RIGHT[set.incident]
    if (set.move === 'rootcause') {
      actions.push({ what: 'dig for the root cause', at: decide, end: decide + ROOT_DIG, works: false })
      actions.push({ what: 'deploy a hotfix', at: decide + ROOT_DIG, end: decide + ROOT_DIG + HOTFIX, works: true })
    } else if (set.move === right) {
      actions.push({ what: MOVE_NAME[right], at: decide, end: decide + LEVER[right], works: true })
    } else {
      const wrong = decide + LEVER[set.move as Lever]
      actions.push({ what: MOVE_NAME[set.move], at: decide, end: wrong, works: false })
      actions.push({ what: MOVE_NAME[right], at: wrong + RETHINK, end: wrong + RETHINK + LEVER[right], works: true })
    }
  }
  const mitigate = actions.length ? actions[actions.length - 1].end : 0
  return { detect, ack, declare, decide, update, mitigate, resolve: mitigate + WATCH, actions }
}

interface S {
  sig: string
  start: number
  lost: number
  tickets: number
  /** Moments already announced (a packet, a log line), so each is sent once. */
  said: Record<string, boolean>
  shopAcc: { t: number }
  scrapeAcc: { t: number }
  askAcc: { t: number }
  logAcc: { t: number }
}

const mins = (m: number) => `${Math.round(m)} min`
/** Minute m of the incident as a wall clock: it starts at 14:00. */
const at = (m: number) => {
  const t = Math.max(0, Math.floor(m))
  return `${String(14 + Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

function minute(s: S, ctx: SimContext) {
  return ctx.time - s.start
}

/** Share of checkouts failing at minute m. */
function failing(set: Settings, pl: Plan, m: number, ctx: SimContext) {
  if (ctx.failed.has('app') || ctx.failed.has('db')) return 1
  if (set.incident === 'none' || m < 0 || m >= pl.mitigate) return 0
  return FAILING[set.incident]
}

/** What the team is doing at minute m, in a few words. */
function doing(set: Settings, pl: Plan, m: number) {
  if (set.incident === 'none') return 'nothing: a quiet day'
  if (m < pl.detect) return 'nobody knows yet'
  if (m < pl.ack) return 'paged, not acknowledged'
  if (m < pl.declare) return 'on-call, alone'
  if (m < pl.decide) return 'working out what changed'
  if (m < pl.mitigate) return pl.actions.find((a) => m >= a.at && m < a.end)?.what ?? 'rethinking'
  if (m < pl.resolve) return 'watching it recover'
  return 'resolved'
}

export const incidentsPostmortems: Scenario<S> = {
  init: () => ({ sig: '', start: 0, lost: 0, tickets: 0, said: {}, shopAcc: { t: 0 }, scrapeAcc: { t: 0 }, askAcc: { t: 0 }, logAcc: { t: 0 } }),

  tick(s, ctx, dt) {
    const set = settings(ctx)
    const sig = JSON.stringify(set)
    if (sig !== s.sig) {
      // A new incident, or the same one with another response: replay it from minute 0.
      s.sig = sig
      s.start = ctx.time
      s.lost = 0
      s.tickets = 0
      s.said = {}
    }
    const pl = plan(set)
    const m = minute(s, ctx)
    const f = failing(set, pl, m, ctx)
    const perMin = CHECKOUTS * ctx.traffic
    s.lost += perMin * f * dt
    s.tickets += perMin * f * (m >= pl.update ? TICKETS_TOLD : TICKETS_UNTOLD) * dt

    // Each moment of the incident, once: a message on the stage and a line in the log of the part it happens at.
    const once = (key: string, when: number, fn: () => void) => {
      if (m >= when && !s.said[key]) {
        s.said[key] = true
        fn()
      }
    }
    if (set.incident !== 'none') {
      once('start', 0, () => {
        if (set.incident === 'deploy') {
          ctx.emit({ hops: ['deploy', 'app'], color: COLORS.sync, tag: 'deploy v42' })
          ctx.log('deploy', `${at(0)} application checkout synced to v42 (revision 9f3c2e1), health: Healthy`, 'info')
        } else if (set.incident === 'feature') {
          ctx.emit({ hops: ['oncall', 'app'], color: COLORS.sync, tag: 'flag on: recs' })
          ctx.log('app', `${at(0)} flag checkout.recommendations set to 100% of shoppers`, 'info')
        } else {
          ctx.log('db', `${at(0)} PANIC: could not write to file "pg_wal/000000010000004A000000B2": Input/output error`, 'err')
        }
      })
      once('detect', pl.detect, () => {
        if (set.alert) {
          ctx.emit({ hops: ['monitor', 'oncall'], color: COLORS.sync, tag: 'page: checkout errors' })
          ctx.log('monitor', `${at(pl.detect)} ALERT CheckoutErrorRate firing: ${Math.round(FAILING[set.incident] * 100)}% of checkouts failing for 2m`, 'err')
        } else {
          ctx.emit({ hops: ['shoppers', 'status', 'channel'], color: COLORS.miss, tag: 'checkout broken?' })
          ctx.log('channel', `${at(pl.detect)} support: 14 customers say checkout is broken. Is anyone looking?`, 'warn')
        }
      })
      once('ack', pl.ack, () => ctx.log('oncall', `${at(pl.ack)} acknowledged by the on-call engineer`, 'info'))
      once('declare', pl.declare, () => {
        ctx.emit({ hops: ['oncall', 'channel'], color: COLORS.sync, tag: `declare ${SEVERITY[set.incident]}` })
        ctx.log('channel', `${at(pl.declare)} ${SEVERITY[set.incident]} declared: checkout failing. ${set.roles ? 'IC: Priya. Ops: Sam. Comms: Leo.' : 'No roles: Sam does everything.'}`, set.roles ? 'ok' : 'warn')
      })
      if (Number.isFinite(pl.update))
        once('update', pl.update, () => {
          ctx.emit({ hops: ['channel', 'status'], color: COLORS.sync, tag: 'Investigating' })
          ctx.log('status', `${at(pl.update)} Investigating: some customers cannot complete checkout. Next update in 30 minutes.`, 'ok')
        })
      pl.actions.forEach((a, i) => {
        once(`act${i}`, a.at, () => {
          const hops = a.what.startsWith('roll') ? ['oncall', 'deploy', 'app'] : a.what.startsWith('turn') ? ['oncall', 'app'] : a.what.startsWith('fail') ? ['oncall', 'replica'] : ['oncall', 'app']
          ctx.emit({ hops, color: COLORS.write, tag: a.what })
          ctx.log('channel', `${at(a.at)} ${set.roles ? 'IC' : 'Sam'}: ${a.what}${a.works ? '' : a.what.startsWith('dig') ? ' before changing anything' : ''}`, a.what.startsWith('dig') ? 'warn' : 'info')
        })
        once(`end${i}`, a.end, () => ctx.log(a.what.startsWith('roll') ? 'deploy' : a.what.startsWith('fail') ? 'replica' : 'app', `${at(a.end)} ${a.what}: done. ${a.works ? 'Errors back to normal.' : 'Errors unchanged: this was not it.'}`, a.works ? 'ok' : 'err'))
      })
      once('resolve', pl.resolve, () => {
        ctx.log('channel', `${at(pl.resolve)} resolved after ${mins(pl.resolve)}. Postmortem owner: ${set.roles ? 'Priya' : 'Sam'}, review on Friday.`, 'ok')
        if (set.status) ctx.emit({ hops: ['channel', 'status'], color: COLORS.sync, tag: 'Resolved' })
      })
    }

    // Shoppers' checkouts, a few drawn as samples.
    const versionNow = set.incident === 'deploy' && !pl.actions.some((a) => a.works && a.what.startsWith('roll') && m >= a.end) ? 'v42' : 'v41'
    every(s.shopAcc, 3 * Math.min(ctx.traffic, 2), dt, () => {
      if (ctx.failed.has('app')) {
        ctx.emit({ hops: ['shoppers', 'app'], color: COLORS.request, dropAt: 1, dropTag: '502' })
        return
      }
      if (ctx.rand() < f) {
        if (set.incident === 'feature' && !ctx.failed.has('db')) ctx.emit({ hops: ['shoppers', 'app', 'db'], color: COLORS.miss, dropAt: 2, dropTag: 'timeout' })
        else if (set.incident === 'db' || ctx.failed.has('db')) ctx.emit({ hops: ['shoppers', 'app', 'db'], color: COLORS.request, dropAt: 2, dropTag: 'write failed' })
        else ctx.emit({ hops: ['shoppers', 'app'], color: COLORS.request, dropAt: 1, dropTag: `500 (${versionNow})` })
        return
      }
      const failedOver = set.incident === 'db' && m >= pl.mitigate
      ctx.emit({ hops: ['shoppers', 'app', failedOver ? 'replica' : 'db'], color: COLORS.request, back: true, backColor: COLORS.hit })
    })

    // Prometheus scrapes checkout's metrics, all the time.
    every(s.scrapeAcc, 0.5, dt, () => {
      if (!ctx.failed.has('monitor') && !ctx.failed.has('app')) ctx.emit({ hops: ['monitor', 'app'], color: COLORS.sync, back: true, backColor: COLORS.sync })
    })

    // With no roles, everyone asks the one engineer what is going on.
    const asking = set.incident !== 'none' && !set.roles && m >= pl.detect && m < pl.mitigate
    every(s.askAcc, asking ? 1 : 0, dt, () => ctx.emit({ hops: ['channel', 'oncall'], color: COLORS.miss, tag: 'any news?' }))

    // A log line from checkout now and then.
    every(s.logAcc, 0.5, dt, () => {
      if (ctx.failed.has('app')) return
      if (f > 0 && set.incident === 'deploy') ctx.log('app', `${at(m)} POST /checkout 500 TypeError: Cannot read properties of undefined (reading 'token') at chargeSavedCard (payments.js:88)`, 'err')
      else if (f > 0 && set.incident === 'feature') ctx.log('app', `${at(m)} POST /checkout 504 upstream timed out after 10000 ms (query: recommendations_for_basket)`, 'err')
      else if (f > 0) ctx.log('app', `${at(m)} POST /checkout 503 could not write order: connection to primary refused`, 'err')
      else ctx.log('app', `${at(m)} POST /checkout 201 ${versionNow} 184 ms`, 'ok')
    })
  },

  stats(s, ctx) {
    const set = settings(ctx)
    const pl = plan(set)
    const m = minute(s, ctx)
    const f = failing(set, pl, m, ctx)
    const quiet = set.incident === 'none'
    const out: Stat[] = []
    out.push({ node: 'shoppers', label: 'Checkouts failing', value: `${Math.round(f * 100)}%`, num: Math.round(f * 100), tone: f > 0.05 ? 'bad' : 'good' })
    out.push({ node: 'shoppers', label: 'Orders lost', value: Math.round(s.lost).toLocaleString('en-GB'), num: Math.round(s.lost), tone: s.lost > 0 ? 'bad' : 'good' })
    out.push({ node: 'shoppers', label: 'Checkouts / min', value: String(Math.round(CHECKOUTS * ctx.traffic)), num: Math.round(CHECKOUTS * ctx.traffic) })

    if (!ctx.failed.has('app')) {
      const rolledBack = pl.actions.some((a) => a.works && a.what.startsWith('roll') && m >= a.end)
      const v = set.incident === 'deploy' && !rolledBack ? 42 : 41
      out.push({ node: 'app', label: 'Version', value: `v${v}`, num: v })
      const recs = set.incident === 'feature' && !pl.actions.some((a) => a.works && m >= a.end)
      out.push({ node: 'app', label: 'Recommendations flag', value: recs ? 'on' : 'off', num: recs ? 1 : 0 })
      out.push({ node: 'app', label: 'Errors / min', value: String(Math.round(CHECKOUTS * ctx.traffic * f)), num: Math.round(CHECKOUTS * ctx.traffic * f), tone: f > 0 ? 'bad' : 'good' })
    }
    if (!ctx.failed.has('db')) {
      const dbDown = set.incident === 'db' && m >= 0
      out.push({ node: 'db', label: 'Primary', value: dbDown ? (m >= pl.mitigate ? 'down, replaced' : 'disk failed') : 'up', num: dbDown ? 0 : 1, tone: dbDown ? 'bad' : 'good' })
      const cpu = dbDown ? 0 : set.incident === 'feature' && f > 0 ? 100 : 35
      out.push({ node: 'db', label: 'Database CPU', value: `${cpu}%`, num: cpu, tone: cpu > 90 ? 'bad' : 'good' })
    }
    if (!ctx.failed.has('replica')) {
      const promoted = set.incident === 'db' && m >= pl.mitigate
      out.push({ node: 'replica', label: 'Role', value: promoted ? 'primary (promoted)' : 'replica', num: promoted ? 1 : 0 })
    }
    if (!ctx.failed.has('deploy')) {
      out.push({ node: 'deploy', label: 'Last deploy', value: set.incident === 'deploy' ? `v42 at ${at(0)}` : 'v41, yesterday' })
      const rb = pl.actions.find((a) => a.what.startsWith('roll'))
      out.push({ node: 'deploy', label: 'Rollback', value: !rb || m < rb.at ? 'none' : m < rb.end ? 'running' : 'done', num: !rb || m < rb.at ? 0 : 1 })
    }
    if (!ctx.failed.has('monitor')) {
      const firing = set.alert && !quiet && m >= pl.detect && f > 0
      out.push({ node: 'monitor', label: 'Alert', value: !set.alert ? 'no rule' : firing ? 'firing' : 'quiet', num: firing ? 1 : 0, tone: firing ? 'bad' : 'neutral' })
      out.push({ node: 'monitor', label: 'Time to detect', value: quiet || m < pl.detect ? 'not yet' : mins(pl.detect), num: quiet || m < pl.detect ? 0 : pl.detect })
    }
    out.push({ node: 'oncall', label: 'Time to acknowledge', value: quiet || m < pl.ack ? 'not yet' : mins(pl.ack - pl.detect), num: quiet || m < pl.ack ? 0 : pl.ack - pl.detect })
    const asking = !quiet && !set.roles && m >= pl.detect && m < pl.mitigate
    out.push({ node: 'oncall', label: 'Interruptions / min', value: asking ? '3' : '0', num: asking ? 3 : 0, tone: asking ? 'bad' : 'good' })
    out.push({ node: 'oncall', label: 'Doing', value: doing(set, pl, m) })

    const declared = !quiet && m >= pl.declare
    out.push({ node: 'channel', label: 'Incident', value: quiet ? 'none' : !declared ? 'not declared' : m >= pl.resolve ? `${SEVERITY[set.incident]}, resolved` : `${SEVERITY[set.incident]}, open` })
    out.push({ node: 'channel', label: 'Time to mitigate', value: quiet || m < pl.mitigate ? 'not yet' : mins(pl.mitigate), num: quiet || m < pl.mitigate ? 0 : pl.mitigate })
    out.push({ node: 'channel', label: 'Time to resolve', value: quiet || m < pl.resolve ? 'not yet' : mins(pl.resolve), num: quiet || m < pl.resolve ? 0 : pl.resolve })
    out.push({ node: 'channel', label: 'Incident clock', value: quiet ? 'min 0' : `min ${Math.floor(Math.max(0, m))}`, num: quiet ? 0 : Math.floor(Math.max(0, m)) })

    if (!ctx.failed.has('status')) {
      out.push({ node: 'status', label: 'First update', value: quiet ? 'all systems normal' : !set.status ? 'none posted' : m < pl.update ? 'not yet' : `at ${mins(pl.update)}`, num: quiet || !set.status || m < pl.update ? 0 : pl.update })
    }
    out.push({ node: 'status', label: 'Support tickets', value: Math.round(s.tickets).toLocaleString('en-GB'), num: Math.round(s.tickets), tone: s.tickets > 150 ? 'bad' : 'neutral' })
    return out.filter((x) => !(x.node === 'status' && ctx.failed.has('status')))
  },

  config(s, ctx) {
    const set = settings(ctx)
    const files: ConfigFile[] = [
      {
        node: 'monitor',
        path: '/etc/prometheus/rules/checkout.yml',
        text: set.alert
          ? [
              'groups:',
              '  - name: checkout',
              '    rules:',
              '      - alert: CheckoutErrorRate',
              '        expr: |',
              '          sum(rate(checkout_requests_total{code=~"5.."}[2m]))',
              '            / sum(rate(checkout_requests_total[2m])) > 0.05',
              '        for: 2m',
              '        labels: { severity: page, team: checkout }',
              '        annotations:',
              '          runbook: https://runbooks.shop.internal/checkout',
            ].join('\n')
          : ['groups:', '  - name: checkout', '    rules: []   # no alert on checkout errors: nobody is paged'].join('\n'),
      },
      {
        node: 'channel',
        path: '/runbooks/incident-response.md',
        text: [
          '# Incident response at shop.example.com',
          `declare: ${set.declare === 'early' ? 'as soon as customers may be hurt; downgrade later' : 'only once you are sure (on-call tries alone first)'}`,
          'severity:',
          '  SEV1: checkout or sign-in down for everyone',
          '  SEV2: a big share of customers hurt (over 5% of checkouts)',
          '  SEV3: small or internal impact, no customer harm',
          set.roles ? 'roles: incident commander, operations, communications' : 'roles: none; the on-call engineer does everything',
          `first move: ${MOVE_NAME[set.move]}`,
          `status page: ${set.status ? 'comms posts within 5 minutes, then every 30' : 'not updated'}`,
          'after: blameless postmortem within 5 working days',
        ].join('\n'),
      },
    ]
    void s
    return files
  },

  onCommand(s, cmd, ctx) {
    const set = settings(ctx)
    const pl = plan(set)
    const m = minute(s, ctx)
    if (cmd === 'history') {
      ctx.print('ID  DATE                 REVISION')
      ctx.print('40  yesterday 10:12      a71d04b (v40)')
      ctx.print('41  yesterday 16:40      c02be55 (v41)')
      if (set.incident === 'deploy') {
        ctx.print(`42  today ${at(0)}          9f3c2e1 (v42)`, 'warn')
        const rb = pl.actions.find((a) => a.what.startsWith('roll'))
        if (rb && m >= rb.end) ctx.print(`43  today ${at(rb.end)}          c02be55 (v41, rollback)`, 'ok')
        ctx.print('# the most recent change is the first suspect: undo it, then ask why', 'info')
      } else ctx.print('# no deploy today: look for another change (a flag, the database)', 'info')
      return
    }
    if (cmd === 'alerts') {
      const f = failing(set, pl, m, ctx)
      if (ctx.failed.has('monitor')) {
        ctx.print('Error: could not reach Alertmanager at http://alertmanager:9093', 'err')
        ctx.print('# monitoring is down: nobody is told when checkout breaks', 'warn')
      } else if (set.alert && f > 0 && m >= pl.detect) {
        ctx.print('Alertname           Starts At   Summary')
        ctx.print(`CheckoutErrorRate   ${at(pl.detect)}       ${Math.round(f * 100)}% of checkouts failing`, 'err')
      } else {
        ctx.print('Alertname   Starts At   Summary')
        ctx.print(set.alert ? '# no alerts firing' : '# no alert rule for checkout errors: customers will tell you first', set.alert ? 'ok' : 'warn')
      }
      return
    }
    if (cmd === 'timeline') {
      ctx.print('# INC-2041 timeline (times from the channel, the alert and the deploy log)')
      if (set.incident === 'none') {
        ctx.print('no incident open', 'ok')
        return
      }
      const lines: [number, string][] = [[0, set.incident === 'deploy' ? 'v42 deployed; 30% of checkouts start failing' : set.incident === 'feature' ? 'recommendations flag on; database CPU 100%' : 'primary database disk fails']]
      lines.push([pl.detect, set.alert ? 'alert CheckoutErrorRate pages on-call' : 'support asks if anyone is looking'])
      lines.push([pl.ack, 'on-call acknowledges'])
      lines.push([pl.declare, `${SEVERITY[set.incident]} declared${set.roles ? '; IC, ops and comms named' : ''}`])
      if (Number.isFinite(pl.update)) lines.push([pl.update, 'first status page update'])
      for (const a of pl.actions) lines.push([a.at, `started: ${a.what}`], [a.end, `${a.what}: ${a.works ? 'errors stop' : 'no change'}`])
      lines.push([pl.resolve, 'resolved'])
      for (const [t, text] of lines.sort((a, b) => a[0] - b[0])) if (t <= m) ctx.print(`${at(t)}  ${text}`, t === pl.mitigate ? 'ok' : 'info')
      if (m < pl.resolve) ctx.print(`${at(m)}  (now)`, 'warn')
      return
    }
    if (cmd === 'status') {
      const open = set.incident !== 'none' && m < pl.resolve
      const told = set.status && m >= pl.update
      ctx.print('{')
      ctx.print(`  "page": { "name": "shop.example.com" },`)
      ctx.print(`  "status": { "indicator": "${open && told ? (set.incident === 'db' ? 'critical' : 'major') : 'none'}", "description": "${open && told ? 'Partial outage: checkout' : 'All Systems Operational'}" }`, open && told ? 'warn' : 'ok')
      ctx.print('}')
      if (open && !told) ctx.print('# checkout is failing, but the page still says all is well', 'err')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
