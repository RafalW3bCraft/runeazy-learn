import type { Story } from '../systemDesignStories'

// 8 units go on sale at 12:00. x buyers arrive at once; the waiting room at the edge admits min(x, y) and answers the
// rest with a queue page. Each admitted buyer runs the reserve script on the Redis stock counter (check above zero and
// decrement, atomically): the first min(8, x, y) get a unit and an order row, admitted buyers after that get -1, sold
// out. The same numbers as the lesson text (tools/rollout/design-flash-sale.py).
const STOCK = 8
const admitted = (r: { x: number; y: number }) => Math.min(r.x, r.y)

const story: Story = {
  flows: [
    {
      // Beyond the limit: answered at the edge, never reaching the shop.
      hops: ['buyers', 'room'],
      color: 'request',
      times: (r) => r.x - admitted(r),
      tag: 'GET /sale',
      back: true,
      backColor: 'miss',
      backTag: (r, i) => `queued #${admitted(r) + i + 1}`,
      log: { node: 'room', line: (r, i) => `12:00:00 /sale queued position=${i + 1} active=${admitted(r)}/${r.y} refresh=20s`, tone: 'warn' },
    },
    {
      hops: ['buyers', 'room', 'checkout'],
      color: 'hit',
      times: admitted,
      tag: (_r, i) => `admitted #${i + 1}`,
      log: { node: 'room', line: (r, i) => `12:00:00 /sale admitted buyer=${i + 1} active=${i + 1}/${r.y} session=5m` },
    },
    {
      // The atomic reserve: a unit for each of the first min(8, x, y).
      hops: ['checkout', 'stock'],
      color: 'request',
      times: (r) => r.value,
      tag: 'reserve 1',
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => `left ${STOCK - i - 1}`,
      log: { node: 'stock', line: (_r, i) => `EVALSHA reserve 1 stock:sku-42 1 -> (integer) ${STOCK - i - 1}` },
    },
    {
      // Admitted after the counter reached zero: the script returns -1 and writes nothing.
      hops: ['checkout', 'stock'],
      color: 'request',
      times: (r) => admitted(r) - r.value,
      tag: 'reserve 1',
      back: true,
      backColor: 'miss',
      backTag: 'sold out',
      log: { node: 'checkout', line: (_r, i) => `reserve sku-42 buyer=${STOCK + i + 1} -> -1 sold_out`, tone: 'warn' },
    },
    {
      hops: ['checkout', 'orders'],
      color: 'sync',
      times: (r) => r.value,
      tag: 'INSERT order',
      log: { node: 'orders', line: (_r, i) => `INSERT INTO orders (sku, buyer_id, status) VALUES ('sku-42', 'b-${1031 + i}', 'pending_payment'); -- INSERT 0 1` },
    },
  ],
  readings: [
    { node: 'buyers', label: 'Buyers arriving', value: (r) => r.x },
    { node: 'room', label: 'Buyers queued', value: (r) => r.x - admitted(r) },
    { node: 'checkout', label: 'Sold out answers', value: (r) => admitted(r) - r.value },
    { node: 'stock', label: 'Units left', value: (r) => STOCK - r.value },
    { node: 'orders', label: 'Confirmed sales', value: (r) => r.value },
  ],
  config: {
    node: 'room',
    path: 'waiting-room.yaml (scaled down)',
    text: (r) => [
      `host: shop.example.com   path: /sale`,
      `total_active_users: ${r.y}`,
      `new_users_per_minute: ${r.y}`,
      `session_duration: 5        # minutes`,
      `queueing_method: fifo`,
      `# stock:sku-42 starts at ${STOCK}; reserve.lua decides each unit`,
    ].join('\n'),
  },
}

export default story
