import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── quicklist: a list as linked listpack nodes, node size, LZF compression of inner nodes and walks to the middle ──
//
// Valkey 9.2.2 valkey.conf: "Lists are stored as quicklists, where each internal node is a listpack";
// list-max-listpack-size -2 (-1 4 Kb, -2 8 Kb, -3 16 Kb, -4 32 Kb, -5 64 Kb, "not recommended for normal workloads";
// a positive number stores up to that many elements per node); list-compress-depth 0 (no compression; depth N keeps N
// nodes at each end uncompressed, head and tail always). valkey.io/topics/lists: operations at the head or tail are
// O(1), LINDEX, LINSERT and LSET are usually O(n). valkey.io/commands/lindex: O(N), N the elements traversed.
// Source, valkey-io/valkey 9.2.2:
// - quicklist.c: optimization_level[] = {4096, 8192, 16384, 32768, 65536}; SIZE_SAFETY_LIMIT 8192 also caps a node
//   when the fill is a count; _quicklistNodeAllowInsert estimates the new size as node->sz + sz + 8
//   (SIZE_ESTIMATE_OVERHEAD), sz being the length of the value as a string; quicklistPushHead prepends to the head
//   listpack or starts a new head node; __quicklistCompress compresses the nodes past compress depth from each end;
//   __quicklistCompressNode skips nodes under 48 bytes (MIN_COMPRESS_BYTES) and keeps the result only if LZF saves at
//   least 8 bytes (MIN_COMPRESS_IMPROVE); quicklistGetIteratorAtIdx seeks from the nearer end, skipping whole nodes by
//   their count; quicklistIterGetNodeEntry (new in 9.2) decompresses a compressed node into the iterator's own buffer.
// - quicklist.h: quicklistNode is 32 bytes, quicklist 40 bytes, quicklistLZF an 8-byte size plus the LZF bytes.
// - t_list.c: a list starts as a single listpack and is converted to a quicklist when quicklistNodeExceedsLimit says
//   the listpack plus the new values would pass the node limit (listTypeTryConvertListpack).
// - listpack.c: a 6-byte header and a 1-byte end; a value that is a 64-bit integer takes 10 bytes
//   (LP_ENCODING_64BIT_INT_ENTRY_SIZE); lpSeek also walks from the nearer end of the listpack.
// - lzf_c.c and lzfP.h: the compressor ported below (HLOG 16, VERY_FAST 1, MAX_OFF 8192, MAX_REF 264).
//
// The example: a timeline list of 64-bit post IDs in Twitter's snowflake layout (41 bits of milliseconds, 10 bits of
// worker, 12 bits of sequence), built by LPUSH one ID at a time, newest at the head. The IDs and their spacing (one
// every 0 to 120 s, from a fixed pseudo-random sequence) are this example's. The model builds the nodes push by push
// with Valkey's size rule and compress rule, then runs the LZF port over each compressed node's real listpack bytes.
// Simplifications: memory counts the quicklist and node structs, listpacks and LZF blocks, not the key, the object
// header or jemalloc's size classes; LPUSH's cost is the bytes memmove shifts in the head listpack, not realloc
// copies; the LZF hash table starts empty (in C it is uninitialised stack memory); one LINDEX at the middle of the
// list stands for any read deep inside it.

export type QlistFill = -1 | -2 | -5 | 16
export interface QlistSetup { fill: QlistFill; depth: number; length: number }

const LP_HDR = 6
const LP_EOF = 1
const INT64_ENTRY = 10 // LP_ENCODING_64BIT_INT_ENTRY_SIZE
const ID_DIGITS = 19 // the ID as a string, the sz quicklist uses for its estimate
const SIZE_ESTIMATE_OVERHEAD = 8
const SIZE_SAFETY_LIMIT = 8192
const OPTIMIZATION_LEVEL = [4096, 8192, 16384, 32768, 65536]
const MIN_COMPRESS_BYTES = 48
const MIN_COMPRESS_IMPROVE = 8
const NODE_STRUCT = 32
const QUICKLIST_STRUCT = 40
const LZF_HEADER = 8
const SNOWFLAKE_EPOCH = 1288834974657n
const START_MS = 1767225600000 // 2026-01-01T00:00:00Z, this example's

export const QLIST_FILLS: QlistFill[] = [-1, -2, -5, 16]
export const QLIST_FILL_NAME: Record<string, string> = { '-1': '-1 (4 Kb)', '-2': '-2 (8 Kb)', '-5': '-5 (64 Kb)', '16': '16 entries' }

