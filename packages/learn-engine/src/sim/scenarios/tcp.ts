import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, SPEED, p } from '../types'

// ── Inside TCP: one download, segment by segment ──
//
// A teaching model of a server sending SEGMENTS full segments to a client after the handshake, one round trip at a
// time, as captured at the client. Each round the server sends what both the congestion window (cwnd) and the client's receive window (rwnd)
// allow; the client acknowledges cumulatively. A lost segment is repaired by fast retransmit after three duplicate
// ACKs, or, when too few later segments arrive to produce them, by a retransmission timeout.

export const MSS = 1460
export const SEGMENTS = 40
/** This model's starting congestion window, in segments. Real stacks choose their own. */
export const INITIAL_CWND = 4
/** RFC 6298 2.4: an RTO below 1 second SHOULD be rounded up to 1 second. */
export const MIN_RTO_MS = 1000
/** Initial sequence numbers, fixed so the trace can be followed; real stacks pick them unpredictably (RFC 9293 3.4.1). */
export const CLIENT_ISN = 1000
export const SERVER_ISN = 5000

export type Loss = 'none' | 'early' | 'tail'
export type EventKind = 'syn' | 'data' | 'ack' | 'dup' | 'lost' | 'retx' | 'timeout' | 'fin'
export interface TcpEvent { t: number; dir: 'c2s' | 's2c' | 'timer'; kind: EventKind; text: string; seg?: number }
export interface TcpRound { t: number; window: number; cwnd: number; sent: number[]; lost: number | null; dupAcks: number; outcome: 'acked' | 'fast-retransmit' | 'timeout' }

/** Relative sequence number of the first byte of segment i (1-based); the SYN took sequence number 0. */
export const seqOf = (i: number) => (i - 1) * MSS + 1
export const lostSegment = (loss: Loss) => (loss === 'early' ? 5 : loss === 'tail' ? SEGMENTS : null)
/** RFC 6298 2.2: after the first RTT sample R, SRTT = R and RTTVAR = R/2, so RTO = R + 4 x R/2 = 3R; then 2.4's 1 s floor. */
export const rtoAfterFirstSample = (rtt: number) => Math.max(MIN_RTO_MS, 3 * rtt)

