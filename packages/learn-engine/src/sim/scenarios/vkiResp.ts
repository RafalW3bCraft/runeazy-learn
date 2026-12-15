import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── RESP framing and the client query buffer: what a SET costs the server before it runs ──
//
// Valkey docs, Serialization protocol specification (valkey.io/topics/protocol): clients send commands as an array of
// bulk strings, *<count>\r\n then $<length>\r\n<data>\r\n per argument; bulk strings are limited to 512 MB by default
// (proto-max-bulk-len); a request that does not start with * is parsed as an inline command.
// Valkey docs, Client handling (valkey.io/topics/clients): the query buffer accumulates commands from the client; the
// connection is closed when it reaches client-query-buffer-limit, 1 GB by default; from Valkey 8.0 a client that has
// not authenticated is limited to 1 MB.
// valkey.conf (9.2.2): # client-query-buffer-limit 1gb, # proto-max-bulk-len 512mb (must be 1mb or greater),
// # maxmemory-policy noeviction; with noeviction the server replies with errors to commands that use more memory, like
// SET, and keeps serving reads like GET.
// Source, valkey-io/valkey 9.2.2: server.h PROTO_IOBUF_LEN 16 KB (one read), PROTO_INLINE_MAX_SIZE 64 KB,
// PROTO_MBULK_BIG_ARG 32 KB. networking.c parseMultibulk: a bulk length above proto_max_bulk_len is
// "Protocol error: invalid bulk length" and the client is closed after the reply, before any of the data is read; for a
// length >= PROTO_MBULK_BIG_ARG the query buffer is made room for length + 2 bytes at once (sdsMakeRoomForNonGreedy),
// and the argument becomes the string object without a copy. readToQueryBuf: a client with no private buffer reads
// into the thread's shared query buffer (introduced in Valkey 8.0, #258); after each read, when sdslen(querybuf) plus the
// MULTI queue's argv bytes exceed client_max_querybuf_len, handleQbLimitReached logs "Closing client that reached max
// query buffer length" and frees the client. evict.c freeMemoryGetNotCountedMemory leaves out only replica and AOF
// buffers, so query buffers count as used memory; server.c processCommand rejects a deny-oom command with
// "-OOM command not allowed when used memory > 'maxmemory'."
//
// The story: N application connections each stream SET img:<n> <value> commands to one Valkey. You choose the value
// size, the number of connections and client-query-buffer-limit.
// Simplifications, all this example's: at the moment shown every connection is in the middle of one SET, so each
// holds one argument's buffer (big arguments are read one at a time, so pipelining more SETs does not add to it);
// values under 32 KB arrive with each 16 KB read ending on a frame boundary, so the client keeps no private buffer;
// the keys take 800 MB and maxmemory is 2gb; per-client structures, output buffers and allocator rounding are not
// counted; a client closed at the limit is counted at its full reservation, which it holds until it is freed.
// The MULTI queue, inline commands and the unauthenticated limits are described, not modelled.

export type VkrespValue = '100b' | '64kb' | '2mb' | '64mb' | '600mb'
export type VkrespLimit = '1gb' | '16mb' | '1mb'
export interface VkrespSetup { value: VkrespValue; clients: number; limit: VkrespLimit }

const KB = 1024
const MB = 1024 * 1024
export const VKRESP_VALUE_BYTES: Record<VkrespValue, number> = { '100b': 100, '64kb': 64 * KB, '2mb': 2 * MB, '64mb': 64 * MB, '600mb': 600 * MB }
export const VKRESP_LIMIT_BYTES: Record<VkrespLimit, number> = { '1gb': 1024 * MB, '16mb': 16 * MB, '1mb': MB }
/** server.h: one read into the query buffer. */
export const VKRESP_IOBUF = 16 * KB
/** server.h PROTO_MBULK_BIG_ARG. */
export const VKRESP_BIG_ARG = 32 * KB
/** valkey.conf default proto-max-bulk-len 512mb. */
export const VKRESP_MAX_BULK = 512 * MB
/** This example's: memory the keys use, and maxmemory 2gb. */
export const VKRESP_KEYS_MB = 800
export const VKRESP_MAXMEMORY_MB = 2048
export const VKRESP_KEY = 'img:42'

const valueName: Record<VkrespValue, string> = { '100b': '100 B', '64kb': '64 KB', '2mb': '2 MB', '64mb': '64 MB', '600mb': '600 MB' }

