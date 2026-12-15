import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Inside a Valkey set: intset, listpack and hashtable, and the one-way conversions between them ──
//
// What the sources say (all read 2026-12-15):
// valkey.conf (9.2.2) ADVANCED CONFIG: "Sets containing only integers can use intset encoding", set-max-intset-entries
// 512; sets containing non-integer values use listpacks up to set-max-listpack-entries 128 members of at most
// set-max-listpack-value 64 bytes. src/config.c (9.2.2) has the same defaults.
// src/intset.h and src/intset.c (9.2.2): an intset is a uint32 encoding and a uint32 length (8 bytes) followed by a
// sorted array of int16, int32 or int64 values; _intsetValueEncoding picks the width from the value's range;
// intsetUpgradeAndAdd widens every element when one value needs a larger width; intsetSearch is a binary search.
// src/listpack.c (9.2.2): LP_HDR_SIZE 6 (32-bit total bytes and 16-bit count) and a 1-byte end marker; an integer
// entry takes 1 byte (0 to 127), 2 (13 bit), 3 (16 bit), 4 (24 bit), 5 (32 bit) or 9 bytes (64 bit); a string under 64
// bytes takes 1 + its length; each entry is followed by a back length of 1 byte up to 127 bytes; a string that parses
// as an integer is stored as an integer (lpEncodeGetType). Lookups (lpFind) walk the entries one by one.
// src/t_set.c (9.2.2): setTypeAddAux: an intset that passes set-max-intset-entries becomes a hashtable
// (maybeConvertIntset); a non-integer added to an intset converts it to a listpack only if the intset has fewer
// than set-max-listpack-entries members, otherwise to a hashtable presized for all members; a listpack that is full
// or gets a member longer than set-max-listpack-value becomes a hashtable. Removing members never converts back.
// src/hashtable.c (9.2.2): 64-byte buckets of 7 entries (64-bit), buckets = next power of two of
// ceil(n * 5 / 32), grown when an insert would pass 100% fill. src/sds.c: an sds string under 32 bytes has a 1-byte
// header (SDS_TYPE_5) plus a terminator. jemalloc's size classes (jemalloc.net): 8, then 16-byte steps to 128, then four
// classes per doubling.
// Redis PR #11290 "Listpack encoding for sets" (Redis 7.2, before the Valkey fork): small non-integer sets became
// listpacks; possible conversions intset -> listpack, listpack -> hashtable, intset -> hashtable; "No conversion
// happens when elements are deleted".
//
// The model: one set, done:org:42, holding the ids of finished child jobs, filled with one SADD per member. You choose
// the members (job numbers 1 to N; job numbers plus one 64-bit id, added last; or 24-letter random strings), how many
// there are, and whether one 24-letter string member is added at the end.
// Simplifications, all this example's: "Set bytes" is the data structure only (intset or listpack blob, or hashtable
// buckets plus one sds string per member), rounded up to jemalloc size classes. It leaves out the 16-byte object
// header and the key, which every encoding shares, the hashtable's own header and child buckets, and rehashing.
// A SISMEMBER is counted as its worst case: up to floor(log2 n) + 1 probes for an intset, every entry for a listpack,
// one bucket for a hashtable. The 64-bit id and the strings are this example's.

export type VkpackKind = 'ints' | 'wide' | 'text'
export interface VkpackSetup { kind: VkpackKind; count: number; word: boolean }
export type VkpackEncoding = 'intset' | 'listpack' | 'hashtable'

export const VKPACK_KEY = 'done:org:42'
/** This example's 64-bit id, beyond INT32_MAX. */
export const VKPACK_BIG_ID = '1700000000000000001'
/** This example's string members: 24 random lowercase letters. */
export const VKPACK_TEXT_LEN = 24
export const VKPACK_WORD = 'qzvkrtmplbxwnhgjdcfysaeu'
const MAX_INTSET = 512
const MAX_LISTPACK = 128
const MAX_LISTPACK_VALUE = 64
const ENTRIES_PER_BUCKET = 7
const BUCKET_BYTES = 64

export const VKPACK_KINDS: Record<VkpackKind, string> = {
  ints: 'job numbers 1 to N',
  wide: 'job numbers and one 64-bit id',
  text: '24-letter strings',
}

