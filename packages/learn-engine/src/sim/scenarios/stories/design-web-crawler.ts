import type { Story } from '../systemDesignStories'

// One Apache Nutch round. The crawl database holds 12 unfetched URLs, 4 on each of 3 hosts, ranked by score so the
// hosts take turns. The generator walks the ranking, skips a URL whose host already has y in the list and stops at x
// (min(x, 3 * min(y, 4)) chosen); the rest go back as left for later. The fetcher reads robots.txt on each host, then
// fetches through one queue per host, 5 seconds between requests to the same host, and updatedb writes results back.
// The same hosts and paths as the lesson text (tools/rollout/design-web-crawler.py).
const DELAY = 5
const HOSTS = [
  { node: 'news', name: 'news.example.com', paths: ['/world', '/tech', '/sport', '/arts'] },
  { node: 'shop', name: 'shop.example.net', paths: ['/p/101', '/p/102', '/p/103', '/p/104'] },
  { node: 'docs', name: 'docs.example.org', paths: ['/intro', '/install', '/api', '/faq'] },
]
const RANKED = Array.from({ length: 12 }, (_, k) => ({ host: k % 3, page: Math.floor(k / 3) }))

function select(x: number, y: number) {
  const per = [0, 0, 0]
  const later: { host: number; page: number; reason: string }[] = []
  let taken = 0
  for (const u of RANKED) {
    if (taken >= x) later.push({ ...u, reason: 'topN reached' })
    else if (per[u.host] >= y) later.push({ ...u, reason: 'host cap' })
    else {
      per[u.host]++
      taken++
    }
  }
  return { per, later }
}
const per = (r: { x: number; y: number }) => select(r.x, r.y).per
const later = (r: { x: number; y: number }) => select(r.x, r.y).later
const wait = (r: { x: number; y: number }) => DELAY * Math.max(0, Math.max(...per(r)) - 1)

const hostFlows = HOSTS.map((h, n) => [
  {
    hops: ['fetcher', h.node],
    color: 'sync' as const,
    times: (r: { x: number; y: number }) => (per(r)[n] ? 1 : 0),
    tag: 'GET /robots.txt',
    back: true,
    backColor: 'sync' as const,
    backTag: n === 1 ? 'Disallow: /cart' : 'robots.txt 200',
  },
  {
    hops: ['fetcher', h.node],
    color: 'request' as const,
    times: (r: { x: number; y: number }) => per(r)[n],
    tag: (_r: unknown, i: number) => `GET ${h.paths[i]}`,
    back: true,
    backColor: 'hit' as const,
    backTag: '200 text/html',
    log: {
      node: h.node,
      line: (_r: unknown, i: number) => `"GET ${h.paths[i]} HTTP/1.1" 200 18342 "-" "examplebot/1.0" (+${i * DELAY}s)`,
    },
  },
])

const story: Story = {
  flows: [
    {
      hops: ['crawldb', 'generator'],
      color: 'sync',
      times: () => 1,
      tag: 'select by score',
      log: { node: 'generator', line: (r) => `Generator: topN: ${r.x}  generate.max.count: ${r.y} (host)  selected: ${r.value}` },
    },
    {
      // URLs not chosen this round keep status db_unfetched and compete again next round.
      hops: ['generator', 'crawldb'],
      color: 'miss',
      times: (r) => later(r).length,
      tag: (r, i) => `${HOSTS[later(r)[i].host].node}${HOSTS[later(r)[i].host].paths[later(r)[i].page]}: later`,
      log: {
        node: 'crawldb',
        line: (r, i) => `${HOSTS[later(r)[i].host].name}${HOSTS[later(r)[i].host].paths[later(r)[i].page]} stays db_unfetched (${later(r)[i].reason})`,
      },
    },
    {
      hops: ['generator', 'fetcher'],
      color: 'request',
      times: () => 1,
      tag: (r) => `fetch list: ${r.value}`,
    },
    ...hostFlows.flat(),
    {
      hops: ['fetcher', 'crawldb'],
      color: 'sync',
      times: () => 1,
      tag: 'updatedb',
      log: { node: 'crawldb', line: (r) => `CrawlDb update: ${r.value} db_fetched, next fetch in 30 days; new outlinks added as db_unfetched` },
    },
  ],
  readings: [
    { node: 'crawldb', label: 'Pages waiting', value: (r) => 12 - r.value },
    { node: 'generator', label: 'Pages fetched', value: (r) => r.value },
    { node: 'fetcher', label: 'Politeness wait', value: wait },
    { node: 'news', label: 'News pages', value: (r) => per(r)[0] },
    { node: 'shop', label: 'Shop pages', value: (r) => per(r)[1] },
    { node: 'docs', label: 'Docs pages', value: (r) => per(r)[2] },
  ],
  config: {
    node: 'fetcher',
    path: 'conf/nutch-site.xml (as key = value)',
    text: (r) => [
      `http.agent.name = examplebot`,
      `generate.max.count = ${r.y}            # per host`,
      `generate.count.mode = host`,
      `# bin/nutch generate ... -topN ${r.x}`,
      `fetcher.queue.mode = byHost`,
      `fetcher.threads.per.queue = 1`,
      `fetcher.server.delay = ${DELAY}.0          # seconds`,
      `db.fetch.interval.default = 2592000   # 30 days`,
    ].join('\n'),
  },
}

export default story
