import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, every, p } from '../types'

/**
 * Alerting and on-call, from the team's side.
 *
 * The shop, shop.example.com, serves SHOPPERS requests a second from a Node.js app on PostgreSQL. Its SLO is 99.9%
 * of requests succeed over 30 days, so the error budget is 0.1%. Prometheus scrapes the app and the database and
 * evaluates alert rules; Alertmanager routes what fires: pages go to a paging service, which rings the primary
 * on-call and escalates to the secondary; tickets go to the team's ticket queue.
 *
 * Time on the stage: one second is one minute of shop time. Everything is worked out once a minute, as Prometheus
 * evaluates its rules (it really does so every 15 s to 1 min), so every run is the same for the same set-up.
 *
 * Problems (the Problem control), each starting again whenever the set-up changes:
 *   none       0.02% of requests fail: background noise, a burn rate of 0.2.
 *   batch      a nightly batch job takes the database's CPU to 95% for 6 minutes of every 10. Shoppers feel nothing.
 *   blips      every 10 minutes, a 3-minute blip at checkout: 1.6%, 0.9%, 1.4% of requests fail. It heals itself.
 *   slowburn   a bad search release: 0.5% of requests fail, all the time. A burn rate of 5: the budget lasts 6 days.
 *   outage     the database primary goes down: 40% of requests fail until someone fixes it. Taking the database
 *              or the app down with "Simulate failure" is an outage too (the app: every request fails).
 *
 * The symptom rule (Alert rule control) watches the error rate users see:
 *   spike   page when more than 1% of requests failed in the last minute.
 *   for     the same, but only once it has been true for 5 minutes in a row (Prometheus `for: 5m`).
 *   burn    page when the last hour and the last 5 minutes both burn faster than 14.4 (2% of the month's budget in
 *           an hour). A slower burn, over 2 for the last 30 minutes, opens a ticket instead (shortened for the
 *           stage: see the SLOs topic for the full set of windows).
 * Cause alerts (CPU, a database down, pods restarting) page, open tickets, or are off.
 *
 * Alertmanager, with grouping on, groups alerts by service and sends one page per group; while the database's own
 * alert fires, it holds back (inhibits) the alerts of the services that depend on it. Without grouping every alert
 * that starts firing is a page of its own. An alert that resolves and fires again pages again: grouping does not
 * stop flapping, a `for` duration does.
 *
 * The on-call: the primary acknowledges a page after 2 minutes, plus 2 more for every page in the last hour that
 * needed nothing (alert fatigue), at most 20. If the primary does not answer, the page escalates to the secondary
 * after the escalation time, who acknowledges 2 minutes later. Once the outage's first page is acknowledged, it is
 * fixed 8 minutes later with a runbook linked from the alert, or 25 minutes later without one.
 */
const SHOPPERS = 2000
const BASE_ERR = 0.0002
const BUDGET = 0.001
const PAGE_BURN = 14.4
const TICKET_BURN = 2
const FIX_WITH_RUNBOOK = 8
const FIX_WITHOUT = 25
const ACK_BASE = 2
const ACK_PER_NOISE = 2
const ACK_MAX = 20
const SECONDARY_ACK = 2
const HISTORY = 60

type Problem = 'none' | 'batch' | 'blips' | 'slowburn' | 'outage'
type Route = 'page' | 'ticket' | 'off'

interface Alert {
  name: string
  /** The service it belongs to: what Alertmanager groups by. */
  service: string
  kind: 'symptom' | 'cause'
}