export function vkqlistParams(params: Params): QlistSetup {
  const f = Number(p(params, 'fill', -2))
  const fill = (QLIST_FILLS.includes(f as QlistFill) ? f : -2) as QlistFill
  const depth = Math.max(0, Math.min(3, Math.round(Number(p(params, 'depth', 0)))))
  const length = Math.max(100, Math.min(200000, Math.round(Number(p(params, 'length', 100000)))))
  return { fill, depth, length }
}

/** quicklistNodeExceedsLimit(fill, new_sz, new_count). */
function exceeds(fill: number, sz: number, count: number) {
  if (fill < 0) return sz > OPTIMIZATION_LEVEL[Math.min(-fill - 1, 4)]
  if (sz > SIZE_SAFETY_LIMIT) return true
  return count > (fill === 0 ? 1 : fill)
}

/** mulberry32: a fixed pseudo-random sequence, so every run gives the same IDs. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let idCache: bigint[] = []
/** The list's IDs from the head (newest) to the tail (oldest). */
export function vkqlistIds(n: number): bigint[] {
  if (idCache.length < n) {
    const draw = rng(20261215)
    const out: bigint[] = []
    let ms = START_MS
    for (let i = 0; i < 200000; i++) {
      ms += Math.floor(draw() * 120001)
      const worker = Math.floor(draw() * 1024)
      const seq = Math.floor(draw() * 8)
      out.push(((BigInt(ms) - SNOWFLAKE_EPOCH) << 22n) | (BigInt(worker) << 12n) | BigInt(seq))
    }
    idCache = out // oldest first
  }
  return idCache.slice(0, n).reverse()
}

/** A listpack of 64-bit integers: header (total bytes, count), 10-byte entries, the end byte. */
export function vkqlistListpack(values: bigint[]): Uint8Array {
  const size = LP_HDR + values.length * INT64_ENTRY + LP_EOF
  const b = new Uint8Array(size)
  b[0] = size & 255; b[1] = (size >> 8) & 255; b[2] = (size >> 16) & 255; b[3] = (size >>> 24) & 255
  b[4] = values.length & 255; b[5] = (values.length >> 8) & 255
  let o = LP_HDR
  for (const v of values) {
    b[o] = 0xf4
    let x = v
    for (let k = 1; k <= 8; k++) { b[o + k] = Number(x & 255n); x >>= 8n }
    b[o + 9] = 9 // backlen: the entry's 9 bytes before it
    o += INT64_ENTRY
  }
  b[o] = 0xff
  return b
}

const HSIZE = 1 << 16
const htab = new Float64Array(HSIZE)
let base = 1
/** Length of lzf_compress's output (lzf_c.c, VERY_FAST), or 0 when it does not fit in outLen. */
export function vkqlistLzfLength(inp: Uint8Array, outLen: number): number {
  const n = inp.length
  if (!n || !outLen) return 0
  const b0 = base
  base += n + 1
  const idx = (h: number) => ((h >>> 8) - Math.imul(h, 5)) & (HSIZE - 1)
  let ip = 0
  let op = 1
  let lit = 0
  let hval = (inp[0] << 8) | inp[1]
  while (ip < n - 2) {
    hval = ((hval << 8) | inp[ip + 2]) >>> 0
    const slot = idx(hval)
    const ref = htab[slot] >= b0 ? htab[slot] - b0 : -1
    htab[slot] = b0 + ip
    const off = ip - ref - 1
    if (ref > 0 && off < 8192 && inp[ref + 2] === inp[ip + 2] && inp[ref] === inp[ip] && inp[ref + 1] === inp[ip + 1]) {
      let len = 2
      const maxlen = Math.min(n - ip - len, 264)
      if (op + 3 + 1 >= outLen && op - (lit ? 0 : 1) + 3 + 1 >= outLen) return 0
      op -= lit ? 0 : 1
      if (maxlen > 16) {
        let k = 0
        for (; k < 16; k++) { len++; if (inp[ref + len] !== inp[ip + len]) break }
        if (k === 16) { do len++; while (len < maxlen && inp[ref + len] === inp[ip + len]) }
      } else {
        do len++; while (len < maxlen && inp[ref + len] === inp[ip + len])
      }
      len -= 2
      ip++
      op += len < 7 ? 2 : 3
      lit = 0
      op++
      ip += len + 1
      if (ip >= n - 2) break
      ip -= 2
      hval = (inp[ip] << 8) | inp[ip + 1]
      hval = ((hval << 8) | inp[ip + 2]) >>> 0
      htab[idx(hval)] = b0 + ip
      ip++
      hval = ((hval << 8) | inp[ip + 2]) >>> 0
      htab[idx(hval)] = b0 + ip
      ip++
    } else {
      if (op >= outLen) return 0
      lit++; op++; ip++
      if (lit === 32) { lit = 0; op++ }
    }
  }
  if (op + 3 > outLen) return 0
  while (ip < n) {
    lit++; op++; ip++
    if (lit === 32) { lit = 0; op++ }
  }
  op -= lit ? 0 : 1
  return op
}

