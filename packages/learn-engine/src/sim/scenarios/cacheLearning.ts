import type { Params } from '../../types'
import type { Scenario, Stat } from '../types'
import { COLORS, every, p } from '../types'
import { managedCacheReading } from './managedCache'
import { CACHE_LEARNING_TOPICS, type CacheLearningTopic } from './cacheLearningTopics'

const result = (label: string, value: number, detail: string, trace: string[]) => ({ label, value, detail, trace })

/** XMODEM CRC16 used by the documented cluster slot function, including the first brace pair when it encloses a nonempty tag. */
export function cacheHashSlot(key: string) {
  const open = key.indexOf('{')
  const close = open < 0 ? -1 : key.indexOf('}', open + 1)
  const selected = open >= 0 && close > open + 1 ? key.slice(open + 1, close) : key
  let crc = 0
  for (const byte of new TextEncoder().encode(selected)) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) crc = ((crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  }
  return crc % 16384
}

/** RESP2 arrays of bulk strings in the ASCII command example. Incomplete commands remain buffered. */
export function parseCacheCommands(input: string) {
  const commands: string[][] = []
  let cursor = 0
  while (cursor < input.length) {
    const start = cursor
    if (input[cursor] !== '*') throw new Error('Expected an array')
    const arrayEnd = input.indexOf('\r\n', cursor)
    if (arrayEnd < 0) break
    const countText = input.slice(cursor + 1, arrayEnd)
    const count = /^\d+$/.test(countText) ? Number(countText) : NaN
    if (!Number.isInteger(count) || count < 1 || count > 32) throw new Error('Invalid example argument count')
    cursor = arrayEnd + 2
    const args: string[] = []
    for (let i = 0; i < count; i++) {
      if (cursor >= input.length) break
      if (input[cursor] !== '$') throw new Error('Expected a bulk string')
      const lengthEnd = input.indexOf('\r\n', cursor)
      if (lengthEnd < 0) break
      const sizeText = input.slice(cursor + 1, lengthEnd)
      const size = /^\d+$/.test(sizeText) ? Number(sizeText) : NaN
      if (!Number.isInteger(size) || size < 0 || size > 1024) throw new Error('Invalid example bulk length')
      const body = lengthEnd + 2
      if (body + size + 2 > input.length) break
      if (input.slice(body + size, body + size + 2) !== '\r\n') throw new Error('Invalid bulk terminator')
      args.push(input.slice(body, body + size))
      cursor = body + size + 2
    }
    if (args.length !== count) { cursor = start; break }
    commands.push(args)
  }
  return { commands, remainder: input.slice(cursor) }
}
export const RESP_COUNTER = '*2\r\n$4\r\nINCR\r\n$7\r\ncounter\r\n'

export function rehashCacheFixture(movedBuckets: number) {
  const old = Array.from({ length: 4 }, () => [] as string[])
  const next = Array.from({ length: 8 }, () => [] as string[])
  for (let index = 0; index < 8; index++) {
    const key = `k${index}`
    if (index % 4 < movedBuckets) next[index % 8].push(key)
    else old[index % 4].push(key)
  }
  const lookup = (index: number) => next[index % 8].includes(`k${index}`) || old[index % 4].includes(`k${index}`)
  return { old, next, lookup, remaining: old.flat().length }
}
export function skiplistFixture(target: number) {
  const height = (key: number) => { let levels = 1; while (key % 2 === 0 && levels < 5) { key /= 2; levels++ } return levels }
  let current = 0
  const trace: string[] = []
  for (let level = 5; level >= 1; level--) {
    const candidates = Array.from({ length: 16 }, (_, i) => i + 1).filter((key) => key > current && height(key) >= level)
    for (const key of candidates) {
      if (key > target) break
      trace.push(`level ${level}: ${current} -> ${key}`)
      current = key
    }
  }
  return { traversed: trace.length, found: current === target, trace }
}
export function rewriteCacheLog(repeats: number) {
  const original: [string, number][] = Array.from({ length: repeats }, (_, i) => ['x', i + 1])
  original.push(['y', 1])
  const replay = (log: [string, number][]) => Object.fromEntries(log)
  const compact = Object.entries(replay(original)) as [string, number][]
  return { original, compact, replay }
}