export function transfer(rtt: number, loss: Loss, rwnd: number) {
  const events: TcpEvent[] = []
  const rounds: TcpRound[] = []
  // Handshake: the SYN occupies one sequence number, so data starts at relative sequence 1 (RFC 9293 3.4, 3.5).
  events.push({ t: 0, dir: 'c2s', kind: 'syn', text: `Flags [S], seq ${CLIENT_ISN}, win 65535, options [mss ${MSS},wscale 7]` })
  events.push({ t: rtt, dir: 's2c', kind: 'syn', text: `Flags [S.], seq ${SERVER_ISN}, ack ${CLIENT_ISN + 1}` })
  events.push({ t: rtt, dir: 'c2s', kind: 'ack', text: `Flags [.], ack ${SERVER_ISN + 1}; then GET /file (request)` })
  let t = rtt
  const received = new Set<number>()
  let cumAck = 0, next = 1, cwnd = INITIAL_CWND, ssthresh = Infinity
  let hole: number | null = null
  const lossAt = lostSegment(loss)
  let lossUsed = false
  let retransmissions = 0, timeouts = 0, fastRetransmits = 0, largest = 0
  while (cumAck < SEGMENTS) {
    const window = Math.max(1, Math.min(Math.floor(cwnd), rwnd))
    const sent: number[] = []
    if (hole !== null) sent.push(hole)
    while (sent.length < window && next <= SEGMENTS) sent.push(next++)
    largest = Math.max(largest, window)
    let lost: number | null = null
    for (const s of sent) {
      const retx = s === hole
      if (retx) retransmissions++
      const drop = !lossUsed && !retx && s === lossAt
      if (drop) { lost = s; lossUsed = true } else received.add(s)
      events.push({ t: t + rtt, dir: 's2c', kind: drop ? 'lost' : retx ? 'retx' : 'data', seg: s, text: `seq ${seqOf(s)}:${seqOf(s) + MSS}, length ${MSS}${drop ? '  (sent by the server, lost on the path: the client never sees it)' : retx ? '  (retransmission)' : ''}` })
    }
    hole = null
    const before = cumAck
    while (received.has(cumAck + 1)) cumAck++
    // Every segment that arrives while a hole is open repeats the same cumulative ACK: a duplicate ACK.
    const dupAcks = lost === null ? 0 : sent.filter((s) => s > lost! && received.has(s)).length
    if (cumAck > before) events.push({ t: t + rtt, dir: 'c2s', kind: 'ack', text: `Flags [.], ack ${seqOf(cumAck + 1)}, win ${rwnd * MSS} (scaled)${cumAck > before + sent.length ? '  (jumps past segments the receiver already held)' : ''}` })
    for (let d = 1; d <= dupAcks; d++) events.push({ t: t + rtt, dir: 'c2s', kind: 'dup', text: `Flags [.], ack ${seqOf(cumAck + 1)}, win ${rwnd * MSS} (scaled)  (duplicate ACK ${d})` })
    if (lost === null) {
      rounds.push({ t, window, cwnd, sent, lost: null, dupAcks: 0, outcome: 'acked' })
      // Slow start adds a segment per segment acknowledged (doubling each round trip) below ssthresh;
      // congestion avoidance adds about one segment per round trip (RFC 5681 3.1).
      cwnd = cwnd < ssthresh ? cwnd + sent.length : cwnd + 1
      t += rtt
      continue
    }
    ssthresh = Math.max(Math.floor(sent.length / 2), 2)
    hole = lost
    if (dupAcks >= 3) {
      // Fast retransmit after three duplicate ACKs (RFC 5681 3.2), continuing from the halved window.
      fastRetransmits++
      rounds.push({ t, window, cwnd, sent, lost, dupAcks, outcome: 'fast-retransmit' })
      cwnd = ssthresh
      t += rtt
    } else {
      // Too few duplicate ACKs: the retransmission timer fires, and the window restarts from one segment.
      timeouts++
      rounds.push({ t, window, cwnd, sent, lost, dupAcks, outcome: 'timeout' })
      const rto = rtoAfterFirstSample(rtt)
      events.push({ t: t + rtt / 2 + rto, dir: 'timer', kind: 'timeout', text: `server's retransmission timer fires ${rto} ms after it sent segment ${lost}` })
      cwnd = 1
      t += rto
    }
  }
  events.push({ t, dir: 's2c', kind: 'fin', text: `Flags [F.], seq ${seqOf(SEGMENTS) + MSS}` })
  return { events, rounds, time: Math.round(t), roundTrips: rounds.length + 1, retransmissions, timeouts, fastRetransmits, largest, bytes: SEGMENTS * MSS }
}

export function tcpParams(params: Params) {
  return { rtt: Number(p(params, 'rtt', 40)), loss: p(params, 'loss', 'none') as Loss, rwnd: Number(p(params, 'rwnd', 64)) }
}
const runs = new Map<string, ReturnType<typeof transfer>>()
function run(params: Params) {
  const { rtt, loss, rwnd } = tcpParams(params), key = `${rtt}/${loss}/${rwnd}`
  if (!runs.has(key)) runs.set(key, transfer(rtt, loss, rwnd))
  return runs.get(key)!
}
function leg(ctx: SimContext, from: string, to: string) {
  const a = ctx.scene.nodes.find((n) => n.id === from)?.pos, b = ctx.scene.nodes.find((n) => n.id === to)?.pos
  return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) / SPEED : 1.5
}

