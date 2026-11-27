import type { Story } from '../systemDesignStories'

// Apache Kafka idempotent producer: the payments API produces 6 ledger events for account-42 a round, all to
// ledger-2 (murmur2 of the key mod 6). x of the acks are lost and the batches retried. With idempotence on (y = 1) the
// broker sees producer id 4071 and a sequence it already has and answers OK without appending; off, each retry is
// appended again. The ledger consumer inserts with ON CONFLICT (event_id) DO NOTHING, so copies are skipped.
// Same numbers as tools/rollout/ordering-dedup.py.
type R = { x: number; y: number; value: number }
const N = 6
const on = (r: R) => Number(r.y) === 1

const story: Story = {
  flows: [
    {
      hops: ['app', 'api', 'kafka'],
      color: 'request',
      times: () => 3,
      tag: 'produce',
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => `${7120 + i}`,
      log: { node: 'kafka', line: (_r, i) => `Produce ledger-2 key=account-42 pid=4071 seq=${3 + i} -> offset ${7120 + i}` },
    },
    {
      // A lost ack: the producer resends the same batch.
      hops: ['api', 'kafka'],
      color: 'miss',
      times: (r) => Math.min(r.x, 4),
      tag: (_r, i) => `retry ${3 + i}`,
      back: true,
      backColor: 'hit',
      backTag: (r) => (on(r) ? 'dup: ok' : 'appended'),
      log: {
        node: 'api',
        line: (r, i) =>
          on(r)
            ? `Retrying ledger-2 seq=${3 + i}: broker has it, returned offset ${7120 + i} (no append)`
            : `Retrying ledger-2 (idempotence off): appended again at ${7126 + i}`,
        tone: 'warn',
      },
    },
    {
      hops: ['consumer', 'kafka'],
      color: 'request',
      times: () => 2,
      tag: 'Fetch',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${N + r.value} rec`,
    },
    {
      hops: ['consumer', 'postgres'],
      color: 'request',
      times: () => 3,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'postgres', line: (_r, i) => `INSERT INTO ledger_entries (event_id ...) VALUES (${90311 + i} ...) ON CONFLICT DO NOTHING -- 1 row` },
    },
    {
      // A copy that reached the consumer: the unique event_id makes it a no-op.
      hops: ['consumer', 'postgres'],
      color: 'miss',
      times: (r) => Math.min(r.value, 4),
      tag: 'copy',
      back: true,
      backColor: 'hit',
      backTag: 'skipped',
      log: { node: 'postgres', line: (_r, i) => `INSERT ... VALUES (${90314 + i} ...) ON CONFLICT (event_id) DO NOTHING -- 0 rows`, tone: 'warn' },
    },
    {
      hops: ['consumer', 'kafka'],
      color: 'sync',
      times: () => 1,
      tag: 'commit',
      log: { node: 'consumer', line: (r) => `commitSync ledger-2 offset=${7126 + r.value}` },
    },
  ],
  readings: [
    { node: 'app', label: 'Events', value: () => N },
    { node: 'api', label: 'Retries', value: (r) => r.x },
    { node: 'kafka', label: 'Duplicates', value: (r) => r.value },
    { node: 'consumer', label: 'Delivered', value: (r) => N + r.value },
    { node: 'postgres', label: 'Skipped', value: (r) => r.value },
  ],
  config: {
    node: 'api',
    path: 'config/producer.properties',
    text: (r) =>
      [
        `enable.idempotence=${on(r) ? 'true' : 'false'}`,
        'acks=all',
        'max.in.flight.requests.per.connection=5',
        'delivery.timeout.ms=120000',
        `# ${r.x} lost acks -> ${r.value} duplicates in ledger-2`,
      ].join('\n'),
  },
}

export default story
