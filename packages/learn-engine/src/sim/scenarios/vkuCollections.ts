import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Hashes, lists and sets: choosing the shape of the data, and what it costs in memory ──
//
// Valkey docs, Memory optimization (valkey.io/topics/memory-optimization): small hashes, lists, sets of integers and
// sorted sets are encoded "in a very memory-efficient way that uses up to 10 times less memory (with 5 times less
// memory used being the average saving)"; when a specially encoded value overflows the configured size it is
// converted into the normal encoding. "Use hashes when possible", and the bucketing trick: split a numbered key into a
// key and a hash field (object:1234 becomes HSET object:12 34 value), so every hash holds about 100 fields; once a
// hash passes the limits it becomes a real hash table "and the memory saving will be lost".
// valkey.conf (9.2.2) ADVANCED CONFIG: hash-max-listpack-entries 512, hash-max-listpack-value 64,
// set-max-intset-entries 512, set-max-listpack-entries 128, set-max-listpack-value 64, zset-max-listpack-entries 128,
// list-max-listpack-size -2 (8 Kb nodes); src/config.c (9.2.2) has the same defaults (hash-max-ziplist-entries is the
// old alias). src/t_hash.c (9.2.2): a listpack hash is converted to OBJ_ENCODING_HASHTABLE when
// hashTypeLength(o) > server.hash_max_listpack_entries or a field or value is longer than hash_max_listpack_value, and
// no code path converts it back. src/hashtable.c (8.1 and later): 64-byte buckets of 7 entries
// (ENTRIES_PER_BUCKET 7), a power-of-two number of buckets, grown when a new entry would pass 100% fill
// (MAX_FILL_PERCENT_SOFT). src/object.c: a key is embedded in its object; a short string value is embedded too
// (EMBSTR, total up to 128 bytes). src/entry.c: a hash-table field and its value share one allocation up to 128 bytes.
// src/listpack.c: a 6-byte header (LP_HDR_SIZE) and a 1-byte end marker. jemalloc's size classes (jemalloc.net):
// 16-byte steps up to 128 bytes, then four classes per doubling.
// The real system, Instagram's 2011 post "Storing hundreds of millions of simple key-value pairs in Redis": about 70 MB
// for 1,000,000 string keys, 16 MB for the same data in 1,000 hashes of 1,000 fields, with hash-zipmap-max-entries
// around 1000.
//
// The model: 1,000,000 photos, each with 1 to 8 fields (owner, likes and so on). A field name is 5 bytes and every
// value is an 8-byte string, this example's. Four shapes: one string key per field (photo:1234567:owner, 19 bytes), one
// hash per photo (photo:1234567, field owner), hash buckets of 100 photos (photo:12345, field 67:owner) and buckets of
// 1000 photos (photo:1234, field 567:owner).
// Simplifications, all this example's: memory is an estimate from the 9.2.2 data layouts rounded up to jemalloc size
// classes, not a measurement; it counts the keyspace table, each key's object and the hash or string data, and leaves
// out the empty server, client buffers, child buckets, rehashing, fragmentation and the hash table header's exact
// size (taken as 96 bytes). A listpack entry is taken as 1 byte of encoding, the bytes and a 1-byte back length, which
// holds for strings up to 63 bytes. Values are never integers, so no integer encodings. The hash table is taken at the
// bucket count incremental growth gives. Lists and sets are described in the lesson, not modelled; the value-size
// limit (hash-max-listpack-value 64) is described, not modelled.

export type VkcollShape = 'strings' | 'hash' | 'bucket100' | 'bucket1000'
export interface VkcollSetup { shape: VkcollShape; fields: number; limit: number }

export const VKCOLL_PHOTOS = 1_000_000
/** This example's: every value is an 8-byte string. */
export const VKCOLL_VALUE = 8
/** This example's estimate of a hash table header with its metadata. */
export const VKCOLL_TABLE_HEADER = 96
const ENTRIES_PER_BUCKET = 7
const BUCKET_BYTES = 64

