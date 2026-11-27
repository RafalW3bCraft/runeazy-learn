import type { Story } from '../systemDesignStories'

// 96 checkout pods each use 300m CPU at p90 but request x millicores. The scheduler packs them by request onto nodes
// with 8,000m allocatable: nodes = ceil(96 * x / 8000), y% of them (rounded down) on Spot VMs. Cost index = on-demand
// nodes * 100 + spot nodes * 30 (an example ratio). Shoppers' requests land on both node groups in proportion,
// Prometheus scrapes CPU use, the VPA recommender asks it for the p90 and recommends 350m, and when there are spot nodes
// the provider preempts one and the cluster autoscaler asks for a replacement. Same numbers as the lesson text
// (tools/rollout/cost-optimisation.py).
const PODS = 96
const USE = 300
const ALLOC = 8000
const REC = 350
const nodes = (x: number) => Math.ceil((PODS * x) / ALLOC)
const spot = (r: { x: number; y: number }) => Math.floor((nodes(r.x) * r.y) / 100)
const ond = (r: { x: number; y: number }) => nodes(r.x) - spot(r)
const used = (x: number) => Math.round((100 * PODS * USE) / (nodes(x) * ALLOC))
// Six requests a round, split between the node groups like the nodes are.
const share = (r: { x: number; y: number }) => Math.round((6 * spot(r)) / nodes(r.x))

const story: Story = {
  flows: [
    {
      hops: ['users', 'ondemand'],
      color: 'request',
      times: (r) => 6 - share(r),
      tag: 'GET /cart',
      back: true,
      backColor: 'hit',
      backTag: '200',
      log: { node: 'ondemand', line: (r, i) => `checkout-${(i * 7) % PODS + 1} on node-${(i % ond(r)) + 1}: GET /cart 200 (requests ${r.x}m, using ~${USE}m)` },
    },
    {
      hops: ['users', 'spot'],
      color: 'request',
      times: (r) => share(r),
      tag: 'GET /cart',
      back: true,
      backColor: 'hit',
      backTag: '200',
    },
    {
      hops: ['prom', 'ondemand'],
      color: 'request',
      times: () => 1,
      tag: 'scrape',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${used(r.x)}% CPU`,
      log: { node: 'prom', line: (r) => `sum(rate(container_cpu_usage_seconds_total{container="checkout"}[5m])) = 28.8 cores of ${nodes(r.x) * 8} (${used(r.x)}%)` },
    },
    {
      hops: ['k8s', 'prom'],
      color: 'request',
      times: () => 1,
      tag: 'p90 CPU',
      back: true,
      backColor: 'hit',
      backTag: `${USE}m`,
      log: { node: 'k8s', line: (r) => `vpa checkout: target cpu=${REC}m (p90 ${USE}m + 15%), current request ${r.x}m${r.x > REC ? ', over-requested' : r.x < USE ? ', BELOW p90 use' : ''}` },
    },
    {
      hops: ['cloud', 'spot'],
      color: 'miss',
      times: (r) => (spot(r) ? 1 : 0),
      tag: 'preempt',
      log: { node: 'cloud', line: () => `compute.instances.preempted gke-shop-spot-1 (30 s notice), pods rescheduled`, tone: 'warn' },
    },
    {
      hops: ['k8s', 'cloud'],
      color: 'sync',
      times: (r) => (spot(r) ? 1 : 0),
      tag: 'new VM',
      back: true,
      backColor: 'hit',
      backTag: 'ready',
      log: { node: 'k8s', line: (r) => `cluster-autoscaler: scale-up spot pool 1 node (now ${spot(r)} spot, ${ond(r)} on-demand)` },
    },
  ],
  readings: [
    { node: 'ondemand', label: 'On-demand nodes', value: (r) => ond(r) },
    { node: 'spot', label: 'Spot nodes', value: (r) => spot(r) },
    { node: 'prom', label: 'CPU used', value: (r) => used(r.x) },
    { node: 'k8s', label: 'CPU request', value: (r) => r.x },
    { node: 'cloud', label: 'Cost index', value: (r) => r.value },
  ],
  config: {
    node: 'k8s',
    path: 'deploy/checkout.yaml',
    text: (r) => [
      `replicas: ${PODS}`,
      `resources:`,
      `  requests: {cpu: ${r.x}m}      # VPA target ${REC}m`,
      `# nodes = ceil(${PODS} x ${r.x} / ${ALLOC}) = ${nodes(r.x)}, CPU used ${used(r.x)}%`,
      `# ${ond(r)} on-demand x 100 + ${spot(r)} spot x 30 = cost index ${r.value}`,
    ].join('\n'),
  },
}

export default story