interface QNode { count: number; sz: number; compress: boolean }

function build(s: QlistSetup) {
  // listpack encoding until the next push would pass the node limit (t_list.c listTypeTryConvertListpack)
  let lpCount = 0
  let lpSz = LP_HDR + LP_EOF
  let nodes: QNode[] | null = null // nodes[0] is the head
  let convertedAt: number | null = null

  // __quicklistCompress, with flags only; called for the old head and the new head after each new head node
  const compressAround = (target: number) => {
    const ql = nodes!
    const len = ql.length
    if (s.depth === 0 || len < s.depth * 2) return
    let f = 0
    let r = len - 1
    let inDepth = false
    for (let d = 0; d < s.depth; d++) {
      ql[f].compress = false
      ql[r].compress = false
      if (f === target || r === target) inDepth = true
      if (f === r || f + 1 === r) return
      f++; r--
    }
    if (!inDepth) ql[target].compress = true
    ql[f].compress = true
    ql[r].compress = true
  }

  for (let i = 0; i < s.length; i++) {
    if (!nodes) {
      if (exceeds(s.fill, lpSz + ID_DIGITS, lpCount + 1)) {
        nodes = lpCount ? [{ count: lpCount, sz: lpSz, compress: false }] : []
        convertedAt = i
      } else {
        lpCount++; lpSz += INT64_ENTRY
        continue
      }
    }
    const head = nodes[0]
    if (head && !exceeds(s.fill, head.sz + ID_DIGITS + SIZE_ESTIMATE_OVERHEAD, head.count + 1)) {
      head.count++; head.sz += INT64_ENTRY
    } else {
      nodes.unshift({ count: 1, sz: LP_HDR + INT64_ENTRY + LP_EOF, compress: false })
      if (nodes.length > 1) compressAround(1)
      compressAround(0)
    }
  }
  return { nodes, lpCount, lpSz, convertedAt }
}

const cache = new Map<string, ReturnType<typeof compute>>()

export function vkqlistOutcome(s: QlistSetup) {
  const sig = `${s.fill}|${s.depth}|${s.length}`
  let o = cache.get(sig)
  if (!o) { o = compute(s); cache.set(sig, o) }
  return o
}

