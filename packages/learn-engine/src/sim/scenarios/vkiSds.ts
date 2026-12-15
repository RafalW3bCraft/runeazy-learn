import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── SDS strings: the header, embstr, APPEND preallocation and the allocator's size classes ──
//
// Valkey 9.2.2 source (github.com/valkey-io/valkey, tag 9.2.2):
// src/sds.h: struct sdshdr5 (one flags byte, length in its 5 high bits, no alloc field), sdshdr8/16/32/64 (len,
// alloc "excluding the header and null terminator", flags), packed, so 1, 3, 5, 9 and 17 bytes; the sds pointer points
// at the bytes and s[-1] is the flags byte; sdslen reads the header; SDS_MAX_PREALLOC (1024 * 1024).
// src/sds.c: sdsReqType (type 5 below 32 bytes, type 8 up to 2^8 - 4, type 16 up to 2^16 - 6, type 32 up to
// 2^32 - 10); _sdsnewlen asks the allocator for header + length + 1 and keeps the whole usable size as alloc
// (adjustTypeIfNeeded moves to a bigger header when the usable size outgrows the type); _sdsMakeRoomFor returns at
// once when avail >= addlen, otherwise, greedy, doubles len + addlen below SDS_MAX_PREALLOC and adds
// SDS_MAX_PREALLOC above it, never uses type 5 for a growing string, and reallocs (same header type) or mallocs and
// copies (new header type); sdscatlen (APPEND) and sdsgrowzero (SETRANGE) grow through it; strings are binary safe
// and always null terminated.
// src/object.c: shouldEmbedStringObject embeds the value when the object without its pointer (8 bytes), the embedded
// key (sds header + key + 1, plus 1 byte for the header size), the 8-byte expire field if any and the value as a
// type 8 sds (3 + length + 1) add up to at most 128 bytes ("2 cache lines"); otherwise the object (16 bytes + expire
// + key) and an sds of the value are two allocations (raw). 00-RELEASENOTES of 9.1.0: the threshold was raised from 64
// to 128 bytes; 8.0.0 and 7.2.4 used OBJ_ENCODING_EMBSTR_SIZE_LIMIT 44. src/db.c dbUnshareStringValue turns an embstr
// into a raw copy before APPEND or SETRANGE changes it. trimStringObjectIfNeeded trims a raw string of 32 KB
// (PROTO_MBULK_BIG_ARG) or more with over 10% free space when a command argument is stored; APPEND never trims.
// objectComputeSize (MEMORY USAGE) adds the object's allocation and, for raw, sdsAllocSize of the value.
// t_string.c checkStringLength: proto-max-bulk-len, 512mb by default in valkey.conf.
// jemalloc 5.3.0 (deps/jemalloc/VERSION at 9.2.2) manual, Size classes: 8, then 16-byte steps to 128, then four
// classes per doubling (160, 192, 224, 256, 320, ...).
//
// The example: one key, trace:4211:0 (12 bytes, so an sdshdr5 key), gets a value of the chosen length, written with
// one SET or built by APPEND in pieces (10 bytes for the 100-byte value, 1 KB for the others), with or without a TTL.
// The model follows Valkey's own arithmetic: the embed rule, sdsReqType, the greedy growth and jemalloc's size classes.
// Simplifications: the keyspace hashtable's own slot for the key is not counted (MEMORY USAGE does not count it
// either); forkless per-key metadata is off (the default); a SET of a value of 32 KB or more is taken to end with an
// sds of exactly header + length + 1 rounded to its size class (Valkey may keep the query buffer and trims it only when
// more than 10% is free, which gives the same size class here); jemalloc's in-place growth is not modelled, so a
// "reallocation" is any growth of the buffer; integers (the int encoding) are left out.

export type VksdsWrite = 'set' | 'append'
export interface VksdsSetup { len: number; write: VksdsWrite; ttl: boolean }

export const VKSDS_KEY = 'trace:4211:0'
export const VKSDS_LENGTHS = [100, 65536, 131072, 2097152] as const
const MB = 1024 * 1024
/** Valkey 9.1+: embed when the whole object is at most 128 bytes (object.c shouldEmbedStringObject). */
export const VKSDS_EMBED_LIMIT = 128
const HDR: Record<number, number> = { 5: 1, 8: 3, 16: 5, 32: 9, 64: 17 }
const TYPE_MAX: Record<number, number> = { 5: 31, 8: 255, 16: 65535, 32: 2 ** 32 - 1, 64: Number.MAX_SAFE_INTEGER }