const SHAPES: Record<VkcollShape, { key: number; field: number; per: number; name: string; keyEx: string; fieldEx: string }> = {
  strings: { key: 19, field: 0, per: 1, name: 'one string key per field', keyEx: 'photo:1234567:owner', fieldEx: '' },
  hash: { key: 13, field: 5, per: 1, name: 'one hash per photo', keyEx: 'photo:1234567', fieldEx: 'owner' },
  bucket100: { key: 11, field: 8, per: 100, name: 'hash buckets of 100 photos', keyEx: 'photo:12345', fieldEx: '67:owner' },
  bucket1000: { key: 10, field: 9, per: 1000, name: 'hash buckets of 1000 photos', keyEx: 'photo:1234', fieldEx: '567:owner' },
}

/** jemalloc size class: 8, then 16-byte steps to 128, then four classes per doubling. */
export function vkcollAlloc(n: number): number {
  if (n <= 8) return 8
  if (n <= 128) return Math.ceil(n / 16) * 16
  const lower = 2 ** Math.floor(Math.log2(n - 1))
  const step = lower / 4
  return Math.ceil(n / step) * step
}
/** sds header + bytes + terminator: sdshdr5 (1 byte) under 32 bytes, else sdshdr8 (3 bytes). */
const sds = (len: number) => len + (len < 32 ? 2 : 4)
/** A hash table grown one entry at a time: the smallest power of two of 64-byte buckets holding n at 7 a bucket. */
export function vkcollTableBytes(n: number): number {
  if (n <= 0) return 0
  let buckets = 1
  while (buckets * ENTRIES_PER_BUCKET < n) buckets *= 2
  return buckets * BUCKET_BYTES
}

export function vkcollParams(params: Params): VkcollSetup {
  const s = String(p(params, 'shape', 'strings'))
  return {
    shape: (s in SHAPES ? s : 'strings') as VkcollShape,
    fields: Number(p(params, 'fields', 1)),
    limit: Number(p(params, 'limit', 512)),
  }
}

const mb = (bytes: number) => Math.round(bytes / 1e5) / 10
/** Megabytes, or kilobytes under 1 MB. */
const size = (bytes: number) => bytes >= 1e6 ? `${mb(bytes)} MB` : `${Math.round(bytes / 100) / 10} KB`

function memoryBytes(shape: VkcollShape, fields: number, limit: number) {
  const sh = SHAPES[shape]
  if (shape === 'strings') {
    const keys = VKCOLL_PHOTOS * fields
    // robj without its value pointer + 1 byte + embedded key + embedded value (sdshdr8), one allocation
    const object = vkcollAlloc(8 + 1 + sds(sh.key) + (3 + VKCOLL_VALUE + 1))
    const table = vkcollTableBytes(keys)
    return { keys, perHash: 0, encoding: 'embstr', object, body: 0, table, total: keys * object + table }
  }
  const keys = VKCOLL_PHOTOS / sh.per
  const perHash = sh.per * fields
  // robj with its value pointer + 1 byte + embedded key
  const object = vkcollAlloc(16 + 1 + sds(sh.key))
  const listpack = perHash <= limit
  const body = listpack
    ? vkcollAlloc(6 + perHash * ((1 + sh.field + 1) + (1 + VKCOLL_VALUE + 1)) + 1)
    : VKCOLL_TABLE_HEADER + vkcollTableBytes(perHash) + perHash * vkcollAlloc(sds(sh.field) + 3 + VKCOLL_VALUE + 1)
  const table = vkcollTableBytes(keys)
  return { keys, perHash, encoding: listpack ? 'listpack' : 'hashtable', object, body, table, total: keys * (object + body) + table }
}

