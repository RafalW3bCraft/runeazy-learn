import type { Story } from '../systemDesignStories'

// Envoy rate limiting for API key k-42, limit 5 a minute, active in x regions with 6 requests through each. Shared
// budget on (y = 1): every regional Envoy asks the ratelimit service, which INCRBYs one Redis counter for the minute;
// counts 1 to 5 are OK and forwarded to the API, the other 6x - 5 get OVER_LIMIT and Envoy answers 429. Off: each Envoy
// has its own local token bucket of 5, so 5x reach the API (5x - 5 over the plan) and x get 429. Same numbers as the
// lesson text (tools/rollout/design-rate-limiter.py).
const LIMIT = 5
const PER = 6
const REGIONS = ['eu-west', 'us-east', 'ap-south', 'us-west', 'eu-north', 'sa-east']
const shared = (r: { y: number }) => r.y === 1
const sent = (r: { x: number }) => PER * r.x
const admitted = (r: { x: number; y: number }) => (shared(r) ? LIMIT : LIMIT * r.x)
const region = (r: { x: number }, i: number) => REGIONS[i % r.x]
const KEY = 'api_api_key_k-42_1795428060'

const story: Story = {
  flows: [
    {
      // Shared: the first five hits on the counter are OK.
      hops: ['client', 'envoy', 'ratelimit', 'redis'],
      color: 'request',
      times: (r) => (shared(r) ? LIMIT : 0),
      tag: (r, i) => region(r, i),
      back: true,
      backColor: 'hit',
      backTag: (_r, i) => `OK ${i + 1}/5`,
      log: { node: 'redis', line: (_r, i) => `INCRBY ${KEY} 1 -> (integer) ${i + 1}` },
    },
    {
      // Shared: every later hit is over the limit, whichever region it came through.
      hops: ['client', 'envoy', 'ratelimit', 'redis'],
      color: 'request',
      times: (r) => (shared(r) ? sent(r) - LIMIT : 0),
      tag: (r, i) => region(r, i + LIMIT),
      back: true,
      backColor: 'miss',
      backTag: '429',
      log: { node: 'ratelimit', line: (_r, i) => `domain=api api_key=k-42 count=${LIMIT + i + 1} limit=5/minute -> OVER_LIMIT`, tone: 'warn' },
    },
    {
      // Local: each region's bucket admits its own five.
      hops: ['client', 'envoy', 'api'],
      color: 'request',
      times: (r) => (shared(r) ? 0 : admitted(r)),
      tag: (r, i) => region(r, i),
      back: true,
      backColor: 'hit',
      backTag: '200',
      log: { node: 'envoy', line: (r, i) => `[${region(r, i)}] local_ratelimit k-42 token ${Math.floor(i / r.x) + 1}/5 -> GET /orders 200` },
    },
    {
      // Local: only the sixth request in each region finds its bucket empty.
      hops: ['client', 'envoy'],
      color: 'request',
      times: (r) => (shared(r) ? 0 : r.x),
      tag: (r, i) => region(r, i),
      back: true,
      backColor: 'miss',
      backTag: '429',
      log: { node: 'envoy', line: (r, i) => `[${region(r, i)}] local_ratelimit k-42 bucket empty -> 429 x-envoy-ratelimited: true`, tone: 'warn' },
    },
    {
      hops: ['envoy', 'api'],
      color: 'hit',
      times: (r) => (shared(r) ? LIMIT : 0),
      tag: 'allowed',
      log: { node: 'api', line: (_r, i) => `10:01:${String(7 + i * 9).padStart(2, '0')} GET /orders 200 api_key=k-42` },
    },
  ],
  readings: [
    { node: 'client', label: 'Requests sent', value: sent },
    { node: 'envoy', label: 'Rejected 429', value: (r) => sent(r) - admitted(r) },
    { node: 'ratelimit', label: 'Over limit', value: (r) => (shared(r) ? sent(r) - LIMIT : 0) },
    { node: 'redis', label: 'Counter', value: (r) => (shared(r) ? sent(r) : 0) },
    { node: 'api', label: 'Excess admitted', value: (r) => r.value },
  ],
  config: {
    node: 'envoy',
    path: 'envoy.yaml (rate limit part)',
    text: (r) =>
      (shared(r)
        ? [`name: envoy.filters.http.ratelimit`, `  domain: api`, `  timeout: 0.02s`, `  failure_mode_deny: false`, `# ratelimit: api_key k-42, 5 per minute, counted in Redis`]
        : [`name: envoy.filters.http.local_ratelimit`, `  token_bucket: {max_tokens: 5, tokens_per_fill: 5, fill_interval: 60s}`, `# one bucket per Envoy: ${r.x} regions admit ${LIMIT * r.x}`]
      ).join('\n'),
  },
}

export default story