/** jemalloc 5.3.0 size class for a request of n bytes. */
export function vksdsSizeClass(n: number): number {
  if (n <= 8) return 8
  if (n <= 128) return Math.ceil(n / 16) * 16
  let base = 128
  while (base * 2 < n) base *= 2
  const spacing = base / 4
  return Math.ceil(n / spacing) * spacing
}

/** sdsReqType: the smallest header type that can hold a string of this length. */
export function vksdsReqType(n: number): 5 | 8 | 16 | 32 | 64 {
  if (n < 32) return 5
  if (n <= 256 - 3 - 1) return 8
  if (n <= 65536 - 5 - 1) return 16
  if (n <= 2 ** 32 - 9 - 1) return 32
  return 64
}

function adjust(type: number, buf: number) {
  const usable = buf - HDR[type] - 1
  return type !== 5 && usable > TYPE_MAX[type] ? vksdsReqType(usable) : type
}

interface Sds { type: number; len: number; buf: number; grows: number; copied: number }

function sdsNew(len: number): Sds {
  let type: number = vksdsReqType(len)
  if (type === 5 && len === 0) type = 8
  const buf = vksdsSizeClass(HDR[type] + len + 1)
  return { type: adjust(type, buf), len, buf, grows: 0, copied: 0 }
}
const avail = (s: Sds) => (s.type === 5 ? 0 : s.buf - HDR[s.type] - 1 - s.len)

/** _sdsMakeRoomFor with greedy = 1, then the copy of sdscatlen. */
function sdsCat(s: Sds, add: number) {
  if (avail(s) < add) {
    let newlen = s.len + add
    newlen = newlen < MB ? newlen * 2 : newlen + MB
    let type: number = vksdsReqType(newlen)
    if (type === 5) type = 8
    const buf = vksdsSizeClass(HDR[type] + newlen + 1)
    s.type = adjust(type, buf)
    s.buf = buf
    s.grows++
    s.copied += s.len
  }
  s.len += add
}

export function vksdsParams(params: Params): VksdsSetup {
  const len = Number(p(params, 'len', '100'))
  return {
    len: (VKSDS_LENGTHS as readonly number[]).includes(len) ? len : 100,
    write: p(params, 'write', 'set') === 'append' ? 'append' : 'set',
    ttl: Boolean(p(params, 'ttl', false)),
  }
}

type VksdsOutcome = ReturnType<typeof compute> & { setUsage: number }
const cache = new Map<string, VksdsOutcome>()

export function vksdsOutcome(s: VksdsSetup): VksdsOutcome {
  const sig = `${s.len}|${s.write}|${s.ttl}`
  let o = cache.get(sig)
  if (!o) {
    const base = compute(s)
    /** The same value written with one SET, for comparison. */
    o = { ...base, setUsage: s.write === 'set' ? base.usage : compute({ ...s, write: 'set' }).usage }
    cache.set(sig, o)
  }
  return o
}

function compute(s: VksdsSetup) {
  const klen = VKSDS_KEY.length
  const keyType = vksdsReqType(klen)
  const keyBytes = HDR[keyType] + klen + 1 + 1 // sds header + key + null, plus the header-size byte
  const expire = s.ttl ? 8 : 0
  const piece = s.len < 1024 ? 10 : 1024
  const commands = s.write === 'set' ? 1 : s.len / piece
  // The size the embed rule adds up for the final value.
  const embedSize = 8 + keyBytes + expire + (3 + s.len + 1)
  // One SET embeds when the total fits. APPEND makes a raw copy on its second call and never embeds again.
  const embedded = s.write === 'set' && embedSize <= VKSDS_EMBED_LIMIT
  let objAlloc: number
  let sds: Sds | null = null
  if (embedded) {
    objAlloc = vksdsSizeClass(embedSize)
  } else {
    objAlloc = vksdsSizeClass(16 + expire + keyBytes)
    if (s.write === 'set') sds = sdsNew(s.len)
    else {
      sds = sdsNew(piece)
      for (let i = 1; i < commands; i++) sdsCat(sds, piece)
    }
  }
  const sdsAlloc = sds ? sds.buf : 0
  const usage = objAlloc + sdsAlloc
  const free = sds ? avail(sds) : embedded ? objAlloc - embedSize : 0
  const headerType = sds ? sds.type : 8
  return {
    ...s,
    key: VKSDS_KEY,
    keyBytes,
    piece,
    commands,
    embedSize,
    embedded,
    encoding: embedded ? 'embstr' : 'raw',
    allocations: embedded ? 1 : 2,
    objAlloc,
    sdsAlloc,
    usage,
    free,
    grows: sds ? sds.grows : 0,
    copied: sds ? sds.copied : 0,
    headerType,
    headerBytes: HDR[headerType],
    overheadPct: Math.round(100 * (usage - s.len) / s.len),
  }
}

