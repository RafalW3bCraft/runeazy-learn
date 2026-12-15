import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Consensus with Raft, as the paper describes it: the shop's API writes keys to five etcd nodes.
 *
 * A node has a term, a role, a vote and a log (the term of each entry). Every HEARTBEAT the leader sends each
 * follower an AppendEntries with its whole log; a follower that accepts the term makes its log match (entries
 * that differ are thrown away and counted). An entry of the leader's term is committed once 3 of 5 hold it, and
 * only then does the API get its OK. A node that hears no leader for its election timeout (the setting plus a
 * random 0 to 100% of it) stands: term + 1, its own vote, and RequestVote to the others, who give one vote per
 * term to a log at least as up-to-date as theirs. 3 votes make a leader, which first appends an empty entry.
 * Every few seconds the leader's disk stalls for 0.6 to 1.6 s and it sends nothing: harmless with a long
 * timeout, an election with a short one. The API writes to the node it thinks leads; a follower names its
 * leader, a node with no leader refuses, a stopped node refuses, and no OK within CLIENT_TIMEOUT is a timeout.
 * "Stop the leader" stops whoever leads at that moment; the 2 | 3 split cuts the leader and the next node off
 * from the other three, the 1 | 4 split cuts NODE 5 off alone. Stage time is slow: etcd's defaults are a 100 ms
 * heartbeat and a 1,000 ms election timeout.
 *
 * "etcd safeguards" turns on what etcd's server always sets in its raft config (etcd-io/raft raft.go, etcd
 * server/etcdserver/bootstrap.go: CheckQuorum true; PreVote from --pre-vote, true by default since 3.5):
 * - Check Quorum: once every election timeout (the setting, not randomized) the leader counts the members that
 *   answered it since the last count; with itself, fewer than 3 and it steps down to follower in the same term.
 *   A node that heard from its leader within the election timeout ignores a (pre-)vote with a higher term.
 * - Pre-vote: a node whose timer runs out first becomes a pre-candidate and asks, with its term + 1 but without
 *   changing its own term, whether the others would vote for it. Only with 3 of 5 yes does it raise its term and
 *   stand. A node cut off alone therefore keeps its term, and does not depose the leader when it comes back.
 * Off (the default), the stage runs the paper's Raft, and draws the same random numbers as before.
 */
const NODES = ['n1', 'n2', 'n3', 'n4', 'n5']
const [MAJORITY, HEARTBEAT, CLIENT_TIMEOUT] = [3, 0.4, 5]
const [RAFT, CLIENT] = [6, 4]

