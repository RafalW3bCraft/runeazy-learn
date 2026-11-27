import type { Scenario, SimContext } from '../types'
import { COLORS, RateMeter, every, num, p } from '../types'

/**
 * Search and indexing: shoppers search the shop's products in Elasticsearch, while staff change them in the
 * database (PostgreSQL), the source of truth. The database, the index and the searchable view each hold a version
 * of every product. A change saves a new version and puts the product's id on the indexing queue. The indexer
 * takes ids off the queue, reads the current row and writes it into Elasticsearch, with the row's version as an
 * external version, so an older copy never replaces a newer one. A written document becomes searchable at the
 * next refresh. A search returns RESULTS random products; a result is stale when what search sees differs from
 * the database. Elasticsearch has one second of work a second: a document costs DOC_COST and a refresh
 * REFRESH_COST, so frequent refreshes leave less room to index, and the indexer takes ids only as fast as there
 * is room. A failed read or write goes back on the queue after a pause when the indexer retries; otherwise it is
 * acknowledged and lost, and that product stays out of step until it changes again. All times are a model.
 */
const [CATALOG, RESULTS] = [200, 5]
/** Seconds of Elasticsearch's time one document costs, and one refresh. */
const [DOC_COST, REFRESH_COST] = [0.1, 0.4]
/** Seconds the indexer pauses after a failed read or write. Packets move fast, so one change's long trip stays short. */
const [BACKOFF, FAST] = [1, 2.5]
/** A message on the queue: which product changed, and when the change was saved in the database. */
type Msg = { id: number; at: number }
const METERS = ['searches', 'failedSearches', 'changes', 'indexed', 'stale', 'failedWrites'] as const
type Meter = (typeof METERS)[number]

interface S {
  acc: Record<'search' | 'change' | 'pull', { t: number }>
  /** Version of every product in the database, in the index (written), and searchable (as of the last refresh). */
  db: number[]
  written: number[]
  visible: number[]
  queue: Msg[]
  /** When the next refresh is due, until when the indexer pauses after a failure, and updates thrown away. */
  nextRefresh: number
  pauseUntil: number
  lost: number
  rates: Record<Meter, RateMeter>
}

/** Elasticsearch's room for documents a second, after the cost of its refreshes. */
const room = (refresh: number) => (1 - REFRESH_COST / refresh) / DOC_COST
const versions = () => new Array<number>(CATALOG).fill(0)

/** A read or write for this message failed: back on the queue after a pause, or acknowledged and lost. */
function failed(s: S, msg: Msg, ctx: SimContext) {
  s.rates.failedWrites.mark(ctx.time)
  if (!p(ctx.params, 'retry', true)) return void s.lost++
  s.queue.unshift(msg)
  s.pauseUntil = ctx.time + BACKOFF
}

