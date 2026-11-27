import type { Story } from '../systemDesignStories'

// The user types the first x letters of "cache". One- and two-letter prefixes are answered from the prefix cache;
// longer ones go to the completion index, which returns the matching terms by weight, at most y of them. A prefix no
// term starts with gets nothing. Searches are logged, counted daily and reindexed as new weights.
// The same terms and weights as the lesson (tools/rollout/design-autocomplete.py).
const TERMS: [string, number][] = [
  ['chrome', 900], ['cat', 800], ['css', 700], ['car', 650], ['cache', 600], ['card', 500], ['cassandra', 450],
  ['caching', 380], ['cargo', 300], ['cache invalidation', 220], ['cactus', 120],
]
const CACHED = 2
const prefix = (n: number) => 'cache'.slice(0, n)
const matching = (n: number) => TERMS.filter(([t]) => t.startsWith(prefix(n)))

const story: Story = {
  flows: [
    {
      hops: ['browser', 'svc', 'cache'],
      color: 'request',
      times: (r) => Math.min(r.x, CACHED),
      tag: (_r, i) => `q=${prefix(i + 1)}`,
      back: true,
      backColor: 'hit',
      backTag: (r, i) => `${Math.min(r.y, matching(i + 1).length)} suggestions`,
      log: { node: 'cache', line: (_r, i) => `GET top:${prefix(i + 1)}  -> hit` },
    },
    {
      hops: ['browser', 'svc', 'index'],
      color: 'request',
      times: (r) => Math.max(0, r.x - CACHED),
      tag: (_r, i) => `q=${prefix(i + CACHED + 1)}`,
      back: true,
      backColor: 'hit',
      backTag: (r, i) => `${Math.min(r.y, matching(i + CACHED + 1).length)} suggestions`,
      log: {
        node: 'index',
        line: (r, i) => `suggest prefix="${prefix(i + CACHED + 1)}" size=${r.y} -> ${matching(i + CACHED + 1).slice(0, r.y).map(([t]) => t).join(', ')}`,
      },
    },
    {
      // A prefix that no term starts with: an empty drop-down, not an error.
      hops: ['browser', 'svc', 'index'],
      color: 'request',
      times: () => 1,
      tag: 'q=cqz',
      back: true,
      backColor: 'miss',
      backTag: '0 suggestions',
    },
    {
      hops: ['svc', 'logs', 'builder'],
      color: 'sync',
      times: () => 1,
      tag: 'searched: cache',
    },
    {
      hops: ['builder', 'index'],
      color: 'sync',
      times: () => 1,
      tag: 'reindex weights',
      log: { node: 'builder', line: () => 'weights from 7 days of searches: cache=600 caching=380 ... (min 50 users, blocklist applied)' },
    },
  ],
  readings: [
    { node: 'browser', label: 'Letters typed', value: (r) => r.x },
    { node: 'index', label: 'Matching terms', value: (r) => matching(r.x).length },
    { node: 'svc', label: 'Suggestions returned', value: (r) => r.value },
  ],
  config: {
    node: 'svc',
    path: '/etc/suggest/suggest.yaml',
    text: (r) => [
      `debounce_ms: 150                 # in the search box`,
      `cache_prefixes_up_to: ${CACHED}          # letters`,
      `index: terms (completion field)`,
      `prefix: "${prefix(r.x)}"`,
      `limit: ${r.y}`,
      `rebuild: daily, min 50 distinct users, blocklist`,
    ].join('\n'),
  },
}

export default story
