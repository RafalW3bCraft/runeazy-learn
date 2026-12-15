import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Inside a large sorted set: the skiplist, its spans, the deep page and the B+ tree that replaced it ──
//
// Valkey source, src/t_zset.c and src/server.h at tag 9.1.5 (the newest release that still has the skiplist): a
// large sorted set is a hashtable (member -> node) plus a skiplist ordered by score, then member. zslRandomLevel()
// gives a new node one more level with probability 0.25 ("each iteration has a 0.25 probability of increasing the
// level by 1", computed from the leading zeros of a 64-bit random number), up to ZSKIPLIST_MAXLEVEL 32. Every level
// of a node holds a forward pointer and a span, the number of members that link jumps over; the level 0 span is
// reused to store the node's height. A node is score (8 B) + backward pointer (8 B) + 16 B per level + the member,
// embedded in the same allocation since 9.1 (release notes #2508). zsetRank() finds the node in the hashtable and
// zslGetRank() walks forward along the node's highest levels, adding spans. zslNthInRange() finds the first member
// in a score range, then for an offset of ZSKIPLIST_MAX_SEARCH (10) or more jumps to the target rank with spans
// (zslGetElementByRankFromNode) instead of walking level 0. That jump arrived in Valkey 8.0 (release notes:
// "Optimize ZRANGE offset location from linear search to skip list jump", Redis#12450); at 7.2.4
// genericZrangebyscoreCommand walked `offset` nodes one by one at level 0. The ZRANGE and ZRANGEBYSCORE command pages
// still warn that a large offset can add up to O(N).
// Valkey 9.2.2 (release notes #4359; blog "From Skiplists to B+ Trees", 2026-11-16): the skiplist is replaced by
// fbtree, a B+ tree with NODE_SIZE 61 (512-byte leaves, 2048-byte inner nodes with child_sizes for ranks) behind
// ordered_index.h; OBJECT ENCODING says btree. In the blog's test of 5 million 20-byte members the ordering
// structure cost 50.3 B per member as a skiplist and 32.0 B (random inserts) or 28.5 B (sequential) as fbtree.
// valkey.conf (7.2.4 redis.conf, 9.1.5, 9.2.2): zset-max-listpack-entries 128, zset-max-listpack-value 64; a set at
// or under them is one listpack, searched entry by entry.
//
// Simplifications, all this model's: the skiplist height is ceil(log4 N), the level where about one node is
// expected, and a search passes 3 nodes per level, the average for p = 1/4; real levels are random, so one search can
// pass more or fewer. ZRANK from the node is counted like a search from the head. The B+ tree height is
// ceil(log61 N) with full nodes; partly full nodes can add a level, and searching inside a node is not counted. The
// page is ZRANGEBYSCORE over -inf +inf with LIMIT at half the set, count 10. Listpack steps are average entries
// compared. Per-member bytes are the blog's measured 50.3 B and 32.0 B; for 7.2.4 the 9.1 blog's 6 to 8.5 B saved by
// embedding the member is added back. The hashtable's own memory is left out.

export type VkskipCommand = 'zscore' | 'zadd' | 'zrank' | 'page'
export type VkskipVersion = 'v72' | 'v91' | 'v92'
export interface VkskipSetup { command: VkskipCommand; members: number; version: VkskipVersion }

export const VKSKIP_LISTPACK_ENTRIES = 128
export const VKSKIP_FANOUT = 61
export const VKSKIP_MAX_SEARCH = 10
export const VKSKIP_COUNT = 10
/** Ordering structure per member, excluding the member and the hashtable (Valkey blog, 5 million members). */
export const VKSKIP_BYTES = { v91: 50.3, v92: 32.0 }

const commandText: Record<VkskipCommand, string> = {
  zscore: 'ZSCORE board player:42',
  zadd: 'ZADD board 2710 player:new',
  zrank: 'ZRANK board player:42',
  page: 'ZRANGEBYSCORE board -inf +inf LIMIT',
}
const versionText: Record<VkskipVersion, string> = { v72: 'Valkey 7.2.4', v91: 'Valkey 9.1.5', v92: 'Valkey 9.2.2' }

