import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Azure Blob Storage access tiers: online or offline, rehydration and early deletion ──
//
// Microsoft Learn (Access tiers for blob data; Blob rehydration from the archive tier; Lifecycle management policy
// structure and examples), read 2026-12-05: Hot, Cool and Cold are online tiers with a time to first byte of
// milliseconds; Archive is an offline tier with latency of hours. An archived blob cannot be read or modified until it
// is rehydrated to an online tier with Set Blob Tier or Copy Blob. Standard priority may take up to 15 hours for objects
// under 10 GB; High priority may complete in under one hour for objects under 10 GB. Cool, Cold and Archive have minimum
// retention periods of 30, 90 and 180 days; a blob deleted, overwritten or moved to another tier sooner is charged an
// early deletion fee for the remaining days, prorated. Changing an archived blob's tier with Set Blob Tier counts as a
// move out of Archive; Copy Blob leaves the source in Archive, so no early deletion fee, but two blobs are stored.
// Rehydrating does not change the last modified time, so a tierToArchive rule on daysAfterModificationGreaterThan
// without daysAfterLastTierChangeGreaterThan can move a rehydrated blob straight back to Archive. A copy is a new blob
// with a new last modified time. Lifecycle policies run once a day and cannot rehydrate.
//
// This example: an invoice app keeps one scanned invoice per blob (a few MB, far under 10 GB). A lifecycle rule moves
// blobs by days since last modification, and an auditor asks for one invoice on the day you set. The model reports the
// tier the blob is in on that day, how long until its first byte can be read, the early deletion days charged and
// whether the next policy run archives it again. Simplifications: a blob is taken to change tier on the first day its age
// exceeds the rule's threshold (real runs are daily and a new or changed policy takes up to 24 hours to start); the
// rehydration waits are the documented upper bound for Standard and the documented typical figure for High, not
// measurements; the target tier for rehydration is Hot; the account-wide 10 GiB an hour limit for priority retrieval,
// soft delete, prices, transaction and data retrieval charges are left out.

export interface AzblobSetup { policy: string; day: number; rehydrate: string }

export const AZBLOB_MIN: Record<string, number> = { Hot: 0, Cool: 30, Cold: 90, Archive: 180 }
export const AZBLOB_WAIT: Record<string, number> = { standard: 15, high: 1 }
/** Lifecycle rules: each step moves a blob to a tier once its days since modification exceed the threshold. */
export const AZBLOB_POLICIES: Record<string, { name: string; steps: [number, string][] }> = {
  none: { name: 'No rule (Hot)', steps: [] },
  cool: { name: 'Cool after 30 days', steps: [[30, 'Cool']] },
  cold: { name: 'Cool 30, Cold 90', steps: [[30, 'Cool'], [90, 'Cold']] },
  archive: { name: 'Cool 30, Archive 90', steps: [[30, 'Cool'], [90, 'Archive']] },
}
export const AZBLOB_REHYDRATE: Record<string, { op: string; priority: string }> = {
  'tier-standard': { op: 'Set Blob Tier', priority: 'standard' },
  'tier-high': { op: 'Set Blob Tier', priority: 'high' },
  'copy-standard': { op: 'Copy Blob', priority: 'standard' },
  'copy-high': { op: 'Copy Blob', priority: 'high' },
}

export function azblobParams(params: Params): AzblobSetup {
  const policy = String(p(params, 'policy', 'archive'))
  const rehydrate = String(p(params, 'rehydrate', 'tier-standard'))
  return {
    policy: AZBLOB_POLICIES[policy] ? policy : 'archive',
    day: Number(p(params, 'day', 120)),
    rehydrate: AZBLOB_REHYDRATE[rehydrate] ? rehydrate : 'tier-standard',
  }
}

/** The tier a blob is in on a given day since modification, and the day it entered that tier. */
export function azblobTier(policy: string, day: number) {
  let tier = 'Hot'
  let since = 0
  for (const [after, to] of (AZBLOB_POLICIES[policy] ?? AZBLOB_POLICIES.archive).steps) {
    if (day > after) { tier = to; since = after }
  }
  return { tier, daysInTier: day - since }
}

export function azblobOutcome(s: AzblobSetup) {
  const { tier, daysInTier } = azblobTier(s.policy, s.day)
  const r = AZBLOB_REHYDRATE[s.rehydrate]
  const offline = tier === 'Archive'
  const copy = offline && r.op === 'Copy Blob'
  const wait = offline ? AZBLOB_WAIT[r.priority] : 0
  // Set Blob Tier moves the blob out of Archive; a copy leaves the source where it is.
  const earlyDays = offline && !copy ? Math.max(0, AZBLOB_MIN.Archive - daysInTier) : 0
  // The rehydrated blob keeps its old last modified time, so the same tierToArchive rule matches it again.
  const rearchived = offline && !copy
  return {
    tier, daysInTier, offline, wait, earlyDays, rearchived,
    op: offline ? r.op : 'Get Blob',
    priority: offline ? r.priority : 'none',
    copies: copy ? 2 : 1,
    firstByte: offline ? `after ${wait} h` : 'milliseconds',
    event: offline ? 'BlobTierChanged' : 'none',
  }
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1)
const waitText = (priority: string) => (priority === 'high' ? 'typically under 1 h' : 'up to 15 h')

