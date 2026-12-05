import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Cloud Storage classes: price at rest, minimum storage duration, retrieval fee ──
//
// Cloud Storage documentation (Storage classes, Cloud Storage pricing, Object Lifecycle Management): Standard,
// Nearline, Coldline and Archive storage trade a lower at-rest price for a minimum storage duration (none, 30, 90
// and 365 days) and a retrieval fee. An object deleted, replaced or rewritten before its minimum duration is charged
// as if it had been stored for the minimum duration. Reading Nearline, Coldline or Archive data costs a retrieval
// fee per GiB on top of operation and network charges. A lifecycle SetStorageClass action is not a rewrite: it
// costs no early deletion or retrieval fee, and the time spent in the original class counts towards the new class's
// minimum; a Delete action before the minimum does pay the early deletion charge.
//
// Prices are the Iowa (us-central1) regional prices read from the Cloud Storage pricing page on 2026-12-05, per GiB
// a month: Standard 0.02, Nearline 0.01, Coldline 0.004, Archive 0.0012 USD; retrieval 0.01, 0.02 and 0.05 USD per
// GiB. Prices change and vary by location; the lesson is the shape, not the amounts.
//
// This example's workload: a backup job writes 1,000 GiB of new objects each month, a lifecycle Delete rule removes
// each object at the age you set, and each month a share of the stored data is read back: none, a twelfth, a third
// or all of it, or "weekly while new", 4 reads of each object in its first 30 days and none after. The reading is
// one month's bill at steady state, with a month taken as 30 days as Google's pricing examples do. "By age" is a
// lifecycle ladder: Standard, Nearline at 30 days, Coldline at 90, Archive at 365. Simplifications: operation
// charges (including the Class A operation per object that a lifecycle transition costs), network charges,
// Autoclass and the 7-day default soft delete retention are left out; the bucket is taken to have soft delete
// disabled, so a deleted object stops being stored at once.

export interface GcsSetup { cls: string; keep: number; reads: string }

export const GCS_WRITTEN = 1000
export const GCS_MONTH = 30
export const GCS_CLASSES: Record<string, { name: string; api: string; price: number; min: number; fee: number }> = {
  standard: { name: 'Standard', api: 'STANDARD', price: 0.02, min: 0, fee: 0 },
  nearline: { name: 'Nearline', api: 'NEARLINE', price: 0.01, min: 30, fee: 0.01 },
  coldline: { name: 'Coldline', api: 'COLDLINE', price: 0.004, min: 90, fee: 0.02 },
  archive: { name: 'Archive', api: 'ARCHIVE', price: 0.0012, min: 365, fee: 0.05 },
}
export const GCS_ORDER = ['standard', 'nearline', 'coldline', 'archive'] as const
export const GCS_NEW_DAYS = 30
/** Full reads a month of the data under 30 days old (young) and of the older data (old). */
export const GCS_READS: Record<string, { name: string; young: number; old: number }> = {
  never: { name: 'never', young: 0, old: 0 },
  year: { name: 'once a year', young: 1 / 12, old: 1 / 12 },
  quarter: { name: 'once a quarter', young: 1 / 3, old: 1 / 3 },
  month: { name: 'once a month', young: 1, old: 1 },
  new: { name: 'weekly while new', young: 4, old: 0 },
}
export type GcsReads = { young: number; old: number }
const LADDER = 'age'
const cents = (n: number) => Math.round(n * 100) / 100
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export const gcsUsd = (n: number) => `${n.toFixed(2)} USD`

export function gcsParams(params: Params): GcsSetup {
  const cls = String(p(params, 'cls', 'coldline'))
  return { cls: cls === LADDER || GCS_CLASSES[cls] ? cls : 'coldline', keep: Number(p(params, 'keep', 30)), reads: String(p(params, 'reads', 'never')) }
}

/** Days an object spends in each class before the Delete rule removes it. */
export function gcsDays(cls: string, keep: number): Record<string, number> {
  if (cls !== LADDER) return { standard: 0, nearline: 0, coldline: 0, archive: 0, [cls]: keep }
  return {
    standard: Math.min(keep, 30),
    nearline: clamp(keep, 30, 90) - 30,
    coldline: clamp(keep, 90, 365) - 90,
    archive: Math.max(0, keep - 365),
  }
}

