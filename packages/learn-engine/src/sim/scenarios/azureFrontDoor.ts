import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Front Door: choosing an origin in an origin group ──
//
// Microsoft Learn, "Traffic routing methods for origins": for each request an edge location (1) keeps the origins
// that are enabled and healthy by health probe, (2) of those keeps the top priority (1 is highest; priority is 1 to
// 5), (3) keeps the origins whose probe latency from that Front Door environment is within the origin group's
// latency sensitivity of the closest origin (the default sensitivity is 0 ms, so only the fastest origins get
// traffic and weights matter only for equal latencies), and (4) splits requests among the rest by weight (1 to
// 1,000, default 50). "Health probes": an origin is healthy if at least x of the last n probe responses are healthy
// (SuccessfulSamplesRequired x, SampleSize n); only 200 OK counts as healthy; latency is measured from just before
// the probe is sent to the last byte of the response; if every origin in a group fails its probes, Front Door routes
// round robin across all of them. "Origins and origin groups": the worked example of a 30-second interval, sample
// size 5 and 3 successful samples (the last 5 samples over 150 seconds), and about 200 probes a minute per origin
// with a 30-second interval and 100 Front Door POPs.
//
// This example's numbers: 600 requests a second reach one European edge location; the origin group has West Europe
// (priority 1, weight 30, 15 ms), North Europe (priority 1, weight 70, 30 ms) and East US (priority 2, weight 50,
// 90 ms), with sample size 5 and 3 successful samples required. Simplifications: one edge location and steady probe
// latencies; an origin within exactly the sensitivity counts as in range; a failed origin answers probes and
// requests with errors (no best-effort retry to another origin, which Front Door attempts when a TCP connection
// fails) and is marked unhealthy once fewer than x of the last n samples succeed, counted from just after a
// successful probe, so (n - x + 1) intervals; it is healthy again after x successful probes; probe volume uses the
// documented 100 POPs, an upper estimate because Front Door probes less from edge locations without user traffic;
// weights are followed exactly (Microsoft notes they can look skewed at very low request rates); session affinity,
// caching and the rules engine are left out.

export type AfdOriginId = 'weu' | 'neu' | 'eus'
export interface AfdSetup { sens: number; fail: string; interval: number }
export interface AfdOrigin { id: AfdOriginId; name: string; priority: number; weight: number; latency: number }

export const AFD_RATE = 600
export const AFD_SAMPLE_SIZE = 5
export const AFD_SUCCESSFUL_SAMPLES = 3
export const AFD_POPS = 100
export const AFD_ORIGINS: AfdOrigin[] = [
  { id: 'weu', name: 'West Europe', priority: 1, weight: 30, latency: 15 },
  { id: 'neu', name: 'North Europe', priority: 1, weight: 70, latency: 30 },
  { id: 'eus', name: 'East US', priority: 2, weight: 50, latency: 90 },
]
/** Which origins stop answering probes and requests with 200 OK. */
export const AFD_FAILED: Record<string, AfdOriginId[]> = { none: [], weu: ['weu'], europe: ['weu', 'neu'], all: ['weu', 'neu', 'eus'] }

export function afdParams(params: Params): AfdSetup {
  return { sens: Number(p(params, 'sens', 0)), fail: String(p(params, 'fail', 'none')), interval: Number(p(params, 'interval', 30)) }
}

/** Front Door's four steps: healthy, top priority, within the latency sensitivity, then split by weight. */
export function afdSelect(sens: number, failed: readonly AfdOriginId[]) {
  const healthy = AFD_ORIGINS.filter((o) => !failed.includes(o.id))
  const share: Record<AfdOriginId, number> = { weu: 0, neu: 0, eus: 0 }
  if (!healthy.length) {
    for (const o of AFD_ORIGINS) share[o.id] = 100 / AFD_ORIGINS.length
    return { healthy, top: 0, fastest: 0, selected: AFD_ORIGINS, share, allDown: true }
  }
  const top = Math.min(...healthy.map((o) => o.priority))
  const byPriority = healthy.filter((o) => o.priority === top)
  const fastest = Math.min(...byPriority.map((o) => o.latency))
  const selected = byPriority.filter((o) => o.latency <= fastest + sens)
  const total = selected.reduce((sum, o) => sum + o.weight, 0)
  for (const o of selected) share[o.id] = (o.weight * 100) / total
  return { healthy, top, fastest, selected, share, allDown: false }
}