/** jemalloc size class: 8, then 16-byte steps to 128, then four classes per doubling. */
export function vkpackAlloc(n: number): number {
  if (n <= 8) return 8
  if (n <= 128) return Math.ceil(n / 16) * 16
  const lower = 2 ** Math.floor(Math.log2(n - 1))
  const step = lower / 4
  return Math.ceil(n / step) * step
}

/** listpack entry bytes for an integer: encoding + value, then a 1-byte back length (listpack.c). */
export function vkpackLpInt(v: number | 'big'): number {
  if (v === 'big') return 9 + 1
  if (v >= 0 && v <= 127) return 1 + 1
  if (v >= -4096 && v <= 4095) return 2 + 1
  if (v >= -32768 && v <= 32767) return 3 + 1
  if (v >= -8388608 && v <= 8388607) return 4 + 1
  return 5 + 1
}
/** listpack entry bytes for a string under 64 bytes: 1 + length, then a 1-byte back length. */
const lpStr = (len: number) => 1 + len + 1
/** sds string allocation: a 1-byte header under 32 bytes, 3 bytes (sdshdr8) above, plus the terminator. */
const sdsAlloc = (len: number) => vkpackAlloc(len + (len < 32 ? 2 : 4))
/** hashtable.c nextBucketExp: the next power of two of ceil(n * 5 / 32) buckets. */
export function vkpackBuckets(n: number): number {
  const min = Math.ceil((n * 5) / 32)
  let b = 1
  while (b < min) b *= 2
  return b
}

type Member = { int: number | 'big' } | { str: number }

function members(s: VkpackSetup): Member[] {
  const list: Member[] = []
  if (s.kind === 'text') for (let i = 0; i < s.count; i++) list.push({ str: VKPACK_TEXT_LEN })
  else {
    const small = s.kind === 'wide' ? s.count - 1 : s.count
    for (let i = 1; i <= small; i++) list.push({ int: i })
    if (s.kind === 'wide') list.push({ int: 'big' })
  }
  if (s.word) list.push({ str: VKPACK_WORD.length })
  return list
}

export function vkpackParams(params: Params): VkpackSetup {
  const k = String(p(params, 'kind', 'ints'))
  return {
    kind: (k in VKPACK_KINDS ? k : 'ints') as VkpackKind,
    count: Math.max(2, Number(p(params, 'count', 100))),
    word: Boolean(p(params, 'word', false)),
  }
}

/** Replays one SADD per member through setTypeAddAux's rules and returns the final layout. */
export function vkpackOutcome(s: VkpackSetup) {
  const list = members(s)
  let enc = 'intset' as VkpackEncoding
  let width = 2
  let buckets = 0
  const steps: string[] = []
  let n = 0
  list.forEach((m, i) => {
    if (i === 0 && 'str' in m) enc = 'listpack'
    if (enc === 'intset') {
      if ('int' in m) {
        const w = m.int === 'big' ? 8 : Math.abs(m.int) > 32767 ? 4 : 2
        if (w > width) { steps.push(`int${width * 8} to int${w * 8}`); width = w }
        n++
        if (n > MAX_INTSET) { enc = 'hashtable'; buckets = vkpackBuckets(n); steps.push('intset to hashtable') }
        return
      }
      if (n < MAX_LISTPACK && m.str <= MAX_LISTPACK_VALUE) { enc = 'listpack'; steps.push('intset to listpack') }
      else { enc = 'hashtable'; buckets = vkpackBuckets(n + 1); steps.push('intset to hashtable') }
      n++
      return
    }
    if (enc === 'listpack') {
      const len = 'str' in m ? m.str : 0
      if (n < MAX_LISTPACK && len <= MAX_LISTPACK_VALUE) { n++; return }
      enc = 'hashtable'; buckets = vkpackBuckets(n + 1); steps.push('listpack to hashtable')
      n++
      return
    }
    n++
    if (n > buckets * ENTRIES_PER_BUCKET) buckets = vkpackBuckets(n)
  })

  const intsetRaw = 8 + n * width
  const lpRaw = 6 + list.reduce((a, m) => a + ('int' in m ? vkpackLpInt(m.int) : lpStr(m.str)), 0) + 1
  const sdsBytes = list.reduce((a, m) => a + sdsAlloc('int' in m ? (m.int === 'big' ? VKPACK_BIG_ID.length : String(m.int).length) : m.str), 0)
  const tableBytes = buckets * BUCKET_BYTES + sdsBytes
  const bytes = enc === 'intset' ? vkpackAlloc(intsetRaw) : enc === 'listpack' ? vkpackAlloc(lpRaw) : tableBytes
  const compares = enc === 'intset' ? Math.floor(Math.log2(n)) + 1 : enc === 'listpack' ? n : 1
  const lookup = enc === 'intset' ? `${compares} compares` : enc === 'listpack' ? `${compares} entries` : '1 bucket of 7'
  // the same members if they had stayed an intset (only when every member is an integer)
  const allInts = s.kind !== 'text' && !s.word
  return {
    ...s,
    name: VKPACK_KINDS[s.kind],
    members: n,
    encoding: enc,
    width: enc === 'intset' ? `int${width * 8}, ${width} bytes` : 'not used',
    widthBytes: width,
    intsetRaw,
    listpackRaw: lpRaw,
    buckets: enc === 'hashtable' ? buckets : 0,
    sdsBytes: enc === 'hashtable' ? sdsBytes : 0,
    bytes,
    perMember: Math.round((bytes / n) * 10) / 10,
    compares,
    lookup,
    conversions: steps.length ? steps.join(', ') : 'none',
    converted: enc === 'hashtable',
    allInts,
    sremBack: enc === 'intset' ? 'already intset' : `stays ${enc}`,
  }
}

