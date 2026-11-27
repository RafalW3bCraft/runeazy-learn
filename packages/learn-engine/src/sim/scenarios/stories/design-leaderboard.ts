import type { Story } from '../systemDesignStories'

// Match results flow from the game servers through Kafka to the leaderboard service, which records each one once in
// PostgreSQL and then adds the points to a Valkey sorted set. A redelivered result is refused by the unique key.
// Players read the top 10 and their own rank: by position (ZREVRANK) or shared with everyone on the same score (ZCOUNT).
const OTHERS = [55, 48, 40, 40, 32, 25, 18, 10]
const tied = (x: number) => OTHERS.filter((s) => s === x).length
const ahead = (x: number) => OTHERS.filter((s) => s > x).length
const PLAYERS = ['p:1203', 'p:1877', 'p:1611']
const POINTS = [5, 3, 2]

const story: Story = {
  flows: [
    {
      hops: ['game', 'results', 'svc'],
      color: 'sync',
      times: () => 3,
      tag: (_r, i) => `match ${8810 + i}: +${POINTS[i % 3]}`,
    },
    {
      hops: ['svc', 'db'],
      color: 'request',
      times: () => 3,
      tag: 'INSERT result',
      back: true,
      backColor: 'hit',
      backTag: 'INSERT 0 1',
      log: { node: 'db', line: (_r, i) => `INSERT INTO results VALUES (${8810 + i}, '${PLAYERS[i % 3]}', ${POINTS[i % 3]}) ON CONFLICT DO NOTHING; -- INSERT 0 1` },
    },
    {
      hops: ['svc', 'board'],
      color: 'request',
      times: () => 3,
      tag: (_r, i) => `ZINCRBY lb ${POINTS[i % 3]}`,
      log: { node: 'board', line: (_r, i) => `ZINCRBY lb ${POINTS[i % 3]} ${PLAYERS[i % 3]}` },
    },
    {
      // Kafka redelivers a result after a consumer restart; the unique key turns it into a no-op.
      hops: ['svc', 'db'],
      color: 'request',
      times: () => 1,
      tag: 'match 8812 again',
      back: true,
      backColor: 'miss',
      backTag: 'duplicate skipped',
      log: { node: 'svc', line: () => `result match=8812 player=p:1203 duplicate=true action=skip`, tone: 'warn' },
    },
    {
      hops: ['app', 'svc', 'board'],
      color: 'request',
      times: () => 1,
      tag: 'top 10?',
      back: true,
      backColor: 'hit',
      backTag: 'top 10',
    },
    {
      hops: ['app', 'svc', 'board'],
      color: 'request',
      times: () => 2,
      tag: (r) => (r.y ? `ZCOUNT (${r.x} +inf` : 'ZREVRANK p:0007'),
      back: true,
      backColor: 'hit',
      backTag: (r) => `rank ${r.y && tied(r.x) ? '=' : ''}${r.value}`,
      log: {
        node: 'svc',
        line: (r) => (r.y ? `ZCOUNT lb (${r.x} +inf -> ${ahead(r.x)}; rank = ${r.value}` : `ZREVRANK lb p:0007 -> ${r.value - 1}; rank = ${r.value}`),
      },
    },
  ],
  readings: [
    { node: 'app', label: 'Your score', value: (r) => r.x },
    { node: 'svc', label: 'Your rank', value: (r) => r.value },
    { node: 'board', label: 'Players tied with you', value: (r) => tied(r.x) },
  ],
  config: {
    node: 'svc',
    path: '/etc/leaderboard/board.yaml',
    text: (r) => [
      `key: lb                              # Valkey sorted set`,
      `players: ${OTHERS.length + 1}`,
      `your_score: ${r.x}`,
      `ties_share_rank: ${r.y ? 'true    # rank = ZCOUNT (score +inf + 1' : 'false   # rank = ZREVRANK + 1, ties by member'}`,
      `dedupe: UNIQUE (match_id, player_id)  # before ZINCRBY`,
    ].join('\n'),
  },
}

export default story
