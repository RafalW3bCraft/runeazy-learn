import type { Story } from '../systemDesignStories'

// NATS JetStream: the orders service publishes x orders.placed events to the ORDERS stream, each stored once at the next
// sequence (PubAck). One publish retried with the same Nats-Msg-Id is answered as a duplicate and not stored. The first
// y of billing, shipping, search and analytics each pull every event through their own durable consumer and ack it;
// analytics, when present, was created later with DeliverPolicy all and replays from the first retained message.
// Deliveries = x * y. Same numbers as tools/rollout/event-driven.py.
const SEQ0 = 4800
const FIRST = 4701
const ORDER = 5521
const SHOWN = 4
const CONSUMERS = ['billing', 'shipping', 'search', 'analytics']

const consumerFlows = CONSUMERS.flatMap((c, k) => [
  {
    hops: [c, 'nats'],
    color: 'request' as const,
    times: (r: { x: number; y: number }) => (r.y > k ? Math.min(r.x, SHOWN) : 0),
    tag: 'fetch',
    back: true,
    backColor: 'hit' as const,
    backTag: (_r: unknown, i: number) => `seq ${SEQ0 + 1 + i}`,
    log: {
      node: c,
      line: (r: { x: number }, i: number) =>
        c === 'analytics'
          ? `consumer=analytics deliver=all replay from ${FIRST}; got seq ${SEQ0 + 1 + i} (${i + 1} of ${r.x} new)`
          : `consumer=${c} fetch batch=10 got seq ${SEQ0 + 1 + i} (${i + 1} of ${r.x})`,
    },
  },
  {
    hops: [c, 'nats'],
    color: 'sync' as const,
    times: (r: { x: number; y: number }) => (r.y > k ? Math.min(r.x, SHOWN) : 0),
    tag: '+ACK',
    log: { node: 'nats', line: (_r: unknown, i: number) => `$JS.ACK.ORDERS.${c} seq ${SEQ0 + 1 + i}: ${c} ack floor ${SEQ0 + 1 + i}` },
  },
])

const story: Story = {
  flows: [
    {
      hops: ['orders', 'nats'],
      color: 'request',
      times: (r) => Math.min(r.x, SHOWN),
      tag: 'publish',
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => `seq ${SEQ0 + 1 + i}`,
      log: { node: 'orders', line: (r, i) => `PUB orders.placed Nats-Msg-Id=order-${ORDER + i} -> PubAck {"stream":"ORDERS","seq":${SEQ0 + 1 + i}} (${i + 1} of ${r.x})` },
    },
    {
      // A publish retried after a lost PubAck: same Nats-Msg-Id inside the 2-minute window, so nothing is stored.
      hops: ['orders', 'nats'],
      color: 'miss',
      times: () => 1,
      tag: 'retry',
      back: true,
      backColor: 'miss',
      backTag: 'dup',
      log: { node: 'nats', line: () => `PubAck {"stream":"ORDERS","seq":${SEQ0 + 1},"duplicate":true} Nats-Msg-Id=order-${ORDER}`, tone: 'warn' },
    },
    ...consumerFlows,
  ],
  readings: [
    { node: 'orders', label: 'Published', value: (r) => r.x },
    { node: 'nats', label: 'Deliveries', value: (r) => r.value },
    ...CONSUMERS.map((c, k) => ({ node: c, label: 'Acked', value: (r: { x: number; y: number }) => (r.y > k ? r.x : 0) })),
  ],
  config: {
    node: 'nats',
    path: 'nats stream info ORDERS',
    text: (r) => [
      `Subjects: orders.>   Retention: limits   Storage: file`,
      `Maximum Age: 7d0h0m0s   Duplicate Window: 2m0s   Replicas: 3`,
      `Messages this round: ${r.x} (stored once each)`,
      `Last Sequence: ${SEQ0 + r.x}`,
      `Consumer count: ${r.y} (${CONSUMERS.slice(0, r.y).join(', ')})`,
      `Deliveries: ${r.x} x ${r.y} = ${r.value}`,
    ].join('\n'),
  },
}

export default story
