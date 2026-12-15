import type { Story } from '../systemDesignStories'
import { streamJoin } from '../systemDesignMath'

// Kafka Streams ad attribution: the ad server writes impressions and the click tracker writes clicks, keyed by ad id,
// to co-partitioned topics. The attribution app joins them with JoinWindows.ofTimeDifferenceAndGrace(x s, y s),
// keeping both sides in RocksDB window stores for 2x + y s of stream time. The join drops nothing for being late: a
// click whose impression has already aged out of the impressions store finds no match (ad-3 at 4 s / 2 s), a click
// more than x s from its impression finds none either, and joined clicks go to attributed-clicks for billing.
const run = (r: { x: number; y: number }) => streamJoin(r.x, r.y)

const story: Story = {
  flows: [
    {
      hops: ['adserver', 'kafka'],
      color: 'request',
      times: () => 2,
      tag: (_r, i) => `imp ad-${i * 4 + 1}`,
      log: { node: 'adserver', line: (_r, i) => `produce impressions key=ad-${i * 4 + 1} ts=${i * 8}s` },
    },
    {
      hops: ['tracker', 'kafka'],
      color: 'request',
      times: () => 2,
      tag: (_r, i) => `clk ad-${i * 4 + 1}`,
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'tracker', line: (_r, i) => `GET /c/ad-${i * 4 + 1} 302 -> produce clicks key=ad-${i * 4 + 1}` },
    },
    {
      hops: ['joiner', 'store'],
      color: 'sync',
      times: () => 1,
      tag: 'put',
      back: true,
      backColor: 'hit',
      backTag: 'match',
      log: { node: 'joiner', line: (r) => `fetch impressions-store key=ad-5 from=${11 - r.x}s to=${11 + r.x}s -> 1 match` },
    },
    {
      hops: ['joiner', 'kafka'],
      color: 'hit',
      times: (r) => Math.min(run(r).joined, 3),
      tag: (_r, i) => `ad-${[1, 5, 6][i]} joined`,
      log: { node: 'joiner', line: (_r, i) => `produce attributed-clicks key=ad-${[1, 5, 6][i]}` },
    },
    {
      // A click that arrives after its impression has left the store: the fetch starts after the impression.
      hops: ['joiner', 'store'],
      color: 'miss',
      times: (r) => run(r).late,
      tag: 'fetch ad-3',
      back: true,
      backColor: 'miss',
      backTag: 'expired',
      log: {
        node: 'joiner',
        line: (r) => `fetch impressions-store key=ad-3 from=${Math.max((5 - r.x) * 1000, (12 - 2 * r.x - r.y) * 1000 + 1)}ms to=${(5 + r.x) * 1000}ms (imp ts=2000 expired) -> 0 matches`,
        tone: 'warn',
      },
    },
    {
      // A click too far from its impression: the store fetch finds nothing.
      hops: ['joiner', 'store'],
      color: 'request',
      times: (r) => Math.min(run(r).unmatched, 2),
      tag: (_r, i) => `fetch ad-${[4, 2][i]}`,
      back: true,
      backColor: 'miss',
      backTag: 'none',
      log: { node: 'joiner', line: (r, i) => `fetch impressions-store key=ad-${[4, 2][i]} window=${r.x}s -> 0 matches`, tone: 'warn' },
    },
    {
      hops: ['billing', 'kafka'],
      color: 'request',
      times: () => 1,
      tag: 'poll',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${run(r).joined} clicks`,
      log: { node: 'billing', line: (r) => `consume attributed-clicks: ${run(r).joined} records -> INSERT INTO charges` },
    },
  ],
  readings: [
    { node: 'adserver', label: 'Impressions', value: () => 6 },
    { node: 'tracker', label: 'Clicks', value: () => 6 },
    { node: 'kafka', label: 'No match', value: (r) => run(r).unmatched },
    { node: 'joiner', label: 'Too late', value: (r) => run(r).late },
    { node: 'store', label: 'Retain s', value: (r) => 2 * r.x + r.y },
    { node: 'billing', label: 'Joined', value: (r) => r.value },
  ],
  config: {
    node: 'joiner',
    path: 'src/main/java/AttributionTopology.java',
    text: (r) =>
      [
        'clicks.join(impressions, Attributed::of,',
        `    JoinWindows.ofTimeDifferenceAndGrace(`,
        `        Duration.ofSeconds(${r.x}), Duration.ofSeconds(${r.y})))`,
        '  .to("attributed-clicks");',
        `// stores keep 2 x ${r.x} + ${r.y} = ${2 * r.x + r.y} s; ${r.value} of 6 clicks joined`,
      ].join('\n'),
  },
}

export default story