/** The alerts that fire in an outage: the symptoms users feel, per service and zone, and the causes behind them. */
const OUTAGE_SYMPTOMS: Alert[] = [
  { name: 'DBQueryErrors', service: 'db', kind: 'symptom' },
  { name: 'CheckoutErrors zone-a', service: 'checkout', kind: 'symptom' },
  { name: 'CheckoutErrors zone-b', service: 'checkout', kind: 'symptom' },
  { name: 'SearchErrors zone-a', service: 'search', kind: 'symptom' },
  { name: 'SearchErrors zone-b', service: 'search', kind: 'symptom' },
  { name: 'BasketErrors zone-a', service: 'basket', kind: 'symptom' },
  { name: 'BasketErrors zone-b', service: 'basket', kind: 'symptom' },
]
const OUTAGE_CAUSES: Alert[] = [
  { name: 'DBPrimaryDown', service: 'db', kind: 'cause' },
  { name: 'DBReplicationBroken', service: 'db', kind: 'cause' },
  { name: 'PodRestarts checkout', service: 'checkout', kind: 'cause' },
  { name: 'PodRestarts search', service: 'search', kind: 'cause' },
]
const BLIP: Alert = { name: 'CheckoutErrors zone-a', service: 'checkout', kind: 'symptom' }
const HIGH_CPU: Alert = { name: 'DBHighCPU', service: 'db', kind: 'cause' }
const BUDGET_BURN: Alert = { name: 'ErrorBudgetBurn', service: 'shop', kind: 'symptom' }

const settings = (ctx: SimContext) => ({
  problem: p(ctx.params, 'problem', 'none') as Problem,
  causes: p(ctx.params, 'causes', 'page') as Route,
  rule: p(ctx.params, 'rule', 'spike'),
  grouping: p(ctx.params, 'grouping', false),
  primary: p(ctx.params, 'primary', true),
  escalate: p(ctx.params, 'escalate', 5),
  runbook: p(ctx.params, 'runbook', false),
})

interface Page {
  t: number
  who: 'primary' | 'secondary'
  actionable: boolean
  alert: string
}

interface Incident {
  start: number
  detected?: number
  acked?: number
  fixAt?: number
}

