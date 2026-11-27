import type { Reading, Story } from '../systemDesignStories'

// Apache Cassandra's phi accrual failure detector. Node 10.0.0.11 coordinates the orders service's QUORUM writes and
// watches its peers' gossip heartbeats, which arrive about once a second. Node 10.0.0.12 is healthy but stops for an
// x-second JVM pause: phi = (x / 1 s) / ln 10 (r.value), and it is convicted (marked DOWN) when phi passes the
// threshold y. While DOWN the coordinator stops sending it mutations and keeps hints; before that, its mutations time
// out. QUORUM is met by 10.0.0.11 and 10.0.0.13 either way. Same numbers as tools/rollout/failure-detection.py.
const COORD = '10.0.0.11'
const PAUSED = '10.0.0.12'
const PEER = '10.0.0.13'
const down = (r: Reading) => r.x / Math.LN10 > r.y
const convictAfter = (r: Reading) => Math.round(r.y * Math.LN10 * 10) / 10

const story: Story = {
  flows: [
    {
      hops: ['peer', 'coord'],
      color: 'sync',
      times: () => 2,
      tag: 'heartbeat',
      back: true,
      backColor: 'sync',
      backTag: 'ACK',
      log: { node: 'coord', line: () => `gossip: heartbeat from /${PEER}, phi 0.4` },
    },
    {
      hops: ['app', 'coord'],
      color: 'request',
      times: () => 2,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'app', line: (_r, i) => `INSERT INTO shop.orders (id, total) VALUES (${7101 + i}, 42.50) consistency=QUORUM -> ok` },
    },
    {
      hops: ['coord', 'peer'],
      color: 'request',
      times: () => 2,
      tag: 'mutation',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
    },
    {
      // Before conviction the coordinator still sends the paused replica its mutation; no ack comes back in time.
      hops: ['coord', 'paused'],
      color: 'miss',
      times: (r) => (down(r) ? 0 : 1),
      tag: 'mutation',
      dropAt: 1,
      dropTag: 'no ack',
      log: { node: 'coord', line: () => `no ack from /${PAUSED} within 2000 ms; QUORUM met by 2, hint stored`, tone: 'warn' },
    },
    {
      hops: ['peer', 'paused'],
      color: 'sync',
      times: () => 1,
      tag: 'SYN',
      dropAt: 1,
      dropTag: 'silent',
      log: { node: 'paused', line: (r) => `GCInspector: G1 Old Generation GC in ${r.x * 1000}ms`, tone: 'warn' },
    },
    {
      // Once convicted: the DOWN event reaches the driver, which routes around the node; the coordinator keeps hints.
      hops: ['coord', 'app'],
      color: 'miss',
      times: (r) => (down(r) ? 1 : 0),
      tag: 'DOWN',
      log: { node: 'coord', line: (r) => `InetAddress /${PAUSED} is now DOWN (phi ${r.value} > ${r.y}); hints stored for its writes`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'app', label: 'Down', value: (r) => (down(r) ? 1 : 0) },
    { node: 'coord', label: 'Phi', value: (r) => r.value },
    { node: 'paused', label: 'Pause s', value: (r) => r.x },
    { node: 'peer', label: 'Convict s', value: convictAfter },
  ],
  config: {
    node: 'coord',
    path: '/etc/cassandra/cassandra.yaml',
    text: (r) =>
      [
        `phi_convict_threshold: ${r.y}`,
        'hinted_handoff_enabled: true',
        'max_hint_window: 3h',
        'write_request_timeout: 2000ms',
        `# ${COORD}: ${r.x} s silent from ${PAUSED} -> phi ${r.value}, convict after ${convictAfter(r)} s -> ${down(r) ? 'DOWN' : 'UP'}`,
      ].join('\n'),
  },
}

export default story
