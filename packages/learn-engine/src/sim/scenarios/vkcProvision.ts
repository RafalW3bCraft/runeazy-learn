import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Provisioning a Valkey cluster: every hash slot needs an owner before the cluster serves ──
//
// Valkey docs, CLUSTER INFO: cluster_state is ok if the node can receive queries, fail if at least one hash slot is
// unbound (no node associated), served by a node flagged FAIL, or if the majority of primaries can't be reached;
// cluster_slots_assigned "should be 16384 for the node to work properly". Cluster tutorial: the minimal cluster that
// works as expected has at least three primaries; `valkey-cli --cluster create ... --cluster-replicas 1` ends with
// "[OK] All 16384 slots covered"; cluster-require-full-coverage is yes by default, and with no "the cluster will still
// serve queries even if only requests about a subset of keys can be processed"; cluster-allow-reads-when-down is no
// by default, so a node in the fail state stops serving all traffic. CLUSTER ADDSLOTSRANGE: used to create a new
// cluster by splitting the slots among the primaries, and to fix a broken cluster where certain slots are unassigned.
// CLUSTER ADDSLOTS: a node refuses slots that are already assigned ("ERR Slot 1 is already busy").
// Valkey 8.1 source: cluster_legacy.c clusterUpdateState() sets CLUSTER_FAIL with the reason "At least one hash slot is
// not served by any available node" only when cluster_require_full_coverage is set, and also fails the cluster when
// fewer than cluster_size / 2 + 1 slot-owning primaries are reachable (cluster_size counts primaries with slots, so 0
// such primaries also means fail). cluster.c getNodeByQuery(): a command without keys (PING, CLUSTER INFO) is served
// in every state; with the cluster down and reads-when-down off a keyed command gets "-CLUSTERDOWN The cluster is
// down"; with the cluster ok, a key in an unbound slot gets "-CLUSTERDOWN Hash slot not served". valkey-cli.c
// clusterManagerCommandCreate(): slots_per_node = 16384 / primaries, so 3 primaries get 0-5460, 5461-10922 and
// 10923-16383, and the create stops at the first node whose slot assignment fails, leaving the others as they are.
//
// The story: a provider's control plane creates a 3-shard cluster for a customer. It joins the nodes with CLUSTER
// MEET, then gives each primary its range with CLUSTER ADDSLOTSRANGE, one primary at a time, then runs a ready check
// and hands the endpoint over. Here the control plane's worker stops part-way through the slot assignment.
// Simplifications, all this example's: the nodes meet before slots are assigned (valkey-cli assigns first, then
// meets); replicas, the 2 s writable delay of a primary, gossip propagation time and timings in general are left out;
// every node agrees on the slot table at once; keys are spread evenly over the 16384 slots, so the share of requests
// served equals the share of slots assigned; the "16384 slots" check assigns each missing range to the primary that
// should have had it.

export type VkprovCheck = 'ping' | 'state' | 'slots'
export interface VkprovSetup { given: number; coverage: boolean; check: VkprovCheck }

export const VKPROV_SLOTS = 16384
/** The ranges valkey-cli --cluster create gives three primaries (valkey-cli.c, slots_per_node = 16384 / 3). */
export const VKPROV_RANGES: [number, number][] = [[0, 5460], [5461, 10922], [10923, 16383]]
const count = ([a, b]: [number, number]) => b - a + 1

export function vkprovParams(params: Params): VkprovSetup {
  const check = String(p(params, 'check', 'ping'))
  return {
    given: Math.max(0, Math.min(3, Math.round(Number(p(params, 'given', 2))))),
    coverage: Boolean(p(params, 'coverage', true)),
    check: (check === 'state' || check === 'slots' ? check : 'ping') as VkprovCheck,
  }
}

export function vkprovOutcome(s: VkprovSetup) {
  // The "16384 slots" check finds the gap and assigns the missing ranges with CLUSTER ADDSLOTSRANGE.
  const repaired = s.check === 'slots' ? VKPROV_RANGES.slice(s.given) : []
  const owners = s.check === 'slots' ? 3 : s.given
  const perShard = VKPROV_RANGES.map((r, i) => (i < owners ? count(r) : 0))
  const assigned = perShard.reduce((a, b) => a + b, 0)
  const uncovered = VKPROV_SLOTS - assigned
  /** cluster_size: primaries serving at least one slot. */
  const size = owners
  // Every node is reachable here, so the quorum check (reachable < size / 2 + 1) fails only when size is 0.
  const minority = size < Math.floor(size / 2) + 1
  const notCovered = s.coverage && uncovered > 0
  const state: 'ok' | 'fail' = minority || notCovered ? 'fail' : 'ok'
  const reason = state === 'ok' ? null : minority ? 'no primary owns a slot' : 'not full coverage'
  const served = state === 'ok' ? Math.round((assigned / VKPROV_SLOTS) * 1000) / 10 : 0
  const reply = state === 'fail' ? 'The cluster is down' : uncovered > 0 ? 'Hash slot not served' : 'none'
  const handedOver = s.check === 'ping' ? true : state === 'ok'
  return {
    perShard,
    assigned,
    uncovered,
    size,
    state,
    reason,
    served,
    reply,
    handedOver,
    status: handedOver ? 'available' : 'creating',
    broken: handedOver && served < 100,
    repaired: repaired.map(([a, b]) => `${a}-${b}`),
    missing: VKPROV_RANGES.slice(owners).map(([a, b]) => `${a}-${b}`),
  }
}

