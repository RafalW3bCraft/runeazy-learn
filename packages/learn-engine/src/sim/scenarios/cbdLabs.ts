import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Labs on demand: a class arrives, user placeholders buy time for a new node, the idle culler frees seats ──
//
// Zero to JupyterHub (z2jh.jupyter.org, "Optimizations" and the configuration reference, read 2026-12-07): a Cluster
// Autoscaler adds a node only when a pod does not fit, "but at that point users are already waiting". User
// placeholders are pods with the same resource requests as a user pod and a lower priority
// (scheduling.podPriority.userPlaceholderPriority -10); a real user evicts one, the evicted placeholder goes Pending
// and that makes the autoscaler add a node ahead of the users. With three placeholders, "real users will only need to
// wait for a scale up if more than three users arrive in an interval of time less than it takes to make a node ready
// for use". scheduling.userPlaceholder.replicas defaults to 0; cull.timeout 3600, cull.every 600, cull.maxAge 0.
// A large image not yet on a new node can add 5 to 10 minutes; the continuous image puller pulls it when a node joins.
// MinRK, "Planning placeholders with jupyterhub helm chart 0.8 (tested on mybinder.org)", Jupyter forum, 2018:
// ~100 users per node, ~100 launches per 10 minutes, a new node ready in slightly over 2 minutes, so
// 2 minutes x 100 launches / 10 minutes = 20 placeholders; they then tried 25.
// jupyterhub-idle-culler README: --timeout is the idle timeout in seconds; --cull-every the check interval; JupyterHub's
// last_activity is updated only every 5 minutes, so the timeout should be greater than that plus the 30 s ping.
// mybinder.org (usage guidelines; mybinder.org-deploy main, mybinder/values.yaml): sessions idle for more than
// 10 minutes are shut down; cull timeout 600, every 660, maxAge 21600 (6 hours).
//
// The story, all this example's: 50 learners are working when a class starts; 40 servers from the morning class were
// left running when their learners closed the tab 30 minutes ago; the class's learners arrive evenly over 5 minutes.
// Simplifications: a node holds 100 user servers and nothing else; a new node is ready exactly 120 s after the
// autoscaler asks, image pulls and the autoscaler's scan interval included; a server on a node with room starts at
// once; a culled server frees its seat at the first check after the timeout, so it is gone after timeout + every at
// worst; the autoscaler never removes a node during the class; one image, already pulled on every node.

export const LAB_SEATS = 100
export const LAB_NODE_READY_S = 120
export const LAB_WINDOW_S = 300
export const LAB_ACTIVE = 50
export const LAB_ABANDONED = 40
export const LAB_ABANDONED_MIN = 30
export const LAB_CULL_EVERY_MIN = 10

export type LabCull = '10' | '60' | 'off'
export interface LabSetup { placeholders: number; learners: number; cull: LabCull }

export function cblabsParams(params: Params): LabSetup {
  const c = String(p(params, 'cull', '60'))
  return {
    placeholders: Number(p(params, 'placeholders', 0)),
    learners: Number(p(params, 'learners', 60)),
    cull: (c === '10' || c === 'off' ? c : '60') as LabCull,
  }
}

/** Minutes until an idle server is gone at worst: the timeout, plus up to one check interval. */
export function cullWorstMin(cull: LabCull): number | null {
  return cull === 'off' ? null : Number(cull) + LAB_CULL_EVERY_MIN
}