export function vkcollOutcome(s: VkcollSetup) {
  const sh = SHAPES[s.shape]
  const m = memoryBytes(s.shape, s.fields, s.limit)
  const strings = memoryBytes('strings', s.fields, s.limit)
  const memory = mb(m.total)
  const saved = Math.round((1 - m.total / strings.total) * 100)
  const bucket = s.shape === 'bucket100' || s.shape === 'bucket1000'
  const f = s.fields
  const read = s.shape === 'strings'
    ? f === 1 ? 'GET, 1 key' : `MGET, ${f} keys`
    : s.shape === 'hash' ? `HGETALL, ${f} field${f === 1 ? '' : 's'}` : `HMGET, ${f} field${f === 1 ? '' : 's'}`
  const expire = s.shape === 'strings'
    ? f === 1 ? 'EXPIRE on 1 key' : `EXPIRE on ${f} keys`
    : s.shape === 'hash' ? 'EXPIRE on 1 key' : `HEXPIRE, ${f} field${f === 1 ? '' : 's'}`
  const scans = s.shape === 'strings' ? 'one keyspace bucket' : m.encoding === 'listpack' ? `${m.perHash} field${m.perHash === 1 ? '' : 's'}` : 'one bucket of 7'
  const whole = s.shape === 'strings' ? 'GET: one value' : `HGETALL: ${m.perHash} field${m.perHash === 1 ? '' : 's'}`
  return {
    ...s,
    name: sh.name,
    keyEx: sh.keyEx,
    fieldEx: sh.fieldEx,
    keys: m.keys,
    perHash: m.perHash,
    encoding: m.encoding,
    objectBytes: m.object,
    bodyBytes: m.body,
    table: mb(m.table),
    tableText: size(m.table),
    memory,
    stringsMemory: mb(strings.total),
    saved,
    perPhoto: Math.round((m.total / VKCOLL_PHOTOS) * 10) / 10,
    converted: m.encoding === 'hashtable',
    bucket,
    read,
    expire,
    scans,
    scansNum: m.encoding === 'listpack' ? m.perHash : undefined,
    whole,
  }
}

type Step = (ctx: SimContext) => void

function vkcollSteps(s: VkcollSetup): Step[] {
  const o = vkcollOutcome(s)
  const write: Step = (ctx) => {
    const tag = s.shape === 'strings' ? `SET ${o.keyEx}` : `HSET ${o.keyEx} ${o.fieldEx}`
    ctx.emit({ hops: ['app', 'keyspace', 'values'], color: COLORS.request, tag, back: true, backColor: COLORS.hit, backTag: s.shape === 'strings' ? 'OK' : '(integer) 1' })
    ctx.log('app', `${o.name}: ${VKCOLL_PHOTOS} photos x ${s.fields} field${s.fields === 1 ? '' : 's'}`, 'info')
    ctx.log('keyspace', `${o.keys} top-level keys in the keyspace table, ${o.tableText} of buckets`, 'info')
  }
  const encode: Step = (ctx) => {
    if (s.shape === 'strings') {
      ctx.emit({ hops: ['app', 'keyspace', 'values'], color: COLORS.request, tag: `OBJECT ENCODING ${o.keyEx}`, back: true, backColor: COLORS.hit, backTag: '"embstr"' })
      ctx.log('values', 'each value is embedded with its key in one object: embstr', 'info')
      return
    }
    ctx.emit({ hops: ['app', 'keyspace', 'values'], color: COLORS.request, tag: `OBJECT ENCODING ${o.keyEx}`, back: true, backColor: o.converted ? COLORS.miss : COLORS.hit, backTag: `"${o.encoding}"` })
    if (o.converted) {
      ctx.log('values', `${o.perHash} fields > hash-max-listpack-entries ${s.limit}: converted to hashtable`, 'warn')
      ctx.log('values', 'the hash stays a hashtable even if fields are removed later', 'warn')
    } else {
      ctx.log('values', `${o.perHash} field${o.perHash === 1 ? '' : 's'} <= hash-max-listpack-entries ${s.limit}: listpack`, 'ok')
    }
  }
  const read: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'keyspace', 'values'], color: COLORS.request, tag: o.read, back: true, backColor: COLORS.hit, backTag: `${s.fields} value${s.fields === 1 ? '' : 's'}` })
    if (o.bucket) ctx.log('app', `read one photo with HMGET: HGETALL would return all ${o.perHash} fields of the bucket`, 'warn')
    if (o.encoding === 'listpack') ctx.log('values', `a lookup walks the listpack: up to ${o.perHash} fields`, 'info')
    else if (o.encoding === 'hashtable') ctx.log('values', 'a lookup reads one 64-byte bucket of the hash table', 'info')
  }
  const expire: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'keyspace', 'values'], color: COLORS.request, tag: o.expire, back: true, backColor: COLORS.hit, backTag: '(integer) 1' })
    ctx.log('app', o.bucket ? 'a TTL for one photo needs per-field expiry (HEXPIRE, Valkey 9.0 and later)' : 'one photo, one TTL', 'info')
  }
  const report: Step = (ctx) => {
    ctx.emit({ hops: ['values', 'memory'], color: COLORS.sync, tag: `${o.memory} MB of data`, delay: 0.1 })
    ctx.emit({ hops: ['keyspace', 'memory'], color: COLORS.sync, tag: `table ${o.tableText}`, delay: 0.3 })
    ctx.log('memory', `estimated ${o.memory} MB for ${VKCOLL_PHOTOS} photos (${o.perPhoto} bytes a photo)`, o.saved > 0 ? 'ok' : o.saved < 0 ? 'warn' : 'info')
    if (s.shape !== 'strings') ctx.log('memory', `one string key per field: ${o.stringsMemory} MB`, 'info')
  }
  return [write, encode, read, expire, report, () => {}]
}