export function vkskipParams(params: Params): VkskipSetup {
  const c = String(p(params, 'command', 'zadd'))
  const v = String(p(params, 'version', 'v91'))
  return {
    command: (['zscore', 'zadd', 'zrank', 'page'].includes(c) ? c : 'zadd') as VkskipCommand,
    members: Number(p(params, 'members', '1000000')),
    version: (v === 'v72' || v === 'v92' ? v : 'v91') as VkskipVersion,
  }
}

const round1 = (x: number) => Math.round(x * 10) / 10

export function vkskipOutcome(s: VkskipSetup) {
  const n = s.members
  const listpack = n <= VKSKIP_LISTPACK_ENTRIES
  const btree = !listpack && s.version === 'v92'
  const encoding = listpack ? 'listpack' : btree ? 'btree' : 'skiplist'
  const levels = Math.ceil(Math.log(n) / Math.log(4) - 1e-9)
  const height = listpack ? 1 : btree ? Math.ceil(Math.log(n) / Math.log(VKSKIP_FANOUT) - 1e-9) : levels
  const offset = Math.floor(n / 2)
  let visited: number
  let offsetBy = 'no offset'
  if (listpack) {
    visited = { zscore: n / 2, zrank: n / 2, zadd: n + n / 2, page: offset + VKSKIP_COUNT - 1 }[s.command]
    if (s.command === 'page') offsetBy = 'walk the listpack'
  } else if (btree) {
    visited = { zscore: 0, zrank: height, zadd: height, page: height + 1 }[s.command]
    if (s.command === 'page') offsetBy = 'rank seek in the B+ tree'
  } else {
    const search = 3 * levels
    if (s.command === 'zscore') visited = 0
    else if (s.command !== 'page') visited = search
    else if (s.version === 'v72') { visited = offset + VKSKIP_COUNT - 1; offsetBy = 'walk at level 0' }
    else { visited = search + VKSKIP_COUNT - 1; offsetBy = 'span jump' }
  }
  const lookups = listpack ? 0 : s.command === 'page' ? 0 : 1
  const perMember = listpack ? null : btree ? VKSKIP_BYTES.v92 : s.version === 'v91' ? VKSKIP_BYTES.v91 : null
  const wholeMb = perMember === null ? null : round1((n * perMember) / 1e6)
  const v72Range = !listpack && s.version === 'v72' ? [round1((n * (VKSKIP_BYTES.v91 + 6)) / 1e6), round1((n * (VKSKIP_BYTES.v91 + 8.5)) / 1e6)] : null
  return {
    ...s, listpack, btree, encoding, levels, height, offset, visited, offsetBy, lookups, perMember, wholeMb, v72Range,
    slow: visited > 1000,
  }
}

type Step = (ctx: SimContext) => void

function vkskipSteps(s: VkskipSetup): Step[] {
  const o = vkskipOutcome(s)
  const cmd = commandText[s.command] + (s.command === 'page' ? ` ${o.offset} 10` : '')
  const send: Step = (ctx) => {
    if (s.command === 'page' || o.listpack) ctx.emit({ hops: ['app', 'idx'], color: COLORS.request, tag: cmd })
    else ctx.emit({ hops: ['app', 'ht'], color: COLORS.request, tag: cmd })
    ctx.log('app', `${versionText[s.version]}, ${s.members} members: ${cmd}`, 'info')
  }
  const walk: Step = (ctx) => {
    if (o.listpack) {
      ctx.log('idx', `OBJECT ENCODING listpack: ${o.visited} entries compared one by one`, 'info')
      return
    }
    if (s.command === 'zscore') {
      ctx.emit({ hops: ['ht', 'app'], color: COLORS.hit, tag: 'score from the hashtable' })
      ctx.log('ht', 'ZSCORE: one hashtable lookup, the ordered index is not touched', 'ok')
      return
    }
    if (s.command !== 'page') ctx.emit({ hops: ['ht', 'idx'], color: COLORS.sync, tag: s.command === 'zadd' ? 'member is new' : 'node of player:42' })
    ctx.emit({ hops: ['idx', 'mem'], color: o.slow ? COLORS.miss : COLORS.sync, tag: `${o.visited} nodes visited`, delay: 0.3 })
    if (o.btree) ctx.log('idx', `btree: ${o.height} levels of 61-way nodes, ${o.visited} nodes visited`, 'info')
    else ctx.log('idx', `skiplist: ${o.levels} levels, about 3 nodes passed per level`, 'info')
    if (s.command === 'page') ctx.log('idx', `offset ${o.offset}: ${o.offsetBy}`, o.slow ? 'warn' : 'ok')
  }
  const reply: Step = (ctx) => {
    const tag = s.command === 'page' ? '10 members' : s.command === 'zrank' ? 'rank' : s.command === 'zadd' ? '(integer) 1' : 'score'
    ctx.emit({ hops: ['idx', 'app'], color: o.slow ? COLORS.miss : COLORS.hit, tag })
    if (o.slow) ctx.log('app', `${o.visited} nodes visited one after another for 10 members`, 'err')
    else ctx.log('app', `${o.visited} nodes visited`, 'ok')
  }
  return [send, walk, reply, () => {}]
}