type Step = (ctx: SimContext) => void
const SHARDS = ['s1', 's2', 's3']
const CHECK_LABEL: Record<VkprovCheck, string> = { ping: 'every node answers PING', state: 'cluster_state:ok', slots: 'cluster_slots_assigned:16384' }

function vkprovSteps(s: VkprovSetup): Step[] {
  const o = vkprovOutcome(s)
  const meet: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'ctl'], color: COLORS.request, tag: 'create cache: 3 shards' })
    for (const [i, id] of SHARDS.entries()) {
      if (i > 0) ctx.emit({ hops: ['ctl', id], color: COLORS.sync, tag: 'CLUSTER MEET shard 1', delay: 0.3 * i, back: true, backColor: COLORS.hit, backTag: 'OK' })
    }
    ctx.log('ctl', 'create cache-7f3a: 3 primaries, cluster-enabled yes', 'info')
    ctx.log('ctl', 'CLUSTER MEET: shard 2 and shard 3 join shard 1', 'info')
    ctx.log('s1', `cluster_state:fail  cluster_slots_assigned:0  (no slots yet)`, 'warn')
  }
  const assign: Step = (ctx) => {
    for (const [i, id] of SHARDS.entries()) {
      const [a, b] = VKPROV_RANGES[i]
      if (i < s.given) {
        ctx.emit({ hops: ['ctl', id], color: COLORS.request, tag: `ADDSLOTSRANGE ${a} ${b}`, delay: 0.4 * i, back: true, backColor: COLORS.hit, backTag: 'OK' })
        ctx.log(id, `CLUSTER ADDSLOTSRANGE ${a} ${b}: OK (${b - a + 1} slots)`, 'ok')
      }
    }
    if (s.given < 3) {
      ctx.emit({ hops: ['ctl', SHARDS[s.given]], color: COLORS.request, tag: 'worker stopped', dropAt: 0.5, dropTag: 'never sent', delay: 0.4 * s.given })
      ctx.log('ctl', `worker restarted after shard ${s.given}: slots ${o.missing.join(', ')} never assigned`, 'err')
    }
  }
  const check: Step = (ctx) => {
    ctx.emit({ hops: ['ctl', 's1'], color: COLORS.request, tag: s.check === 'ping' ? 'PING' : 'CLUSTER INFO', back: true, backColor: COLORS.hit, backTag: s.check === 'ping' ? 'PONG' : `cluster_state:${s.check === 'slots' && o.repaired.length ? 'fail' : o.state}` })
    ctx.log('ctl', `ready check: ${CHECK_LABEL[s.check]}`, 'info')
    if (o.repaired.length) {
      for (const r of o.repaired) {
        const i = VKPROV_RANGES.findIndex(([a, b]) => `${a}-${b}` === r)
        ctx.emit({ hops: ['ctl', SHARDS[i]], color: COLORS.request, tag: `ADDSLOTSRANGE ${r.replace('-', ' ')}`, delay: 0.6, back: true, backColor: COLORS.hit, backTag: 'OK' })
        ctx.log(SHARDS[i], `CLUSTER ADDSLOTSRANGE ${r.replace('-', ' ')}: OK (gap filled)`, 'ok')
      }
      ctx.log('ctl', 'cluster_slots_assigned:16384, cluster_state:ok', 'ok')
    } else if (o.state === 'fail') {
      ctx.log('s1', 'Cluster is currently down: ' + (o.reason === 'not full coverage'
        ? "At least one hash slot is not served by any available node. Please check the 'cluster-require-full-coverage' configuration."
        : 'I am part of a minority partition.'), 'err')
    } else if (o.uncovered) ctx.log('s1', `cluster_state:ok  cluster_slots_assigned:${o.assigned}`, 'warn')
    else ctx.log('s1', 'cluster_state:ok  cluster_slots_assigned:16384', 'ok')
  }
  const handover: Step = (ctx) => {
    if (o.handedOver) {
      ctx.emit({ hops: ['ctl', 'app'], color: COLORS.hit, tag: 'available: endpoint' })
      ctx.log('ctl', `status available: endpoint handed to the customer${o.broken ? ' (check passed, cluster not whole)' : ''}`, o.broken ? 'warn' : 'ok')
    } else {
      ctx.emit({ hops: ['ctl', 'app'], color: COLORS.miss, tag: 'still creating' })
      ctx.log('ctl', 'status creating: ready check failed, endpoint held back', 'warn')
    }
  }
  const traffic: Step = (ctx) => {
    if (!o.handedOver) {
      ctx.log('app', 'no endpoint yet: the customer waits', 'warn')
      return
    }
    const keys = [['s1', 'hello', 'slot 866'], ['s2', 'cart:3', 'slot 9678'], ['s3', 'foo', 'slot 12182']]
    for (const [i, [id, key]] of keys.entries()) {
      const owned = o.perShard[i] > 0
      if (o.state === 'fail') ctx.emit({ hops: ['app', id], color: COLORS.request, tag: `GET ${key}`, delay: 0.3 * i, back: true, backColor: COLORS.error, backTag: 'CLUSTERDOWN' })
      else if (!owned) ctx.emit({ hops: ['app', id], color: COLORS.request, tag: `GET ${key}`, delay: 0.3 * i, back: true, backColor: COLORS.error, backTag: 'Hash slot not served' })
      else ctx.emit({ hops: ['app', id], color: COLORS.request, tag: `GET ${key}`, delay: 0.3 * i, back: true, backColor: COLORS.hit })
    }
    if (o.state === 'fail') ctx.log('app', '-CLUSTERDOWN The cluster is down (every key)', 'err')
    else if (o.uncovered) ctx.log('app', `-CLUSTERDOWN Hash slot not served for keys in ${o.missing.join(', ')}`, 'err')
    else ctx.log('app', 'every key served', 'ok')
  }
  return [meet, assign, check, handover, traffic, () => {}]
}