export function afdOutcome(s: AfdSetup) {
  const failed = AFD_FAILED[s.fail] ?? []
  const before = afdSelect(s.sens, [])
  const after = afdSelect(s.sens, failed)
  const detect = failed.length ? (AFD_SAMPLE_SIZE - AFD_SUCCESSFUL_SAMPLES + 1) * s.interval : 0
  const failingShare = failed.reduce((sum, id) => sum + before.share[id], 0)
  return {
    failed: failed.length,
    selected: after.selected.map((o) => o.name),
    allDown: after.allDown,
    weu: Math.round(after.share.weu),
    neu: Math.round(after.share.neu),
    eus: Math.round(after.share.eus),
    beforeWeu: Math.round(before.share.weu),
    beforeNeu: Math.round(before.share.neu),
    range: after.allDown ? 0 : after.fastest + s.sens,
    detect,
    recover: AFD_SUCCESSFUL_SAMPLES * s.interval,
    window: AFD_SAMPLE_SIZE * s.interval,
    errorsBefore: Math.round((AFD_RATE * failingShare * detect) / 100),
    errorRate: after.allDown ? 100 : 0,
    probes: Math.round((AFD_POPS * 60) / s.interval),
  }
}

const pct = (n: number) => `${n}%`

/** Each cycle: a second of traffic, a round of probes and, if origins fail, their removal and the traffic after. */
export function afdCycle(round: number, ctx: SimContext) {
  const s = afdParams(ctx.params)
  const o = afdOutcome(s)
  const failedIds = AFD_FAILED[s.fail] ?? []
  const turn = round % (o.failed ? 5 : 3)
  if (turn === (o.failed ? 4 : 2)) return 1.4
  const after = o.failed > 0 && turn >= 2
  const state = after ? o : afdOutcome({ ...s, fail: 'none' })
  const traffic = () => {
    ctx.emit({ hops: ['users', 'frontdoor'], color: COLORS.request, tag: `${AFD_RATE}/s` })
    AFD_ORIGINS.forEach((origin, i) => {
      const share = state[origin.id]
      if (!share) return
      const bad = state.allDown
      ctx.emit({ hops: ['frontdoor', origin.id], color: COLORS.request, tag: `${Math.round((AFD_RATE * share) / 100)}/s`, back: true, backColor: bad ? COLORS.error : COLORS.hit, delay: 0.4 + i * 0.1 })
    })
  }
  if (turn === 0) {
    traffic()
    ctx.log('frontdoor', `priority ${state.allDown ? 'ignored' : 1}, within ${s.sens} ms of the fastest: ${state.selected.join(', ')} (${AFD_ORIGINS.filter((x) => state[x.id]).map((x) => `${x.name} ${state[x.id]}%`).join(', ')})`, 'ok')
  } else if (turn === 1) {
    AFD_ORIGINS.forEach((origin, i) => {
      const down = failedIds.includes(origin.id)
      ctx.emit({ hops: ['frontdoor', origin.id], color: COLORS.sync, tag: 'HEAD probe', back: !down, backColor: COLORS.hit, delay: i * 0.15 })
      if (down) ctx.emit({ hops: [origin.id, 'frontdoor'], color: COLORS.error, tag: '503, not 200 OK', reply: true, delay: 0.7 + i * 0.15 })
    })
    if (o.failed) ctx.log('frontdoor', `${failedIds.map((id) => AFD_ORIGINS.find((x) => x.id === id)!.name).join(' and ')} failing probes; still healthy while ${AFD_SUCCESSFUL_SAMPLES} of the last ${AFD_SAMPLE_SIZE} samples succeed`, 'warn')
    else ctx.log('frontdoor', `probes every ${s.interval} s: ${AFD_ORIGINS.map((x) => `${x.name} ${x.latency} ms`).join(', ')}`, 'info')
  } else if (turn === 2) {
    for (const id of failedIds) ctx.emit({ hops: [id, 'frontdoor'], color: COLORS.error, tag: `${AFD_SAMPLE_SIZE - AFD_SUCCESSFUL_SAMPLES + 1} probes failed`, reply: true })
    ctx.log('frontdoor', `unhealthy after ${o.detect} s (${AFD_SAMPLE_SIZE - AFD_SUCCESSFUL_SAMPLES + 1} failed probes, ${s.interval} s apart): ${o.errorsBefore} requests got errors first`, 'err')
    if (o.allDown) ctx.log('frontdoor', 'every origin is unhealthy: Front Door sends requests round robin to all of them', 'err')
  } else {
    traffic()
    ctx.log('frontdoor', o.allDown ? 'all origins unhealthy: round robin, every request fails' : `now ${o.selected.join(', ')} (${AFD_ORIGINS.filter((x) => o[x.id]).map((x) => `${x.name} ${o[x.id]}%`).join(', ')})`, o.allDown ? 'err' : 'ok')
  }
  return 1.3
}