export function vkskipCycle(round: number, ctx: SimContext) {
  const steps = vkskipSteps(vkskipParams(ctx.params))
  const i = round % steps.length
  steps[i](ctx)
  return i === steps.length - 1 ? 2 : 1.4
}

export function vkskipStats(ctx: SimContext): Stat[] {
  const s = vkskipParams(ctx.params)
  const o = vkskipOutcome(s)
  const unit = o.listpack ? 'entries' : 'nodes'
  return [
    { node: 'app', label: 'Command sent', value: s.command === 'page' ? `ZRANGEBYSCORE, offset ${o.offset}` : s.command.toUpperCase() },
    { node: 'app', label: 'Version', value: versionText[s.version] },
    { node: 'ht', label: 'Hashtable lookups', value: String(o.lookups), num: o.lookups },
    { node: 'idx', label: 'Encoding', value: o.encoding, tone: o.btree ? 'good' : 'neutral' },
    { node: 'idx', label: 'Index height', value: o.listpack ? 'flat listpack' : `${o.height} levels`, num: o.height },
    { node: 'idx', label: 'Nodes visited', value: `${o.visited} ${unit}`, num: o.visited, tone: o.slow ? 'bad' : 'good', failure: o.slow ? `A deep page walks ${o.visited} ${unit}` : undefined },
    { node: 'idx', label: 'Offset found by', value: o.offsetBy, tone: o.slow ? 'bad' : 'neutral' },
    o.perMember === null
      ? { node: 'mem', label: 'Index bytes per member', value: o.listpack ? 'none: one listpack' : '56 to 59 B' }
      : { node: 'mem', label: 'Index bytes per member', value: `${o.perMember} B`, num: o.perMember },
    o.wholeMb === null
      ? { node: 'mem', label: 'Index memory, whole set', value: o.v72Range ? `${o.v72Range[0]} to ${o.v72Range[1]} MB` : 'inside the listpack' }
      : { node: 'mem', label: 'Index memory, whole set', value: `${o.wholeMb} MB`, num: o.wholeMb },
  ]
}

export function vkskipConfig(ctx: SimContext): ConfigFile[] {
  const s = vkskipParams(ctx.params)
  const o = vkskipOutcome(s)
  return [{
    node: 'idx',
    path: 'valkey.conf',
    text: ['zset-max-listpack-entries 128', 'zset-max-listpack-value 64'].join('\n'),
  }, {
    node: 'app',
    path: 'this example',
    text: [
      `${versionText[s.version]}, ${s.members} members with random scores`,
      `encoding: ${o.encoding}`,
      o.btree ? `B+ tree: ${o.height} levels of 61-way nodes` : o.listpack ? 'one listpack, no index' : `skiplist: ${o.levels} levels, p = 1/4`,
      s.command === 'page' ? `LIMIT ${o.offset} 10: ${o.offsetBy}` : commandText[s.command],
    ].join('\n'),
  }]
}