/** One step of writing, inspecting and reading the photos per cycle, then a pause before it repeats. */
export function vkcollCycle(round: number, ctx: SimContext) {
  const steps = vkcollSteps(vkcollParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkcollStats(ctx: SimContext): Stat[] {
  const o = vkcollOutcome(vkcollParams(ctx.params))
  return [
    { node: 'app', label: 'Read one photo', value: o.read },
    { node: 'app', label: 'Expire one photo', value: o.expire, tone: o.bucket ? 'neutral' : 'good' },
    { node: 'keyspace', label: 'Top-level keys', value: String(o.keys), num: o.keys },
    { node: 'keyspace', label: 'Keyspace table', value: o.tableText, num: o.table },
    { node: 'values', label: 'Encoding', value: o.encoding, tone: o.converted ? 'bad' : 'good', failure: o.converted ? 'Hashes passed hash-max-listpack-entries' : undefined },
    o.perHash
      ? { node: 'values', label: 'Fields per hash', value: String(o.perHash), num: o.perHash }
      : { node: 'values', label: 'Fields per hash', value: 'none: strings' },
    o.scansNum === undefined
      ? { node: 'values', label: 'Lookup scans up to', value: o.scans }
      : { node: 'values', label: 'Lookup scans up to', value: o.scans, num: o.scansNum, tone: o.scansNum > 512 ? 'neutral' : 'good' },
    { node: 'values', label: 'Whole-key read', value: o.whole, tone: o.bucket ? 'bad' : 'neutral' },
    { node: 'memory', label: 'Estimated memory', value: `${o.memory} MB`, num: o.memory, tone: o.saved > 0 ? 'good' : o.saved < 0 ? 'bad' : 'neutral' },
    { node: 'memory', label: 'Saved vs string keys', value: `${o.saved}%`, num: o.saved, tone: o.saved > 0 ? 'good' : o.saved < 0 ? 'bad' : 'neutral' },
  ]
}

export function vkcollConfig(ctx: SimContext): ConfigFile[] {
  const s = vkcollParams(ctx.params)
  const o = vkcollOutcome(s)
  return [{
    node: 'values',
    path: 'valkey.conf',
    text: [
      `hash-max-listpack-entries ${s.limit}`,
      'hash-max-listpack-value 64',
      'set-max-intset-entries 512',
      'set-max-listpack-entries 128',
      'set-max-listpack-value 64',
      'list-max-listpack-size -2',
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `${VKCOLL_PHOTOS} photos, ${s.fields} field${s.fields === 1 ? '' : 's'} each, every value an 8-byte string`,
      `shape: ${o.name}`,
      s.shape === 'strings' ? `key: ${o.keyEx}` : `key: ${o.keyEx}  field: ${o.fieldEx}`,
      `${o.keys} keys, ${o.perHash ? `${o.perHash} fields a hash, ${o.encoding}` : 'embstr values'}`,
      `estimated ${o.memory} MB (1 MB = 1000000 bytes), jemalloc size classes`,
    ].join('\n'),
  }]
}
