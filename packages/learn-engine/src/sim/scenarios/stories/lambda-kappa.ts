import type { Story } from '../systemDesignStories'

// Kappa reprocessing (Jay Kreps, 2014) on Kafka and Flink: the orders service writes to the orders topic, which keeps
// x days. Flink job v1 keeps revenue_v1 current from the head; Flink job v2 replays from the earliest offset at y times
// live speed into revenue_v2. It starts x * 24 hours behind and gains y - 1 hours per hour, so it catches up after
// ceil(x * 24 / (y - 1)) hours; until then the dashboard keeps reading v1 and a switch is refused.
// Same numbers as tools/rollout/lambda-kappa.py.
const story: Story = {
  flows: [
    {
      hops: ['orders', 'kafka'],
      color: 'request',
      times: () => 2,
      tag: (_r, i) => `order ${8812 + i}`,
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'orders', line: (_r, i) => `produce orders key=shop-${14 + i} {"order":${8812 + i},"total":42.50}` },
    },
    {
      hops: ['kafka', 'live', 'serving'],
      color: 'sync',
      times: () => 1,
      tag: 'upsert v1',
      log: { node: 'live', line: () => 'revenue-v1: INSERT INTO revenue_v1 ... ON CONFLICT (shop_id) DO UPDATE (lag 0)' },
    },
    {
      hops: ['kafka', 'replay'],
      color: 'request',
      times: (r) => Math.min(r.x, 3),
      tag: (_r, i) => `day ${i + 1}`,
      log: { node: 'replay', line: (r, i) => `KafkaSource revenue-v2: replaying day ${i + 1} of ${r.x} from earliest offset at ${r.y}x` },
    },
    {
      hops: ['replay', 'serving'],
      color: 'sync',
      times: () => 1,
      tag: 'upsert v2',
      log: { node: 'replay', line: () => 'revenue-v2: INSERT INTO revenue_v2 ... ON CONFLICT (shop_id) DO UPDATE' },
    },
    {
      hops: ['dashboard', 'serving'],
      color: 'request',
      times: () => 1,
      tag: 'SELECT',
      back: true,
      backColor: 'hit',
      backTag: 'v1 rows',
      log: { node: 'dashboard', line: () => 'SELECT shop_id, total FROM revenue  -- view on revenue_v1' },
    },
    {
      // Switching readers before v2 has caught up is refused.
      hops: ['dashboard', 'serving'],
      color: 'miss',
      times: () => 1,
      tag: 'switch?',
      back: true,
      backColor: 'miss',
      backTag: (r) => `${r.value} h left`,
      log: { node: 'serving', line: (r) => `revenue_v2 not caught up: ${r.x * 24} h behind at start, ${r.value} h to catch up; view stays on revenue_v1`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'orders', label: 'Per s', value: () => 500 },
    { node: 'kafka', label: 'Days kept', value: (r) => r.x },
    { node: 'live', label: 'Lag s', value: () => 0 },
    { node: 'replay', label: 'Speed x', value: (r) => r.y },
    { node: 'serving', label: 'Backlog h', value: (r) => r.x * 24 },
    { node: 'dashboard', label: 'Catch-up h', value: (r) => r.value },
  ],
  config: {
    node: 'kafka',
    path: 'topics/orders.properties',
    text: (r) =>
      [
        `retention.ms=${r.x * 86400000}`,
        'remote.storage.enable=true',
        `# job v2: earliest offset, ${r.x * 24} h behind, ${r.y}x live`,
        `# gains ${r.y - 1} h per hour -> caught up after ${r.value} h`,
      ].join('\n'),
  },
}

export default story
