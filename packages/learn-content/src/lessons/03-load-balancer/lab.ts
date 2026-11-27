import type { Lab } from '@runeazy/learn-engine/lab/types'
import { show } from '@runeazy/learn-engine/lab/format'
import type { LbPolicy, ServerView } from '@runeazy/learn-engine/sim/scenarios/loadBalancer'

/** What the learner writes. */
interface Api {
  roundRobin(servers: ServerView[]): string | null
  leastConnections(servers: ServerView[]): string | null
}

const up = (id: string, activeConnections = 0): ServerView => ({ id, healthy: true, activeConnections })
const down = (id: string, activeConnections = 0): ServerView => ({ id, healthy: false, activeConnections })
const abc = () => [up('server-a'), up('server-b'), up('server-c')]
/** Call a picker n times with the same server list. */
const picks = (fn: (s: ServerView[]) => string | null, servers: () => ServerView[], n: number) =>
  Array.from({ length: n }, () => fn(servers()))

const lab: Lab<Api, LbPolicy> = {
  title: 'Write the load balancer',

  brief: `
You are writing the part of NGINX that decides **which server gets each request**.

The load balancer calls your function once per request and passes the servers it knows about:

\`\`\`js
[
  { id: 'server-a', healthy: true,  activeConnections: 2 },
  { id: 'server-b', healthy: false, activeConnections: 0 },
  { id: 'server-c', healthy: true,  activeConnections: 0 },
]
\`\`\`

Return the \`id\` of the server that should handle the request, or \`null\` if no server is healthy.

1. **\`roundRobin(servers)\`**: healthy servers take turns, in order: a, b, c, a, b, c…
2. **\`leastConnections(servers)\`**: the healthy server with the fewest \`activeConnections\`.

Never pick a server whose \`healthy\` is \`false\`. When all tests pass, press **Run in simulation** and
your code becomes the load balancer on the left. The **Algorithm** control chooses which of your two functions runs.
`,

  exports: ['roundRobin', 'leastConnections'],

  starter: `// servers: [{ id: 'server-a', healthy: true, activeConnections: 2 }, ...]
// Return the id of the server to use, or null if none is healthy.

// Remembers whose turn it is between calls.
let turn = 0

function roundRobin(servers) {
  // TODO: right now every request goes to the first server.
  // Make the healthy servers take turns.
  return servers[0].id
}

function leastConnections(servers) {
  // TODO: pick the healthy server with the fewest activeConnections.
  return servers[0].id
}
`,

  solution: `// servers: [{ id: 'server-a', healthy: true, activeConnections: 2 }, ...]
// Return the id of the server to use, or null if none is healthy.

// Remembers whose turn it is between calls.
let turn = 0

function roundRobin(servers) {
  const healthy = servers.filter((s) => s.healthy)
  if (healthy.length === 0) return null
  const server = healthy[turn % healthy.length]
  turn++
  return server.id
}

function leastConnections(servers) {
  let best = null
  for (const server of servers) {
    if (!server.healthy) continue
    if (best === null || server.activeConnections < best.activeConnections) best = server
  }
  return best ? best.id : null
}
`,

  hints: [
    'Start with `roundRobin`. First build the list of servers that may be used: `const healthy = servers.filter((s) => s.healthy)`.',
    'If `healthy` is empty, return `null`. Otherwise use the counter: `healthy[turn % healthy.length]` picks the next one, and `turn++` moves on for the next call. The `%` (remainder) wraps back to the start.',
    'For `leastConnections`, loop over the servers, skip the unhealthy ones, and remember the one with the smallest `activeConnections` seen so far. Return its `id`, or `null` if you never found one.',
  ],

  tests: [
    {
      group: 'Round robin',
      name: 'returns the id of one of the servers',
      run: (api, t) => t.ok(['server-a', 'server-b', 'server-c'].includes(api.roundRobin(abc()) as string), 'roundRobin([a, b, c])'),
    },
    {
      group: 'Round robin',
      name: 'servers take turns: a, b, c, a, b, c',
      run: (api, t) =>
        t.deepEqual(picks(api.roundRobin, abc, 6), ['server-a', 'server-b', 'server-c', 'server-a', 'server-b', 'server-c']),
    },
    {
      group: 'Round robin',
      name: 'every server gets the same share, for any number of servers',
      run: (api, t) => {
        const five = () => ['a', 'b', 'c', 'd', 'e'].map((x) => up(`server-${x}`))
        const counts: Record<string, number> = {}
        for (const id of picks(api.roundRobin, five, 20)) counts[String(id)] = (counts[String(id)] ?? 0) + 1
        t.deepEqual(counts, { 'server-a': 4, 'server-b': 4, 'server-c': 4, 'server-d': 4, 'server-e': 4 }, '20 requests over 5 servers')
      },
    },
    {
      group: 'Round robin',
      name: 'never picks a server that is down',
      run: (api, t) => {
        const servers = () => [up('server-a'), down('server-b'), up('server-c')]
        t.deepEqual(picks(api.roundRobin, servers, 4), ['server-a', 'server-c', 'server-a', 'server-c'], 'server-b is down')
      },
    },
    {
      group: 'Round robin',
      name: 'returns null when no server is healthy',
      run: (api, t) => t.equal(api.roundRobin([down('server-a'), down('server-b')]), null),
    },
    {
      group: 'Least connections',
      name: 'picks the server with the fewest active connections',
      run: (api, t) => {
        t.equal(api.leastConnections([up('server-a', 3), up('server-b', 1), up('server-c', 2)]), 'server-b')
        t.equal(api.leastConnections([up('server-a', 0), up('server-b', 4), up('server-c', 4)]), 'server-a')
      },
    },
    {
      group: 'Least connections',
      name: 'ignores a server that is down, even if it looks idle',
      run: (api, t) => t.equal(api.leastConnections([up('server-a', 3), down('server-b', 0), up('server-c', 2)]), 'server-c'),
    },
    {
      group: 'Least connections',
      name: 'returns null when no server is healthy',
      run: (api, t) => t.equal(api.leastConnections([down('server-a'), down('server-b')]), null),
    },
  ],

  toPolicy(api) {
    return {
      pick(algorithm, servers) {
        const name = algorithm === 'least-connections' ? 'leastConnections' : 'roundRobin'
        // Hand over copies, so the code cannot change the load balancer's own records.
        const id = api[name](servers.map((s) => ({ ...s })))
        if (id !== null && !servers.some((s) => s.id === id)) {
          throw new Error(
            `${name}() returned ${show(id)}. It must return the id of one of the servers (${servers.map((s) => show(s.id)).join(', ')}) or null.`,
          )
        }
        return id
      },
    }
  },
}

export default lab