/** One month's charges for one choice of class, in USD. */
export function gcsBill(cls: string, keep: number, reads: GcsReads) {
  const days = gcsDays(cls, keep)
  let storage = 0
  let retrieval = 0
  let readGib = 0
  let from = 0
  for (const k of GCS_ORDER) {
    const young = Math.max(0, Math.min(from + days[k], GCS_NEW_DAYS) - from)
    const read = (GCS_WRITTEN * (young * reads.young + (days[k] - young) * reads.old)) / GCS_MONTH
    storage += ((GCS_WRITTEN * days[k]) / GCS_MONTH) * GCS_CLASSES[k].price
    retrieval += read * GCS_CLASSES[k].fee
    readGib += read
    from += days[k]
  }
  // The ladder moves objects at 30, 90 and 365 days, exactly the minimums, so an object is never deleted early.
  const min = cls === LADDER ? 0 : GCS_CLASSES[cls].min
  const earlyDays = Math.max(0, min - keep)
  const early = cls === LADDER ? 0 : (GCS_WRITTEN * earlyDays * GCS_CLASSES[cls].price) / GCS_MONTH
  return {
    storage: cents(storage), retrieval: cents(retrieval), early: cents(early), earlyDays,
    billedDays: keep + earlyDays,
    readGib: Math.round(readGib),
    bill: cents(storage + retrieval + early),
  }
}

export function gcsOutcome(s: GcsSetup) {
  const reads = GCS_READS[s.reads] ?? GCS_READS.never
  const mine = gcsBill(s.cls, s.keep, reads)
  // Ties go to the warmer class: the same bill with no minimum duration and higher availability.
  let cheapest = 'standard'
  let cheapestBill = gcsBill('standard', s.keep, reads).bill
  for (const k of ['nearline', 'coldline', 'archive', LADDER]) {
    const b = gcsBill(k, s.keep, reads).bill
    if (b < cheapestBill) { cheapest = k; cheapestBill = b }
  }
  return {
    ...mine,
    stored: Math.round((GCS_WRITTEN * s.keep) / GCS_MONTH),
    cheapest: cheapest === LADDER ? 'By age' : GCS_CLASSES[cheapest].name,
    cheapestBill,
    over: cents(mine.bill - cheapestBill),
  }
}

const label = (cls: string) => (cls === LADDER ? 'by age' : GCS_CLASSES[cls].api)

/** Each cycle: a month's writes, its reads, then the Delete rule and the bill; then a pause. */
export function gcsCycle(round: number, ctx: SimContext) {
  const s = gcsParams(ctx.params)
  const o = gcsOutcome(s)
  const turn = round % 4
  if (turn === 3) return 1.4
  if (turn === 0) {
    ctx.emit({ hops: ['backup', 'bucket'], color: COLORS.request, tag: `${GCS_WRITTEN} GiB as ${s.cls === LADDER ? 'STANDARD' : label(s.cls)}` })
    ctx.log('bucket', `${o.stored} GiB stored, ${label(s.cls)}: storage ${gcsUsd(o.storage)} this month`, 'info')
  } else if (turn === 1) {
    if (s.cls === LADDER && s.keep > 30) ctx.emit({ hops: ['lifecycle', 'bucket'], color: COLORS.sync, tag: 'SetStorageClass by age' })
    if (o.readGib > 0) {
      ctx.emit({ hops: ['reader', 'bucket'], color: COLORS.request, tag: `read ${o.readGib} GiB`, back: true, backColor: o.retrieval ? COLORS.miss : COLORS.hit, backTag: o.retrieval ? `fee ${gcsUsd(o.retrieval)}` : 'no retrieval fee', delay: 0.3 })
      ctx.log('reader', `read ${o.readGib} GiB (${(GCS_READS[s.reads] ?? GCS_READS.never).name}): retrieval fees ${gcsUsd(o.retrieval)}`, o.retrieval ? 'warn' : 'ok')
    } else ctx.log('reader', 'no reads this month', 'info')
  } else {
    ctx.emit({ hops: ['lifecycle', 'bucket'], color: o.early ? COLORS.error : COLORS.sync, tag: o.early ? `Delete ${o.earlyDays} days early` : `Delete at ${s.keep} days` })
    ctx.emit({ hops: ['bucket', 'billing'], color: o.early ? COLORS.miss : COLORS.sync, tag: gcsUsd(o.bill), delay: 0.8 })
    ctx.log('lifecycle', o.early
      ? `Delete at age ${s.keep} days, minimum ${GCS_CLASSES[s.cls].min}: charged for ${o.earlyDays} more days, ${gcsUsd(o.early)}`
      : `Delete at age ${s.keep} days: no early deletion charge`, o.early ? 'err' : 'ok')
    ctx.log('billing', `month: ${gcsUsd(o.bill)}; cheapest here is ${o.cheapest} at ${gcsUsd(o.cheapestBill)}`, o.over ? 'warn' : 'ok')
  }
  return 1.3
}

