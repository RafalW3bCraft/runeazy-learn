import type { Story } from '../systemDesignStories'

// Uber-style ad click aggregation: 10 people tap ad-42 in the 10:01 minute; x of those events are resent by the app
// after a timeout, with the same event ID, so Kafka holds 10 + x events. With deduplication on (y = 1) the Flink job
// drops the x repeated IDs with keyed state; off, it counts them. The 10:01 window emits one aggregate (r.value
// clicks) to Pinot (upsert) and the ad budget service (charged at an example $0.50 a click). Same numbers as the
// lesson text (tools/rollout/design-ad-clicks.py).
const CLICKS = 10
const PRICE = 0.5
const dedup = (r: { y: number }) => r.y === 1
const eid = (i: number) => `e-7f3${String(i).padStart(2, '0')}`

const story: Story = {
  flows: [
    {
      hops: ['app', 'ingest', 'kafka'],
      color: 'request',
      times: () => CLICKS,
      tag: 'click',
      log: { node: 'ingest', line: (_r, i) => `POST /v1/ad-events 202 event_id=${eid(i)} ad_id=ad-42 -> ad-events[3]@${88412 + i}` },
    },
    {
      // The write landed but the reply was lost: the app resends the same event.
      hops: ['app', 'ingest', 'kafka'],
      color: 'miss',
      times: (r) => r.x,
      tag: 'resend',
      log: { node: 'ingest', line: (_r, i) => `POST /v1/ad-events 202 event_id=${eid(i)} ad_id=ad-42 retry=1 -> ad-events[3]@${88422 + i}`, tone: 'warn' },
    },
    {
      hops: ['kafka', 'flink'],
      color: 'request',
      times: () => CLICKS,
      tag: 'event',
    },
    {
      // Deduplication on: a repeated ID is dropped before the count.
      hops: ['kafka', 'flink'],
      color: 'miss',
      times: (r) => (dedup(r) ? r.x : 0),
      tag: 'same id',
      dropAt: 1,
      dropTag: 'dup',
      log: { node: 'flink', line: (_r, i) => `DropSeen: event_id=${eid(i)} already seen, dropped` },
    },
    {
      // Deduplication off: the copy is counted as a click.
      hops: ['kafka', 'flink'],
      color: 'miss',
      times: (r) => (dedup(r) ? 0 : r.x),
      tag: 'same id',
      log: { node: 'flink', line: (_r, i) => `CountClicks: ad-42 10:01 +1 (event_id=${eid(i)} counted twice)`, tone: 'warn' },
    },
    {
      hops: ['flink', 'pinot'],
      color: 'sync',
      times: () => 1,
      tag: (r) => `${r.value} clicks`,
      back: true,
      backColor: 'hit',
      backTag: 'upserted',
      log: { node: 'pinot', line: (r) => `ad_minutes upsert record_uuid=9c1e2b70 ad_id=ad-42 minute=10:01 clicks=${r.value}` },
    },
    {
      hops: ['flink', 'budget'],
      color: 'sync',
      times: () => 1,
      tag: (r) => `$${(r.value * PRICE).toFixed(2)}`,
      back: true,
      backColor: 'hit',
      backTag: '201',
      log: { node: 'budget', line: (r) => `POST /charges Idempotency-Key: 9c1e2b70 ad-42 clicks=${r.value} amount=$${(r.value * PRICE).toFixed(2)} -> 201` },
    },
  ],
  readings: [
    { node: 'app', label: 'Taps', value: () => CLICKS },
    { node: 'ingest', label: 'Resent clicks', value: (r) => r.x },
    { node: 'kafka', label: 'Events in Kafka', value: (r) => CLICKS + r.x },
    { node: 'flink', label: 'Duplicates dropped', value: (r) => (dedup(r) ? r.x : 0) },
    { node: 'pinot', label: 'Reported clicks', value: (r) => r.value },
    { node: 'budget', label: 'Charged', value: (r) => r.value * PRICE },
  ],
  config: {
    node: 'flink',
    path: 'ad-aggregation job (shape)',
    text: (r) => [
      `source: kafka ad-events (isolation.level=read_committed)`,
      dedup(r) ? `keyBy(eventId) -> DropSeen (state TTL 1h)` : `# no deduplication step`,
      `keyBy(adId) -> TumblingEventTimeWindows(1 min) -> count`,
      `checkpointing: every 120 s, sink EXACTLY_ONCE`,
      `# 10:01 ad-42: ${CLICKS} taps + ${r.x} resent = ${CLICKS + r.x} events -> ${r.value} clicks`,
    ].join('\n'),
  },
}

export default story