export function vkrespParams(params: Params): VkrespSetup {
  const v = String(p(params, 'value', '100b'))
  const l = String(p(params, 'limit', '1gb'))
  return {
    value: (v in VKRESP_VALUE_BYTES ? v : '100b') as VkrespValue,
    clients: Number(p(params, 'clients', 300)),
    limit: (l in VKRESP_LIMIT_BYTES ? l : '1gb') as VkrespLimit,
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Bytes of *3 $3 SET $6 img:42 $<n> <value> with every CRLF. */
export function vkrespFrame(valueBytes: number) {
  const header = `*3\r\n$3\r\nSET\r\n$${VKRESP_KEY.length}\r\n${VKRESP_KEY}\r\n$${valueBytes}\r\n`
  return { header: header.length, frame: header.length + valueBytes + 2 }
}

export function vkrespOutcome(s: VkrespSetup) {
  const valueBytes = VKRESP_VALUE_BYTES[s.value]
  const limitBytes = VKRESP_LIMIT_BYTES[s.limit]
  const { header, frame } = vkrespFrame(valueBytes)
  /** The $ line is checked against proto-max-bulk-len before any data is read. */
  const rejected = valueBytes > VKRESP_MAX_BULK
  const bigArg = !rejected && valueBytes >= VKRESP_BIG_ARG
  /** A big argument gets length + 2 bytes reserved as soon as its $ line is parsed. */
  const perClientBytes = bigArg ? valueBytes + 2 : 0
  /** After a read, the bytes in the buffer are compared with client-query-buffer-limit. */
  const closedAtLimit = bigArg && valueBytes + 2 > limitBytes
  const perClientMb = perClientBytes / MB
  const totalMb = round1((s.clients * perClientBytes) / MB)
  const usedMb = round1(VKRESP_KEYS_MB + totalMb)
  const oom = usedMb > VKRESP_MAXMEMORY_MB
  const closed = rejected || closedAtLimit ? s.clients : 0
  const perRead = frame <= VKRESP_IOBUF ? Math.floor(VKRESP_IOBUF / frame) : 0
  let writes: string
  if (rejected) writes = 'Protocol error, closed'
  else if (closedAtLimit) writes = 'closed at the limit'
  else if (oom) writes = '-OOM, reads still served'
  else writes = 'OK'
  return {
    ...s,
    valueBytes,
    limitBytes,
    header,
    frame,
    rejected,
    bigArg,
    perClientBytes,
    perClientMb,
    totalMb,
    usedMb,
    oom,
    closedAtLimit,
    closed,
    perRead,
    writes,
    headroomMb: round1(VKRESP_MAXMEMORY_MB - usedMb),
  }
}

function perClientText(bytes: number) {
  if (bytes === 0) return '0: shared buffer'
  if (bytes < MB) return `${round1(bytes / KB)} KB`
  return `${round1(bytes / MB)} MB`
}

type Step = (ctx: SimContext) => void

function vkrespSteps(s: VkrespSetup): Step[] {
  const o = vkrespOutcome(s)
  const v = valueName[s.value]
  const send: Step = (ctx) => {
    ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: `SET ${VKRESP_KEY} (${v})` })
    ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: `$${o.valueBytes}`, delay: 0.3 })
    ctx.log('app', `${s.clients} connections each send SET ${VKRESP_KEY} with a ${v} value: ${o.frame} bytes on the wire`, 'info')
  }
  const header: Step = (ctx) => {
    if (o.rejected) {
      ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: `$${o.valueBytes}`, back: true, backColor: COLORS.error, backTag: 'invalid bulk length' })
      ctx.log('parser', `$${o.valueBytes} is above proto-max-bulk-len 512mb: -ERR Protocol error: invalid bulk length`, 'err')
      ctx.log('parser', 'nothing reserved; each client is closed after the reply', 'warn')
      return
    }
    if (o.bigArg) {
      ctx.emit({ hops: ['parser', 'qbuf'], color: COLORS.sync, tag: `reserve ${o.valueBytes + 2} bytes` })
      ctx.log('parser', `*3, $3 SET, $6 ${VKRESP_KEY}, $${o.valueBytes}: a big argument (32 KB or more)`, 'info')
      ctx.log('qbuf', `each client's query buffer is sized to ${o.valueBytes + 2} bytes before the value arrives`, 'warn')
    } else {
      ctx.emit({ hops: ['parser', 'qbuf'], color: COLORS.hit, tag: `${o.perRead} commands per read` })
      ctx.log('parser', `one 16 KB read holds ${o.perRead} whole ${o.frame}-byte frames; each is parsed and run`, 'ok')
      ctx.log('qbuf', 'nothing left over: the client goes back to the shared query buffer', 'ok')
    }
  }
  const fill: Step = (ctx) => {
    if (o.rejected) {
      ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: 'value bytes', dropAt: 1, dropTag: 'connection closed' })
      ctx.log('app', `${o.closed} connections closed by the server; other clients are not affected`, 'err')
      return
    }
    if (!o.bigArg) {
      ctx.emit({ hops: ['app', 'parser'], color: COLORS.request, tag: 'next 16 KB', back: true, backColor: COLORS.hit, backTag: '+OK x' + o.perRead })
      ctx.log('qbuf', 'query buffers held across reads: 0 MB', 'ok')
      return
    }
    ctx.emit({ hops: ['app', 'parser', 'qbuf'], color: COLORS.request, tag: 'value bytes' })
    if (o.closedAtLimit) {
      ctx.emit({ hops: ['qbuf', 'parser'], color: COLORS.error, tag: `over ${s.limit}`, delay: 0.4 })
      ctx.log('qbuf', `${s.limit} received, value not complete: Closing client that reached max query buffer length`, 'err')
      ctx.log('qbuf', `client_query_buffer_limit_disconnections += ${o.closed}`, 'err')
    } else {
      ctx.log('qbuf', `${s.clients} x ${perClientText(o.perClientBytes)} = ${o.totalMb} MB of query buffers`, o.oom ? 'warn' : 'info')
    }
  }
  const run: Step = (ctx) => {
    if (o.rejected || o.closedAtLimit) {
      ctx.emit({ hops: ['parser', 'app'], color: COLORS.error, tag: 'connection closed' })
      ctx.log('app', `every SET of ${v} fails; the client reconnects and tries again`, 'err')
      return
    }
    ctx.emit({ hops: ['qbuf', 'mem'], color: COLORS.sync, tag: `used ${o.usedMb} MB` })
    if (o.oom) {
      ctx.emit({ hops: ['parser', 'app'], color: COLORS.error, tag: '-OOM command not allowed', delay: 0.3 })
      ctx.log('mem', `used_memory ${o.usedMb} MB > maxmemory 2048 MB; buffers cannot be evicted`, 'err')
      ctx.log('parser', "SET rejected: -OOM command not allowed when used memory > 'maxmemory'.", 'err')
    } else {
      ctx.emit({ hops: ['parser', 'app'], color: COLORS.hit, tag: '+OK', delay: 0.3 })
      ctx.log('mem', `used_memory ${o.usedMb} MB of 2048 MB: ${o.headroomMb} MB left`, 'ok')
    }
  }
  return [send, header, fill, run, () => {}]
}