type Role = 'follower' | 'pre-candidate' | 'candidate' | 'leader'
interface Node {
  role: Role; term: number; votedFor: string | null; leader: string | null
  /** The term of each entry, the committed index, and when that last moved. */
  log: number[]; commit: number; commitAt: number
  /** When its election timer runs out, when it next sends a heartbeat (leader), the votes it has (candidate). */
  deadline: number; nextBeat: number; votes: Set<string>
  /** Leader only: how far each follower's log matches, and log index → the API's write waiting for it. */
  match: Record<string, number>; waiting: Map<number, number>
  overwritten: number; wasDown: boolean
  /** When it last heard its leader (for Check Quorum's lease), and, as leader, who answered since the last count and when it counts next. */
  heardAt: number; active: Set<string>; checkAt: number
}
type Meter = 'committed' | 'refused' | 'timedOut'
interface S {
  nodes: Record<string, Node>; acc: { t: number }; nextWrite: number; meters: Record<Meter, RateMeter>
  /** Writes the API waits on (where each went, and when it gives up), and the node it believes leads. */
  open: Map<number, { to: string; until: number }>; guess: string
  stopped: string | null; minority: Set<string> | null; splitKind: string; stallUntil: number
}
type Meta = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** The cut links depend on where the leader was, so they are kept per run, keyed by the run's params. */
const cuts = new WeakMap<Params, [string, string][]>()
const down = (s: S, ctx: SimContext, id: string) => ctx.failed.has(id) || s.stopped === id
const cut = (s: S, a: string, b: string) => !!s.minority && s.minority.has(a) !== s.minority.has(b)
const lastTerm = (n: Node) => n.log[n.log.length - 1] ?? 0
const timer = (n: Node, ctx: SimContext) => (n.deadline = ctx.time + p(ctx.params, 'timeout', 3) * (1 + ctx.rand()))
const safeguards = (ctx: SimContext) => p(ctx.params, 'safeguards', false) === true
/** Check Quorum's lease: a follower that heard its leader within the election timeout, or a leader, ignores higher-term (pre-)votes. */
const inLease = (n: Node, ctx: SimContext) => safeguards(ctx) && (n.role === 'leader' || (n.leader !== null && ctx.time - n.heardAt < p(ctx.params, 'timeout', 3)))
function become(n: Node, id: string, role: Role, ctx: SimContext) {
  if (n.role !== role) ctx.log(id, `${clock(ctx.time)} ${id} became ${role} at term ${n.term}`, role === 'leader' ? 'ok' : 'info')
  if (role !== 'leader') n.waiting.clear()
  n.role = role
}
/** Stand for election: term + 1, its own vote, and RequestVote to the others. */
function stand(s: S, n: Node, id: string, ctx: SimContext) {
  ;[n.term, n.votedFor, n.leader, n.votes] = [n.term + 1, id, null, new Set([id])]
  become(n, id, 'candidate', ctx)
  timer(n, ctx)
  for (const o of NODES) if (o !== id) raft(s, ctx, id, o, COLORS.dns, { kind: 'vote', term: n.term, lastIndex: n.log.length, lastTerm: lastTerm(n) })
}
/** etcd's pre-vote: ask with term + 1 whether the others would vote, without changing its own term or vote. */
function preVote(s: S, n: Node, id: string, ctx: SimContext) {
  ;[n.leader, n.votes] = [null, new Set([id])]
  become(n, id, 'pre-candidate', ctx)
  timer(n, ctx)
  for (const o of NODES) if (o !== id) raft(s, ctx, id, o, COLORS.dns, { kind: 'prevote', term: n.term + 1, lastIndex: n.log.length, lastTerm: lastTerm(n) })
}
/**
 * A message with a higher term makes any node a follower in that term, with a fresh random election timeout (as
 * etcd's becomeFollower resets it). A leader that steps down would otherwise still hold the deadline it had before
 * it led, long past, and stand again at once.
 */
function newerTerm(n: Node, id: string, term: number, ctx: SimContext) {
  if (term <= n.term) return
  ;[n.term, n.votedFor, n.leader] = [term, null, null]
  become(n, id, 'follower', ctx)
  timer(n, ctx)
}
const raft = (s: S, ctx: SimContext, from: string, to: string, color: string, meta: Meta) =>
  ctx.emit({ hops: [from, to], color, back: true, speed: RAFT, dropAt: down(s, ctx, to) || cut(s, from, to) ? 1 : undefined, meta: { ...meta, from, to } })
const toApi = (ctx: SimContext, from: string, color: string, meta: Meta) => ctx.emit({ hops: [from, 'client'], color, speed: CLIENT, reply: true, meta })
function put(s: S, ctx: SimContext, w: number, redirected = false) {
  s.open.set(w, { to: s.guess, until: s.open.get(w)?.until ?? ctx.time + CLIENT_TIMEOUT })
  ctx.emit({ hops: ['client', s.guess], color: COLORS.request, speed: CLIENT, dropAt: down(s, ctx, s.guess) ? 1 : undefined, meta: { kind: 'put', w, redirected } })
}
/** A write failed: the API counts it, and tries another node if that one was its guess for the leader. */
function failed(s: S, ctx: SimContext, w: number, meter: Meter) {
  const sent = s.open.get(w)
  if (!sent) return
  s.open.delete(w)
  s.meters[meter].mark(ctx.time)
  if (sent.to === s.guess) s.guess = NODES.filter((x) => x !== sent.to)[Math.floor(ctx.rand() * 4)]
}