const lenName = (n: number) => (n < 1024 ? `${n} bytes` : n < MB ? `${n / 1024} KB` : `${n / MB} MB`)

type Step = (ctx: SimContext) => void

function vksdsSteps(s: VksdsSetup): Step[] {
  const o = vksdsOutcome(s)
  const cmd = s.write === 'set'
    ? `SET ${o.key} <${lenName(s.len)}>${s.ttl ? ' EX 604800' : ''}`
    : `APPEND ${o.key} <${lenName(o.piece)}>`
  const write: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'obj'], color: COLORS.request, tag: s.write === 'set' ? 'SET' : `APPEND x${o.commands}`, back: true, backColor: COLORS.hit, backTag: s.write === 'set' ? 'OK' : `(integer) ${s.len}` })
    ctx.log('app', cmd, 'info')
    if (s.write === 'append') ctx.log('app', `${o.commands} APPENDs of ${lenName(o.piece)} build ${lenName(s.len)}`, 'info')
    if (s.ttl && s.write === 'append') ctx.log('app', `EXPIRE ${o.key} 604800`, 'info')
  }
  const place: Step = (ctx) => {
    if (o.embedded) {
      ctx.emit({ hops: ['obj', 'jem'], color: COLORS.sync, tag: `malloc ${o.embedSize} B`, back: true, backColor: COLORS.hit, backTag: `${o.objAlloc} B class` })
      ctx.log('obj', `object + key + value = ${o.embedSize} bytes, at most 128: embstr, one allocation`, 'ok')
    } else {
      ctx.emit({ hops: ['obj', 'jem'], color: COLORS.sync, tag: 'malloc object + key', back: true, backColor: COLORS.hit, backTag: `${o.objAlloc} B class` })
      ctx.emit({ hops: ['obj', 'sds'], color: COLORS.request, tag: 'pointer to the value', delay: 0.4 })
      if (s.write === 'set') ctx.log('obj', `the whole object would be ${o.embedSize} bytes, over 128: raw, value in its own sds`, 'warn')
      else ctx.log('obj', 'the second APPEND turned the value into a raw sds (dbUnshareStringValue)', 'warn')
    }
  }
  const grow: Step = (ctx) => {
    if (!o.sdsAlloc) {
      ctx.emit({ hops: ['app', 'obj'], color: COLORS.request, tag: 'GET', back: true, backColor: COLORS.hit, backTag: 'one memory read' })
      ctx.log('sds', 'the value is an sdshdr8 inside the object: nothing to grow, nothing to free', 'ok')
      return
    }
    if (o.grows) {
      ctx.emit({ hops: ['sds', 'jem'], color: COLORS.miss, tag: `realloc x${o.grows}`, back: true, backColor: COLORS.hit, backTag: `${o.sdsAlloc} B` })
      ctx.log('sds', `${o.grows} of ${o.commands - 1} growing APPENDs had to reallocate: each doubled the length it needed`, 'warn')
    } else {
      ctx.emit({ hops: ['sds', 'jem'], color: COLORS.sync, tag: `malloc ${o.headerBytes + s.len + 1} B`, back: true, backColor: COLORS.hit, backTag: `${o.sdsAlloc} B class` })
      ctx.log('sds', `sdshdr${o.headerType}: ${o.headerBytes}-byte header + ${s.len} bytes + 1 null byte, rounded up by jemalloc`, 'info')
    }
  }
  const count: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'obj'], color: COLORS.request, tag: 'MEMORY USAGE', back: true, backColor: o.overheadPct > 50 ? COLORS.error : COLORS.hit, backTag: `(integer) ${o.usage}` })
    ctx.log('jem', `MEMORY USAGE ${o.key}: ${o.usage} bytes for ${s.len} bytes of value`, o.overheadPct > 50 ? 'warn' : 'ok')
    if (o.free) ctx.log('sds', `${o.free} bytes allocated but unused at the end`, o.free > s.len / 2 ? 'warn' : 'info')
  }
  return [write, place, grow, count, () => {}]
}

