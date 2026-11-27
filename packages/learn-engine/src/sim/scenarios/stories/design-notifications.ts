import type { Story } from '../systemDesignStories'

// The notify API fans n-77 out on the send queue, one message per recipient. Push workers look up preferences and
// tokens, then send through the push provider (FCM) to the phones. Two sends per round time out and are retried;
// without a replace tag a retry whose first attempt had arrived shows as a second notification. One token belongs to
// an uninstalled app: the provider answers 404 UNREGISTERED and the worker deletes it.
const TIMEOUTS = 2
const retries = (x: number) => Math.min(x, TIMEOUTS)

const story: Story = {
  flows: [
    {
      hops: ['api', 'queue'],
      color: 'request',
      times: () => 1,
      tag: (r) => `n-77 to ${r.x} users`,
      log: { node: 'queue', line: (r) => `produced ${r.x} messages topic=notify.send key=user_id notification=n-77` },
    },
    {
      hops: ['queue', 'worker', 'prefs'],
      color: 'sync',
      times: () => 1,
      tag: 'prefs and tokens',
      back: true,
      backColor: 'sync',
      backTag: 'orders: on',
    },
    {
      // First attempts that are answered at once.
      hops: ['worker', 'provider'],
      color: 'request',
      times: (r) => r.x - retries(r.x),
      tag: (_r, i) => `push n-77 user ${i + 1 + TIMEOUTS}`,
      back: true,
      backColor: 'hit',
      backTag: 'accepted',
      log: { node: 'provider', line: (_r, i) => `200 projects/shop/messages/0:17${String(i).padStart(2, '0')}  (user ${i + 1 + TIMEOUTS})` },
    },
    {
      // Every first attempt reaches its phone, including the two whose answer was lost.
      hops: ['provider', 'phones'],
      color: 'request',
      times: (r) => r.x,
      tag: 'n-77',
    },
    {
      // Sends that time out: delivered in fact, but the worker never hears back.
      hops: ['worker', 'provider'],
      color: 'request',
      times: (r) => retries(r.x),
      tag: (_r, i) => `push n-77 user ${i + 1}`,
      back: true,
      backColor: 'miss',
      backTag: 'timeout',
      log: { node: 'worker', line: (_r, i) => `send n-77 user=${i + 1} err="context deadline exceeded" retry_in=${(0.7 * (i + 1)).toFixed(1)}s`, tone: 'warn' },
    },
    {
      hops: ['worker', 'provider', 'phones'],
      color: 'request',
      times: (r) => retries(r.x),
      tag: (_r, i) => `retry n-77 user ${i + 1}`,
      log: {
        node: 'phones',
        line: (r, i) => (r.y ? `user ${i + 1}: tag n-77 already shown, replaced` : `user ${i + 1}: second "Your order has shipped" shown`),
        tone: 'warn',
      },
    },
    {
      hops: ['worker', 'provider'],
      color: 'request',
      times: () => 1,
      tag: 'push to old phone',
      back: true,
      backColor: 'miss',
      backTag: '404 UNREGISTERED',
    },
    {
      hops: ['worker', 'prefs'],
      color: 'sync',
      times: () => 1,
      tag: 'DELETE token',
      log: { node: 'prefs', line: () => `DELETE FROM devices WHERE token = 'c2Lm...'; -- DELETE 1 (UNREGISTERED)` },
    },
  ],
  readings: [
    { node: 'api', label: 'Recipients', value: (r) => r.x },
    { node: 'worker', label: 'Retries', value: (r) => retries(r.x) },
    { node: 'provider', label: 'Pushes sent', value: (r) => r.x + retries(r.x) },
    { node: 'phones', label: 'Notifications shown', value: (r) => r.value },
  ],
  config: {
    node: 'worker',
    path: '/etc/notify/push.yaml',
    text: (r) => [
      `provider: fcm (HTTP v1)`,
      `send_timeout: 10s`,
      `retry: { attempts: 8, backoff: exponential, base: 1s, cap: 64s, jitter: full }`,
      `quota_exceeded_min_delay: 60s        # 429`,
      `on_unregistered: delete token        # 404`,
      `replace_by_tag: ${r.y ? 'true   # tag = notification id' : 'false'}`,
    ].join('\n'),
  },
}

export default story
