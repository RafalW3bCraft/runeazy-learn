import type { Story } from '../systemDesignStories'

// The Prometheus TSDB behind a Grafana panel. Prometheus scrapes the checkout pods once a minute (the default
// scrape_interval), so each of the x selected series gains one sample per minute in its open head chunk. The panel
// asks for rate(...[y m]): samples scanned = x * y, all from the head (one open chunk per series, up to 120 samples).
// A second panel reads the same window yesterday (offset 1d) from a 2-hour block on disk; a misspelt job matches no
// series; every 2 hours the head is compacted into a block. Same numbers as the lesson text (tools/rollout/time-series.py).
const pod = (i: number) => `checkout-${i + 1}`

const story: Story = {
  flows: [
    {
      hops: ['head', 'apps'],
      color: 'request',
      times: () => 1,
      tag: 'GET /metrics',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x} samples`,
      log: { node: 'head', line: (r) => `scrape job=checkout: appended ${r.x} samples (1 per series) to open head chunks, WAL record written` },
    },
    {
      hops: ['grafana', 'engine', 'head'],
      color: 'request',
      times: () => 2,
      tag: (r) => `rate [${r.y}m]`,
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.value} samples`,
      log: { node: 'engine', line: (r) => `query rate(http_requests_total{job="checkout"}[${r.y}m]) series=${r.x} totalQueryableSamples=${r.value} source=head` },
    },
    {
      hops: ['grafana', 'engine', 'blocks'],
      color: 'request',
      times: () => 1,
      tag: 'offset 1d',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.value} samples`,
      log: { node: 'blocks', line: (r) => `query ... [${r.y}m] offset 1d: 1 block opened (01J9Z3K8V5QX, 2h), ${r.x} series, ${r.value} samples` },
    },
    {
      hops: ['grafana', 'engine', 'head'],
      color: 'request',
      times: () => 1,
      tag: 'job="chekout"',
      back: true,
      backColor: 'miss',
      backTag: '0 series',
      log: { node: 'engine', line: () => `query rate(http_requests_total{job="chekout"}[5m]) -> 0 series (no postings for job="chekout")`, tone: 'warn' },
    },
    {
      hops: ['head', 'blocks'],
      color: 'sync',
      times: () => 1,
      tag: 'compact 2h',
      log: { node: 'blocks', line: (r) => `compact head: block 08:00-10:00 written, ${r.x} series x 120 samples = ${r.x * 120} (${pod(0)} ... ${pod(r.x - 1)})` },
    },
  ],
  readings: [
    { node: 'grafana', label: 'Lines', value: (r) => r.x },
    { node: 'engine', label: 'Samples scanned', value: (r) => r.value },
    { node: 'head', label: 'Chunks read', value: (r) => r.x * Math.ceil(r.y / 120) },
    { node: 'apps', label: 'Interval s', value: () => 60 },
    { node: 'blocks', label: 'Block hours', value: () => 2 },
  ],
  config: {
    node: 'engine',
    path: '/etc/prometheus/prometheus.yml',
    text: (r) => [
      `global:`,
      `  scrape_interval: 1m        # the default: 1 sample a minute`,
      `# panel: rate(http_requests_total{job="checkout"}[${r.y}m])`,
      `# ${r.x} series x ${r.y} samples = ${r.value} samples scanned`,
      `# head chunks hold up to 120 samples (2h at 1m)`,
      `# --storage.tsdb.retention.time=15d`,
      `# --query.max-samples=50000000`,
    ].join('\n'),
  },
}

export default story
