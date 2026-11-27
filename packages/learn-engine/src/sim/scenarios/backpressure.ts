import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p, travelTime } from '../types'

/**
 * Backpressure: customers upload review photos to the upload API, which publishes one job per photo to a
 * RabbitMQ queue. The thumbnailer takes jobs off the queue, makes CAPACITY thumbnails a second and stores them
 * in the photo store. Every job the thumbnailer holds keeps the photo's original in memory: MB_PER_JOB.
 *
 * With backpressure on, the thumbnailer acknowledges each job when it is done, and RabbitMQ keeps at most
 * PREFETCH unacknowledged jobs out to it: each ack is a credit for one more. The queue holds at most "Queue
 * limit" jobs (x-overflow reject-publish). A publish to a full queue is refused, and the API answers 503.
 *
 * With backpressure off, the thumbnailer consumes with automatic acks and no prefetch limit, and the queue has
 * no limit. RabbitMQ hands every job over as soon as it arrives and forgets it. Faster than CAPACITY, jobs pile
 * up in the thumbnailer's memory until it passes LIMIT_MB and the process is killed: every job it held is lost.
 * It is back after RESTART seconds, and gets the jobs the queue kept meanwhile all at once. Taken down with
 * backpressure on, its unacked jobs go back to the queue. State changes in tick; packets are only drawn.
 */
const [CAPACITY, PREFETCH] = [20, 20]
/** The thumbnailer's memory: at rest, for each job it holds, and its container's limit. Seconds to restart. */
const [BASE_MB, MB_PER_JOB, LIMIT_MB, RESTART] = [250, 3, 1024, 3]
/** Packets move faster than normal, so a busy pipeline stays readable. */
const FAST = 2.5
/** At most this many deliveries are drawn per frame: a flood moves on without being drawn. */
const DRAW = 4

type Kind = 'upload' | 'publish' | 'ack' | 'nack' | 'deliver' | 'stored'
/** Something on its way: what it is, when it arrives, and when its photo was accepted into the queue. */
type Move = { kind: Kind; at: number; born: number; auto?: boolean }
type Meter = 'accepted' | 'refused' | 'delivered' | 'stored'

interface S {
  acc: { t: number }
  work: { t: number }
  moving: Move[]
  /** Jobs ready in the queue, and jobs the thumbnailer holds in memory: when each was accepted, oldest first. */
  queue: number[]
  held: number[]
  /** For each held job: whether it came with an automatic ack, so RabbitMQ has already forgotten it. */
  auto: boolean[]
  backAt: number
  lost: number
  restarts: number
  ages: number[]
  rates: Record<Meter, RateMeter>
}

const HOPS: Record<Kind, string[]> = {
  upload: ['customers', 'api'], publish: ['api', 'queue'], ack: ['queue', 'api'],
  nack: ['queue', 'api'], deliver: ['queue', 'resizer'], stored: ['resizer', 'store'],
}
const COLOR: Record<Kind, string> = { upload: COLORS.request, publish: COLORS.request, ack: COLORS.hit, nack: COLORS.error, deliver: COLORS.request, stored: COLORS.hit }

function move(s: S, ctx: SimContext, kind: Kind, born: number, draw = true) {
  s.moving.push({ kind, born, at: ctx.time + travelTime(ctx.scene, HOPS[kind], FAST) })
  if (draw) ctx.emit({ hops: HOPS[kind], color: COLOR[kind], speed: FAST, reply: kind === 'ack' || kind === 'nack' })
}

const up = (s: S, ctx: SimContext) => !ctx.failed.has('resizer') && ctx.time >= s.backAt
const memory = (s: S) => BASE_MB + MB_PER_JOB * s.held.length

/**
 * The thumbnailer's process is gone. Jobs it got with automatic acks are lost; jobs it got with manual acks were
 * never acknowledged, so RabbitMQ requeues them. Turning backpressure on does not bring back jobs already handed over.
 */
function drop(s: S) {
  s.lost += s.auto.filter(Boolean).length
  s.queue.unshift(...s.held.filter((_, i) => !s.auto[i]))
  s.held = []
  s.auto = []
}