export const searchIndexing: Scenario<S> = {
  init: () => ({
    acc: { search: { t: 0 }, change: { t: 0 }, pull: { t: 0 } },
    db: versions(), written: versions(), visible: versions(), queue: [],
    nextRefresh: 1, pauseUntil: 0, lost: 0,
    rates: Object.fromEntries(METERS.map((m) => [m, new RateMeter()])) as Record<Meter, RateMeter>,
  }),

  tick(s, ctx, dt) {
    const refresh = p(ctx.params, 'refresh', 1)
    const esDown = ctx.failed.has('es')
    // A refresh opens everything written since the last one to search.
    s.nextRefresh = Math.min(s.nextRefresh, ctx.time + refresh)
    if (ctx.time >= s.nextRefresh) {
      s.nextRefresh = ctx.time + refresh
      if (!esDown) s.visible = [...s.written]
    }

    every(s.acc.search, p(ctx.params, 'rps', 6) * ctx.traffic, dt, () => {
      let stale = 0
      for (let k = 0; k < RESULTS; k++) {
        const id = Math.floor(ctx.rand() * CATALOG)
        if (s.visible[id] !== s.db[id]) stale++
      }
      ctx.emit({ hops: ['shoppers', 'api', 'es'], color: COLORS.request, back: true, backColor: stale ? COLORS.miss : COLORS.hit, speed: FAST, dropAt: esDown ? 2 : undefined, meta: { kind: 'search', stale } })
    })

    every(s.acc.change, p(ctx.params, 'changes', 2), dt, () => {
      const id = Math.floor(ctx.rand() * CATALOG)
      ctx.emit({ hops: ['api', 'db'], color: COLORS.write, back: true, speed: FAST, dropAt: ctx.failed.has('db') ? 1 : undefined, meta: { kind: 'change', id } })
    })

    // The indexer takes the next message whenever Elasticsearch has room for another document.
    if (!s.queue.length || ctx.failed.has('indexer') || ctx.time < s.pauseUntil) s.acc.pull.t = 0
    else
      every(s.acc.pull, room(refresh), dt, () => {
        const msg = s.queue.shift()
        if (msg) ctx.emit({ hops: ['queue', 'indexer'], color: COLORS.sync, speed: FAST, meta: { kind: 'deliver', msg } })
      })
  },

  onArrive(s, trip, ctx, dropped) {
    const kind = trip.meta?.kind
    const msg = trip.meta?.msg as Msg
    if (kind === 'search' && dropped) s.rates.failedSearches.mark(ctx.time)
    else if (kind === 'change' && !dropped) {
      const id = trip.meta!.id as number
      s.db[id]++
      s.rates.changes.mark(ctx.time)
      trip.meta!.msg = { id, at: ctx.time }
    } else if (kind === 'message') s.queue.push(msg)
    else if (kind === 'deliver') {
      // The indexer went down with the message in hand: it was never acknowledged, so the queue keeps it.
      if (ctx.failed.has('indexer')) return void s.queue.unshift(msg)
      ctx.emit({ hops: ['indexer', 'db'], color: COLORS.sync, back: true, speed: FAST, dropAt: ctx.failed.has('db') ? 1 : undefined, meta: { kind: 'read', msg } })
    } else if ((kind === 'read' || kind === 'write') && dropped) failed(s, msg, ctx)
    else if (kind === 'write') {
      // Written with the row's version as an external version: an older copy never replaces a newer one.
      s.written[msg.id] = Math.max(s.written[msg.id], trip.meta!.version as number)
      s.rates.indexed.mark(ctx.time)
    }
  },

  onReturn(s, trip, ctx) {
    const kind = trip.meta?.kind
    if (kind === 'search') {
      s.rates.searches.mark(ctx.time)
      for (let k = 0; k < (trip.meta!.stale as number); k++) s.rates.stale.mark(ctx.time)
    } else if (kind === 'change') ctx.emit({ hops: ['api', 'queue'], color: COLORS.sync, speed: FAST, meta: { kind: 'message', msg: trip.meta!.msg } })
    else if (kind === 'read') {
      const msg = trip.meta!.msg as Msg
      ctx.emit({ hops: ['indexer', 'es'], color: COLORS.sync, back: true, speed: FAST, dropAt: ctx.failed.has('es') ? 1 : undefined, meta: { kind: 'write', msg, version: s.db[msg.id] } })
    }
  },

  stats(s, ctx) {
    const rate = (m: Meter) => s.rates[m].rate(ctx.time)
    const perSecond = (node: string, label: string, n: number, bad = false) => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? ('bad' as const) : undefined })
    const lag = s.queue.length ? ctx.time - s.queue[0].at : 0
    const behind = s.db.filter((v, i) => v !== s.visible[i]).length
    const searches = rate('searches')
    const ms = searches ? Math.round(4 + 0.6 * searches) : 0
    const roomNow = room(p(ctx.params, 'refresh', 1))
    return [
      perSecond('api', 'Searches / s', searches),
      perSecond('api', 'Failed searches / s', rate('failedSearches'), true),
      perSecond('api', 'Product changes / s', rate('changes')),
      { node: 'queue', label: 'Waiting', value: `${s.queue.length} changes`, num: s.queue.length, tone: s.queue.length > 20 ? 'bad' : 'neutral' },
      { node: 'queue', label: 'Indexing lag', value: `${num(lag)} s`, num: Math.round(lag * 10) / 10, tone: lag > 5 ? 'bad' : 'neutral' },
      perSecond('indexer', 'Indexed / s', rate('indexed')),
      perSecond('indexer', 'Failed writes / s', rate('failedWrites'), true),
      { node: 'indexer', label: 'Updates lost', value: String(s.lost), num: s.lost, tone: s.lost ? 'bad' : 'neutral' },
      { node: 'es', label: 'Search time', value: ms ? `${ms} ms` : '–', num: ms },
      perSecond('es', 'Stale results / s', rate('stale'), rate('stale') > 2),
      { node: 'es', label: 'Docs out of step', value: `${behind} of ${CATALOG}`, num: behind, tone: behind > 20 ? 'bad' : 'neutral' },
      { node: 'es', label: 'Room to index / s', value: num(roomNow), num: roomNow },
    ]
  },
}