export function cacheLearningReading(topic: CacheLearningTopic, params: Params) {
  switch (CACHE_LEARNING_TOPICS[topic]) {
    case 'counter': {
      const atomic = p(params, 'atomic', true)
      const overlap = p(params, 'overlap', true)
      const value = atomic || !overlap ? 2 : 1
      return result('Final counter', value, atomic ? 'Two serial INCR commands' : overlap ? 'Stale read loses one update' : 'Serial read/write pairs', atomic ? ['A: INCR 0 -> 1', 'B: INCR 1 -> 2'] : overlap ? ['A reads 0', 'B reads 0', 'A stores 1', 'B stores 1'] : ['A reads 0 and stores 1', 'B reads 1 and stores 2'])
    }
    case 'collections': {
      const mode = p(params, 'structure', 'list')
      const input = ['a', 'b', 'a']
      const values = mode === 'list' ? input : mode === 'set' ? [...new Set(input)] : [...new Map(input.map((key, i) => [key, i])).keys()]
      return result('Stored entries', values.length, mode === 'hash' ? 'Field a is overwritten' : mode === 'set' ? 'Repeated member is unique' : 'Duplicate list items retained', input.map((key, index) => `${index + 1}: ${mode} insert ${key}`).concat(`stored=[${values.join(',')}]`))
    }
    case 'sorted': {
      const ben = p(params, 'score', 10)
      const ascending = p(params, 'ascending', false)
      const rows = [{ member: 'amy', score: 20 }, { member: 'ben', score: ben }, { member: 'cam', score: 20 }]
      rows.sort((a, b) => (ascending ? 1 : -1) * (a.score - b.score || (a.member < b.member ? -1 : a.member > b.member ? 1 : 0)))
      return result('Ben leaderboard rank', rows.findIndex((row) => row.member === 'ben') + 1, ascending ? 'Ascending score and member' : 'Descending score and member', rows.map((row, i) => `rank ${i + 1}: ${row.member} score ${row.score}`))
    }
    case 'streams': {
      const ack = p(params, 'ack', false)
      const owner = p(params, 'claim', false) ? 'consumer B' : 'consumer A'
      return result('Pending group entries', ack ? 0 : 1, ack ? 'Acked; history retained' : `${owner} owns pending entry`, ['XADD creates entry 1-0', 'XREADGROUP delivers to A; pending=1', 'A crashes before next operation', ...(p(params, 'claim', false) ? ['idle threshold met; B claims pending 1-0'] : []), ack ? 'owner XACK 1-0; pending=0' : 'unacknowledged entry stays pending'])
    }
    case 'scan': {
      const pages = [['a', 'b'], ['b', 'c'], []]
      const seen = new Set<string>()
      let processed = 0
      const trace = pages.flatMap((page, i) => page.map((key) => {
        const expired = key === 'c' && p(params, 'expire', false)
        const skip = expired || (p(params, 'dedupe', true) && seen.has(key))
        seen.add(key)
        if (!skip) processed++
        return `page ${i + 1} key ${key}: ${expired ? 'GET returns nil' : skip ? 'already processed' : 'process live entry'}`
      }))
      return result('Processed live entries', processed, 'Cursor example; may repeat', trace.concat('final cursor=0; iteration complete'))
    }
    case 'sessions': {
      const now = p(params, 'now', 10)
      const authenticated = p(params, 'authenticated', true)
      const valid = authenticated && now < 30
      return result('Usable sessions', Number(valid), !authenticated ? 'Session identifier rejected' : now >= 30 ? 'Session key expired' : 'Session key valid until t=30', ['trusted session key expires at t=30', `lookup time=${now}`, `identifier authenticated=${authenticated}`, valid ? 'return authorized session' : 'require authentication'])
    }
    case 'locks': {
      const successor = p(params, 'successor', true)
      let owner: string | null = successor ? 'token-B' : null
      const safe = p(params, 'safe', true)
      if (!safe || owner === 'token-A') owner = null
      return result('Successor leases retained', Number(owner === 'token-B'), owner ? 'Stale owner release denied' : 'No successor lease remains', ['A lease expires', successor ? 'B acquires with token-B' : 'no successor acquisition', safe ? 'release checks value equals token-A' : 'fault: stale A issues unconditional DEL', `remaining owner=${owner ?? 'none'}`])
    }
    case 'messaging': {
      const queue = p(params, 'queue', false)
      const online = p(params, 'online', false)
      const delivered = queue || online
      return result('Messages received later', Number(delivered), queue ? 'List item retained until pop' : online ? 'Online subscriber received it' : 'Offline subscriber missed it', [queue ? 'RPUSH queues one entry' : 'PUBLISH emits to current subscribers', `consumer online=${online}`, delivered ? 'consumer receives example message' : 'no stored subscriber backlog'])
    }
    case 'pipeline': {
      const rtt = p(params, 'rtt', 10)
      const pipeline = p(params, 'pipeline', false)
      return result('Batch completion ms', pipeline ? rtt + 4 : 4 * (rtt + 1), pipeline ? 'One RTT; 4 serial commands' : 'Four request/response RTTs', Array.from({ length: 4 }, (_, i) => `command ${i + 1}: ${pipeline ? rtt + i + 1 : (i + 1) * (rtt + 1)} ms cumulative example time`))
    }
    case 'watch': {
      const concurrent = p(params, 'concurrent', true)
      const aborted = p(params, 'watch', true) && concurrent
      return result('Aborted EXEC operations', Number(aborted), aborted ? 'Watched version changed' : concurrent ? 'Stale write; no WATCH' : 'No concurrent modification', ['A reads value 0 at version 0', concurrent ? 'B changes value to 1; version=1' : 'no B write; version=0', p(params, 'watch', true) ? 'EXEC compares watched version' : 'EXEC has no watched version', aborted ? 'EXEC aborts; A must retry whole operation' : `A stores its computed value 1; expected total=${concurrent ? 2 : 1}`])
    }
    case 'lua':
    case 'bigkey': {
      const script = CACHE_LEARNING_TOPICS[topic] === 'lua'
      const operations = p(params, 'operations', script ? 4 : 10)
      const cost = p(params, 'cost', 2)
      return result(script ? 'Other-client wait ms' : 'Queued command wait ms', operations * cost, 'Non-preemptive command queue', Array.from({ length: operations }, (_, i) => `${script ? 'script operation' : 'element visit'} ${i + 1}: finish at ${(i + 1) * cost} ms`).concat('queued fast command can now execute'))
    }
    case 'eviction': {
      const policy = p(params, 'policy', 'allkeys-lru')
      const ttl = p(params, 'ttl', false)
      const residents = [{ key: 'a', last: 1, ttl: false }, { key: 'b', last: 2, ttl }]
      const candidates = policy === 'noeviction' ? [] : residents.filter((entry) => policy === 'allkeys-lru' || entry.ttl)
      const victim = candidates[0]
      return result('Admitted new values', Number(Boolean(victim)), victim ? `Evict ${victim.key}; admit c` : 'No victim; write rejected', [`residents=a,b; capacity=2; policy=${policy}`, `b has TTL=${ttl}`, `eligible=[${candidates.map((entry) => entry.key).join(',')}]`, victim ? `remove ${victim.key}; add c` : 'memory-growing write rejected'])
    }
    case 'persistence': {
      const mode = p(params, 'mode', 'rdb')
      const durableAof = p(params, 'durable', 5)
      const restored = mode === 'rdb' ? 2 : durableAof
      return result('Recovered write prefix', restored, mode === 'rdb' ? 'RDB snapshot through write 2' : 'Use durable AOF prefix', ['acknowledged writes=1..6', 'RDB contains prefix 1..2', `durable AOF contains prefix 1..${durableAof}`, `selected mode=${mode}; restore through ${restored}`])
    }
    case 'sentinel': return managedCacheReading('redis-cloud-automatic-failover', params)
    case 'cluster': {
      const tagged = p(params, 'tagged', true)
      const keys = tagged ? ['{user:7}:name', '{user:7}:cart'] : ['foo', 'bar']
      const slots = keys.map(cacheHashSlot)
      return result('Multi-key slot match', Number(slots[0] === slots[1]), p(params, 'stale', false) ? 'Stale owner map needs MOVED' : 'Current slot owner map', keys.map((key, i) => `${key}: slot ${slots[i]}`).concat(slots[0] === slots[1] ? 'same-slot requirement satisfied' : 'CROSSSLOT: use a compatible operation'))
    }
    case 'acl': {
      const tls = p(params, 'tls', true)
      const write = p(params, 'write', false)
      const writer = p(params, 'writer', false)
      const allowed = tls && (!write || writer)
      return result('Allowed commands', Number(allowed), !tls ? 'TLS-only listener rejected' : allowed ? 'Role permits requested command' : 'ACL denies write', [`transport TLS=${tls}`, `requested command=${write ? 'SET' : 'GET'}`, `writer permission=${writer}`, allowed ? 'execute permitted command' : 'deny before execution'])
    }
    case 'eventloop': {
      const finish = p(params, 'slow', 10) + 1
      const fired = Math.max(5, finish)
      return result('Timer lateness ms', fired - 5, `Timer due 5; handled ${fired}`, [`ready-file batch begins at 0`, `slow callback finishes at ${finish - 1}`, `second callback finishes at ${finish}`, `due timer runs at ${fired}`])
    }
    case 'resp': {
      const available = p(params, 'bytes', RESP_COUNTER.length - 1)
      const parsed = parseCacheCommands(RESP_COUNTER.slice(0, available))
      return result('Complete parsed commands', parsed.commands.length, `${available} / ${RESP_COUNTER.length} ASCII bytes`, [`socket supplies ${available} bytes`, `parser produces ${parsed.commands.length} whole command(s)`, `buffer retains ${parsed.remainder.length} incomplete bytes`, ...parsed.commands.map((args) => `dispatch ${args.join(' ')}`)])
    }
    case 'iothreads': {
      const threads = p(params, 'threads', 1)
      const cost = p(params, 'cost', 1)
      const io = Math.ceil(8 / threads) * 2
      return result('Modeled batch ms', io + 8 * cost, 'Parallel I/O; serial commands', [`8 sockets at 2 ms each across ${threads} helpers`, `I/O phase=${io} ms`, `8 commands execute serially at ${cost} ms each`, `non-overlapped phase total=${io + 8 * cost} ms`])
    }
    case 'dispatch': {
      const command = p(params, 'command', 'INCR')
      const args = p(params, 'args', 1)
      const exists = ['GET', 'INCR'].includes(command)
      const execute = exists && args === 1
      return result('Dispatched commands', Number(execute), !exists ? 'Unknown command rejected' : args !== 1 ? 'Arity rejected before handler' : `${command} handler selected`, [`lookup normalized command ${command}`, `argument count=${args}`, execute ? `invoke ${command} example handler` : 'return an error; no handler invoked'])
    }
    case 'rehash': {
      const tables = rehashCacheFixture(p(params, 'moved', 1))
      return result('Keys in old table', tables.remaining, `${8 - tables.remaining} keys migrated`, [...tables.old.map((bucket, i) => `old bucket ${i}: [${bucket.join(',')}]`), ...tables.next.map((bucket, i) => `new bucket ${i}: [${bucket.join(',')}]`), 'lookups check both tables until migration completes'])
    }
    case 'packed': {
      const encoding = p(params, 'encoding', 'small')
      const count = p(params, 'count', 4)
      const perEntry = encoding === 'small' ? 2 : encoding === 'int32' ? 6 : 12
      return result('Listpack example bytes', 7 + count * perEntry, 'Header 6 bytes plus EOF 1 byte', [`encoding=${encoding}; count=${count}`, `entry and back-length bytes=${perEntry}`, `7 + ${count} * ${perEntry} = ${7 + count * perEntry}`, 'intset is a distinct integer-only representation'])
    }
    case 'quicklist': {
      const count = p(params, 'count', 10)
      const fill = p(params, 'fill', 4)
      const values = Array.from({ length: count }, (_, i) => i + 1)
      const packs: number[][] = []
      for (let i = 0; i < values.length; i += fill) packs.push(values.slice(i, i + fill))
      return result('Quicklist nodes', packs.length, `Positive entry-count fill ${fill}`, packs.map((pack, i) => `node ${i + 1} listpack=[${pack.join(',')}]`))
    }
    case 'skiplist': {
      const list = skiplistFixture(p(params, 'target', 13))
      return result('Traversed forward links', list.traversed, list.found ? 'Target found in fixed towers' : 'Target absent', list.trace)
    }
    case 'sds': {
      const append = p(params, 'append', 5)
      const capacity = p(params, 'capacity', 8)
      const required = 4 + append
      return result('Buffer growth operations', Number(required > capacity), `Length becomes ${required} bytes`, ['initial payload length=4', `reserved payload capacity=${capacity}`, `append ${append} bytes`, required > capacity ? 'allocate a larger buffer and copy payload' : 'reuse the reserved buffer', 'stored length changes independently of byte values'])
    }
    case 'expiry': {
      const keys = [{ key: 'a', expires: 2 }, { key: 'b', expires: 4 }, { key: 'c', expires: 10 }]
      const store = new Map(keys.map((key) => [key.key, key]))
      const trace: string[] = []
      if (p(params, 'read', false)) { store.delete('a'); trace.push('GET a at t=6: expired, delete and return nil') }
      for (const key of keys.slice(0, p(params, 'budget', 0))) {
        if (key.expires <= 6) store.delete(key.key)
        trace.push(`active visit ${key.key}: deadline=${key.expires}`)
      }
      const expired = [...store.values()].filter((key) => key.expires <= 6)
      return result('Expired entries retained', expired.length, 'Time 6; fixed visit order', trace.concat(`uncollected expired=[${expired.map((key) => key.key).join(',')}]`, 'every read must still enforce expiry'))
    }
    case 'sampling': {
      const samples = p(params, 'samples', 1)
      const candidates = [{ key: 'd', last: 9 }, { key: 'c', last: 7 }, { key: 'b', last: 5 }, { key: 'a', last: 1 }].slice(0, samples)
      const victim = candidates.reduce((oldest, entry) => entry.last < oldest.last ? entry : oldest)
      return result('Victim idle ticks', 10 - victim.last, `Sampled eviction picks ${victim.key}`, candidates.map((entry) => `candidate ${entry.key}: last=${entry.last}`).concat(`evict ${victim.key}; exact global oldest is a`))
    }
    case 'arena': {
      const live = p(params, 'live', 3)
      const packed = p(params, 'packed', false)
      const slots = (packed ? [0, 1, 2, 3, 4] : [0, 4, 5, 6, 7]).slice(0, live)
      const pages = new Set(slots.map((slot) => Math.floor(slot / 4)))
      return result('Resident arena bytes', pages.size * 64, 'Illustrative arena size', [`live payload=${live * 10} bytes`, `size-class allocation=${live * 16} bytes`, `occupied slots=[${slots.join(',')}]`, `resident pages=${pages.size}; 64 bytes per page`])
    }
    case 'fork': {
      const active = p(params, 'active', true)
      const writes = p(params, 'writes', 2)
      const before = ['p0', 'p1', 'p2', 'p3']
      const parent = before.map((page, i) => i < writes ? `new${i}` : page)
      const retained = new Set([...parent, ...(active ? before : [])])
      return result('Extra fork pages', retained.size - 4, active ? 'Snapshot child keeps old pages' : 'No snapshot reference remains', [`child=[${active ? before.join(',') : ''}]`, `parent=[${parent.join(',')}]`, `unique physical pages=${retained.size}`])
    }
    case 'aof': {
      const log = rewriteCacheLog(p(params, 'repeats', 4))
      return result('Redundant log records', log.original.length - log.compact.length, 'Rewritten example has two SETs', log.original.map(([key, value]) => `SET ${key} ${value}`).concat('rewrite final state:', ...log.compact.map(([key, value]) => `SET ${key} ${value}`)))
    }
    case 'manifest': {
      const missing = p(params, 'missing', false)
      const orphan = p(params, 'orphan', false)
      const files: Record<string, [string, number][]> = { base: [['x', 1]], inc: [['x', 2], ['y', 1]], orphan: [['x', 99]] }
      const named = orphan ? ['base', 'inc', 'orphan'] : ['base', 'inc']
      const state: Record<string, number> = {}
      for (const name of named) for (const [key, value] of files[name]) state[key] = value
      return result('Recovered x value', missing ? 0 : state.x, missing ? 'Missing file; restore refused' : orphan ? 'Fault: orphan file replayed' : 'Replay only manifest members', [`manifest=[base,inc]`, `referenced inc available=${!missing}`, `bypass manifest for orphan=${orphan}`, missing ? 'recovery rejected; numeric zero is failure sentinel' : `recovered=${JSON.stringify(state)}`])
    }
    case 'backlog': {
      const last = p(params, 'last', 70)
      const idMatches = p(params, 'sameId', true)
      const partial = idMatches && last >= 60 && last <= 100
      return result('Full sync required', Number(!partial), partial ? `${100 - last} backlog bytes to send` : 'History missing or ID differs', ['primary offset=100; retained byte range=61..100', `replica last applied=${last}; requests ${last + 1}`, `replication ID matches=${idMatches}`, partial ? 'send available suffix with partial resync' : 'require full synchronization'])
    }
    case 'slot': {
      const key = p(params, 'key', 'foo')
      return result('Key hash slot', cacheHashSlot(key), 'CRC16 XMODEM modulo 16384', [`key=${key}`, 'use first brace pair if its contents are nonempty', `slot=${cacheHashSlot(key)}`])
    }
    case 'gossip': {
      const informed = new Set([0])
      const rounds = p(params, 'rounds', 3)
      const partition = p(params, 'partition', false)
      const trace = ['peer 0 begins with membership version 2']
      for (let round = 1; round <= rounds; round++) {
        const start = [...informed]
        for (const peer of start) {
          const next = (peer + 1) % 4
          if (partition && (peer === 3 || next === 3)) continue
          informed.add(next)
        }
        trace.push(`round ${round}: informed=[${[...informed].join(',')}]`)
      }
      return result('Peers with the update', informed.size, 'Membership update propagation', trace)
    }
    case 'k8s-control': {
      const failed = p(params, 'failed', 1)
      const api = p(params, 'api', true)
      return result('Writable control planes', Number(3 - failed >= 2 && api), 'Six existing worker Pods', [`etcd members up=${3 - failed} of 3`, 'etcd write quorum=2', `API available=${api}`, 'example worker Pods remain 6'])
    }
    case 'k8s-hosted': {
      const shared = p(params, 'shared', true)
      const failed = p(params, 'failed', true)
      return result('Control-plane pods lost', failed ? shared ? 2 : 1 : 0, 'Replica loss; not outage count', [`placement=${shared ? 'two tenant control-plane pods on one management host' : 'one control-plane pod on this dedicated host'}`, `host failed=${failed}`, 'other replicas and tenant workers are outside this example'])
    }
    case 'k8s-pool': {
      const desired = p(params, 'desired', 4)
      const capacity = p(params, 'capacity', 3)
      const admitted = Math.min(desired, capacity, 5)
      return result('Unfilled node requests', desired - admitted, `${admitted} / ${desired} nodes available`, [`desired=${desired}; pool maximum=5`, `available machines=${capacity}`, `ready nodes in final-state example=${admitted}`])
    }
    case 'k8s-api': {
      const stable = p(params, 'stable', false)
      const machines = new Set(['worker-1', 'worker-2'])
      const trace = ['desired replicas=3; two worker Machines exist']
      for (let attempt = 1; attempt <= 2; attempt++) {
        const id = stable ? 'worker-3' : `new-attempt-${attempt}`
        machines.add(id)
        trace.push(`${id}: ${attempt === 1 ? 'bootstrap interrupted' : 'bootstrap completes'}`)
      }
      return result('Extra Machine objects', machines.size - 3, stable ? 'Retry reconciles same identity' : 'Fault: duplicate retry object', trace)
    }
  }
}
interface State { timer: { t: number }; cursor: number; signature: string }
export function cacheLearningScenario(topic: CacheLearningTopic): Scenario<State> {
  return {
    init: () => ({ timer: { t: 0 }, cursor: 0, signature: '' }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) { state.signature = signature; state.cursor = 0; state.timer.t = 0 }
      const observation = cacheLearningReading(topic, ctx.params)
      every(state.timer, ctx.traffic * 2, dt, () => {
        if (state.cursor >= observation.trace.length) return
        ctx.emit({ hops: ['client', 'control', ['a', 'b', 'c'][state.cursor % 3], 'result'], color: COLORS.request, tag: observation.trace[state.cursor].slice(0, 60) })
        state.cursor++
      })
    },
    stats(_state, ctx): Stat[] {
      const observation = cacheLearningReading(topic, ctx.params)
      return [
        { node: 'result', label: observation.label, value: String(observation.value), num: observation.value },
        { node: 'control', label: 'Example state', value: observation.detail },
        { node: 'client', label: 'Recorded operations', value: String(observation.trace.length), num: observation.trace.length },
      ]
    },
    config(_state, ctx) {
      const observation = cacheLearningReading(topic, ctx.params)
      return [{ node: 'control', path: '/example/cache-operation.txt', text: `Bounded teaching example; no server is started\n${observation.trace.join('\n')}\n${observation.label}=${observation.value}` }]
    },
  }
}