export function cblabsOutcome(s: LabSetup) {
  const worst = cullWorstMin(s.cull)
  const culled = worst !== null && worst <= LAB_ABANDONED_MIN ? LAB_ABANDONED : 0
  const held = LAB_ABANDONED - culled
  const used = LAB_ACTIVE + held
  // Before the class the autoscaler has made room for every pod, placeholders included.
  const nodesBefore = Math.max(1, Math.ceil((used + s.placeholders) / LAB_SEATS))
  let free = nodesBefore * LAB_SEATS - used - s.placeholders
  const freeAtStart = free
  let running = s.placeholders
  let pendingHolders = 0
  const waiting: number[] = []
  const coming: number[] = []
  let added = 0
  let evicted = 0
  let waited = 0
  let longest = 0
  let firstAsk: number | null = null
  const landNodes = (t: number) => {
    while (coming.length && coming[0] <= t) {
      const at = coming.shift()!
      let seats = LAB_SEATS
      while (seats > 0 && waiting.length) {
        const arrived = waiting.shift()!
        longest = Math.max(longest, at - arrived)
        seats--
      }
      const back = Math.min(seats, pendingHolders)
      pendingHolders -= back
      running += back
      seats -= back
      free += seats
    }
  }
  const ask = (t: number) => {
    const pending = pendingHolders + waiting.length
    while (coming.length * LAB_SEATS < pending) {
      coming.push(t + LAB_NODE_READY_S)
      added++
      if (firstAsk === null) firstAsk = t
    }
  }
  for (let i = 0; i < s.learners; i++) {
    const t = (LAB_WINDOW_S * i) / s.learners
    landNodes(t)
    if (free > 0) free--
    else if (running > 0) { running--; pendingHolders++; evicted++ }
    else { waiting.push(t); waited++ }
    ask(t)
  }
  landNodes(Infinity)
  return {
    ...s,
    culled,
    held,
    used,
    nodesBefore,
    freeAtStart,
    added,
    nodesAfter: nodesBefore + added,
    evicted,
    waited,
    longest: Math.round(longest),
    firstAsk: firstAsk === null ? null : Math.round(firstAsk),
    worst,
    perMinute: s.learners / (LAB_WINDOW_S / 60),
    /** The placeholders MinRK's rule asks for: arrivals during the time a node takes to be ready. */
    rule: Math.ceil((s.learners / LAB_WINDOW_S) * LAB_NODE_READY_S),
  }
}

const cullName: Record<LabCull, string> = { '10': '10 min', '60': '60 min', off: 'off' }

type Step = (ctx: SimContext) => void

function cblabsSteps(s: LabSetup): Step[] {
  const o = cblabsOutcome(s)
  const before: Step = (ctx) => {
    ctx.emit({ hops: ['hub', 'nodes'], color: COLORS.sync, tag: 'GET /users: last_activity' })
    if (o.culled) {
      ctx.emit({ hops: ['hub', 'nodes'], color: COLORS.miss, tag: `stop ${o.culled} idle servers`, delay: 0.5 })
      ctx.log('hub', `idle culler: ${o.culled} servers idle for ${LAB_ABANDONED_MIN} min > ${s.cull} min: stopped`, 'ok')
    } else {
      ctx.log('hub', s.cull === 'off' ? 'idle culler off: nothing is stopped' : `idle culler: ${LAB_ABANDONED} servers idle ${LAB_ABANDONED_MIN} min, timeout ${s.cull} min: kept`, 'warn')
    }
    ctx.log('nodes', `${o.nodesBefore} node${o.nodesBefore > 1 ? 's' : ''}: ${LAB_ACTIVE} working, ${o.held} idle, ${s.placeholders} placeholders, ${o.freeAtStart} free seats`, 'info')
  }
  const arrive: Step = (ctx) => {
    ctx.emit({ hops: ['learners', 'hub'], color: COLORS.request, tag: `${s.learners} learners in 5 min` })
    ctx.emit({ hops: ['hub', 'nodes'], color: COLORS.hit, tag: `${Math.min(s.learners, o.freeAtStart)} start at once`, delay: 0.4 })
    ctx.log('learners', `the class arrives: ${o.perMinute} learners a minute`, 'info')
  }
  const evict: Step = (ctx) => {
    if (o.evicted) {
      ctx.emit({ hops: ['nodes', 'holders'], color: COLORS.miss, tag: `${o.evicted} placeholders evicted` })
      ctx.emit({ hops: ['holders', 'newnode'], color: COLORS.sync, tag: 'Pending: ask for a node', delay: 0.5 })
      ctx.log('holders', `${o.evicted} placeholders preempted by real users; Pending pods trigger a scale-up`, 'ok')
    } else if (o.added) {
      ctx.emit({ hops: ['hub', 'newnode'], color: COLORS.sync, tag: 'user pod Pending' })
      ctx.log('holders', s.placeholders ? 'no placeholder had to move' : 'no placeholders: the first learner who does not fit asks for the node', 'warn')
    } else {
      ctx.log('holders', 'every learner fitted on the running nodes', 'ok')
    }
  }
  const wait: Step = (ctx) => {
    if (o.waited) {
      ctx.emit({ hops: ['learners', 'hub'], color: COLORS.request, tag: 'Your server is starting up', dropAt: 1, dropTag: `waiting up to ${o.longest} s` })
      ctx.log('learners', `${o.waited} learners wait for a node; the longest waits ${o.longest} s`, 'err')
    } else {
      ctx.emit({ hops: ['learners', 'hub'], color: COLORS.request, tag: 'open the lab', back: true, backColor: COLORS.hit, backTag: 'ready' })
      ctx.log('learners', 'nobody waited for a node', 'ok')
    }
  }
  const land: Step = (ctx) => {
    if (o.added) {
      ctx.emit({ hops: ['newnode', 'hub'], color: COLORS.hit, tag: `${o.added} node${o.added > 1 ? 's' : ''} Ready after ${LAB_NODE_READY_S} s` })
      if (o.evicted) ctx.emit({ hops: ['newnode', 'holders'], color: COLORS.sync, tag: 'placeholders scheduled again', delay: 0.4 })
      ctx.log('newnode', `cluster autoscaler: ${o.added} node${o.added > 1 ? 's' : ''} added; ${o.nodesAfter} in all`, 'info')
    } else {
      ctx.log('newnode', 'no node needed', 'ok')
    }
  }
  return [before, arrive, evict, wait, land, () => {}]
}

