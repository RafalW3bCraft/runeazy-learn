import type { Reading, Story } from '../systemDesignStories'

// OpenTelemetry Collector shipping Kubernetes pod logs to Grafana Loki. For a 60 s burst the checkout pods produce
// x batches of 1,000 lines a second; Loki takes y a second and answers 429 to the rest, which wait in the otlphttp
// exporter's sending queue. The batch processor is deprecated (2026-11-24), so the exporter batches: sending_queue.batch
// with min_size = max_size = 1000 makes 1,000-line batches. The queue is set to sizer: items, so queue_size counts log
// records: 1,000,000 lines, which is 1,000 of these batches. (The default sizer, requests, would count whatever requests
// the pipeline hands the exporter, before batching, not these batches.) Once the queue is full, new lines are dropped:
// r.value = max(0, 60 (x - y) - 1000) batches. Loki flushes chunks to object storage and Grafana queries it with LogQL.
// Same numbers as tools/rollout/log-pipelines.py.
const BATCH = 1000
const QUEUE = 1000
const QUEUE_SIZE = QUEUE * BATCH
const queued = (r: Reading) => Math.min(QUEUE, Math.max(0, 60 * (r.x - r.y)))
const refused = (r: Reading) => Math.max(0, r.x - r.y)

const story: Story = {
  flows: [
    {
      hops: ['app', 'agent'],
      color: 'request',
      times: () => 2,
      tag: 'stdout',
      log: { node: 'app', line: (_r, i) => `{"level":"info","msg":"order placed","order_id":${7101 + i}}` },
    },
    {
      hops: ['agent', 'loki'],
      color: 'request',
      times: () => 2,
      tag: 'POST /otlp',
      back: true,
      backColor: 'hit',
      backTag: '204',
      log: { node: 'agent', line: () => `otlphttp/loki: exported ${BATCH} log records` },
    },
    {
      // Over Loki's rate limit: refused with 429, kept in the sending queue and retried with backoff.
      hops: ['agent', 'loki'],
      color: 'miss',
      times: (r) => (refused(r) > 0 ? 1 : 0),
      tag: 'batch',
      dropAt: 1,
      dropTag: '429',
      log: { node: 'loki', line: () => '429 Too Many Requests: Ingestion rate limit exceeded (limit: 4194304 bytes/sec)', tone: 'warn' },
    },
    {
      // The queue is full: the batch is refused at the Collector and lost.
      hops: ['app', 'agent'],
      color: 'miss',
      times: (r) => (r.value > 0 ? 1 : 0),
      tag: 'batch',
      dropAt: 1,
      dropTag: 'dropped',
      log: { node: 'agent', line: (r) => `error Exporting failed. Rejecting data. {"error": "sending queue is full"} (${QUEUE_SIZE} log records); ${r.value * BATCH} lines lost`, tone: 'err' },
    },
    {
      hops: ['loki', 'store'],
      color: 'sync',
      times: () => 1,
      tag: 'chunk',
      back: true,
      backColor: 'sync',
      backTag: 'ok',
      log: { node: 'loki', line: () => 'flushing chunk for stream {service_name="checkout"} to object storage' },
    },
    {
      hops: ['grafana', 'loki'],
      color: 'request',
      times: () => 1,
      tag: 'LogQL',
      back: true,
      backColor: 'hit',
      backTag: 'lines',
      log: { node: 'grafana', line: () => '{service_name="checkout"} |= "order placed"' },
    },
  ],
  readings: [
    { node: 'app', label: 'Batch/s', value: (r) => r.x },
    { node: 'agent', label: 'Queue', value: queued },
    { node: 'loki', label: '429/s', value: refused },
    { node: 'store', label: 'Stored', value: (r) => 60 * Math.min(r.x, r.y) },
    { node: 'grafana', label: 'Dropped', value: (r) => r.value },
  ],
  config: {
    node: 'agent',
    path: '/etc/otelcol/config.yaml',
    text: (r) =>
      [
        'exporters:',
        '  otlphttp/loki:',
        '    endpoint: http://loki-gateway/otlp',
        '    sending_queue:',
        '      enabled: true',
        '      sizer: items            # queue_size counts log records',
        `      queue_size: ${QUEUE_SIZE}     # ${QUEUE} batches of ${BATCH} lines`,
        `      batch: {min_size: ${BATCH}, max_size: ${BATCH}}`,
        '    retry_on_failure: {enabled: true, max_elapsed_time: 300s}',
        `# 60 s at ${r.x}/s in, ${r.y}/s to Loki -> ${queued(r)} batches (${queued(r) * BATCH} lines) queued, ${r.value} dropped`,
      ].join('\n'),
  },
}

export default story