type Step = (ctx: SimContext) => void

function vkpackSteps(s: VkpackSetup): Step[] {
  const o = vkpackOutcome(s)
  const part = o.encoding === 'intset' ? 'intset' : o.encoding === 'listpack' ? 'listpack' : 'table'
  const first = s.kind === 'text' ? 'jvbqowkzrmhd...' : '1'
  const fill: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'set'], color: COLORS.request, tag: `SADD ${VKPACK_KEY} ${first}`, back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
    ctx.emit({ hops: ['set', s.kind === 'text' ? 'listpack' : 'intset'], color: COLORS.sync, tag: s.kind === 'text' ? 'new listpack' : 'new intset', delay: 0.3 })
    ctx.log('app', `${s.count} members, ${o.name}, one SADD each`, 'info')
  }
  const grow: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'set'], color: COLORS.request, tag: s.kind === 'wide' ? `SADD ... ${VKPACK_BIG_ID}` : `SADD ... (${s.count} members)`, back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
    if (s.kind === 'wide') ctx.log('intset', 'one value beyond int32: every element is widened to int64', 'warn')
    if (o.conversions.includes('intset to hashtable') && !s.word) ctx.log('set', `member ${MAX_INTSET + 1} passes set-max-intset-entries ${MAX_INTSET}: converted to hashtable`, 'warn')
    if (s.kind === 'text' && s.count > MAX_LISTPACK) ctx.log('set', `member ${MAX_LISTPACK + 1} passes set-max-listpack-entries ${MAX_LISTPACK}: converted to hashtable`, 'warn')
  }
  const word: Step = (ctx) => {
    if (!s.word) {
      ctx.emit({ hops: ['app', 'set', part], color: COLORS.request, tag: `OBJECT ENCODING ${VKPACK_KEY}`, back: true, backColor: COLORS.hit, backTag: `"${o.encoding}"` })
      return
    }
    ctx.emit({ hops: ['app', 'set'], color: COLORS.request, tag: `SADD ${VKPACK_KEY} ${VKPACK_WORD.slice(0, 8)}...`, back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
    if (o.conversions.includes('intset to listpack')) {
      ctx.emit({ hops: ['intset', 'listpack'], color: COLORS.miss, tag: 'intset to listpack', delay: 0.3 })
      ctx.log('set', `a string in an intset of ${o.members - 1}: fewer than ${MAX_LISTPACK}, so a listpack`, 'warn')
    } else if (o.conversions.includes('intset to hashtable')) {
      ctx.emit({ hops: ['intset', 'table'], color: COLORS.miss, tag: 'intset to hashtable', delay: 0.3 })
      ctx.log('set', `a string in an intset of ${o.members - 1}: not fewer than ${MAX_LISTPACK}, so a hashtable`, 'warn')
    }
  }
  const lookup: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'set', part], color: COLORS.request, tag: `SISMEMBER ${VKPACK_KEY} ...`, back: true, backColor: o.encoding === 'listpack' ? COLORS.miss : COLORS.hit, backTag: o.lookup })
    if (o.encoding === 'intset') ctx.log('intset', `binary search over ${o.members} sorted values: up to ${o.compares} compares`, 'ok')
    else if (o.encoding === 'listpack') ctx.log('listpack', `walks the entries one by one: up to ${o.compares}`, 'warn')
    else ctx.log('table', 'hash the member, read one 64-byte bucket of 7', 'ok')
  }
  const report: Step = (ctx) => {
    ctx.emit({ hops: ['set', part], color: COLORS.sync, tag: `${o.bytes} bytes`, delay: 0.1 })
    ctx.log('set', `${o.encoding}: ${o.bytes} bytes, ${o.perMember} a member`, o.converted ? 'warn' : 'ok')
    if (o.encoding !== 'intset') ctx.log('set', `SREM the string later: the set ${o.sremBack}`, 'info')
  }
  return [fill, grow, word, lookup, report, () => {}]
}