/** One step of the class per cycle, then a pause before it repeats. */
export function cblabsCycle(round: number, ctx: SimContext) {
  const steps = cblabsSteps(cblabsParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function cblabsStats(ctx: SimContext): Stat[] {
  const s = cblabsParams(ctx.params)
  const o = cblabsOutcome(s)
  return [
    { node: 'learners', label: 'Learners who waited', value: String(o.waited), num: o.waited, tone: o.waited ? 'bad' : 'good' },
    { node: 'learners', label: 'Longest wait', value: `${o.longest} s`, num: o.longest, tone: o.longest ? 'bad' : 'good' },
    { node: 'hub', label: 'Idle servers culled', value: String(o.culled), num: o.culled },
    { node: 'hub', label: 'Idle server gone after', value: o.worst === null ? 'never' : `${o.worst} min at worst` },
    { node: 'nodes', label: 'Seats held by idle servers', value: String(o.held), num: o.held, tone: o.held ? 'bad' : 'good' },
    { node: 'nodes', label: 'Free seats at class start', value: String(o.freeAtStart), num: o.freeAtStart },
    { node: 'holders', label: 'Seats held by placeholders', value: String(s.placeholders), num: s.placeholders },
    { node: 'holders', label: 'Placeholders evicted', value: String(o.evicted), num: o.evicted },
    { node: 'newnode', label: 'Nodes added in class', value: String(o.added), num: o.added },
    { node: 'newnode', label: 'Nodes in the end', value: String(o.nodesAfter), num: o.nodesAfter },
  ]
}

export function cblabsConfig(ctx: SimContext): ConfigFile[] {
  const s = cblabsParams(ctx.params)
  const o = cblabsOutcome(s)
  return [{
    node: 'hub',
    path: 'config.yaml (Zero to JupyterHub)',
    text: [
      'scheduling:',
      '  podPriority:',
      `    enabled: ${s.placeholders > 0}`,
      '  userPlaceholder:',
      `    replicas: ${s.placeholders}`,
      'cull:',
      `  enabled: ${s.cull !== 'off'}`,
      ...(s.cull === 'off' ? [] : [`  timeout: ${Number(s.cull) * 60}`, `  every: ${LAB_CULL_EVERY_MIN * 60}`]),
    ].join('\n'),
  }, {
    node: 'learners',
    path: 'this example',
    text: [
      `${s.learners} learners arrive over 5 min: ${o.perMinute} a minute`,
      `${LAB_ACTIVE} already working, ${LAB_ABANDONED} servers left idle ${LAB_ABANDONED_MIN} min ago`,
      `idle culler ${cullName[s.cull]}: ${o.culled} culled, ${o.held} still hold seats`,
      `${LAB_SEATS} servers per node; a new node is ready after ${LAB_NODE_READY_S} s`,
      `placeholders for ${LAB_NODE_READY_S} s of arrivals: ${o.rule}`,
      `${o.waited} learners waited, the longest ${o.longest} s`,
    ].join('\n'),
  }]
}
