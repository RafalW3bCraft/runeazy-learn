import type { Story } from '../systemDesignStories'

// Mastodon: account 109 posts. The Rails API saves the status in PostgreSQL and queues distribution in Sidekiq. Sidekiq
// reads the followers through the follows.target_account_id index, adds the status ID to the Redis home feed of each of
// the x recently active local followers and the author's own (x + 1 writes), and sends one signed ActivityPub POST to
// each of the y other servers' shared inboxes. A follower reads Home with one ZREVRANGE; a user back after months has no
// feed, gets 206 and a regeneration job. Fan-out writes = x + 1 + y. Same numbers as tools/rollout/social-graph.py.
const AUTHOR = 109
const STATUS = '113508412345678901'
const CAP = 400
const SHOWN = 8
const follower = (i: number) => 4401 + i
const SERVERS = ['fosstodon.org', 'hachyderm.io', 'infosec.exchange', 'mstdn.social', 'chaos.social', 'social.coop', 'toot.community', 'mas.to', 'ruby.social', 'techhub.social']

const story: Story = {
  flows: [
    {
      hops: ['users', 'web', 'postgres'],
      color: 'request',
      times: () => 1,
      tag: 'POST status',
      back: true,
      backColor: 'hit',
      backTag: '200',
      log: { node: 'web', line: () => `POST /api/v1/statuses 200 account_id=${AUTHOR} id=${STATUS}` },
    },
    {
      hops: ['web', 'sidekiq'],
      color: 'sync',
      times: () => 1,
      tag: 'distribute',
      log: { node: 'sidekiq', line: () => `class=DistributionWorker args=[${STATUS}] INFO: start` },
    },
    {
      hops: ['sidekiq', 'postgres'],
      color: 'request',
      times: () => 1,
      tag: 'followers',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x} ids`,
      log: { node: 'postgres', line: (r) => `SELECT account_id FROM follows WHERE target_account_id = ${AUTHOR} (${r.x} local rows)` },
    },
    {
      // One ZADD per local follower and the author; a few are drawn, the reading counts them all.
      hops: ['sidekiq', 'feeds'],
      color: 'sync',
      times: (r) => Math.min(r.x + 1, SHOWN),
      tag: 'ZADD',
      log: { node: 'feeds', line: (r, i) => `ZADD feed:home:${i === 0 ? AUTHOR : follower(i - 1)} ${STATUS} ${STATUS}  (${i + 1} of ${r.x + 1}, cap ${CAP})` },
    },
    {
      hops: ['sidekiq', 'remote'],
      color: 'sync',
      times: (r) => r.y,
      tag: 'POST /inbox',
      back: true,
      backColor: 'hit',
      backTag: '202',
      log: { node: 'sidekiq', line: (_r, i) => `class=ActivityPub::DeliveryWorker POST https://${SERVERS[i % SERVERS.length]}/inbox 202` },
    },
    {
      hops: ['users', 'web', 'feeds'],
      color: 'request',
      times: () => 2,
      tag: 'GET home',
      back: true,
      backColor: 'hit',
      backTag: '20 posts',
      log: { node: 'web', line: (_r, i) => `GET /api/v1/timelines/home?limit=20 200 account_id=${follower(i)} (ZREVRANGE 0 19)` },
    },
    {
      // A user back after months: no feed was kept, so the API answers 206 while it is rebuilt from PostgreSQL.
      hops: ['users', 'web', 'feeds'],
      color: 'miss',
      times: () => 1,
      tag: 'GET home',
      dropAt: 2,
      dropTag: '206',
      log: { node: 'web', line: (r) => `GET /api/v1/timelines/home 206 account_id=${follower(r.x + 3)} RegenerationWorker queued`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'web', label: 'Fan-out writes', value: (r) => r.value },
    { node: 'postgres', label: 'Local follows', value: (r) => r.x },
    { node: 'sidekiq', label: 'Jobs', value: (r) => r.x + r.y },
    { node: 'feeds', label: 'Feed writes', value: (r) => r.x + 1 },
    { node: 'remote', label: 'Inboxes', value: (r) => r.y },
  ],
  config: {
    node: 'feeds',
    path: 'app/lib/feed_manager.rb',
    text: (r) => [
      `MAX_ITEMS = ${CAP}            # newest IDs kept per home feed`,
      `# key: feed:home:<account_id>, a sorted set scored by status ID`,
      `# this post: ${r.x} local followers + the author = ${r.x + 1} feed writes`,
      `# plus ${r.y} ActivityPub deliveries, one per shared inbox`,
      `# fan-out writes: ${r.x} + 1 + ${r.y} = ${r.value}`,
    ].join('\n'),
  },
}

export default story
