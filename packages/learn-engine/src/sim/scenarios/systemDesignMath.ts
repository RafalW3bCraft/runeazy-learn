/** Count occupied registers in a small deterministic distinct-count sketch. */
export function sketchOccupancy(events: number, registers: number) {
  const ranks = new Map<number, number>()
  // Deliberately repeat each three consecutive observations of the same identity.
  const width = Math.log2(registers)
  for (let index = 0; index < events; index++) {
    const identity = Math.floor(index / 3) + 1
    let hash = Math.imul(identity, 0x9e3779b1)
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0
    const bucket = hash >>> (32 - width)
    const rank = Math.min(33 - width, 1 + Math.clz32(hash << width))
    ranks.set(bucket, Math.max(ranks.get(bucket) ?? 0, rank))
  }
  return ranks.size
}

/**
 * The register updates behind sketchOccupancy, one per event, with the same hash: the visitor, its register, its rank
 * and whether the register grew (what PFADD reports as 1 rather than 0).
 */
export function sketchUpdates(events: number, registers: number) {
  const ranks = new Map<number, number>()
  const width = Math.log2(registers)
  const out: { visitor: number; register: number; rank: number; changed: boolean }[] = []
  for (let index = 0; index < events; index++) {
    const identity = Math.floor(index / 3) + 1
    let hash = Math.imul(identity, 0x9e3779b1)
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0
    const bucket = hash >>> (32 - width)
    const rank = Math.min(33 - width, 1 + Math.clz32(hash << width))
    const before = ranks.get(bucket) ?? 0
    ranks.set(bucket, Math.max(before, rank))
    out.push({ visitor: identity, register: bucket, rank, changed: rank > before })
  }
  return out
}

/** Count root and child comparisons in a binary tree with a changed prefix of leaves. */
export function merkleComparisons(changedLeaves: number, depth: number) {
  const compare = (start: number, size: number): number => {
    if (changedLeaves <= start || size === 1) return 1
    const half = size / 2
    return 1 + compare(start, half) + compare(start + half, half)
  }
  return compare(0, 2 ** depth)
}

/** One fixed three-acceptor schedule with a previous quorum for A at ballot four. */
export function paxosConflict(acceptances: number, preserve: number) {
  const previous = [{ ballot: 4, value: 'A' }, { ballot: 4, value: 'A' }, null]
  const chosen = new Set(['A'])
  const promises = [previous[1], previous[2]]
  const highest = promises.reduce<{ ballot: number; value: string } | null>(
    (found, accepted) => accepted && (!found || accepted.ballot > found.ballot) ? accepted : found, null,
  )
  const proposed = preserve && highest ? highest.value : 'B'
  const votes = previous.slice(0, acceptances).map(() => proposed)
  if (votes.length >= 2) chosen.add(proposed)
  return chosen.size - 1
}

/**
 * Kafka Streams KStream-KStream join of six ad impressions and clicks, keyed by ad id: [side, ad, event second] in
 * arrival order, as Kafka 4.4 runs it. The join processor itself drops nothing for being late
 * (KStreamKStreamJoin.process only skips null keys or values). Each side has its own RocksDB window store with
 * retention = 2 x window + grace; a store's stream time is the largest timestamp put into it. A fetch only returns
 * records newer than stream time - retention (AbstractRocksDBSegmentedBytesStore.getActualFrom), and a put into a
 * segment that has already expired is skipped (segments are max(retention / 2, 60 s) long). A record joins every
 * record of the other side still in that store and at most `window` seconds away. `late` counts pairs inside the
 * window whose earlier record had already left the store.
 */
const AD_EVENTS: [string, number, number][] = [
  ['imp', 1, 0], ['clk', 1, 1], ['imp', 2, 2], ['imp', 3, 2], ['imp', 4, 6], ['clk', 2, 7],
  ['imp', 5, 8], ['clk', 5, 11], ['imp', 6, 12], ['clk', 3, 5], ['clk', 4, 12], ['clk', 6, 16],
]
export function streamJoin(window: number, grace: number) {
  const retention = 2 * window + grace
  const segment = Math.max(retention / 2, 60)
  const streamTime: Record<string, number> = { imp: -Infinity, clk: -Infinity }
  const stored: Record<string, [number, number][]> = { imp: [], clk: [] }
  let joined = 0
  let late = 0
  for (const [side, ad, ts] of AD_EVENTS) {
    const other = side === 'imp' ? 'clk' : 'imp'
    for (const [a, t] of stored[other]) {
      if (a !== ad || Math.abs(ts - t) > window) continue
      if (t > streamTime[other] - retention) joined++
      else late++
    }
    streamTime[side] = Math.max(streamTime[side], ts)
    if (Math.floor(ts / segment) >= Math.floor((streamTime[side] - retention) / segment)) stored[side].push([ad, ts])
  }
  return { joined, late, unmatched: 6 - joined - late }
}