function compute(s: QlistSetup) {
  const b = build(s)
  const all = vkqlistIds(s.length)
  const middle = Math.floor(s.length / 2)
  if (!b.nodes) {
    const memory = b.lpSz
    return {
      encoding: 'listpack', nodes: 1, perNode: s.length, capacity: s.length, memory,
      memoryKb: Math.round(memory / 102.4) / 10, perEntry: Math.round(100 * memory / s.length) / 100,
      compressed: 0, raw: 1, lzfSaved: 0, lzfPct: 0, uncompressed: memory, nodeOverhead: 0,
      walkNodes: 0, walkEntries: middle > Math.floor(s.length / 2) ? s.length - 1 - middle : middle, decompress: 0,
      lpushMoves: memory - LP_HDR, headSz: memory, headCount: s.length, convertedAt: null as number | null,
      middleNode: 0, middleCompressed: false,
    }
  }
  const nodes = b.nodes
  // the real bytes of each compressed node, through the LZF port
  let start = 0
  let memory = QUICKLIST_STRUCT
  let compressed = 0
  let uncompressed = 0
  let stored = 0
  for (const nd of nodes) {
    const bytes = nd.compress && nd.sz >= MIN_COMPRESS_BYTES ? vkqlistListpack(all.slice(start, start + nd.count)) : null
    start += nd.count
    uncompressed += nd.sz
    let size = nd.sz
    if (bytes) {
      const z = vkqlistLzfLength(bytes, nd.sz)
      if (z !== 0 && z + MIN_COMPRESS_IMPROVE < nd.sz) { size = LZF_HEADER + z; compressed++ } else nd.compress = false
    } else nd.compress = false
    stored += size
    memory += NODE_STRUCT + size
  }
  // LINDEX key <middle>: quicklistGetIteratorAtIdx, then lpSeek inside the node
  const count = s.length
  let index = middle
  let fromHead = true
  if (index > Math.floor((count - 1) / 2)) { fromHead = false; index = count - 1 - index }
  let accum = 0
  let walk = 0
  let k = fromHead ? 0 : nodes.length - 1
  while (accum + nodes[k].count <= index) { accum += nodes[k].count; walk++; k += fromHead ? 1 : -1 }
  const target = nodes[k]
  const offset = fromHead ? index - accum : target.count - 1 - (index - accum)
  const inNode = offset > Math.floor(target.count / 2) ? target.count - 1 - offset : offset
  // the most IDs a head node reaches by LPUSH (the node made from the converted listpack can hold one more)
  let capacity = 1
  while (!exceeds(s.fill, LP_HDR + capacity * INT64_ENTRY + LP_EOF + ID_DIGITS + SIZE_ESTIMATE_OVERHEAD, capacity + 1)) capacity++
  const capSz = LP_HDR + capacity * INT64_ENTRY + LP_EOF
  const lzfSaved = uncompressed - stored
  return {
    encoding: 'quicklist', nodes: nodes.length, perNode: Math.round(100 * count / nodes.length) / 100, capacity, memory,
    memoryKb: Math.round(memory / 102.4) / 10, perEntry: Math.round(100 * memory / count) / 100,
    compressed, raw: nodes.length - compressed, lzfSaved, lzfPct: Math.round(1000 * lzfSaved / uncompressed) / 10, uncompressed,
    nodeOverhead: QUICKLIST_STRUCT + NODE_STRUCT * nodes.length + (LP_HDR + LP_EOF) * nodes.length,
    walkNodes: walk, walkEntries: inNode, decompress: target.compress ? target.sz : 0,
    lpushMoves: capSz - LP_HDR, headSz: nodes[0].sz, headCount: nodes[0].count, convertedAt: b.convertedAt,
    middleNode: k, middleCompressed: target.compress,
  }
}

const kb = (bytes: number) => `${Math.round(bytes / 102.4) / 10} KB`

type Step = (ctx: SimContext) => void

function vkqlistSteps(s: QlistSetup): Step[] {
  const o = vkqlistOutcome(s)
  const ql = o.encoding === 'quicklist'
  return [
    (ctx) => {
      ctx.emit({ hops: ['app', 'ql', 'head'], color: COLORS.request, tag: 'LPUSH timeline:42', back: true, backColor: COLORS.hit, backTag: `(integer) ${s.length}` })
      ctx.log('app', `LPUSH timeline:42 <post id>  x ${s.length}, newest at the head`, 'info')
      ctx.log('head', ql
        ? `the head listpack takes up to ${o.capacity} IDs (${kb(o.lpushMoves + LP_HDR)}); a push shifts up to ${o.lpushMoves} bytes`
        : `one listpack of ${s.length} IDs, ${o.memory} bytes: under the node limit, so no quicklist yet`, o.lpushMoves > 20000 ? 'warn' : 'ok')
    },
    (ctx) => {
      ctx.log('ql', ql
        ? `OBJECT ENCODING timeline:42 -> quicklist: ${o.nodes} nodes, ${o.perNode} IDs per node`
        : 'OBJECT ENCODING timeline:42 -> listpack', 'info')
      if (ql && o.convertedAt !== null) ctx.log('ql', `converted from listpack at push ${o.convertedAt + 1}`, 'info')
    },
    (ctx) => {
      if (s.depth > 0 && ql) {
        ctx.emit({ hops: ['head', 'inner', 'lzf'], color: COLORS.sync, tag: 'compress inner node' })
        ctx.log('lzf', o.compressed
          ? `list-compress-depth ${s.depth}: ${o.compressed} inner nodes LZF-compressed, ${kb(o.lzfSaved)} saved (${o.lzfPct}%)`
          : `list-compress-depth ${s.depth}: no node is far enough from both ends to compress`, 'info')
      } else {
        ctx.log('inner', ql ? 'list-compress-depth 0: every node stays a plain listpack' : 'a listpack-encoded list is never compressed', 'info')
      }
      ctx.log('ql', `list memory ${kb(o.memory)}, ${o.perEntry} bytes per ID`, 'info')
    },
    (ctx) => {
      ctx.emit({ hops: ['app', 'ql', 'head'], color: COLORS.request, tag: 'LRANGE timeline:42 0 19', back: true, backColor: COLORS.hit, backTag: '20 IDs' })
      ctx.log('app', 'LRANGE timeline:42 0 19: the first page comes from the head node, never compressed', 'ok')
    },
    (ctx) => {
      const middle = Math.floor(s.length / 2)
      ctx.emit({ hops: ['app', 'ql', 'inner'], color: o.walkNodes > 500 ? COLORS.miss : COLORS.request, tag: `LINDEX timeline:42 ${middle}`, back: true, backColor: COLORS.hit, backTag: '1 ID' })
      ctx.log('app', `LINDEX timeline:42 ${middle}: skips ${o.walkNodes} nodes, then ${o.walkEntries} entries inside one`, o.walkNodes > 500 ? 'warn' : 'info')
      if (o.decompress) {
        ctx.emit({ hops: ['inner', 'lzf'], color: o.decompress > 20000 ? COLORS.miss : COLORS.sync, tag: `decompress ${kb(o.decompress)}`, delay: 0.4 })
        ctx.log('lzf', `the node is compressed: LINDEX decompresses all ${o.decompress} bytes of it to read one ID`, o.decompress > 20000 ? 'warn' : 'info')
      }
    },
    () => {},
  ]
}