/** One step of the write and the allocations per cycle, then a pause before it repeats. */
export function vksdsCycle(round: number, ctx: SimContext) {
  const steps = vksdsSteps(vksdsParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vksdsStats(ctx: SimContext): Stat[] {
  const s = vksdsParams(ctx.params)
  const o = vksdsOutcome(s)
  return [
    { node: 'app', label: 'Commands sent', value: `${o.commands} ${s.write === 'set' ? 'SET' : 'APPEND'}`, num: o.commands },
    { node: 'app', label: 'Value length', value: `${s.len} bytes`, num: s.len },
    { node: 'obj', label: 'Encoding', value: o.encoding, tone: o.embedded ? 'good' : 'neutral' },
    { node: 'obj', label: 'Object allocation', value: `${o.objAlloc} bytes`, num: o.objAlloc },
    { node: 'obj', label: 'Bytes the embed rule adds', value: `${o.embedSize} of 128`, num: o.embedSize, tone: o.embedSize <= VKSDS_EMBED_LIMIT ? 'good' : 'neutral' },
    { node: 'sds', label: 'SDS header', value: o.sdsAlloc ? `sdshdr${o.headerType}, ${o.headerBytes} bytes` : 'sdshdr8 inside the object' },
    { node: 'sds', label: 'SDS allocation', value: o.sdsAlloc ? `${o.sdsAlloc} bytes` : 'none: embedded', num: o.sdsAlloc },
    { node: 'sds', label: 'Free space at the end', value: `${o.free} bytes`, num: o.free, tone: o.free > s.len / 2 ? 'bad' : 'neutral' },
    { node: 'sds', label: 'Buffer reallocations', value: String(o.grows), num: o.grows },
    { node: 'jem', label: 'MEMORY USAGE', value: `${o.usage} bytes`, num: o.usage, tone: o.overheadPct > 50 ? 'bad' : 'neutral' },
    { node: 'jem', label: 'Allocations', value: String(o.allocations), num: o.allocations },
    { node: 'jem', label: 'Memory over the value', value: `${o.overheadPct}%`, num: o.overheadPct, tone: o.overheadPct > 50 ? 'bad' : 'neutral' },
  ]
}

export function vksdsConfig(ctx: SimContext): ConfigFile[] {
  const s = vksdsParams(ctx.params)
  const o = vksdsOutcome(s)
  return [{
    node: 'app',
    path: 'valkey-cli',
    text: [
      s.write === 'set'
        ? `SET ${o.key} <${lenName(s.len)}>${s.ttl ? ' EX 604800' : ''}`
        : `APPEND ${o.key} <${lenName(o.piece)}>   # x${o.commands}`,
      ...(s.write === 'append' && s.ttl ? [`EXPIRE ${o.key} 604800`] : []),
      `OBJECT ENCODING ${o.key}   # "${o.encoding}"`,
      `MEMORY USAGE ${o.key}   # ${o.usage}`,
      `STRLEN ${o.key}   # ${s.len}`,
    ].join('\n'),
  }, {
    node: 'jem',
    path: 'this example',
    text: [
      `key ${o.key}: ${o.key.length} bytes, an sdshdr5 key inside the object`,
      `embed rule: 8 + ${o.keyBytes} (key) + ${s.ttl ? 8 : 0} (expire) + ${s.len + 4} (value) = ${o.embedSize}`,
      o.embedded ? `one ${o.objAlloc}-byte allocation` : `object ${o.objAlloc} + sds ${o.sdsAlloc} = ${o.usage} bytes`,
      s.write === 'append' ? `${o.grows} reallocations, ${o.free} bytes free; one SET: ${o.setUsage} bytes` : `free at the end: ${o.free} bytes`,
    ].join('\n'),
  }]
}