/** One round trip a cycle: the round's segments go out (a lost one is dropped on the path), and the ACKs come back. */
function cycle(round: number, ctx: SimContext) {
  const r = run(ctx.params)
  const steps = r.rounds.length + 1
  const i = round % steps
  const across = leg(ctx, 'server', 'path') + leg(ctx, 'path', 'client')
  if (i === 0) {
    ctx.emit({ hops: ['client', 'path', 'server'], color: COLORS.request, tag: 'SYN', back: true, backColor: COLORS.request, backTag: 'SYN-ACK' })
    ctx.emit({ hops: ['client', 'path', 'server'], color: COLORS.request, tag: 'ACK + GET', delay: across * 2 })
    for (const e of r.events.slice(0, 3)) ctx.log(e.dir === 'c2s' ? 'client' : 'server', e.text, 'info')
    return across * 3 + 0.6
  }
  const rd = r.rounds[i - 1]
  const previous = i > 1 ? r.rounds[i - 2] : undefined
  rd.sent.forEach((s, k) => {
    const retx = previous?.lost === s
    const isLost = s === rd.lost
    ctx.emit({ hops: ['server', 'path', 'client'], color: isLost ? COLORS.error : COLORS.hit, tag: `seq ${seqOf(s)}${retx ? ' (retx)' : ''}`, delay: k * 0.18, ...(isLost ? { dropAt: 1, dropTag: 'lost' } : {}) })
  })
  const backAt = rd.sent.length * 0.18 + across
  ctx.emit({ hops: ['client', 'path', 'server'], color: rd.dupAcks ? COLORS.miss : COLORS.sync, tag: rd.dupAcks ? `dup ACK x${rd.dupAcks}` : 'ACK', delay: backAt })
  ctx.log('server', `round ${i}: window ${rd.window} (cwnd ${Math.floor(rd.cwnd)}), segments ${rd.sent[0]}..${rd.sent[rd.sent.length - 1]}${rd.lost ? `, segment ${rd.lost} lost` : ''}`, rd.lost ? 'warn' : 'info')
  if (rd.outcome === 'fast-retransmit') ctx.log('server', `${rd.dupAcks} duplicate ACKs: fast retransmit of segment ${rd.lost}, cwnd halved`, 'warn')
  if (rd.outcome === 'timeout') ctx.log('server', `only ${rd.dupAcks} duplicate ACK(s): wait for the retransmission timer, cwnd back to 1`, 'err')
  ctx.log('client', rd.lost ? `hole at seq ${seqOf(rd.lost)}: ${rd.dupAcks} duplicate ACK(s) ask for it again` : `cumulative ACK for every segment of round ${i}`, rd.lost ? 'warn' : 'ok')
  return backAt + across + 0.8
}

function stats(ctx: SimContext): Stat[] {
  const r = run(ctx.params), { rwnd } = tcpParams(ctx.params)
  return [
    { node: 'buffer', label: 'Receive window', value: `${rwnd} segments`, num: rwnd },
    { node: 'client', label: 'Transfer time', value: `${r.time} ms`, num: r.time },
    { node: 'path', label: 'Round trips', value: String(r.roundTrips), num: r.roundTrips },
    { node: 'server', label: 'Largest window', value: `${r.largest} segments`, num: r.largest },
    { node: 'server', label: 'Retransmissions', value: String(r.retransmissions), num: r.retransmissions, tone: r.retransmissions ? 'bad' : 'good' },
    { node: 'server', label: 'Fast retransmits', value: String(r.fastRetransmits), num: r.fastRetransmits },
    { node: 'server', label: 'Timeouts', value: String(r.timeouts), num: r.timeouts, tone: r.timeouts ? 'bad' : 'good' },
  ]
}

function config(ctx: SimContext): ConfigFile[] {
  const r = run(ctx.params), { rtt, loss, rwnd } = tcpParams(ctx.params)
  const stamp = (ms: number) => `${(ms / 1000).toFixed(3).padStart(7)}`
  const line = (e: TcpEvent) => e.dir === 'timer' ? `${stamp(e.t)} (timer) ${e.text}` : `${stamp(e.t)} ${e.dir === 'c2s' ? 'client > server' : 'server > client'}: ${e.text}`
  const shown = r.events.length > 60 ? [...r.events.slice(0, 40), ...r.events.filter((e) => e.kind !== 'data' && e.kind !== 'ack').slice(-12)] : r.events
  return [
    { node: 'path', path: `packet trace (both ends, relative seq after the handshake), rtt ${rtt} ms`, text: shown.map(line).join('\n') },
    { node: 'server', path: 'congestion window per round', text: r.rounds.map((rd, i) => `round ${String(i + 1).padStart(2)}  window ${String(rd.window).padStart(2)}  sent ${rd.sent.length}${rd.lost ? `  lost ${rd.lost}, ${rd.outcome}` : ''}`).join('\n') },
    { node: 'client', path: 'receive window', text: `rwnd = ${rwnd} segments x ${MSS} bytes = ${rwnd * MSS} bytes\nloss: ${loss}\nRTO after first sample = max(1000, 3 x ${rtt}) = ${rtoAfterFirstSample(rtt)} ms` },
  ]
}

interface State { signature: string; cursor: number; elapsed: number; next: number }
export const tcpInternals: Scenario<State> = {
  init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
  tick(state, ctx, dt) {
    const signature = JSON.stringify(ctx.params)
    if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
    state.elapsed += dt
    if (state.elapsed >= state.next) state.next = state.elapsed + cycle(state.cursor++, ctx)
  },
  stats: (_s, ctx) => stats(ctx),
  config: (_s, ctx) => config(ctx),
}
