import type { Story } from '../systemDesignStories'

// Apache Kafka compacted topic customer-addresses: the profile service writes x customers' addresses y times each,
// keyed by customer id. The log cleaner recopies the closed segments keeping each key's latest offset, so x * (y - 1)
// records are removed and x remain; a tombstone (null value) for c-2 deletes that key. The Kafka Streams state store
// restores by reading the topic from offset 0 (x records) and answers the shipping service.
// Same numbers as tools/rollout/log-compaction.py.
const TOPIC = 'customer-addresses'
const TOWNS = ['Leeds', 'York', 'Hull', 'Bath', 'Ely', 'Wells']

const story: Story = {
  flows: [
    {
      hops: ['profile', 'kafka'],
      color: 'request',
      times: (r) => Math.min(r.x * r.y, 4),
      tag: (r, i) => `c-${(i % r.x) + 1}`,
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'profile', line: (r, i) => `produce ${TOPIC} key=c-${(i % r.x) + 1} value={"town":"${TOWNS[i % TOWNS.length]}"}` },
    },
    {
      hops: ['profile', 'kafka'],
      color: 'request',
      times: () => 1,
      tag: 'c-2: null',
      log: { node: 'profile', line: () => `produce ${TOPIC} key=c-2 value=null (tombstone: account deleted)` },
    },
    {
      hops: ['cleaner', 'kafka'],
      color: 'sync',
      times: () => 1,
      tag: 'clean',
      back: true,
      backColor: 'sync',
      backTag: (r) => `${r.x} kept`,
      log: { node: 'cleaner', line: (r) => `Cleaner 0: cleaned ${TOPIC}-0: ${r.x * r.y} records read, ${r.x} retained (dirty ratio >= 0.5)` },
    },
    {
      // Superseded records the cleaner drops; a few are drawn.
      hops: ['cleaner', 'kafka'],
      color: 'miss',
      times: (r) => Math.min(r.value, 3),
      tag: (_r, i) => `drop ${i}`,
      log: { node: 'cleaner', line: (r, i) => `drop offset ${i} key=c-${(i % r.x) + 1} (newer record for key)`, tone: 'warn' },
    },
    {
      hops: ['streams', 'kafka'],
      color: 'request',
      times: () => 1,
      tag: 'restore',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x} rec`,
      log: { node: 'streams', line: (r) => `Restoration of changelog ${TOPIC}-0 complete: ${r.x} records` },
    },
    {
      hops: ['shipping', 'streams'],
      color: 'request',
      times: () => 2,
      tag: 'address?',
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => TOWNS[4 + (i % 2)],
      log: { node: 'shipping', line: (_r, i) => `GET /customers/c-${i * 2 + 1}/address 200` },
    },
  ],
  readings: [
    { node: 'profile', label: 'Records', value: (r) => r.x * r.y },
    { node: 'kafka', label: 'Kept', value: (r) => r.x },
    { node: 'cleaner', label: 'Removed', value: (r) => r.value },
    { node: 'streams', label: 'Restore reads', value: (r) => r.x },
    { node: 'shipping', label: 'Lookups', value: () => 2 },
  ],
  config: {
    node: 'kafka',
    path: `topics/${TOPIC}.properties`,
    text: (r) =>
      [
        'cleanup.policy=compact',
        'min.cleanable.dirty.ratio=0.5',
        'segment.ms=604800000',
        'delete.retention.ms=86400000',
        `# ${r.x} keys x ${r.y} updates = ${r.x * r.y} records -> ${r.x} kept, ${r.value} removed`,
      ].join('\n'),
  },
}

export default story