export function afdStats(ctx: SimContext): Stat[] {
  const s = afdParams(ctx.params)
  const o = afdOutcome(s)
  return [
    { node: 'weu', label: 'West Europe share', value: pct(o.weu), num: o.weu },
    { node: 'weu', label: 'West Europe latency', value: '15 ms', num: 15 },
    { node: 'neu', label: 'North Europe share', value: pct(o.neu), num: o.neu },
    { node: 'neu', label: 'North Europe latency', value: '30 ms', num: 30 },
    { node: 'eus', label: 'East US share', value: pct(o.eus), num: o.eus },
    { node: 'eus', label: 'East US latency', value: '90 ms', num: 90 },
    { node: 'frontdoor', label: 'Unhealthy after', value: `${o.detect} s`, num: o.detect, tone: o.detect ? 'bad' : 'good' },
    { node: 'frontdoor', label: 'Errors before failover', value: String(o.errorsBefore), num: o.errorsBefore, tone: o.errorsBefore ? 'bad' : 'good' },
    { node: 'frontdoor', label: 'Probes per origin', value: `${o.probes}/min`, num: o.probes },
    { node: 'users', label: 'Requests', value: `${AFD_RATE}/s`, num: AFD_RATE },
    { node: 'users', label: 'Error rate after failover', value: pct(o.errorRate), num: o.errorRate, tone: o.errorRate ? 'bad' : 'good' },
  ]
}

export function afdConfig(ctx: SimContext): ConfigFile[] {
  const s = afdParams(ctx.params)
  const o = afdOutcome(s)
  return [
    { node: 'frontdoor', path: 'origin group: health probe and load balancing', text: `probeIntervalInSeconds: ${s.interval}\nsampleSize: ${AFD_SAMPLE_SIZE}\nsuccessfulSamplesRequired: ${AFD_SUCCESSFUL_SAMPLES}\nadditionalLatencyInMilliseconds: ${s.sens}\n-> unhealthy after ${o.detect || (AFD_SAMPLE_SIZE - AFD_SUCCESSFUL_SAMPLES + 1) * s.interval} s, healthy after ${o.recover} s` },
    { node: 'weu', path: 'origins (this example)', text: AFD_ORIGINS.map((x) => `${x.name.padEnd(13)} priority ${x.priority}  weight ${String(x.weight).padStart(2)}  ${x.latency} ms`).join('\n') + `\nselected: ${o.selected.join(', ')}${o.allDown ? ' (all unhealthy: round robin)' : `\nrange: ${o.range} ms`}` },
  ]
}