export const backpressure: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, work: { t: 0 }, moving: [], queue: [], held: [], auto: [], backAt: 0, lost: 0, restarts: 0, ages: [],
    rates: { accepted: new RateMeter(), refused: new RateMeter(), delivered: new RateMeter(), stored: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    const bp = p(ctx.params, 'bp', true)
    const limit = p(ctx.params, 'limit', 60)
    if (ctx.failed.has('resizer') && s.held.length) drop(s)
    every(s.acc, p(ctx.params, 'rps', 15) * ctx.traffic, dt, () => move(s, ctx, 'upload', 0))

    const arrived = s.moving.filter((m) => m.at <= ctx.time)
    s.moving = s.moving.filter((m) => m.at > ctx.time)
    for (const m of arrived) {
      if (m.kind === 'upload') move(s, ctx, 'publish', 0)
      else if (m.kind === 'publish') {
        // reject-publish: a full queue refuses the new job, and the publisher gets basic.nack.
        if (bp && s.queue.length >= limit) move(s, ctx, 'nack', 0)
        else {
          s.queue.push(ctx.time)
          move(s, ctx, 'ack', 0)
        }
      } else if (m.kind === 'ack' || m.kind === 'nack') {
        const ok = m.kind === 'ack'
        s.rates[ok ? 'accepted' : 'refused'].mark(ctx.time)
        ctx.emit({ hops: ['api', 'customers'], color: ok ? COLORS.hit : COLORS.error, speed: FAST, reply: true })
      } else if (m.kind === 'deliver') {
        if (up(s, ctx)) {
          s.held.push(m.born)
          s.auto.push(!!m.auto)
        } else if (!m.auto) s.queue.unshift(m.born)
        else s.lost++
      } else {
        s.rates.stored.mark(ctx.time)
        s.ages.push(ctx.time - m.born)
        if (s.ages.length > 20) s.ages.shift()
      }
    }

    if (!up(s, ctx)) return
    // Deliver: with a prefetch limit only while credit is left, with automatic acks everything at once.
    const inbound = s.moving.filter((m) => m.kind === 'deliver').length
    let n = bp ? Math.max(0, Math.min(s.queue.length, PREFETCH - s.held.length - inbound)) : s.queue.length
    for (let drawn = 0; n > 0; n--, drawn++) {
      s.rates.delivered.mark(ctx.time)
      move(s, ctx, 'deliver', s.queue.shift()!, drawn < DRAW)
      s.moving[s.moving.length - 1].auto = !bp
    }
    every(s.work, CAPACITY, dt, () => {
      const born = s.held.shift()
      s.auto.shift()
      if (born === undefined) return
      move(s, ctx, 'stored', born)
      // The ack frees one unit of credit: RabbitMQ may send one more job.
      if (bp) ctx.emit({ hops: ['resizer', 'queue'], color: COLORS.sync, speed: FAST, reply: true })
    })
    if (memory(s) <= LIMIT_MB) return
    ctx.log('resizer', `OOMKilled, exit code 137: ${s.held.length} jobs in memory lost`, 'err')
    drop(s)
    s.restarts++
    s.backAt = ctx.time + RESTART
  },

  loads: (s) => ({ queue: Math.min(1, s.queue.length / 200), resizer: Math.min(1, memory(s) / LIMIT_MB) }),

  stats(s, ctx) {
    const bp = p(ctx.params, 'bp', true)
    const limit = p(ctx.params, 'limit', 60)
    const rate = (m: Meter) => s.rates[m].rate(ctx.time)
    const perSecond = (node: string, label: string, n: number, tone?: 'good' | 'bad') => ({ node, label, value: num(n), num: n, tone: n > 0 ? tone : undefined })
    const isUp = up(s, ctx)
    const mem = isUp ? memory(s) : 0
    const age = s.ages.length ? s.ages.reduce((a, b) => a + b, 0) / s.ages.length : 0
    const ready = s.queue.length
    return [
      perSecond('api', 'Accepted (202) / s', rate('accepted')),
      perSecond('api', 'Refused (503) / s', rate('refused'), 'bad'),
      { node: 'queue', label: 'Jobs ready', value: bp ? `${ready} of ${limit}` : String(ready), num: ready, tone: bp && ready >= limit ? 'bad' : 'neutral' },
      perSecond('queue', 'Delivered / s', rate('delivered')),
      { node: 'resizer', label: 'Jobs in memory', value: bp ? `${s.held.length} of ${PREFETCH}` : String(s.held.length), num: s.held.length, tone: s.held.length > PREFETCH ? 'bad' : 'neutral' },
      { node: 'resizer', label: 'Memory', value: isUp ? `${mem} MB of ${LIMIT_MB}` : ctx.failed.has('resizer') ? 'down' : 'restarting', num: mem, tone: !isUp || mem > LIMIT_MB * 0.6 ? 'bad' : 'neutral' },
      { node: 'resizer', label: 'Jobs lost', value: String(s.lost), num: s.lost, tone: s.lost > 0 ? 'bad' : 'neutral' },
      { node: 'resizer', label: 'Restarts', value: String(s.restarts), num: s.restarts, tone: s.restarts > 0 ? 'bad' : 'neutral' },
      perSecond('store', 'Thumbnails stored / s', rate('stored'), 'good'),
      { node: 'store', label: 'Age when stored', value: s.ages.length ? `${num(age)} s` : '–', num: Math.round(age * 10) / 10, tone: age > 8 ? 'bad' : 'neutral' },
    ]
  },
}