interface S {
  acc: number
  /** Minutes of shop time so far. */
  min: number
  key: string
  /** When the current set-up began, in minutes. */
  t0: number
  /** Share of requests that failed, one entry a minute, oldest first. */
  history: number[]
  err: number
  cpu: number
  /** Minutes in a row the error rate has been over 1%. */
  over: number
  firing: Map<string, { alert: Alert; route: Route }>
  /** Groups Alertmanager has already paged for and that still have alerts firing. */
  groups: Set<string>
  ticketOpen: boolean
  pages: Page[]
  /** Pages waiting to be acknowledged. */
  waiting: { page: Page; ackAt: number; escalateAt?: number }[]
  tickets: number[]
  escalations: number[]
  held: number[]
  lastAck?: number
  inc?: Incident
  silenceUntil: number
  reqAcc: { t: number }
  scrapeAcc: { t: number }
  scrapeTurn: number
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const last = (xs: number[], n: number) => xs.slice(Math.max(0, xs.length - n))
const within = (ts: number[], now: number, minutes: number) => ts.filter((t) => now - t < minutes).length
const pad = (n: number) => String(n).padStart(2, '0')
/** Shop time for log lines: minute 0 is 02:00 at night, when the batch job and most pages happen. */
const at = (min: number) => `${pad((2 + Math.floor(min / 60)) % 24)}:${pad(min % 60)}`

function keyOf(ctx: SimContext) {
  const set = settings(ctx)
  return JSON.stringify([set, [...ctx.failed].sort()])
}

function outageCause(ctx: SimContext, problem: Problem) {
  if (ctx.failed.has('app')) return 'app'
  if (ctx.failed.has('db') || problem === 'outage') return 'db'
  return null
}

/** Burn rates over the last 5, 30 and 60 minutes. */
function burns(s: S) {
  return {
    b5: avg(last(s.history, 5)) / BUDGET,
    b30: avg(last(s.history, 30)) / BUDGET,
    b60: avg(last(s.history, 60)) / BUDGET,
  }
}

function reset(s: S, ctx: SimContext) {
  s.key = keyOf(ctx)
  s.t0 = s.min
  s.over = 0
  s.firing = new Map()
  s.groups = new Set()
  s.ticketOpen = false
  s.waiting = []
  s.inc = undefined
}

function page(s: S, ctx: SimContext, alert: Alert, actionable: boolean) {
  const set = settings(ctx)
  const pg: Page = { t: s.min, who: 'primary', actionable, alert: alert.name }
  s.pages.push(pg)
  const noise = s.pages.filter((x) => x !== pg && !x.actionable && s.min - x.t < 60).length
  if (set.primary) s.waiting.push({ page: pg, ackAt: s.min + Math.min(ACK_MAX, ACK_BASE + ACK_PER_NOISE * noise) })
  else s.waiting.push({ page: pg, ackAt: s.min + set.escalate + SECONDARY_ACK, escalateAt: s.min + set.escalate })
  if (s.inc && actionable && s.inc.detected === undefined) s.inc.detected = s.min
  ctx.emit({ hops: ['alertmanager', 'paging', 'primary'], color: COLORS.error, tag: 'PAGE', meta: { kind: 'page' } })
  ctx.log('paging', `${at(s.min)} incident triggered: ${alert.name}, notifying primary on-call`, actionable ? 'err' : 'warn')
}

/** One minute of shop time: the error rate, the rules, Alertmanager and the on-call. */
function minute(s: S, ctx: SimContext) {
  const set = settings(ctx)
  if (keyOf(ctx) !== s.key) reset(s, ctx)
  const m = s.min
  const phase = m - s.t0

  const cause = outageCause(ctx, set.problem)
  // The outage began at the start of this minute.
  if (cause && !s.inc) s.inc = { start: m - 1 }
  const fixed = s.inc?.fixAt !== undefined && m >= s.inc.fixAt
  const outage = Boolean(cause) && !fixed

  let err = BASE_ERR
  if (set.problem === 'blips') err = [0, 0, 0.016, 0.009, 0.014][phase % 10] || BASE_ERR
  if (set.problem === 'slowburn') err = 0.005
  if (outage) err = cause === 'app' ? 1 : 0.4
  if (ctx.failed.has('app')) err = 1
  s.err = err
  s.history.push(err)
  if (s.history.length > HISTORY) s.history.shift()
  s.over = err > 0.01 ? s.over + 1 : 0
  const batchHot = set.problem === 'batch' && phase % 10 >= 1 && phase % 10 <= 6
  s.cpu = outage && cause === 'db' ? 0 : batchHot ? 0.95 : 0.35

  // Prometheus evaluates the rules.
  const firing: { alert: Alert; route: Route }[] = []
  if (!ctx.failed.has('prometheus')) {
    const b = burns(s)
    const symptom = set.rule === 'spike' ? err > 0.01 : set.rule === 'for' ? s.over >= 6 : b.b60 >= PAGE_BURN && b.b5 >= PAGE_BURN
    if (symptom) {
      if (outage) for (const a of OUTAGE_SYMPTOMS) firing.push({ alert: a, route: 'page' })
      else if (set.problem === 'blips') firing.push({ alert: BLIP, route: 'page' })
    }
    if (set.rule === 'burn') {
      s.ticketOpen = s.ticketOpen ? b.b30 >= 1 : b.b30 >= TICKET_BURN
      if (s.ticketOpen) firing.push({ alert: BUDGET_BURN, route: 'ticket' })
    }
    if (set.causes !== 'off') {
      if (batchHot && m >= s.silenceUntil) firing.push({ alert: HIGH_CPU, route: set.causes })
      if (outage) for (const a of OUTAGE_CAUSES) firing.push({ alert: a, route: set.causes })
    }
  }

  // Alertmanager: what newly fires is routed, grouped, inhibited.
  const amUp = !ctx.failed.has('alertmanager') && !ctx.failed.has('prometheus')
  const now = new Map(firing.map((f) => [f.alert.name, f]))
  const dbSymptom = firing.some((f) => f.alert.name === 'DBQueryErrors' || f.alert.name === 'DBPrimaryDown')
  for (const [name, f] of now) {
    if (s.firing.has(name)) continue
    ctx.emit({ hops: ['prometheus', 'alertmanager'], color: COLORS.miss, tag: name.split(' ')[0], meta: { kind: 'alert' } })
    if (!amUp) continue
    ctx.log('prometheus', `${at(m)} alert ${name} is firing (severity=${f.route === 'page' ? 'page' : 'ticket'})`, 'warn')
    if (f.route === 'ticket') {
      s.tickets.push(m)
      ctx.emit({ hops: ['alertmanager', 'tickets'], color: COLORS.dns, tag: 'ticket' })
      ctx.log('tickets', `${at(m)} OPS-${4100 + s.tickets.length} opened: ${name}`, 'info')
      continue
    }
    if (set.grouping) {
      const inhibited = f.alert.service !== 'db' && f.alert.service !== 'shop' && dbSymptom
      if (inhibited || s.groups.has(f.alert.service)) {
        s.held.push(m)
        ctx.log('alertmanager', `${at(m)} ${name}: ${inhibited ? 'inhibited, the database it depends on is already firing' : `joins group {service="${f.alert.service}"}, no new page`}`, 'info')
        continue
      }
      s.groups.add(f.alert.service)
    }
    page(s, ctx, f.alert, outage)
  }
  for (const name of s.firing.keys()) if (!now.has(name) && amUp) ctx.log('prometheus', `${at(m)} alert ${name} resolved`, 'ok')
  s.firing = now
  for (const g of [...s.groups]) if (![...now.values()].some((f) => f.route === 'page' && f.alert.service === g)) s.groups.delete(g)

  // The on-call.
  for (const w of [...s.waiting]) {
    if (w.escalateAt !== undefined && m === w.escalateAt) {
      s.escalations.push(m)
      s.pages.push({ ...w.page, t: m, who: 'secondary' })
      ctx.emit({ hops: ['paging', 'secondary'], color: COLORS.error, tag: 'PAGE' })
      ctx.log('paging', `${at(m)} not acknowledged in ${set.escalate} min: escalating to secondary on-call`, 'err')
    }
    if (m >= w.ackAt) {
      s.waiting.splice(s.waiting.indexOf(w), 1)
      const who = w.escalateAt !== undefined ? 'secondary' : 'primary'
      s.lastAck = w.ackAt - w.page.t
      ctx.emit({ hops: [who, 'paging'], color: COLORS.hit, tag: 'ACK' })
      ctx.log('paging', `${at(m)} acknowledged by ${who} on-call after ${s.lastAck} min`, 'ok')
      if (s.inc && w.page.actionable && s.inc.acked === undefined) {
        s.inc.acked = m
        s.inc.fixAt = m + (set.runbook ? FIX_WITH_RUNBOOK : FIX_WITHOUT)
        ctx.log('app', `${at(m)} on-call ${set.runbook ? 'follows the runbook linked from the alert: fail over to the replica' : 'starts digging: no runbook on the alert'}`, 'warn')
      }
    }
  }
  if (s.inc?.fixAt === m) ctx.log('db', `${at(m)} replica promoted to primary, errors back to normal`, 'ok')

  // Keep the lists short.
  const keep = (ts: number[]) => ts.filter((t) => m - t < 120)
  s.pages = s.pages.filter((x) => m - x.t < 120)
  s.tickets = keep(s.tickets)
  s.escalations = keep(s.escalations)
  s.held = keep(s.held)

  if (outage) ctx.log('app', `${at(m)} ${Math.round(err * 100)}% of requests failing: ${cause === 'db' ? 'connection refused by the database' : 'no app server answering'}`, 'err')
  if (batchHot && phase % 10 === 1) ctx.log('db', `${at(m)} nightly batch job started: CPU 95%, queries still fast`, 'info')
}

const pctText = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`

export const alertingOnCall: Scenario<S> = {
  init: () => ({
    acc: 0,
    min: 0,
    key: '',
    t0: 0,
    history: Array(HISTORY).fill(BASE_ERR),
    err: BASE_ERR,
    cpu: 0.35,
    over: 0,
    firing: new Map(),
    groups: new Set(),
    ticketOpen: false,
    pages: [],
    waiting: [],
    tickets: [],
    escalations: [],
    held: [],
    silenceUntil: -1,
    reqAcc: { t: 0 },
    scrapeAcc: { t: 0 },
    scrapeTurn: 0,
  }),

  tick(s, ctx, dt) {
    if (!s.key) s.key = keyOf(ctx)
    s.acc += dt
    let guard = 0
    while (s.acc >= 1 && guard++ < 5) {
      s.acc -= 1
      s.min += 1
      minute(s, ctx)
    }

    // Sample traffic: shoppers' requests.
    every(s.reqAcc, 3 * Math.min(ctx.traffic, 2), dt, () => {
      if (ctx.failed.has('app')) {
        ctx.emit({ hops: ['users', 'app'], color: COLORS.request, dropAt: 1, dropTag: '502' })
        return
      }
      if (ctx.rand() < Math.max(s.err, 0)) ctx.emit({ hops: ['users', 'app', 'db'], color: COLORS.request, dropAt: 2, dropTag: '500' })
      else ctx.emit({ hops: ['users', 'app', 'db'], color: COLORS.request, back: true, backColor: COLORS.hit })
    })
    // Prometheus scrapes the app and the database.
    if (!ctx.failed.has('prometheus')) {
      every(s.scrapeAcc, 1, dt, () => {
        const target = s.scrapeTurn++ % 2 ? 'db' : 'app'
        if (ctx.failed.has(target)) ctx.emit({ hops: ['prometheus', target], color: COLORS.sync, dropAt: 1, dropTag: 'down' })
        else ctx.emit({ hops: ['prometheus', target], color: COLORS.sync, tag: 'scrape', back: true, backColor: COLORS.sync })
      })
    }
  },

  stats(s, ctx) {
    const m = s.min
    const out: Stat[] = []
    const served = 1 - s.err
    out.push({ node: 'users', label: 'Shoppers served', value: pctText(served), num: Math.round(served * 1000) / 10, tone: served > 0.995 ? 'good' : served < 0.95 ? 'bad' : 'neutral' })
    out.push({ node: 'users', label: 'Sent / s', value: Math.round(SHOPPERS * ctx.traffic).toLocaleString('en-GB'), num: SHOPPERS * ctx.traffic })
    if (!ctx.failed.has('app')) {
      out.push({ node: 'app', label: 'Error rate', value: pctText(s.err, 2), num: Math.round(s.err * 10000) / 100, tone: s.err > 0.01 ? 'bad' : s.err > BUDGET ? 'neutral' : 'good' })
      const inc = s.inc
      const detected = inc?.detected !== undefined ? `${inc.detected - inc.start} min` : inc ? 'not yet' : 'no outage'
      out.push({ node: 'app', label: 'Detected after', value: detected, num: inc?.detected !== undefined ? inc.detected - inc.start : undefined, tone: inc && inc.detected === undefined ? 'bad' : 'neutral' })
      const lasted = inc ? (inc.fixAt !== undefined && m >= inc.fixAt ? inc.fixAt : m) - inc.start : 0
      out.push({ node: 'app', label: 'Outage minutes', value: `${lasted} min`, num: lasted, tone: inc && !(inc.fixAt !== undefined && m >= inc.fixAt) ? 'bad' : 'neutral' })
    }
    if (!ctx.failed.has('db')) {
      out.push({ node: 'db', label: 'DB CPU', value: `${Math.round(s.cpu * 100)}%`, num: Math.round(s.cpu * 100), tone: s.cpu > 0.9 ? 'neutral' : 'good' })
      const up = !(s.inc && s.cpu === 0)
      out.push({ node: 'db', label: 'Primary up', value: up ? 'yes' : 'no', num: up ? 1 : 0, tone: up ? 'good' : 'bad' })
    }
    if (!ctx.failed.has('prometheus')) {
      const b = burns(s).b5
      out.push({ node: 'prometheus', label: 'Burn rate', value: `${b.toFixed(1)}x`, num: Math.round(b * 10) / 10, tone: b >= PAGE_BURN ? 'bad' : b >= 1 ? 'neutral' : 'good' })
      const days = b > 0 ? 30 / b : Infinity
      const lasts = days >= 30 ? '30+ days' : days >= 1 ? `${Math.round(days)} days` : `${Math.max(1, Math.round(days * 24))} h`
      out.push({ node: 'prometheus', label: 'Budget lasts', value: lasts, num: Math.round(Math.min(30, days) * 10) / 10, tone: days < 3 ? 'bad' : days < 30 ? 'neutral' : 'good' })
      out.push({ node: 'prometheus', label: 'Alerts firing', value: String(s.firing.size), num: s.firing.size, tone: s.firing.size ? 'bad' : 'good' })
    }
    if (!ctx.failed.has('alertmanager')) {
      out.push({ node: 'alertmanager', label: 'Held back, 30 min', value: String(within(s.held, m, 30)), num: within(s.held, m, 30) })
      out.push({ node: 'alertmanager', label: 'Grouping', value: settings(ctx).grouping ? 'by service' : 'off' })
    }
    const hour = s.pages.filter((x) => x.who === 'primary' && m - x.t < 60)
    const acted = hour.filter((x) => x.actionable).length
    out.push({ node: 'paging', label: 'Acked after', value: s.lastAck !== undefined ? `${s.lastAck} min` : 'no pages', num: s.lastAck, tone: s.lastAck !== undefined && s.lastAck > 5 ? 'bad' : 'neutral' })
    out.push({ node: 'paging', label: 'Escalated pages', value: String(within(s.escalations, m, 30)), num: within(s.escalations, m, 30), tone: within(s.escalations, m, 30) ? 'bad' : 'good' })
    const primary30 = s.pages.filter((x) => x.who === 'primary' && m - x.t < 30).length
    out.push({ node: 'primary', label: 'Pages, last 30 min', value: String(primary30), num: primary30, tone: primary30 > 3 ? 'bad' : 'neutral' })
    out.push({ node: 'primary', label: 'Pages acted on', value: hour.length ? `${Math.round((acted / hour.length) * 100)}%` : 'no pages', num: hour.length ? Math.round((acted / hour.length) * 100) : undefined, tone: hour.length && acted / hour.length < 0.5 ? 'bad' : 'good' })
    const secondary30 = s.pages.filter((x) => x.who === 'secondary' && m - x.t < 30).length
    out.push({ node: 'secondary', label: 'Pages, last 30 min', value: String(secondary30), num: secondary30, tone: secondary30 ? 'bad' : 'good' })
    out.push({ node: 'tickets', label: 'Tickets, last hour', value: String(within(s.tickets, m, 60)), num: within(s.tickets, m, 60) })
    return out
  },

  loads(s) {
    return { app: Math.min(1, s.err * 2), db: s.cpu, alertmanager: Math.min(1, s.firing.size / 11) }
  },

  config(_s, ctx) {
    const set = settings(ctx)
    const symptom =
      set.rule === 'spike'
        ? ['      - alert: CheckoutErrors', '        expr: job:errors:ratio_rate1m > 0.01', '        labels: { severity: page }']
        : set.rule === 'for'
          ? ['      - alert: CheckoutErrors', '        expr: job:errors:ratio_rate1m > 0.01', '        for: 5m', '        labels: { severity: page }']
          : [
              '      - alert: ErrorBudgetBurnFast',
              '        expr: job:errors:ratio_rate1h > (14.4 * 0.001)',
              '          and job:errors:ratio_rate5m > (14.4 * 0.001)',
              '        labels: { severity: page }',
              '      - alert: ErrorBudgetBurn',
              '        expr: job:errors:ratio_rate30m > (2 * 0.001)',
              '        labels: { severity: ticket }',
            ]
    const files: ConfigFile[] = [
      {
        node: 'prometheus',
        path: '/etc/prometheus/rules/shop.yml',
        text: [
          'groups:',
          '  - name: shop-symptoms   # what shoppers feel',
          '    rules:',
          ...symptom,
          '        annotations:',
          `          runbook_url: ${set.runbook ? 'https://runbooks.shop.example.com/checkout-errors' : '""   # none yet'}`,
          ...(set.causes === 'off'
            ? ['  # cause alerts (CPU, database, restarts): removed, left on dashboards']
            : [
                '  - name: shop-causes   # what might be behind it',
                '    rules:',
                '      - alert: DBHighCPU',
                '        expr: instance:cpu:ratio > 0.9',
                `        labels: { severity: ${set.causes} }`,
                '      - alert: DBPrimaryDown',
                '        expr: pg_up{role="primary"} == 0',
                `        labels: { severity: ${set.causes} }`,
              ]),
        ].join('\n'),
      },
      {
        node: 'alertmanager',
        path: '/etc/alertmanager/alertmanager.yml',
        text: [
          'route:',
          '  receiver: on-call-pager',
          set.grouping ? "  group_by: ['service']   # one page per service" : "  group_by: ['...']       # every alert on its own",
          '  group_wait: 30s',
          '  group_interval: 5m',
          '  repeat_interval: 4h',
          '  routes:',
          '    - matchers: [ severity="ticket" ]',
          '      receiver: ticket-queue',
          ...(set.grouping
            ? [
                'inhibit_rules:   # the database is down: hold back what depends on it',
                '  - source_matchers: [ service="db" ]',
                '    target_matchers: [ service=~"checkout|search|basket" ]',
              ]
            : []),
          'receivers:',
          '  - name: on-call-pager',
          '    pagerduty_configs: [ { routing_key: <secret> } ]',
          '  - name: ticket-queue',
          '    webhook_configs: [ { url: https://tickets.shop.example.com/hook } ]',
        ].join('\n'),
      },
      {
        node: 'paging',
        path: '/etc/paging/escalation-policy.yaml',
        text: [
          'escalation_policy: shop-on-call',
          'rules:',
          '  - notify: primary   # this week: one engineer, phone and push',
          `    escalate_after: ${set.escalate}m   # not acknowledged by then`,
          '  - notify: secondary',
          `    escalate_after: ${set.escalate}m`,
          '  - notify: engineering-manager',
          'rotation: weekly, hand-over Monday 10:00',
        ].join('\n'),
      },
    ]
    return files
  },

  onCommand(s, cmd, ctx) {
    if (cmd === 'alerts') {
      if (ctx.failed.has('alertmanager')) {
        ctx.print('amtool: error: Get "http://alertmanager:9093/api/v2/alerts": connection refused', 'err')
        return
      }
      ctx.print('Alertname                Starts At  Summary')
      if (!s.firing.size) ctx.print('# nothing firing', 'ok')
      for (const [name, f] of s.firing) ctx.print(`${name.padEnd(24)} ${at(s.min)}      severity=${f.route} service=${f.alert.service}`, f.route === 'page' ? 'err' : 'warn')
      return
    }
    if (cmd === 'silence') {
      if (ctx.failed.has('alertmanager')) {
        ctx.print('amtool: error: connection refused', 'err')
        return
      }
      s.silenceUntil = s.min + 120
      ctx.print('3f8a2c1e-7b4d-4e0a-9c6f-2d1b5e8a7c90', 'ok')
      ctx.print('# DBHighCPU silenced for 2 hours: it still fires, nobody is paged', 'info')
      return
    }
    if (cmd === 'burn') {
      if (ctx.failed.has('prometheus')) {
        ctx.print('curl: (7) Failed to connect to prometheus port 9090: Connection refused', 'err')
        return
      }
      const b = burns(s)
      ctx.print('{"status":"success","data":{"resultType":"vector","result":[')
      ctx.print(`  {"metric":{"job":"shop"},"value":[0,"${(b.b5 * BUDGET).toFixed(5)}"]}]}}`)
      ctx.print(`# 5 min error rate / 0.001 budget = burn rate ${b.b5.toFixed(1)}; last hour ${b.b60.toFixed(1)}`, b.b60 >= PAGE_BURN ? 'err' : 'info')
      return
    }
    ctx.print(`command not found: ${cmd}`, 'err')
  },
}
