import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Pipelining in Valkey: round trips per batch, fewer system calls, and the replies that wait in server memory ──
//
// Valkey docs, Pipelining (valkey.io/topics/pipelining): without pipelining a client sends a command and waits for
// its reply, paying one round trip (RTT) per command ("if the RTT time is 250 milliseconds ... even if the server is
// able to process 100k requests per second, we'll be able to process at max four requests per second"); loopback RTT
// is "typically sub-millisecond, but even this will add up". With pipelining the client sends many commands and
// reads the replies afterwards, paying the RTT once per batch. It is also about socket I/O: one read() and one
// write() system call serve many commands, so throughput "initially increases almost linearly with longer
// pipelines, and eventually reaches 10 times the baseline". "While the client sends commands using pipelining, the
// server will be forced to queue the replies, using memory", so send batches of "a reasonable number, for instance
// 10k commands": "the speed will be nearly the same". A read, compute, write sequence cannot be pipelined, because
// the write needs the read's reply; a script can do it on the server.
// Valkey docs, Client handling (valkey.io/topics/clients): normal clients have no output buffer limit by default;
// client connections can lead to "data eviction or out-of-memory errors"; maxmemory-clients (default 0, off) closes
// the clients using the most memory once all clients together pass it, and 5% is suggested as a start.
// valkey.conf (9.2.2): client-output-buffer-limit normal 0 0 0; maxmemory-clients 0; maxmemory-policy noeviction,
// which answers writes that need memory with an error and keeps serving reads such as GET.
// Source, valkey-io/valkey 9.2.2: evict.c freeMemoryGetNotCountedMemory leaves out only replica buffers, the AOF
// buffer and slot export buffers, so a normal client's queued replies count against maxmemory; server.c
// shared.oomerr "-OOM command not allowed when used memory > 'maxmemory'."; networking.c getClientEvictionLimit
// (a percentage of maxmemory) and evictClients ("Evicting client: ...", largest clients first).
//
// The story: a nightly job reads 1000000 product keys with GET, 100-byte values, over one connection, using a
// client that writes a whole batch before it reads any reply (valkey-py's pipeline does this). The server's
// used_memory is 960 MB of data under maxmemory 1gb, maxmemory-policy noeviction; other clients write meanwhile.
// Simplifications, all this example's: the three round-trip times; the server spends 1 µs per GET plus 9 µs per
// batch on its read() and write() calls (so 100000 GETs a second one at a time and up to 10 times that pipelined,
// the two figures from the docs); client-side CPU, bandwidth and the time to transfer the bytes are not counted;
// every reply of a batch waits in the output buffer until the batch has been sent (kernel socket buffers are not
// counted), at 108 bytes per reply ($100, the value, CRLF) with no allocator overhead; the job's client is evicted
// as soon as its own buffer passes maxmemory-clients, and the job is not retried.

export type VkpipeRtt = 'host' | 'zone' | 'region'
export interface VkpipeSetup { batch: number; rtt: VkpipeRtt; limit: boolean }

/** This example's workload. */
export const VKPIPE_COMMANDS = 1_000_000
export const VKPIPE_REPLY_BYTES = 108
/** This example's round-trip times, in ms. */
export const VKPIPE_RTT_MS: Record<VkpipeRtt, number> = { host: 0.1, zone: 0.5, region: 50 }
/** This example's server costs, in µs. */
export const VKPIPE_PER_COMMAND_US = 1
export const VKPIPE_PER_BATCH_US = 9
/** valkey.conf sizes: 1mb = 1048576 bytes. */
const MB = 1024 * 1024
export const VKPIPE_DATA_MB = 960
export const VKPIPE_MAXMEMORY_MB = 1024
export const VKPIPE_CLIENT_LIMIT_MB = VKPIPE_MAXMEMORY_MB * 0.05
export const VKPIPE_BATCHES = [1, 10, 100, 1000, 10000, 100000, 1000000]

