import type { Story } from '../systemDesignStories'

// The on-sale burst. x fans load the cached event page ("y left"), then all press Buy. Each Buy takes a PostgreSQL
// advisory lock on the quota, counts what is left and inserts a cart position held for 30 minutes; the first
// min(x, y) succeed and pay, the other max(0, x - y) count 0 and are refused at once. A periodic task deletes
// expired cart positions. The same numbers as the lesson text (tools/rollout/design-ticket-booking.py).
const HOLD_MIN = 30
const held = (r: { x: number; y: number }) => Math.min(r.x, r.y)
const time = (i: number) => `20:00:0${Math.min(9, Math.floor(i / 3))}.${String((i * 137) % 1000).padStart(3, '0')}`

const story: Story = {
  flows: [
    {
      hops: ['fans', 'api', 'cache'],
      color: 'request',
      times: (r) => Math.min(r.x, 3),
      tag: 'GET /event',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.y} left`,
    },
    {
      hops: ['api', 'db'],
      color: 'sync',
      times: (r) => r.x,
      tag: 'lock quota',
    },
    {
      // Through the lock while tickets remain: a cart position that expires in 30 minutes.
      hops: ['fans', 'api', 'db'],
      color: 'request',
      times: held,
      tag: (_r, i) => `Buy (fan ${i + 1})`,
      back: true,
      backColor: 'hit',
      backTag: `held ${HOLD_MIN} min`,
      log: { node: 'db', line: (r, i) => `${time(i)} lock quota 4242; left=${r.y - i}; INSERT cart_position B${i + 1} expires 20:${HOLD_MIN}` },
    },
    {
      // After the last ticket: the locked count is 0, nothing is written.
      hops: ['fans', 'api', 'db'],
      color: 'request',
      times: (r) => r.value,
      tag: (r, i) => `Buy (fan ${r.y + i + 1})`,
      back: true,
      backColor: 'miss',
      backTag: 'sold out',
      log: { node: 'api', line: (r, i) => `POST /summer-show/cart/add 409 quota sold out (fan ${r.y + i + 1}, left=0)`, tone: 'warn' },
    },
    {
      hops: ['fans', 'api', 'pay'],
      color: 'request',
      times: held,
      tag: 'pay',
      back: true,
      backColor: 'hit',
      backTag: 'paid',
      log: { node: 'pay', line: (_r, i) => `payment_intent.succeeded  order SUMMR-${(7 + i).toString(36).toUpperCase()}KQ2X` },
    },
    {
      hops: ['expiry', 'db'],
      color: 'sync',
      times: () => 1,
      tag: 'delete expired carts',
      log: { node: 'expiry', line: () => `DELETE FROM cart_positions WHERE expires < now(); -- DELETE 0` },
    },
  ],
  readings: [
    { node: 'fans', label: 'Checkout attempts', value: (r) => r.x },
    { node: 'cache', label: 'Page says left', value: (r) => r.y },
    { node: 'db', label: 'Tickets held', value: held },
    { node: 'api', label: 'Rejected checkouts', value: (r) => r.value },
    { node: 'pay', label: 'Payments', value: held },
    { node: 'expiry', label: 'Holds expired', value: () => 0 },
  ],
  config: {
    node: 'api',
    path: '/etc/booking/summer-show.yaml',
    text: (r) => [
      `quota: { id: 4242, size: 100 }       # ${r.y} left at 20:00`,
      `lock: postgres_advisory, timeout: 3s`,
      `reservation_minutes: ${HOLD_MIN}`,
      `page_cache_ttl: 5s                   # a hint, never the decider`,
      `on_sold_out: 409                     # before any payment`,
    ].join('\n'),
  },
}

export default story