/** One step of the create, the check and the first traffic per cycle, then a pause before it repeats. */
export function vkprovCycle(round: number, ctx: SimContext) {
  const steps = vkprovSteps(vkprovParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkprovStats(ctx: SimContext): Stat[] {
  const s = vkprovParams(ctx.params)
  const o = vkprovOutcome(s)
  return [
    { node: 'app', label: 'Requests served', value: `${o.served} %`, num: o.served, tone: o.served === 100 ? 'good' : o.served ? 'neutral' : 'bad' },
    { node: 'app', label: 'CLUSTERDOWN reply', value: o.reply, tone: o.reply === 'none' ? 'good' : 'bad' },
    { node: 'ctl', label: 'Create status', value: o.status, tone: o.broken ? 'bad' : o.handedOver ? 'good' : 'neutral', failure: o.broken ? 'Endpoint handed over before every slot was assigned' : undefined },
    { node: 'ctl', label: 'cluster_state', value: o.state, tone: o.state === 'ok' ? 'good' : 'bad' },
    { node: 'ctl', label: 'cluster_slots_assigned', value: String(o.assigned), num: o.assigned, tone: o.uncovered ? 'bad' : 'good' },
    { node: 'ctl', label: 'Uncovered slots', value: String(o.uncovered), num: o.uncovered, tone: o.uncovered ? 'bad' : 'good' },
    ...SHARDS.map((id, i): Stat => ({ node: id, label: `Shard ${i + 1} slots`, value: String(o.perShard[i]), num: o.perShard[i], tone: o.perShard[i] ? 'good' : 'bad' })),
  ]
}

export function vkprovConfig(ctx: SimContext): ConfigFile[] {
  const s = vkprovParams(ctx.params)
  const o = vkprovOutcome(s)
  return [
    {
      node: 's1',
      path: 'valkey.conf (every node)',
      text: [
        'cluster-enabled yes',
        'cluster-config-file nodes.conf',
        `cluster-require-full-coverage ${s.coverage ? 'yes' : 'no'}${s.coverage ? '   # the default' : ''}`,
        'cluster-allow-reads-when-down no   # the default',
      ].join('\n'),
    },
    {
      node: 'ctl',
      path: 'CLUSTER INFO (on shard 1)',
      text: [
        `cluster_state:${o.state}`,
        `cluster_slots_assigned:${o.assigned}`,
        `cluster_slots_ok:${o.assigned}`,
        'cluster_slots_fail:0',
        `cluster_size:${o.size}`,
      ].join('\n'),
    },
    {
      node: 'ctl',
      path: 'this example',
      text: [
        'plan: 0-5460 to shard 1, 5461-10922 to shard 2, 10923-16383 to shard 3',
        s.given < 3 ? `the worker stopped after ${s.given} of 3 ADDSLOTSRANGE calls` : 'all 3 ADDSLOTSRANGE calls ran',
        o.repaired.length ? `ready check assigned the missing ${o.repaired.join(', ')}` : `ready check: ${CHECK_LABEL[s.check]}`,
        'keys spread evenly over the slots: requests served = slots assigned / 16384',
      ].join('\n'),
    },
  ]
}
