import type { Reading, Story } from '../systemDesignStories'

// Apache Cassandra repair with Merkle trees. `nodetool repair --full shop orders` makes node 10.0.0.21 coordinate a
// session: each replica builds a Merkle tree of depth y (2^y leaves) over a token range of 1,024 partitions and sends
// it back; the coordinator walks the trees from the root (r.value = merkleComparisons(x, y) comparisons) and the
// replicas stream 10.0.0.22, which missed writes in the first x leaves, every partition of each differing leaf.
// Same numbers as tools/rollout/merkle-anti-entropy.py.
const COORD = '10.0.0.21'
const STALE = '10.0.0.22'
const PEER = '10.0.0.23'
const PARTITIONS = 1024
const leaves = (r: Reading) => 2 ** r.y
const ranges = (r: Reading) => Math.min(r.x, leaves(r))
const streamed = (r: Reading) => ranges(r) * (PARTITIONS / leaves(r))

const story: Story = {
  flows: [
    {
      hops: ['ops', 'coord'],
      color: 'request',
      times: () => 1,
      tag: 'repair',
      back: true,
      backColor: 'hit',
      backTag: 'done',
      log: { node: 'ops', line: () => 'nodetool repair --full shop orders' },
    },
    {
      hops: ['coord', 'stale'],
      color: 'sync',
      times: () => 1,
      tag: 'validate',
      back: true,
      backColor: 'sync',
      backTag: 'tree',
      log: { node: 'coord', line: () => `[repair #4f1c] Received merkle tree for orders from /${STALE}` },
    },
    {
      hops: ['coord', 'peer'],
      color: 'sync',
      times: () => 1,
      tag: 'validate',
      back: true,
      backColor: 'sync',
      backTag: 'tree',
      log: { node: 'coord', line: (r) => `[repair #4f1c] Received merkle tree for orders from /${PEER}; ${r.value} hash comparisons against /${STALE}` },
    },
    {
      // Each differing leaf range streams from the coordinator and from the third replica; a few are drawn.
      hops: ['coord', 'stale'],
      color: 'miss',
      times: (r) => Math.min(ranges(r), 2),
      tag: (_r, i) => `leaf ${i}`,
      back: true,
      backColor: 'hit',
      backTag: 'merged',
      log: { node: 'coord', line: (r) => `[repair #4f1c] Endpoints /${COORD} and /${STALE} have ${ranges(r)} range(s) out of sync for orders`, tone: 'warn' },
    },
    {
      hops: ['peer', 'stale'],
      color: 'miss',
      times: (r) => Math.min(ranges(r), 2),
      tag: (_r, i) => `leaf ${i}`,
      log: { node: 'peer', line: (r) => `streaming ${ranges(r)} range(s), ${streamed(r)} partitions to /${STALE}` },
    },
    {
      // Nothing differs: the roots match and nothing is streamed.
      hops: ['coord', 'stale'],
      color: 'hit',
      times: (r) => (ranges(r) === 0 ? 1 : 0),
      tag: 'roots equal',
      log: { node: 'coord', line: () => `[repair #4f1c] Endpoints /${COORD} and /${STALE} are consistent for orders` },
    },
  ],
  readings: [
    { node: 'ops', label: 'Leaves', value: leaves },
    { node: 'coord', label: 'Compared', value: (r) => r.value },
    { node: 'stale', label: 'Streamed', value: streamed },
    { node: 'peer', label: 'Ranges', value: ranges },
  ],
  config: {
    node: 'coord',
    path: 'schema/shop.orders.cql',
    text: (r) =>
      [
        'CREATE TABLE shop.orders (id bigint PRIMARY KEY, ...)',
        '  WITH gc_grace_seconds = 864000;',
        `-- repair: depth ${r.y} tree, ${leaves(r)} leaves of ${PARTITIONS / leaves(r)} partitions`,
        `-- ${r.x} differing leaves -> ${r.value} comparisons, ${streamed(r)} partitions streamed`,
      ].join('\n'),
  },
}

export default story