export function vkpipeParams(params: Params): VkpipeSetup {
  const r = String(p(params, 'rtt', 'zone'))
  const b = Number(p(params, 'batch', '1'))
  return {
    batch: VKPIPE_BATCHES.includes(b) ? b : 1,
    rtt: (r === 'host' || r === 'region' ? r : 'zone') as VkpipeRtt,
    limit: Boolean(p(params, 'limit', false)),
  }
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d

export function vkpipeOutcome(s: VkpipeSetup) {
  const rttMs = VKPIPE_RTT_MS[s.rtt]
  const roundTrips = Math.ceil(VKPIPE_COMMANDS / s.batch)
  const networkS = (roundTrips * rttMs) / 1000
  const serverS = (roundTrips * VKPIPE_PER_BATCH_US + VKPIPE_COMMANDS * VKPIPE_PER_COMMAND_US) / 1e6
  const totalS = networkS + serverS
  const batchReplyMb = (s.batch * VKPIPE_REPLY_BYTES) / MB
  const evicted = s.limit && batchReplyMb > VKPIPE_CLIENT_LIMIT_MB
  const queuedMb = evicted ? VKPIPE_CLIENT_LIMIT_MB : batchReplyMb
  const usedPeakMb = VKPIPE_DATA_MB + queuedMb
  const overMb = Math.max(0, usedPeakMb - VKPIPE_MAXMEMORY_MB)
  return {
    ...s,
    rttMs,
    roundTrips,
    networkS: round(networkS, 4),
    serverS: round(serverS, 4),
    totalS: round(totalS, 4),
    perSecond: Math.round(VKPIPE_COMMANDS / totalS),
    batchReplyMb: round(batchReplyMb, 2),
    queuedMb: round(queuedMb, 2),
    usedPeakMb: round(usedPeakMb, 1),
    overMb: round(overMb, 1),
    oom: overMb > 0,
    evicted,
    done: !evicted,
    speedup: round((VKPIPE_COMMANDS * (rttMs / 1000 + (VKPIPE_PER_BATCH_US + VKPIPE_PER_COMMAND_US) / 1e6)) / totalS, 1),
  }
}

export function vkpipeTime(t: number): string {
  if (t >= 3600) return `${Math.round(t)} s, ${round(t / 3600, 1)} h`
  if (t >= 100) return `${Math.round(t)} s`
  if (t >= 10) return `${t.toFixed(1)} s`
  return `${t.toFixed(2)} s`
}

function size(mb: number): string {
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  const kb = mb * 1024
  return kb >= 1 ? `${kb.toFixed(1)} KB` : `${Math.round(kb * 1024)} bytes`
}

const rttName: Record<VkpipeRtt, string> = { host: 'same host, 0.1 ms', zone: 'same data centre, 0.5 ms', region: 'another region, 50 ms' }

type Step = (ctx: SimContext) => void

function vkpipeSteps(s: VkpipeSetup): Step[] {
  const o = vkpipeOutcome(s)
  const one = s.batch === 1
  const send: Step = (ctx) => {
    if (one) {
      ctx.emit({ hops: ['app', 'net', 'valkey'], color: COLORS.request, tag: 'GET product:1', back: true, backColor: COLORS.hit, backTag: '$100 ...' })
      ctx.emit({ hops: ['app', 'net', 'valkey'], color: COLORS.request, tag: 'GET product:2', back: true, backColor: COLORS.hit, backTag: '$100 ...', delay: 0.8 })
      ctx.log('app', `one GET, then wait ${o.rttMs} ms for its reply: ${o.roundTrips} round trips`, 'warn')
    } else {
      ctx.emit({ hops: ['app', 'net', 'valkey'], color: COLORS.request, tag: `${s.batch} GETs in one write` })
      ctx.emit({ hops: ['app', 'net', 'valkey'], color: COLORS.request, tag: 'GET product:...', delay: 0.15 })
      ctx.log('app', `batch of ${s.batch} GETs written before any reply is read: ${o.roundTrips} round trips`, 'info')
    }
  }
  const run: Step = (ctx) => {
    ctx.emit({ hops: ['valkey', 'outbuf'], color: COLORS.sync, tag: one ? '1 reply' : `${s.batch} replies` })
    ctx.log('valkey', `server busy ${vkpipeTime(o.serverS)} in all: ${VKPIPE_PER_COMMAND_US} µs a GET + ${VKPIPE_PER_BATCH_US} µs of read() and write() a batch`, 'info')
    if (o.evicted) {
      ctx.log('outbuf', `the job's output buffer passes ${VKPIPE_CLIENT_LIMIT_MB.toFixed(1)} MB (maxmemory-clients 5%)`, 'err')
      ctx.log('outbuf', 'Evicting client: id=7 addr=10.0.2.15:51544 ... omem=53687091', 'err')
    } else {
      ctx.log('outbuf', `replies waiting for the client: up to ${size(o.queuedMb)} (client-output-buffer-limit normal 0 0 0)`, o.queuedMb > 50 ? 'warn' : 'info')
    }
  }
  const others: Step = (ctx) => {
    if (o.oom) {
      ctx.emit({ hops: ['others', 'valkey'], color: COLORS.request, tag: 'SET cart:9', back: true, backColor: COLORS.error, backTag: '-OOM command not allowed' })
      ctx.log('others', `used_memory ${o.usedPeakMb} MB > maxmemory 1gb: writes refused, GETs still served`, 'err')
    } else {
      ctx.emit({ hops: ['others', 'valkey'], color: COLORS.request, tag: 'SET cart:9', back: true, backColor: COLORS.hit, backTag: 'OK' })
      ctx.log('others', `used_memory peaks at ${o.usedPeakMb} MB, under maxmemory 1gb`, 'ok')
    }
  }
  const reply: Step = (ctx) => {
    if (o.evicted) {
      ctx.emit({ hops: ['outbuf', 'net', 'app'], color: COLORS.error, tag: 'connection closed', dropAt: 2, dropTag: 'client evicted' })
      ctx.log('app', 'the batch fails: ConnectionError, no replies; the job stops', 'err')
      return
    }
    ctx.emit({ hops: ['outbuf', 'net', 'app'], color: COLORS.hit, tag: one ? '$100 ...' : `${s.batch} replies, in order` })
    ctx.log('app', `${VKPIPE_COMMANDS} GETs in ${vkpipeTime(o.totalS)} (${rttName[s.rtt]}), ${o.perSecond} a second`, 'ok')
  }
  return [send, run, others, reply, () => {}]
}

/** One step of a batch per cycle, then a pause before it repeats. */
export function vkpipeCycle(n: number, ctx: SimContext) {
  const steps = vkpipeSteps(vkpipeParams(ctx.params))
  const i = n % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.5
}

export function vkpipeStats(ctx: SimContext): Stat[] {
  const s = vkpipeParams(ctx.params)
  const o = vkpipeOutcome(s)
  return [
    o.done
      ? { node: 'app', label: 'Job time', value: vkpipeTime(o.totalS), num: o.totalS, tone: o.totalS > 60 ? 'bad' : 'good' }
      : { node: 'app', label: 'Job time', value: 'did not finish', tone: 'bad' },
    { node: 'app', label: 'Round trips', value: String(o.roundTrips), num: o.roundTrips, tone: o.roundTrips > 10000 ? 'bad' : 'neutral' },
    { node: 'app', label: 'GETs a second', value: o.done ? String(o.perSecond) : '0', num: o.done ? o.perSecond : 0 },
    { node: 'app', label: 'Job', value: o.done ? 'done' : 'failed: client evicted', tone: o.done ? 'good' : 'bad', failure: o.evicted ? 'The job connection was evicted' : undefined },
    { node: 'net', label: 'Round-trip time', value: `${o.rttMs} ms`, num: o.rttMs },
    { node: 'net', label: 'Waiting on the network', value: vkpipeTime(o.networkS), num: o.networkS, tone: o.networkS > o.serverS ? 'bad' : 'good' },
    { node: 'valkey', label: 'Server busy', value: vkpipeTime(o.serverS), num: o.serverS },
    { node: 'valkey', label: 'Memory used, peak', value: `${o.usedPeakMb} MB of 1024`, num: o.usedPeakMb, tone: o.oom ? 'bad' : 'neutral' },
    { node: 'outbuf', label: 'Replies queued, peak', value: size(o.queuedMb), num: o.queuedMb, tone: o.queuedMb > 50 ? 'bad' : 'neutral' },
    { node: 'outbuf', label: 'Client memory limit', value: s.limit ? `${VKPIPE_CLIENT_LIMIT_MB.toFixed(1)} MB (5%)` : 'none (0)' },
    { node: 'outbuf', label: 'Clients evicted', value: o.evicted ? '1' : '0', num: o.evicted ? 1 : 0, tone: o.evicted ? 'bad' : 'neutral' },
    { node: 'others', label: 'Over maxmemory by', value: `${o.overMb} MB`, num: o.overMb, tone: o.oom ? 'bad' : 'good' },
    { node: 'others', label: 'Their writes', value: o.oom ? 'refused: OOM' : 'accepted', tone: o.oom ? 'bad' : 'good', failure: o.oom ? 'used_memory is over maxmemory' : undefined },
  ]
}

export function vkpipeConfig(ctx: SimContext): ConfigFile[] {
  const s = vkpipeParams(ctx.params)
  const o = vkpipeOutcome(s)
  return [{
    node: 'valkey',
    path: 'valkey.conf',
    text: [
      'maxmemory 1gb',
      'maxmemory-policy noeviction',
      'client-output-buffer-limit normal 0 0 0',
      `maxmemory-clients ${s.limit ? '5%' : '0'}`,
    ].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `${VKPIPE_COMMANDS} GETs of 100-byte values, ${s.batch === 1 ? 'one at a time' : `pipelined in batches of ${s.batch}`}`,
      `round-trip time: ${rttName[s.rtt]}`,
      `round trips: ${o.roundTrips}; network ${vkpipeTime(o.networkS)} + server ${vkpipeTime(o.serverS)}`,
      `replies queued per batch: ${size(o.batchReplyMb)}; data already in memory: ${VKPIPE_DATA_MB} MB`,
    ].join('\n'),
  }]
}
