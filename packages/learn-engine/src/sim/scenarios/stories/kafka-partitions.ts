import type { Story } from '../systemDesignStories'

// Apache Kafka consumer group: the orders service produces 1,800 records/s to the orders topic, spread evenly over x
// partitions. Group fulfilment has y members; the RangeAssignor gives member i x // y partitions, plus one if
// i < x % y, and members past x get none (idle, heartbeating). Each member processes 500 records/s, writes a pick list
// row to PostgreSQL and commits offsets to the group coordinator. The lag monitor reads log end minus committed.
// Same numbers as tools/rollout/kafka-partitions.py.
type R = { x: number; y: number; value: number }
const RATE = 1800
const CAP = 500
const SHOWN = 6
const assign = (r: R) => {
  const n = Math.floor(r.x / r.y)
  const e = r.x % r.y
  let start = 0
  return Array.from({ length: r.y }, (_, i) => {
    const k = n + (i < e ? 1 : 0)
    const parts = Array.from({ length: k }, (_, j) => start + j)
    start += k
    return parts
  })
}
const active = (r: R) => Math.min(r.x, r.y)
const idle = (r: R) => Math.max(0, r.y - r.x)
const load = (r: R, i: number) => (assign(r)[i].length * RATE) / r.x
const list = (parts: number[]) => parts.map((k) => `orders-${k}`).join(',')

const story: Story = {
  flows: [
    {
      hops: ['producer', 'kafka'],
      color: 'request',
      times: () => 3,
      tag: 'produce',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'producer', line: (r, i) => `Produce orders-${(i * 2) % r.x} key=order-${5521 + i} acks=all -> offset ${48200 + i}` },
    },
    {
      // Each busy member fetches only the partitions it owns.
      hops: ['consumers', 'kafka'],
      color: 'request',
      times: (r) => Math.min(active(r), SHOWN),
      tag: 'Fetch',
      back: true,
      backColor: 'hit',
      backTag: (r, i) => `P${assign(r)[i][0]}${assign(r)[i].length > 1 ? '+' : ''}`,
      log: { node: 'consumers', line: (r, i) => `consumer-fulfilment-${i + 1} fetch ${list(assign(r)[i])} (${Math.round(load(r, i))} rec/s offered, ${CAP} max)` },
    },
    {
      hops: ['consumers', 'postgres'],
      color: 'request',
      times: (r) => Math.min(active(r), 3),
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'postgres', line: (_r, i) => `INSERT INTO pick_lists (order_id, ...) VALUES (${5521 + i}, ...) -- 1 row` },
    },
    {
      hops: ['consumers', 'coordinator'],
      color: 'sync',
      times: (r) => Math.min(active(r), 3),
      tag: 'OffsetCommit',
      back: true,
      backColor: 'sync',
      backTag: 'ok',
      log: { node: 'coordinator', line: (r, i) => `OffsetCommit group=fulfilment ${list(assign(r)[i])} -> __consumer_offsets` },
    },
    {
      // Members past the partition count hold no partition: they only heartbeat.
      hops: ['consumers', 'coordinator'],
      color: 'sync',
      times: (r) => Math.min(idle(r), 3),
      tag: 'Heartbeat',
      log: { node: 'coordinator', line: (r, i) => `consumer-fulfilment-${r.x + i + 1} assignment=[] (${r.y} members, ${r.x} partitions): idle`, tone: 'warn' },
    },
    {
      hops: ['monitor', 'kafka'],
      color: 'request',
      times: (r) => (r.value > 0 ? 1 : 0),
      tag: 'lag?',
      back: true,
      backColor: 'miss',
      backTag: (r) => `+${r.value}/s`,
      log: { node: 'monitor', line: (r) => `ALERT KafkaConsumerLagGrowing group=fulfilment rate=+${r.value}/s`, tone: 'warn' },
    },
    {
      hops: ['monitor', 'kafka'],
      color: 'request',
      times: (r) => (r.value > 0 ? 0 : 1),
      tag: 'lag?',
      back: true,
      backColor: 'hit',
      backTag: 'flat',
      log: { node: 'monitor', line: () => 'consumer lag group=fulfilment flat on every partition' },
    },
  ],
  readings: [
    { node: 'producer', label: 'Records per s', value: () => RATE },
    { node: 'kafka', label: 'Partitions', value: (r) => r.x },
    { node: 'consumers', label: 'Active', value: active },
    { node: 'coordinator', label: 'Idle', value: idle },
    { node: 'postgres', label: 'Rows per s', value: (r) => RATE - r.value },
    { node: 'monitor', label: 'Lag per s', value: (r) => r.value },
  ],
  config: {
    node: 'consumers',
    path: 'src/main/resources/application.properties',
    text: (r) =>
      [
        'spring.kafka.consumer.group-id=fulfilment',
        'spring.kafka.consumer.enable-auto-commit=false',
        '# default: RangeAssignor, CooperativeStickyAssignor',
        'spring.kafka.consumer.properties.session.timeout.ms=45000',
        'spring.kafka.consumer.properties.max.poll.interval.ms=300000',
        `# ${r.y} replicas on ${r.x} partitions: ${active(r)} busy, ${idle(r)} idle, lag +${r.value}/s`,
      ].join('\n'),
  },
}

export default story
