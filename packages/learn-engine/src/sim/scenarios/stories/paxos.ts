import type { Story, StoryFlow } from '../systemDesignStories'

// Single-decree Paxos as Cassandra runs it for INSERT ... IF NOT EXISTS on seat 12A, the schedule of paxosConflict():
// coordinator A's ballot 4 (alice) was accepted by replicas 1 and 2, so alice is chosen but not committed. Coordinator
// B prepares ballot 5 at replicas 2 and 3; replica 2's promise reports 4:A. With "adopt prior value" on (y = 1) B
// proposes A, otherwise B; replicas 1..x accept ballot 5. Two or more accepts of B choose a second value. A late accept
// at ballot 4 to replica 3, which promised 5, is rejected. Same numbers as tools/rollout/paxos.py.
const REPLICAS = ['r1', 'r2', 'r3']
const value = (r: { y: number }) => (r.y ? 'A' : 'B')

const phase2: StoryFlow[] = REPLICAS.flatMap((node, k) => [
  {
    hops: ['cb', node],
    color: 'request',
    times: (r) => (k < r.x && r.y ? 1 : 0),
    tag: 'accept 5:A',
    back: true,
    backColor: 'hit',
    backTag: 'accepted',
    log: { node, line: () => `replica ${k + 1}: accept ballot=5 value=alice (promised 5) -> accepted` },
  },
  {
    // The broken rule: ballot 5 proposes bob although a promise reported alice at ballot 4.
    hops: ['cb', node],
    color: 'request',
    times: (r) => (k < r.x && !r.y ? 1 : 0),
    tag: 'accept 5:B',
    back: true,
    backColor: 'write',
    backTag: 'accepted B',
    log: { node, line: () => `replica ${k + 1}: accept ballot=5 value=bob -> accepted (overwrites 4:alice)`, tone: 'warn' },
  },
])

const story: Story = {
  flows: [
    {
      hops: ['app', 'ca'],
      color: 'request',
      times: () => 1,
      tag: 'alice',
      log: { node: 'app', line: () => "INSERT INTO seats (flight, seat, holder) VALUES ('BA117', '12A', 'alice') IF NOT EXISTS" },
    },
    {
      hops: ['ca', 'r1'],
      color: 'request',
      times: () => 1,
      tag: 'accept 4:A',
      back: true,
      backColor: 'hit',
      backTag: 'accepted',
    },
    {
      hops: ['ca', 'r2'],
      color: 'request',
      times: () => 1,
      tag: 'accept 4:A',
      back: true,
      backColor: 'hit',
      backTag: 'accepted',
      log: { node: 'ca', line: () => 'paxos ballot=4 key=12A: accepted by 2/3, commit pending (coordinator paused)' },
    },
    {
      hops: ['app', 'cb'],
      color: 'request',
      times: () => 1,
      tag: 'bob',
      log: { node: 'app', line: () => "INSERT INTO seats (flight, seat, holder) VALUES ('BA117', '12A', 'bob') IF NOT EXISTS" },
    },
    {
      hops: ['cb', 'r2'],
      color: 'request',
      times: () => 1,
      tag: 'prepare 5',
      back: true,
      backColor: 'sync',
      backTag: 'promise 4:A',
      log: { node: 'r2', line: () => 'replica 2: prepare ballot=5 > promised 4 -> promise, accepted=(4, alice)' },
    },
    {
      hops: ['cb', 'r3'],
      color: 'request',
      times: () => 1,
      tag: 'prepare 5',
      back: true,
      backColor: 'sync',
      backTag: 'promise',
      log: { node: 'cb', line: (r) => `paxos ballot=5 key=12A: 2/3 promises, highest accepted (4, alice) -> propose ${r.y ? 'alice' : 'bob'}` },
    },
    {
      // Coordinator A retries its ballot 4 accept at replica 3, which has promised 5.
      hops: ['ca', 'r3'],
      color: 'request',
      times: () => 1,
      tag: 'accept 4:A',
      back: true,
      backColor: 'miss',
      backTag: 'reject 5',
      log: { node: 'r3', line: () => 'replica 3: accept ballot=4 < promised 5 -> reject', tone: 'warn' },
    },
    ...phase2,
    {
      hops: ['cb', 'app'],
      color: 'hit',
      times: (r) => (r.y ? 1 : 0),
      tag: 'applied: false',
      log: { node: 'cb', line: () => 'committed (5, alice); bob IF NOT EXISTS -> [applied] False, holder=alice' },
    },
    {
      hops: ['cb', 'app'],
      color: 'write',
      times: (r) => r.value,
      tag: 'applied: true',
      log: { node: 'cb', line: () => 'committed (5, bob): seat 12A chosen for alice at ballot 4 and bob at ballot 5', tone: 'err' },
    },
    {
      hops: ['cb', 'app'],
      color: 'miss',
      times: (r) => (!r.y && r.x < 2 ? 1 : 0),
      tag: 'no quorum',
      log: { node: 'cb', line: (r) => `paxos ballot=5: ${r.x}/3 accepts, no majority -> retry with a higher ballot`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'app', label: 'Conflicts', value: (r) => r.value },
    { node: 'ca', label: 'Ballot', value: () => 4 },
    { node: 'cb', label: 'Ballot', value: () => 5 },
    { node: 'r1', label: 'Accepted', value: () => 5 },
    { node: 'r2', label: 'Accepted', value: (r) => (r.x >= 2 ? 5 : 4) },
    { node: 'r3', label: 'Accepted', value: (r) => (r.x >= 3 ? 5 : 0) },
  ],
  config: {
    node: 'cb',
    path: 'paxos round, seat 12A',
    text: (r) =>
      [
        'prepare(5) -> replica 2: promise, accepted (4, alice)',
        '           -> replica 3: promise, accepted none',
        `propose: ${r.y ? 'highest reported value, alice' : 'own value, bob (rule off)'}`,
        `accept(5, ${value(r) === 'A' ? 'alice' : 'bob'}) accepted by ${r.x} of 3`,
        `chosen values: ${r.value + 1}`,
      ].join('\n'),
  },
}

export default story