/** One step of a SET's way through the parser per cycle, then a pause before it repeats. */
export function vkrespCycle(round: number, ctx: SimContext) {
  const steps = vkrespSteps(vkrespParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.6
}

export function vkrespStats(ctx: SimContext): Stat[] {
  const s = vkrespParams(ctx.params)
  const o = vkrespOutcome(s)
  const bad = o.rejected || o.closedAtLimit || o.oom
  return [
    { node: 'app', label: 'Connections sending', value: String(s.clients), num: s.clients },
    { node: 'app', label: 'Writes', value: o.writes, tone: bad ? 'bad' : 'good', failure: bad ? `SET of ${valueName[s.value]}: ${o.writes}` : undefined },
    { node: 'parser', label: 'Bytes per command frame', value: String(o.frame), num: o.frame },
    o.perRead
      ? { node: 'parser', label: 'Commands per read', value: String(o.perRead), num: o.perRead }
      : { node: 'parser', label: 'Commands per read', value: o.rejected ? 'none: rejected' : 'one spans many reads', num: 0 },
    { node: 'parser', label: 'Argument path', value: o.rejected ? 'refused at the $ line' : o.bigArg ? 'big argument, no copy' : 'copied from the buffer', tone: o.rejected ? 'bad' : 'neutral' },
    { node: 'qbuf', label: 'Query buffer, per client', value: perClientText(o.perClientBytes), num: round1(o.perClientMb * 1000) / 1000 },
    { node: 'qbuf', label: 'Query buffers, all clients', value: `${o.totalMb} MB`, num: o.totalMb, tone: o.oom ? 'bad' : 'neutral' },
    { node: 'qbuf', label: 'Clients closed', value: String(o.closed), num: o.closed, tone: o.closed ? 'bad' : 'good' },
    { node: 'mem', label: 'Used memory', value: `${o.usedMb} MB`, num: o.usedMb, tone: o.oom ? 'bad' : 'good', failure: o.oom ? 'used_memory above maxmemory' : undefined },
    { node: 'mem', label: 'Memory for keys', value: `${VKRESP_KEYS_MB} MB`, num: VKRESP_KEYS_MB },
    { node: 'mem', label: 'maxmemory', value: `${VKRESP_MAXMEMORY_MB} MB`, num: VKRESP_MAXMEMORY_MB },
  ]
}

export function vkrespConfig(ctx: SimContext): ConfigFile[] {
  const s = vkrespParams(ctx.params)
  const o = vkrespOutcome(s)
  return [{
    node: 'qbuf',
    path: 'valkey.conf',
    text: [
      `client-query-buffer-limit ${s.limit}`,
      'proto-max-bulk-len 512mb',
      'maxmemory 2gb',
      'maxmemory-policy noeviction',
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `connections: ${s.clients}, each in the middle of one SET`,
      `SET ${VKRESP_KEY} with a ${valueName[s.value]} value: ${o.header} header bytes + ${o.valueBytes} + 2`,
      `keys already stored: ${VKRESP_KEYS_MB} MB`,
      o.bigArg ? `reserved per client: ${o.valueBytes + 2} bytes` : o.rejected ? 'refused at the $ line' : 'no private query buffer',
      `used memory: ${o.usedMb} MB of ${VKRESP_MAXMEMORY_MB} MB`,
    ].join('\n'),
  }]
}
