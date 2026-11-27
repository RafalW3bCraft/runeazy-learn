import type { Story } from '../systemDesignStories'

// CockroachDB: stock is split at 1000, 2000 and 3000; a checkout sends one implicit transaction,
// UPDATE stock SET qty = qty - 1 WHERE sku IN (...), whose rows fall in x ranges (skus 7, 1042, 2210, 3301). Each
// range is a Raft group of y replicas. One range commits in one phase (1PC); several use parallel commits: an intent on
// every range plus a STAGING record on range 1, replicated in one round, then intents resolved asynchronously.
// Raft appends on the commit path = x * y; quorum = y // 2 + 1. One conflicting order per round is told to retry
// with SQLSTATE 40001. Same numbers as the lesson text (tools/rollout/distributed-sql.py).
const SKUS = [7, 1042, 2210, 3301]
const skus = (x: number) => SKUS.slice(0, x).join(', ')
const quorum = (y: number) => Math.floor(y / 2) + 1

const story: Story = {
  flows: [
    {
      hops: ['app', 'gateway', 'r1'],
      color: 'request',
      times: () => 1,
      tag: (r) => (r.x === 1 ? 'write + commit' : 'intent + record'),
      back: true,
      backColor: 'hit',
      backTag: 'COMMIT',
      log: {
        node: 'gateway',
        line: (r) => r.x === 1
          ? `UPDATE stock SET qty = qty - 1 WHERE sku IN (${skus(1)}, 12): 1 range, one-phase commit, ${r.value} Raft appends, no intents`
          : `UPDATE stock SET qty = qty - 1 WHERE sku IN (${skus(r.x)}): ${r.x} ranges, parallel commit (txn record STAGING on r1), ${r.value} Raft appends, 1 round`,
      },
    },
    {
      hops: ['gateway', 'rest'],
      color: 'request',
      times: (r) => r.x - 1,
      tag: 'intent',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
    },
    {
      hops: ['r1', 'followers'],
      color: 'sync',
      times: (r) => r.y - 1,
      tag: 'MsgApp',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'r1', line: (r) => `raft r1: append entry, replicated to ${r.y - 1} followers, committed at quorum ${quorum(r.y)}/${r.y}` },
    },
    {
      hops: ['rest', 'followers'],
      color: 'sync',
      times: (r) => (r.x - 1) * (r.y - 1),
      tag: 'MsgApp',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
    },
    {
      hops: ['gateway', 'rest'],
      color: 'sync',
      times: (r) => (r.x > 1 ? 1 : 0),
      tag: 'resolve',
      log: { node: 'rest', line: (r) => `async intent resolution: ${r.x} intents resolved, txn record COMMITTED` },
    },
    {
      hops: ['app', 'gateway'],
      color: 'miss',
      times: () => 1,
      tag: 'UPDATE sku 7',
      dropAt: 1,
      dropTag: '40001',
      log: { node: 'gateway', line: () => `ERROR: restart transaction: TransactionRetryWithProtoRefreshError: conflicting intent on sku 7 (SQLSTATE 40001), client retries`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'app', label: 'Ranges written', value: (r) => r.x },
    { node: 'gateway', label: 'Consensus rounds', value: () => 1 },
    { node: 'r1', label: 'Quorum', value: (r) => quorum(r.y) },
    { node: 'rest', label: 'Intents', value: (r) => (r.x > 1 ? r.x : 0) },
    { node: 'followers', label: 'Raft appends', value: (r) => r.value },
  ],
  config: {
    node: 'gateway',
    path: 'cockroach sql',
    text: (r) => [
      `ALTER RANGE default CONFIGURE ZONE USING num_replicas = ${r.y};`,
      `ALTER TABLE stock SPLIT AT VALUES (1000), (2000), (3000);`,
      `-- the order: skus ${r.x === 1 ? '7, 12' : skus(r.x)} -> ${r.x} range${r.x > 1 ? 's' : ''}`,
      `-- ${r.x === 1 ? 'one-phase commit' : 'parallel commit'}: ${r.x} x ${r.y} = ${r.value} Raft appends`,
      `-- quorum per range: ${r.y} // 2 + 1 = ${quorum(r.y)}`,
      `SHOW default_transaction_isolation;  -- serializable`,
    ].join('\n'),
  },
}

export default story
