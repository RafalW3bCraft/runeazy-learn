import type { Story } from '../systemDesignStories'

// Kafka partition orders-0 with replication factor 3: x replicas in sync (the leader counts), min.insync.replicas y,
// producer acks=all sending 5 records a round. When x >= y the leader appends, every in-sync follower fetches, the
// high watermark advances and all 5 are acknowledged (each on x brokers); consumers read them. When x < y the leader
// refuses each request with NOT_ENOUGH_REPLICAS and nothing is appended. Same numbers as the lesson text
// (tools/rollout/design-message-queue.py).
const M = 5
const ok = (r: { x: number; y: number }) => r.x >= r.y
const isr = (r: { x: number }) => Array.from({ length: r.x }, (_, i) => i + 1).join(',')

const story: Story = {
  flows: [
    {
      hops: ['controller', 'leader'],
      color: 'sync',
      times: () => 1,
      tag: (r) => `ISR [${isr(r)}]`,
      log: { node: 'controller', line: (r) => `Partition orders-0 leader=1 isr=[${isr(r)}] replicas=[1,2,3] min.insync.replicas=${r.y}` },
    },
    {
      hops: ['producer', 'leader'],
      color: 'request',
      times: (r) => (ok(r) ? M : 0),
      tag: 'produce',
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => `ack ${4210 + i}`,
      log: { node: 'leader', line: (r, i) => `Produce orders-0 acks=-1 offset=${4210 + i} committed on ${r.x} replicas, HW=${4211 + i}` },
    },
    {
      // Below the floor: refused before anything is appended.
      hops: ['producer', 'leader'],
      color: 'request',
      times: (r) => (ok(r) ? 0 : M),
      tag: 'produce',
      back: true,
      backColor: 'error',
      backTag: 'refused',
      log: { node: 'leader', line: (r) => `NotEnoughReplicasException: ISR [${isr(r)}] (${r.x}) < min.insync.replicas ${r.y} for orders-0`, tone: 'err' },
    },
    {
      hops: ['f2', 'leader'],
      color: 'sync',
      times: (r) => (r.x >= 2 ? (ok(r) ? M : 1) : 0),
      tag: 'Fetch',
      back: true,
      backColor: 'sync',
      backTag: (r) => (ok(r) ? 'records' : 'empty'),
    },
    {
      hops: ['f3', 'leader'],
      color: 'sync',
      times: (r) => (r.x >= 3 ? (ok(r) ? M : 1) : 0),
      tag: 'Fetch',
      back: true,
      backColor: 'sync',
      backTag: (r) => (ok(r) ? 'records' : 'empty'),
    },
    {
      hops: ['consumer', 'leader'],
      color: 'request',
      times: (r) => (ok(r) ? M : 1),
      tag: 'Fetch',
      back: true,
      backColor: 'hit',
      backTag: (r, i) => (ok(r) ? `offset ${4210 + i}` : 'empty'),
      log: { node: 'consumer', line: (r, i) => (ok(r) ? `fulfilment: processed orders-0@${4210 + i}, committed offset ${4211 + i}` : `fulfilment: fetch orders-0 from 4210, HW 4210, 0 records`) },
    },
  ],
  readings: [
    { node: 'producer', label: 'Writes acked', value: (r) => r.value },
    { node: 'leader', label: 'Copies per write', value: (r) => (ok(r) ? r.x : 0) },
    { node: 'f2', label: 'Broker 2 in ISR', value: (r) => (r.x >= 2 ? 1 : 0) },
    { node: 'f3', label: 'Broker 3 in ISR', value: (r) => (r.x >= 3 ? 1 : 0) },
    { node: 'consumer', label: 'Records read', value: (r) => r.value },
    { node: 'controller', label: 'ISR size', value: (r) => r.x },
  ],
  config: {
    node: 'leader',
    path: 'orders topic',
    text: (r) => [
      `Topic: orders  Partition: 0  Leader: 1`,
      `Replicas: 1,2,3  Isr: ${isr(r)}`,
      `min.insync.replicas=${r.y}   producer acks=all`,
      ok(r) ? `# ${r.x} in sync >= ${r.y}: ${M} of ${M} acknowledged, ${r.x} copies each` : `# ${r.x} in sync < ${r.y}: NOT_ENOUGH_REPLICAS, 0 of ${M} acknowledged`,
    ].join('\n'),
  },
}

export default story
