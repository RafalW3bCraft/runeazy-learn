import type { Story } from '../systemDesignStories'

// Prometheus watching x checkout pods found through the Kubernetes API, each exposing http_requests_total for y routes.
// Every 15 s it scrapes each pod; the last pod has stopped answering, so its scrape times out and up reads 0. Active
// series = x * (y + 5): the route counters plus the 5 series Prometheus adds per target. Grafana's panel sums the
// instance away (y lines). TargetDown (up == 0 for 1m) fires and Alertmanager sends one grouped page. Same numbers as
// the lesson text (tools/rollout/design-monitoring.py).
const AUTO = 5
const pod = (i: number) => `checkout-${i + 1}`
const ip = (i: number) => `10.0.1.${i + 11}`

const story: Story = {
  flows: [
    {
      hops: ['prom', 'discovery'],
      color: 'request',
      times: () => 1,
      tag: 'list pods',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x} targets`,
      log: { node: 'discovery', line: (r) => `GET /api/v1/pods?labelSelector=app%3Dcheckout&watch=1 200 (${r.x} pods)` },
    },
    {
      // Healthy targets: one GET, y counters back.
      hops: ['prom', 'apps'],
      color: 'request',
      times: (r) => r.x - 1,
      tag: 'GET /metrics',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.y} series`,
      log: { node: 'prom', line: (r, i) => `scrape job=checkout instance=${ip(i)}:8080 pod=${pod(i)} up=1 samples=${r.y + AUTO} duration=4ms` },
    },
    {
      // The stuck pod: no answer within the scrape timeout.
      hops: ['prom', 'apps'],
      color: 'request',
      times: () => 1,
      tag: 'GET /metrics',
      dropAt: 1,
      dropTag: 'timeout',
      log: { node: 'prom', line: (r) => `scrape job=checkout instance=${ip(r.x - 1)}:8080 pod=${pod(r.x - 1)} up=0 err="context deadline exceeded"`, tone: 'err' },
    },
    {
      hops: ['grafana', 'prom'],
      color: 'request',
      times: () => 1,
      tag: 'sum by (route)',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.y} series`,
      log: { node: 'grafana', line: (r) => `query sum by (route) (rate(http_requests_total[5m])) -> ${r.y} series from ${r.x * r.y}` },
    },
    {
      hops: ['prom', 'alert'],
      color: 'miss',
      times: () => 1,
      tag: 'TargetDown',
      log: { node: 'alert', line: (r) => `[FIRING:1] TargetDown instance=${ip(r.x - 1)}:8080 group_by=[alertname,namespace] group_wait=30s`, tone: 'warn' },
    },
    {
      hops: ['alert', 'oncall'],
      color: 'sync',
      times: () => 1,
      tag: '1 page',
      log: { node: 'oncall', line: (r) => `PAGE TargetDown: ${pod(r.x - 1)} down for 1m (repeat in 4h)` },
    },
  ],
  readings: [
    { node: 'discovery', label: 'Pods found', value: (r) => r.x },
    { node: 'apps', label: 'Targets up', value: (r) => r.x - 1 },
    { node: 'prom', label: 'Active series', value: (r) => r.value },
    { node: 'grafana', label: 'Panel series', value: (r) => r.y },
    { node: 'alert', label: 'Alerts firing', value: () => 1 },
    { node: 'oncall', label: 'Pages', value: () => 1 },
  ],
  config: {
    node: 'prom',
    path: '/etc/prometheus/prometheus.yml',
    text: (r) => [
      `global:`,
      `  scrape_interval: 15s`,
      `scrape_configs:`,
      `  - job_name: checkout`,
      `    kubernetes_sd_configs: [{ role: pod }]   # ${r.x} pods found`,
      `# ${r.x} targets x (${r.y} routes + ${AUTO}) = ${r.value} active series`,
      `# ${r.value * 4} samples a minute`,
    ].join('\n'),
  },
}

export default story