/** One step per cycle: the pushes, the encoding, compression and memory, a first page, a read in the middle. */
export function vkqlistCycle(round: number, ctx: SimContext) {
  const steps = vkqlistSteps(vkqlistParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkqlistStats(ctx: SimContext): Stat[] {
  const s = vkqlistParams(ctx.params)
  const o = vkqlistOutcome(s)
  return [
    { node: 'app', label: 'LINDEX nodes walked', value: String(o.walkNodes), num: o.walkNodes, tone: o.walkNodes > 500 ? 'bad' : 'neutral' },
    { node: 'app', label: 'LINDEX entries scanned', value: String(o.walkEntries), num: o.walkEntries },
    { node: 'ql', label: 'Encoding', value: o.encoding },
    { node: 'ql', label: 'Nodes', value: String(o.nodes), num: o.nodes },
    { node: 'ql', label: 'IDs per node', value: String(o.perNode), num: o.perNode },
    { node: 'ql', label: 'List memory', value: `${o.memoryKb} KB`, num: o.memoryKb },
    { node: 'ql', label: 'Bytes per ID', value: String(o.perEntry), num: o.perEntry, tone: o.perEntry > 12 ? 'bad' : 'good' },
    { node: 'head', label: 'LPUSH shifts up to', value: `${o.lpushMoves} bytes`, num: o.lpushMoves, tone: o.lpushMoves > 20000 ? 'bad' : 'good' },
    { node: 'head', label: 'Head node size', value: `${o.headSz} bytes`, num: o.headSz },
    { node: 'inner', label: 'Compressed nodes', value: String(o.compressed), num: o.compressed },
    { node: 'inner', label: 'Plain nodes', value: String(o.raw), num: o.raw },
    { node: 'lzf', label: 'LZF saved', value: `${o.lzfPct}%`, num: o.lzfPct },
    { node: 'lzf', label: 'LINDEX decompresses', value: `${o.decompress} bytes`, num: o.decompress, tone: o.decompress > 20000 ? 'bad' : o.decompress ? 'neutral' : 'good' },
  ]
}

export function vkqlistConfig(ctx: SimContext): ConfigFile[] {
  const s = vkqlistParams(ctx.params)
  const o = vkqlistOutcome(s)
  const debug = o.encoding === 'quicklist'
    ? `encoding:quicklist ... ql_nodes:${o.nodes} ql_avg_node:${o.perNode.toFixed(2)} ql_listpack_max:${s.fill} ql_compressed:${s.depth ? 1 : 0} ql_uncompressed_size:${o.uncompressed}`
    : 'encoding:listpack ...'
  return [
    { node: 'ql', path: 'valkey.conf', text: [`list-max-listpack-size ${s.fill}`, `list-compress-depth ${s.depth}`].join('\n') },
    {
      node: 'app',
      path: 'valkey-cli (model numbers)',
      text: [
        '> OBJECT ENCODING timeline:42',
        `"${o.encoding}"`,
        '> DEBUG OBJECT timeline:42',
        debug,
        `> LINDEX timeline:42 ${Math.floor(s.length / 2)}`,
        `# ${o.walkNodes} nodes skipped, ${o.walkEntries} entries scanned${o.decompress ? `, ${o.decompress} bytes decompressed` : ''}`,
      ].join('\n'),
    },
  ]
}