/** Each cycle: the lifecycle run, the auditor's read, then the rehydration and what follows; then a pause. */
export function azblobCycle(round: number, ctx: SimContext) {
  const s = azblobParams(ctx.params)
  const o = azblobOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['lifecycle', 'container'], color: COLORS.sync, tag: o.tier === 'Hot' ? 'no tier change' : `${o.tier} since day ${s.day - o.daysInTier}` })
    ctx.log('lifecycle', `day ${s.day} since modified: ${AZBLOB_POLICIES[s.policy].name} keeps the invoice in ${o.tier} (${o.daysInTier} days)`, 'info')
  } else if (turn === 1) {
    if (!o.offline) {
      ctx.emit({ hops: ['app', 'storage', 'container'], color: COLORS.request, tag: 'Get Blob', back: true, backColor: COLORS.hit, backTag: `${o.tier}: milliseconds` })
      ctx.log('storage', `Get Blob on a ${o.tier} blob: online, first byte in milliseconds`, 'ok')
    } else {
      ctx.emit({ hops: ['app', 'storage', 'container'], color: COLORS.request, tag: 'Get Blob' })
      ctx.emit({ hops: ['storage', 'app'], color: COLORS.error, tag: 'archived: offline', reply: true, delay: 0.8 })
      ctx.emit({ hops: ['app', 'storage', 'container'], color: COLORS.miss, tag: `${o.op}, ${cap(o.priority)}`, delay: 1.4 })
      ctx.log('storage', `Archive is offline: ${o.op} with ${cap(o.priority)} priority, data readable ${waitText(o.priority)}`, 'warn')
    }
  } else {
    if (o.offline) {
      ctx.emit({ hops: ['storage', 'eventgrid', 'app'], color: COLORS.sync, tag: `BlobTierChanged at ${o.wait} h` })
      ctx.log('eventgrid', `Microsoft.Storage.BlobTierChanged: ${o.copies === 2 ? 'the copy' : 'the blob'} is now Hot`, 'ok')
      if (o.earlyDays) ctx.log('container', `left Archive after ${o.daysInTier} days: early deletion for ${o.earlyDays} more days`, 'err')
      else ctx.log('container', o.copies === 2 ? 'source stays in Archive: no early deletion, 2 blobs stored' : `left Archive after ${o.daysInTier} days: no early deletion`, 'ok')
      if (o.rearchived) {
        ctx.emit({ hops: ['lifecycle', 'container'], color: COLORS.error, tag: 'tierToArchive again', delay: 0.8 })
        ctx.log('lifecycle', `last modified still ${s.day} days ago: the next daily run archives the blob again`, 'err')
      }
    } else ctx.log('container', `read in place: the blob stays in ${o.tier}, no tier change, no early deletion`, 'ok')
  }
  return 1.3
}

export function azblobStats(ctx: SimContext): Stat[] {
  const s = azblobParams(ctx.params)
  const o = azblobOutcome(s)
  return [
    { node: 'app', label: 'Rehydration wait', value: `${o.wait} h`, num: o.wait, tone: o.wait ? 'bad' : 'good' },
    { node: 'app', label: 'First byte', value: o.firstByte, tone: o.offline ? 'bad' : 'good' },
    { node: 'container', label: 'Tier when read', value: o.tier, tone: o.offline ? 'bad' : 'neutral' },
    { node: 'container', label: 'Early deletion days', value: String(o.earlyDays), num: o.earlyDays, tone: o.earlyDays ? 'bad' : 'good' },
    { node: 'container', label: 'Blobs stored', value: String(o.copies), num: o.copies },
    { node: 'storage', label: 'Operation', value: o.op },
    { node: 'lifecycle', label: 'Re-archived', value: o.rearchived ? 'yes, next run' : 'no', num: o.rearchived ? 1 : 0, tone: o.rearchived ? 'bad' : 'good' },
    { node: 'lifecycle', label: 'Days since modified', value: String(s.day), num: s.day },
    { node: 'eventgrid', label: 'Completion event', value: o.event },
  ]
}

export function azblobConfig(ctx: SimContext): ConfigFile[] {
  const s = azblobParams(ctx.params)
  const o = azblobOutcome(s)
  const steps = AZBLOB_POLICIES[s.policy].steps
  const actions = steps.map(([after, to]) => `      "tierTo${to}": { "daysAfterModificationGreaterThan": ${after} }`).join(',\n')
  const r = AZBLOB_REHYDRATE[s.rehydrate]
  return [
    {
      node: 'lifecycle', path: 'policy.json',
      text: steps.length
        ? `{ "rules": [ { "name": "invoices", "enabled": true,\n  "type": "Lifecycle", "definition": {\n    "filters": { "blobTypes": [ "blockBlob" ],\n                 "prefixMatch": [ "invoices/" ] },\n    "actions": { "baseBlob": {\n${actions}\n} } } } ] }`
        : '(no lifecycle policy: blobs stay in the\n account default tier, Hot)',
    },
    {
      node: 'container', path: 'this example',
      text: o.offline
        ? `day ${s.day}: Archive for ${o.daysInTier} days (offline)\n${r.op}, ${cap(r.priority)}: ${waitText(r.priority)}\nearly deletion: ${o.copies === 2 ? '0 days (the source stays archived)' : `${o.earlyDays} days (180 - ${o.daysInTier})`}\nre-archived next run: ${o.rearchived ? 'yes' : 'no'}`
        : `day ${s.day}: ${o.tier} for ${o.daysInTier} days (online)\nGet Blob: first byte in milliseconds\nno tier change, no early deletion`,
    },
  ]
}
