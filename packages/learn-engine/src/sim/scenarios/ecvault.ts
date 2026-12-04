import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Erasure coding: k data fragments, m coding fragments ──
//
// Ceph (Erasure code, docs.ceph.com): an object is divided into K data chunks and M coding chunks; M is how many OSDs
// can be lost without losing data; raw space is (k + m) / k, 1.5 for 4+2 against 3.0 for three replicas; most pools
// need at least k + m CRUSH failure domains (hosts or racks); if unsure, choose 4+2 or 6+3. Backblaze (Vaults, 2015):
// each file is stored as 20 shards, 17 data and 3 parity, one in each of 20 Storage Pods; any 17 rebuild the file;
// overhead 17.6%. This model places fragments one per host ("spread") or two per host ("packed") and loses whole hosts.

export const EC_PROFILES: Record<string, { label: string; k: number; m: number; copies?: boolean }> = {
  '4+2': { label: 'Ceph 4+2', k: 4, m: 2 },
  '6+3': { label: 'Ceph 6+3', k: 6, m: 3 },
  '17+3': { label: 'Backblaze 17+3', k: 17, m: 3 },
  rep3: { label: '3 replicas', k: 1, m: 2, copies: true },
}
export interface EcSetup { profile: string; lost: number; placement: string }

export function ecParams(params: Params): EcSetup {
  return { profile: String(p(params, 'profile', '4+2')), lost: Number(p(params, 'lost', 2)), placement: String(p(params, 'placement', 'spread')) }
}

export function ecOutcome(s: EcSetup) {
  const prof = EC_PROFILES[s.profile] ?? EC_PROFILES['4+2']
  const n = prof.k + prof.m
  const perHost = s.placement === 'packed' ? 2 : 1
  const hosts = Math.ceil(n / perHost)
  const lostFragments = Math.min(n, s.lost * perHost)
  const left = n - lostFragments
  const readable = left >= prof.k
  return {
    prof, n, perHost, hosts, lostFragments, left, readable,
    extra: Math.round((prof.m / prof.k) * 100),
    hostsTolerated: Math.floor(prof.m / perHost),
  }
}

/** One object is written as fragments to hosts; a read then needs any k of them. */
export function ecCycle(round: number, ctx: SimContext) {
  const s = ecParams(ctx.params)
  const o = ecOutcome(s)
  ctx.emit({ hops: ['object', 'encoder'], color: COLORS.request, tag: o.prof.copies ? '3 copies' : `${o.prof.k}+${o.prof.m}` })
  ctx.emit({ hops: ['encoder', 'data'], color: COLORS.request, tag: o.prof.copies ? '1 copy' : `${o.prof.k} data`, delay: 0.3 })
  ctx.emit({ hops: ['encoder', 'parity'], color: COLORS.sync, tag: o.prof.copies ? '2 more copies' : `${o.prof.m} coding`, delay: 0.3 })
  ctx.emit({ hops: ['data', 'reader'], color: o.readable ? COLORS.hit : COLORS.miss, tag: `${o.left} of ${o.n} left`, delay: 0.9 })
  if (round % 2 === 0) ctx.log('reader', `${o.prof.label}, ${s.lost} host${s.lost === 1 ? '' : 's'} lost (${o.lostFragments} fragments): ${o.left} left, need ${o.prof.k}: ${o.readable ? 'readable' : 'data unavailable'}`, o.readable ? 'ok' : 'warn')
  return 2.4
}

export function ecStats(ctx: SimContext): Stat[] {
  const s = ecParams(ctx.params)
  const o = ecOutcome(s)
  return [
    { node: 'data', label: 'Fragments left', value: String(o.left), num: o.left },
    { node: 'reader', label: 'Data readable', value: o.readable ? 'Yes' : 'No', num: Number(o.readable), tone: o.readable ? 'good' : 'bad' },
    { node: 'encoder', label: 'Fragments needed', value: String(o.prof.k), num: o.prof.k },
    { node: 'parity', label: 'Extra storage', value: `${o.extra}%`, num: o.extra },
    { node: 'object', label: 'Hosts it survives', value: String(o.hostsTolerated), num: o.hostsTolerated },
  ]
}

export function ecConfig(ctx: SimContext): ConfigFile[] {
  const s = ecParams(ctx.params)
  const o = ecOutcome(s)
  const profile = o.prof.copies ? 'pool size=3 (replicated)' : `k=${o.prof.k}\nm=${o.prof.m}\ncrush-failure-domain=${s.placement === 'spread' ? 'host' : 'osd (two per host)'}`
  return [
    { node: 'encoder', path: 'profile', text: `${profile}\nraw space = ${o.prof.copies ? '3 x data' : `(k + m) / k = ${o.n}/${o.prof.k}`}, ${o.extra}% extra` },
    { node: 'reader', path: 'read', text: `${o.hosts} hosts, ${o.perHost} fragment${o.perHost > 1 ? 's' : ''} each\nlost ${s.lost} hosts = ${o.lostFragments} fragments\n${o.left} left, any ${o.prof.k} rebuild the object: ${o.readable ? 'readable' : 'unavailable'}` },
  ]
}