/** One step of filling, converting and reading the set per cycle, then a pause before it repeats. */
export function vkpackCycle(round: number, ctx: SimContext) {
  const steps = vkpackSteps(vkpackParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkpackStats(ctx: SimContext): Stat[] {
  const o = vkpackOutcome(vkpackParams(ctx.params))
  const used = (e: VkpackEncoding) => o.encoding === e
  return [
    { node: 'app', label: 'Members added', value: String(o.members), num: o.members },
    { node: 'app', label: 'SISMEMBER worst case', value: o.lookup, num: o.compares, tone: used('listpack') ? 'bad' : 'good' },
    { node: 'set', label: 'Encoding', value: o.encoding, tone: o.converted ? 'bad' : 'good', failure: o.converted ? 'The set was converted to a hashtable' : undefined },
    { node: 'set', label: 'Set bytes', value: `${o.bytes} bytes`, num: o.bytes, tone: o.converted ? 'bad' : 'good' },
    { node: 'set', label: 'Bytes per member', value: String(o.perMember), num: o.perMember },
    { node: 'set', label: 'Conversions', value: o.conversions, tone: o.conversions === 'none' ? 'good' : 'neutral' },
    { node: 'intset', label: 'Intset element width', value: o.width, num: used('intset') ? o.widthBytes : undefined, tone: used('intset') && o.widthBytes > 2 ? 'bad' : 'neutral' },
    { node: 'intset', label: 'Intset limit', value: `${MAX_INTSET} entries` },
    { node: 'listpack', label: 'Listpack entries', value: used('listpack') ? String(o.members) : 'not used', num: used('listpack') ? o.members : undefined },
    { node: 'listpack', label: 'Listpack limit', value: `${MAX_LISTPACK} entries` },
    { node: 'table', label: 'Hashtable buckets', value: used('hashtable') ? `${o.buckets} x 64 bytes` : 'not used', num: used('hashtable') ? o.buckets : undefined },
    { node: 'table', label: 'Member strings', value: used('hashtable') ? `${o.sdsBytes} bytes` : 'not used', num: used('hashtable') ? o.sdsBytes : undefined },
  ]
}

export function vkpackConfig(ctx: SimContext): ConfigFile[] {
  const s = vkpackParams(ctx.params)
  const o = vkpackOutcome(s)
  return [{
    node: 'set',
    path: 'valkey.conf',
    text: [
      `set-max-intset-entries ${MAX_INTSET}`,
      `set-max-listpack-entries ${MAX_LISTPACK}`,
      `set-max-listpack-value ${MAX_LISTPACK_VALUE}`,
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `key ${VKPACK_KEY}: ${s.count} members, ${o.name}, one SADD each`,
      s.word ? `then SADD ${VKPACK_KEY} ${VKPACK_WORD}` : 'no string member added',
      `OBJECT ENCODING ${VKPACK_KEY}: "${o.encoding}"`,
      `${o.bytes} bytes of set data (jemalloc size classes), object and key not counted`,
    ].join('\n'),
  }]
}
