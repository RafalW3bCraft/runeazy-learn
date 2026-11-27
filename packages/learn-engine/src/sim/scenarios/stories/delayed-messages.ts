import type { Story } from '../systemDesignStories'

// RabbitMQ quorum queue order-expiry: checkout publishes order.expire for each new order with x-opt-delivery-time 15
// minutes ahead; the queue replicates and confirms it at once and makes it available only when due. x orders placed in
// the same second fall due together; y expiry workers with prefetch 1 take 2 s each, so message k starts
// floor(k / y) * 2 s late. A worker that hits a locked row rejects; delayed retry (type failed) holds the message
// min(1000 * delivery-count, 30000) ms. Same numbers as tools/rollout/delayed-messages.py.
type R = { x: number; y: number; value: number }
const ORDER = 5521
const HANDLE = 2
const start = (r: R, k: number) => Math.floor(k / r.y) * HANDLE
const waves = (r: R) => Math.ceil(r.x / r.y)

const story: Story = {
  flows: [
    {
      hops: ['shopper', 'checkout', 'rabbit'],
      color: 'request',
      times: (r) => Math.min(r.x, 4),
      tag: 'order.expire',
      back: true,
      backColor: 'hit',
      backTag: 'confirm',
      log: { node: 'rabbit', line: (_r, i) => `order-expiry: publish order=${ORDER + i} x-opt-delivery-time=+900000ms, replicated 3/3, confirmed` },
    },
    {
      // Due together; a few deliveries are drawn, tagged with how late each starts.
      hops: ['rabbit', 'expiry'],
      color: 'request',
      times: (r) => Math.min(r.x, 6),
      tag: (r, i) => `+${start(r, i)}s`,
      log: { node: 'expiry', line: (r, i) => `order=${ORDER + i} due=12:15:00 worker=${(i % r.y) + 1} started +${start(r, i)}s` },
    },
    {
      hops: ['expiry', 'postgres'],
      color: 'request',
      times: (r) => Math.min(r.x, 4),
      tag: 'UPDATE',
      back: true,
      backColor: 'hit',
      backTag: 'cancelled',
      log: { node: 'postgres', line: (_r, i) => `UPDATE orders SET status='cancelled' WHERE id=${ORDER + i} AND status='unpaid' -- 1 row` },
    },
    {
      hops: ['expiry', 'rabbit'],
      color: 'sync',
      times: (r) => Math.min(r.x, 4),
      tag: 'ack',
    },
    {
      hops: ['expiry', 'rabbit'],
      color: 'miss',
      times: () => 1,
      tag: 'reject',
      log: { node: 'expiry', line: () => 'order=5530 lock timeout -> basic.reject; delivery-count=1, held 1000 ms (delayed retry)', tone: 'warn' },
    },
  ],
  readings: [
    { node: 'shopper', label: 'Orders', value: (r) => r.x },
    { node: 'checkout', label: 'Delay s', value: () => 900 },
    { node: 'rabbit', label: 'Waves', value: waves },
    { node: 'expiry', label: 'Max late s', value: (r) => r.value },
    { node: 'postgres', label: 'Cancelled', value: (r) => r.x },
  ],
  config: {
    node: 'rabbit',
    path: 'policies/order-expiry.sh',
    text: (r) =>
      [
        `rabbitmqctl set_policy expiry "^order-expiry$" '{`,
        `  "delayed-retry-type": "failed",`,
        `  "delayed-retry-min": 1000, "delayed-retry-max": 30000,`,
        `  "delivery-limit": 20, "dead-letter-exchange": "expiry-dlx"`,
        `}' --apply-to quorum_queues`,
        `# ${r.x} due at once, ${r.y} workers (prefetch 1, ${HANDLE} s each): ${waves(r)} waves, last +${r.value} s`,
      ].join('\n'),
  },
}

export default story
