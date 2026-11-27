import type { Story, StoryFlow } from '../systemDesignStories'

// Apache Cassandra, replication factor 3. The cart service writes version 12 of cart c-42 at write level y (ONE = 1,
// QUORUM = 2, ALL = 3): the coordinator sends the mutation to all three replicas and answers after y acks, so replicas
// 1..y hold 12 and the rest still hold 7. Three reads at read level x each ask x consecutive replicas (starting at a
// different one) and get the newest version among them; max(0, 4 - x - y) of them are stale.
// Same numbers as tools/rollout/consistency-models.py.
const LEVEL = ['', 'ONE', 'QUORUM', 'ALL']
const REPLICAS = ['ra', 'rb', 'rc']
const has = (k: number, w: number) => k < w

const perReplica: StoryFlow[] = REPLICAS.flatMap((node, k) => [
  {
    hops: ['coord', node],
    color: 'sync',
    times: (r) => (has(k, r.y) ? 1 : 0),
    tag: 'v12',
    back: true,
    backColor: 'hit',
    backTag: 'ack',
  },
  {
    // Sent, but not yet applied when the client hears success.
    hops: ['coord', node],
    color: 'sync',
    times: (r) => (has(k, r.y) ? 0 : 1),
    tag: 'v12 later',
    log: { node, line: () => `replica ${k + 1}: mutation for c-42 queued behind compaction (still at version 7)`, tone: 'warn' },
  },
  {
    hops: ['coord', node],
    color: 'request',
    times: (r) => (has(k, r.y) ? r.x : 0),
    tag: 'read',
    back: true,
    backColor: 'hit',
    backTag: 'v12',
  },
  {
    hops: ['coord', node],
    color: 'request',
    times: (r) => (has(k, r.y) ? 0 : r.x),
    tag: 'read',
    back: true,
    backColor: 'miss',
    backTag: 'v7',
  },
])

const story: Story = {
  flows: [
    {
      hops: ['cart', 'coord'],
      color: 'request',
      times: () => 1,
      tag: (r) => `UPDATE ${LEVEL[r.y]}`,
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'cart', line: (r) => `UPDATE carts SET ver = 12 WHERE id = 'c-42'  -- CONSISTENCY ${LEVEL[r.y]}: ${r.y} of 3 acks` },
    },
    ...perReplica,
    {
      hops: ['cart', 'coord'],
      color: 'request',
      times: (r) => 3 - r.value,
      tag: (r) => `SELECT ${LEVEL[r.x]}`,
      back: true,
      backColor: 'hit',
      backTag: 'v12',
      log: { node: 'coord', line: (r) => `SELECT ver FROM carts WHERE id = 'c-42' -- ${LEVEL[r.x]}: asked ${r.x} replica(s), newest ver = 12` },
    },
    {
      hops: ['cart', 'coord'],
      color: 'request',
      times: (r) => r.value,
      tag: (r) => `SELECT ${LEVEL[r.x]}`,
      back: true,
      backColor: 'miss',
      backTag: 'v7',
      log: { node: 'cart', line: (r) => `stale read: c-42 ver = 7 after own write of 12 (R ${r.x} + W ${r.y} = ${r.x + r.y}, not > 3)`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'cart', label: 'Stale reads', value: (r) => r.value },
    { node: 'coord', label: 'R + W', value: (r) => r.x + r.y },
    { node: 'ra', label: 'Version', value: () => 12 },
    { node: 'rb', label: 'Version', value: (r) => (has(1, r.y) ? 12 : 7) },
    { node: 'rc', label: 'Version', value: (r) => (has(2, r.y) ? 12 : 7) },
  ],
  config: {
    node: 'cart',
    path: 'cqlsh session',
    text: (r) =>
      [
        "-- keyspace shop: {'class': 'NetworkTopologyStrategy', 'dc1': 3}",
        `CONSISTENCY ${LEVEL[r.y]};`,
        "UPDATE carts SET ver = 12 WHERE id = 'c-42';",
        `CONSISTENCY ${LEVEL[r.x]};`,
        "SELECT ver FROM carts WHERE id = 'c-42';",
        `-- R ${r.x} + W ${r.y} = ${r.x + r.y}: ${r.value} of 3 reads stale`,
      ].join('\n'),
  },
}

export default story
