import type { Params } from '../../types'
import type { ConfigFile, Scenario, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Design a leaderboard: ranks from a sorted set, and match results applied across two systems ──
//
// Results arrive from Kafka at least once. The service writes to PostgreSQL (the score history) and to a Valkey
// sorted set (the board). The two writes share no transaction, so a consumer can crash between them. Three ways
// of applying a result are modelled, and a crash can be placed at either gap while one result is processed.

/** Everyone else on the board, for the rank questions: two above 40, two on 40, the rest below. */
export const OTHERS = [55, 48, 40, 40, 32, 25, 18, 10]
export const tiedWith = (score: number) => OTHERS.filter((s) => s === score).length
export const aheadOf = (score: number) => OTHERS.filter((s) => s > score).length
/** Rank of a player with `score`: by position (ZREVRANK + 1, ties ordered by member) or shared (ZCOUNT above + 1). */
export function leaderboardRank(score: number, shared: boolean) {
  return 1 + OTHERS.filter((s) => s > score || (!shared && s === score)).length
}

/**
 * How the service applies one result:
 * - `naive`: insert the result (ON CONFLICT DO NOTHING), then ZINCRBY whatever the insert did;
 * - `if-new`: ZINCRBY only when the insert added a row;
 * - `absolute`: in one transaction insert the result and add to the player's `totals` row, then ZADD GT the total.
 */
export type BoardStrategy = 'naive' | 'if-new' | 'absolute'
/** Where the consumer dies: after the PostgreSQL commit, or after the Valkey write (before the Kafka offset commit). */
export type CrashPoint = 'after-commit' | 'after-board'
export interface Crash { match: number; at: CrashPoint }
export interface MatchResult { match: number; player: string; points: number }

/** The results this example applies, in partition order. Player p:1203 starts on 35. */
export const RESULTS: MatchResult[] = [
  { match: 8810, player: 'p:1877', points: 3 },
  { match: 8811, player: 'p:1611', points: 2 },
  { match: 8812, player: 'p:1203', points: 5 },
  { match: 8813, player: 'p:1203', points: 4 },
]
export const START: Record<string, number> = { 'p:1203': 35, 'p:1877': 45, 'p:1611': 30 }

export interface BoardOp { match: number; system: 'kafka' | 'postgres' | 'valkey' | 'consumer'; text: string; tone: 'info' | 'ok' | 'warn' | 'err' }

/**
 * Apply every result once, in order, with an optional crash while one of them is processed. A crash stops the
 * consumer before it commits its offset, so Kafka redelivers that result when the consumer restarts. Returns the
 * history (the truth), the board, and every operation in the order it ran.
 */
export function leaderboardRun(strategy: BoardStrategy, crash: Crash | null) {
  const history = new Set<number>()
  const totals: Record<string, number> = { ...START }
  const board: Record<string, number> = { ...START }
  const ops: BoardOp[] = []
  let crashed = false
  const apply = (r: MatchResult, redelivered: boolean): 'done' | 'crashed' => {
    ops.push({ match: r.match, system: 'kafka', text: `deliver match ${r.match} ${r.player} +${r.points}${redelivered ? ' (again)' : ''}`, tone: redelivered ? 'warn' : 'info' })
    const inserted = !history.has(r.match)
    if (inserted) history.add(r.match)
    // The history's sum per player; with `absolute` it is also the totals row written in the same transaction.
    if (inserted) totals[r.player] += r.points
    ops.push({ match: r.match, system: 'postgres', text: strategy === 'absolute' ? `BEGIN; INSERT ... ${inserted ? 'INSERT 0 1' : 'INSERT 0 0'}; totals = ${totals[r.player]}; COMMIT` : `INSERT ... ON CONFLICT DO NOTHING; ${inserted ? 'INSERT 0 1' : 'INSERT 0 0'}`, tone: inserted ? 'ok' : 'warn' })
    if (!crashed && crash?.match === r.match && crash.at === 'after-commit') {
      crashed = true
      ops.push({ match: r.match, system: 'consumer', text: 'crash after COMMIT, before Valkey; offset not committed', tone: 'err' })
      return 'crashed'
    }
    if (strategy === 'naive' || (strategy === 'if-new' && inserted)) {
      board[r.player] += r.points
      ops.push({ match: r.match, system: 'valkey', text: `ZINCRBY lb ${r.points} ${r.player} -> ${board[r.player]}`, tone: 'info' })
    } else if (strategy === 'if-new') {
      ops.push({ match: r.match, system: 'valkey', text: `skip ZINCRBY (row already there)`, tone: 'warn' })
    } else {
      board[r.player] = Math.max(board[r.player], totals[r.player])
      ops.push({ match: r.match, system: 'valkey', text: `ZADD lb GT ${totals[r.player]} ${r.player} -> ${board[r.player]}`, tone: 'info' })
    }
    if (!crashed && crash?.match === r.match && crash.at === 'after-board') {
      crashed = true
      ops.push({ match: r.match, system: 'consumer', text: 'crash after Valkey write, before offset commit', tone: 'err' })
      return 'crashed'
    }
    ops.push({ match: r.match, system: 'kafka', text: `commit offset after match ${r.match}`, tone: 'ok' })
    return 'done'
  }
  for (const r of RESULTS) if (apply(r, false) === 'crashed') apply(r, true)
  const players = Object.keys(START)
  const lost = players.reduce((sum, id) => sum + Math.max(0, totals[id] - board[id]), 0)
  const doubled = players.reduce((sum, id) => sum + Math.max(0, board[id] - totals[id]), 0)
  return { totals, board, ops, lost, doubled, consistent: lost === 0 && doubled === 0 }
}

function params(params: Params) {
  const crash = p(params, 'crash', 'none') as CrashPoint | 'none'
  return {
    score: p(params, 'x', 40),
    shared: Number(p(params, 'y', 1)) === 1,
    strategy: p(params, 'strategy', 'absolute') as BoardStrategy,
    crash: crash === 'none' ? null : ({ match: 8812, at: crash } as Crash),
  }
}

const NODE: Record<BoardOp['system'], string> = { kafka: 'results', postgres: 'db', valkey: 'board', consumer: 'svc' }

/** One operation a cycle, in the order the run made them; then a top-10 read and a rank read; then again. */
function cycle(round: number, ctx: SimContext) {
  const { score, shared, strategy, crash } = params(ctx.params)
  const run = leaderboardRun(strategy, crash)
  const steps = run.ops.length + 2
  const i = round % steps
  if (i === run.ops.length) {
    ctx.emit({ hops: ['app', 'svc', 'board'], color: COLORS.request, tag: 'top 10?', back: true, backColor: COLORS.hit, backTag: 'ZRANGE 0 9 REV' })
    return 2.4
  }
  if (i === run.ops.length + 1) {
    const rank = leaderboardRank(score, shared)
    ctx.emit({ hops: ['app', 'svc', 'board'], color: COLORS.request, tag: shared ? `ZCOUNT (${score} +inf` : 'ZREVRANK p:0007', back: true, backColor: COLORS.hit, backTag: `rank ${shared && tiedWith(score) ? '=' : ''}${rank}` })
    ctx.log('svc', shared ? `ZCOUNT lb (${score} +inf -> ${aheadOf(score)}; rank = ${rank}` : `ZREVRANK lb p:0007 -> ${rank - 1}; rank = ${rank}`, 'info')
    return 2.4
  }
  const op = run.ops[i]
  const node = NODE[op.system]
  if (op.system === 'kafka' && op.text.startsWith('deliver')) {
    ctx.emit({ hops: ['game', 'results', 'svc'], color: op.tone === 'warn' ? COLORS.miss : COLORS.sync, tag: `match ${op.match}${op.tone === 'warn' ? ' again' : ''}` })
  } else if (op.system === 'kafka') {
    ctx.emit({ hops: ['svc', 'results'], color: COLORS.hit, tag: 'commit offset' })
  } else if (op.system === 'postgres') {
    ctx.emit({ hops: ['svc', 'db'], color: COLORS.write, tag: strategy === 'absolute' ? 'INSERT + totals' : 'INSERT result', back: true, backColor: op.tone === 'ok' ? COLORS.hit : COLORS.miss, backTag: op.tone === 'ok' ? 'INSERT 0 1' : 'INSERT 0 0' })
  } else if (op.system === 'valkey') {
    if (!op.text.startsWith('skip')) ctx.emit({ hops: ['svc', 'board'], color: COLORS.write, tag: op.text.split(' -> ')[0].replace(/ p:\d+$/, '') })
  }
  ctx.log(node, `[match ${op.match}] ${op.text}`, op.tone)
  return op.system === 'consumer' ? 2.6 : 1.6
}

function stats(ctx: SimContext): Stat[] {
  const { score, shared, strategy, crash } = params(ctx.params)
  const run = leaderboardRun(strategy, crash)
  return [
    { node: 'app', label: 'Your score', value: String(score), num: score },
    { node: 'svc', label: 'Your rank', value: String(leaderboardRank(score, shared)), num: leaderboardRank(score, shared) },
    { node: 'board', label: 'Players tied with you', value: String(tiedWith(score)), num: tiedWith(score) },
    { node: 'board', label: 'Board p:1203', value: String(run.board['p:1203']), num: run.board['p:1203'], tone: run.board['p:1203'] === run.totals['p:1203'] ? 'good' : 'bad' },
    { node: 'db', label: 'History p:1203', value: String(run.totals['p:1203']), num: run.totals['p:1203'] },
    { node: 'svc', label: 'Points lost', value: String(run.lost), num: run.lost, tone: run.lost ? 'bad' : 'good' },
    { node: 'svc', label: 'Points counted twice', value: String(run.doubled), num: run.doubled, tone: run.doubled ? 'bad' : 'good' },
  ]
}

function config(ctx: SimContext): ConfigFile[] {
  const { strategy, crash } = params(ctx.params)
  const run = leaderboardRun(strategy, crash)
  const code: Record<BoardStrategy, string> = {
    naive: `INSERT INTO results (match_id, player_id, points)\n  VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;\nZINCRBY lb $3 $2          -- every delivery`,
    'if-new': `INSERT INTO results (match_id, player_id, points)\n  VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;\n-- only if INSERT 0 1:\nZINCRBY lb $3 $2`,
    absolute: `BEGIN;\nINSERT INTO results (match_id, player_id, points)\n  VALUES ($1, $2, $3) ON CONFLICT DO NOTHING;\n-- only if INSERT 0 1:\nUPDATE totals SET score = score + $3 WHERE player_id = $2;\nSELECT score FROM totals WHERE player_id = $2;   -- the total\nCOMMIT;\nZADD lb GT <total> $2     -- on every delivery, even INSERT 0 0`,
  }
  return [
    { node: 'svc', path: `apply_result (${strategy})`, text: code[strategy] },
    { node: 'results', path: 'operations, in order', text: run.ops.map((op) => `${op.match}  ${op.system.padEnd(8)} ${op.text}`).join('\n') + `\n\n${crash ? `crash: ${crash.at} while applying match ${crash.match}` : 'no crash'}\nboard p:1203 = ${run.board['p:1203']}, history p:1203 = ${run.totals['p:1203']}` },
  ]
}

interface State { signature: string; cursor: number; elapsed: number; next: number }
export const leaderboard: Scenario<State> = {
  init: () => ({ signature: '', cursor: 0, elapsed: 0, next: 0 }),
  tick(state, ctx, dt) {
    const signature = JSON.stringify(ctx.params)
    if (signature !== state.signature) Object.assign(state, { signature, cursor: 0, elapsed: 0, next: 0 })
    state.elapsed += dt
    if (state.elapsed >= state.next) state.next = state.elapsed + cycle(state.cursor++, ctx)
  },
  stats: (_state, ctx) => stats(ctx),
  config: (_state, ctx) => config(ctx),
}