export const consensus: Scenario<S> = {
  init: () => ({
    nodes: Object.fromEntries(NODES.map((id, i): [string, Node] => [id, { role: i ? 'follower' : 'leader', term: 1, votedFor: 'n1', leader: 'n1', log: [], commit: 0, commitAt: 0, deadline: 3 + i, nextBeat: 0, votes: new Set(), match: {}, waiting: new Map(), overwritten: 0, wasDown: false, heardAt: 0, active: new Set(), checkAt: 3 }])),
    ...{ acc: { t: 0 }, nextWrite: 1, open: new Map(), guess: 'n1', stopped: null, minority: null, splitKind: 'none', stallUntil: 0 },
    meters: { committed: new RateMeter(), refused: new RateMeter(), timedOut: new RateMeter() },
  }),

  tick(s, ctx, dt) {
    const leaderId = NODES.find((id) => s.nodes[id].role === 'leader' && !down(s, ctx, id))
    if (!p(ctx.params, 'crash', false)) s.stopped = null
    else if (s.stopped === null && leaderId) s.stopped = leaderId
    const split = String(p(ctx.params, 'split', 'none'))
    if (split !== s.splitKind) [s.splitKind, s.minority] = [split, null]
    if (split === 'none') s.minority = null
    else if (!s.minority) s.minority = split === 'one' ? new Set(['n5']) : new Set([leaderId ?? 'n1', NODES[(NODES.indexOf(leaderId ?? 'n1') + 1) % 5]])
    cuts.set(ctx.params, NODES.flatMap((a, i) => NODES.slice(i + 1).filter((b) => cut(s, a, b)).map((b): [string, string] => [a, b])))

    for (const id of NODES) {
      const n = s.nodes[id]
      if (down(s, ctx, id)) n.wasDown = true
      else if (n.wasDown) {
        // A restarted node keeps its term, vote and log, which are on disk, and starts again as a follower.
        ;[n.wasDown, n.leader, n.commitAt] = [false, null, ctx.time]
        become(n, id, 'follower', ctx)
        timer(n, ctx)
      } else if (n.role === 'leader') {
        if (safeguards(ctx) && ctx.time >= n.checkAt) {
          // Check Quorum: with itself, did a majority answer since the last count? If not, step down.
          const heard = 1 + n.active.size
          ;[n.active, n.checkAt] = [new Set(), ctx.time + p(ctx.params, 'timeout', 3)]
          if (heard < MAJORITY) {
            ctx.log(id, `${clock(ctx.time)} ${id} stepped down: only ${heard} of 5 active`, 'warn')
            n.leader = null
            become(n, id, 'follower', ctx)
            timer(n, ctx)
            continue
          }
        }
        if (ctx.time > s.stallUntil && ctx.rand() < dt * 0.25) s.stallUntil = ctx.time + 0.6 + ctx.rand()
        if (ctx.time < n.nextBeat || ctx.time < s.stallUntil) continue
        n.nextBeat = ctx.time + HEARTBEAT
        for (const o of NODES) if (o !== id) raft(s, ctx, id, o, (n.match[o] ?? 0) < n.log.length ? COLORS.write : COLORS.sync, { kind: 'append', term: n.term, log: n.log.slice(), commit: n.commit })
      } else if (ctx.time > n.deadline) {
        if (safeguards(ctx)) preVote(s, n, id, ctx)
        else stand(s, n, id, ctx)
      }
    }
    every(s.acc, p(ctx.params, 'rps', 3) * ctx.traffic, dt, () => put(s, ctx, s.nextWrite++))
    for (const [w, sent] of s.open) if (ctx.time > sent.until) failed(s, ctx, w, 'timedOut')
  },

  onArrive(s, trip, ctx, dropped) {
    const m = trip.meta as Meta
    const at = trip.hops[trip.hops.length - 1]
    const n = s.nodes[at]
    if (n && down(s, ctx, at)) dropped = true // it stopped while the message was on its way
    if (m.kind === 'put') {
      if (dropped) return failed(s, ctx, m.w, 'refused')
      if (n.role === 'leader') n.waiting.set(n.log.push(n.term), m.w)
      else if (n.leader && !m.redirected) toApi(ctx, at, COLORS.miss, { kind: 'redirect', w: m.w, leader: n.leader })
      else toApi(ctx, at, COLORS.error, { kind: 'refused', w: m.w })
    } else if (m.kind === 'redirect' && s.open.has(m.w)) {
      s.guess = m.leader
      put(s, ctx, m.w, true)
    } else if (m.kind === 'refused') failed(s, ctx, m.w, 'refused')
    else if (m.kind === 'ok') {
      if (s.open.delete(m.w)) s.meters.committed.mark(ctx.time)
    } else if (!dropped && m.kind === 'append') {
      m.reply = n.term
      if (m.term < n.term) return
      newerTerm(n, at, m.term, ctx)
      ;[n.leader, n.heardAt] = [m.from, ctx.time]
      become(n, at, 'follower', ctx)
      timer(n, ctx)
      // Make the log match the leader's: whatever differs after the last entry they share is thrown away.
      let k = 0
      while (k < n.log.length && k < m.log.length && n.log[k] === m.log[k]) k++
      ;[n.overwritten, n.log, m.ok] = [n.overwritten + n.log.length - k, m.log, true]
      if (m.commit > n.commit) [n.commit, n.commitAt] = [Math.min(m.commit, n.log.length), ctx.time]
    } else if (!dropped && m.kind === 'prevote') {
      // A pre-vote changes nothing on the voter: no term, no vote, no timer.
      const upToDate = m.lastTerm > lastTerm(n) || (m.lastTerm === lastTerm(n) && m.lastIndex >= n.log.length)
      ;[m.granted, m.reply] = [m.term > n.term && !inLease(n, ctx) && upToDate, n.term]
    } else if (!dropped && m.kind === 'vote') {
      if (m.term > n.term && inLease(n, ctx)) return void ([m.granted, m.reply] = [false, n.term])
      newerTerm(n, at, m.term, ctx)
      const upToDate = m.lastTerm > lastTerm(n) || (m.lastTerm === lastTerm(n) && m.lastIndex >= n.log.length)
      m.granted = m.term === n.term && (n.votedFor === null || n.votedFor === m.from) && upToDate
      if (m.granted) {
        n.votedFor = m.from
        timer(n, ctx)
      }
      m.reply = n.term
    }
  },

  onReturn(s, trip, ctx) {
    const m = trip.meta as Meta
    const n = s.nodes[m.from]
    if (down(s, ctx, m.from)) return
    if (m.reply > n.term) return newerTerm(n, m.from, m.reply, ctx)
    if (m.kind === 'prevote') {
      if (n.role !== 'pre-candidate' || m.term !== n.term + 1 || !m.granted) return
      if (n.votes.add(m.to).size >= MAJORITY) stand(s, n, m.from, ctx)
      return
    }
    if (n.term !== m.term) return
    if (n.role === 'leader' && m.kind === 'append') n.active.add(m.to)
    if (m.kind === 'vote' && n.role === 'candidate' && m.granted) {
      if (n.votes.add(m.to).size < MAJORITY) return
      ;[n.leader, n.match, n.nextBeat, s.guess, n.active, n.checkAt] = [m.from, {}, ctx.time, m.from, new Set(), ctx.time + p(ctx.params, 'timeout', 3)]
      n.log.push(n.term) // the new leader's empty entry: the first entry of its term, so it can commit
      become(n, m.from, 'leader', ctx)
    } else if (m.kind === 'append' && n.role === 'leader' && m.ok) {
      n.match[m.to] = Math.max(n.match[m.to] ?? 0, m.log.length)
      // Committed: the newest entry of this term that a majority, the leader included, holds.
      let to = n.log.length
      while (to > n.commit && !(n.log[to - 1] === n.term && 1 + NODES.filter((o) => (n.match[o] ?? 0) >= to).length >= MAJORITY)) to--
      for (let i = n.commit + 1; i <= to; i++) {
        if (n.waiting.has(i)) toApi(ctx, m.from, COLORS.hit, { kind: 'ok', w: n.waiting.get(i) })
        n.waiting.delete(i)
      }
      if (to > n.commit) [n.commit, n.commitAt] = [to, ctx.time]
    }
  },

  stats(s, ctx) {
    const rate = (m: Meter) => s.meters[m].rate(ctx.time)
    const perSecond = (label: string, m: Meter, tone: 'good' | 'bad'): Stat => ({ node: 'client', label, value: num(rate(m)), num: rate(m), tone: rate(m) > 0 ? tone : 'neutral' })
    return [
      perSecond('Committed / s', 'committed', 'good'),
      perSecond('Refused / s', 'refused', 'bad'),
      perSecond('Timed out / s', 'timedOut', 'bad'),
      ...NODES.flatMap((id): Stat[] => {
        const n = s.nodes[id]
        const off = down(s, ctx, id)
        const stuck = !off && n.log.length > n.commit && ctx.time - n.commitAt > CLIENT_TIMEOUT
        return [
          { node: id, label: 'Role', value: off ? 'down' : n.role, num: !off && n.role === 'leader' ? 1 : 0, tone: off ? 'bad' : n.role === 'leader' ? 'good' : 'neutral' },
          { node: id, label: 'Term', value: String(n.term), num: n.term },
          { node: id, label: 'Log index', value: String(n.log.length), num: n.log.length },
          { node: id, label: 'Commit index', value: String(n.commit), num: n.commit, tone: stuck ? 'bad' : 'neutral' },
          ...(n.overwritten ? [{ node: id, label: 'Entries overwritten', value: String(n.overwritten), num: n.overwritten }] : []),
        ]
      }),
    ]
  },

  cutEdges: (params) => cuts.get(params) ?? [],
}