export function gcsStats(ctx: SimContext): Stat[] {
  const s = gcsParams(ctx.params)
  const o = gcsOutcome(s)
  return [
    { node: 'lifecycle', label: 'Early deletion charge', value: gcsUsd(o.early), num: o.early, tone: o.early ? 'bad' : 'good' },
    { node: 'lifecycle', label: 'Billed days', value: String(o.billedDays), num: o.billedDays, tone: o.earlyDays ? 'bad' : 'neutral' },
    { node: 'billing', label: 'Monthly bill', value: gcsUsd(o.bill), num: o.bill },
    { node: 'billing', label: 'Cheapest class', value: o.cheapest, num: o.cheapestBill, tone: o.over ? 'neutral' : 'good' },
    { node: 'bucket', label: 'Storage charge', value: gcsUsd(o.storage), num: o.storage },
    { node: 'bucket', label: 'Stored', value: `${o.stored} GiB`, num: o.stored },
    { node: 'reader', label: 'Retrieval fees', value: gcsUsd(o.retrieval), num: o.retrieval },
    { node: 'backup', label: 'Written each month', value: `${GCS_WRITTEN} GiB`, num: GCS_WRITTEN },
  ]
}

export function gcsConfig(ctx: SimContext): ConfigFile[] {
  const s = gcsParams(ctx.params)
  const o = gcsOutcome(s)
  const del = `  {"action": {"type": "Delete"},\n   "condition": {"age": ${s.keep}}}`
  const move = (to: string, age: number, from: string) => `  {"action": {"type": "SetStorageClass",\n              "storageClass": "${to}"},\n   "condition": {"age": ${age},\n                 "matchesStorageClass": ["${from}"]}},`
  const steps: [string, number, string][] = [['NEARLINE', 30, 'STANDARD'], ['COLDLINE', 90, 'NEARLINE'], ['ARCHIVE', 365, 'COLDLINE']]
  const rules = s.cls === LADDER ? steps.filter(([, age]) => age < s.keep).map(([to, age, from]) => move(to, age, from)).concat(del) : [del]
  const c = GCS_CLASSES[s.cls]
  return [
    { node: 'lifecycle', path: 'lifecycle.json', text: `{"lifecycle": {"rule": [\n${rules.join('\n')}\n]}}` },
    {
      node: 'billing', path: 'this example (Iowa, 2026-12-05)',
      text: s.cls === LADDER
        ? `storage by age    ${gcsUsd(o.storage)}\nretrieval         ${gcsUsd(o.retrieval)}\nearly deletion    ${gcsUsd(o.early)}\nmonth             ${gcsUsd(o.bill)}`
        : `${c.name}: ${c.price} USD per GiB a month, minimum ${c.min} days\nstorage   ${o.stored} GiB x ${c.price} = ${gcsUsd(o.storage)}\nearly     ${o.earlyDays} days more = ${gcsUsd(o.early)}\nretrieval ${o.readGib} GiB x ${c.fee} = ${gcsUsd(o.retrieval)}\nmonth     ${gcsUsd(o.bill)}`,
    },
  ]
}
