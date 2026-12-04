import type { Story } from '../systemDesignStories'

// An expenses app keeps the org chart in PostgreSQL with Apache AGE: (:Employee)-[:REPORTS_TO]->(:Employee), x
// reports per manager, in a company of 5,000 employees (4,999 REPORTS_TO edges; an illustrative size). Manager 100
// lists everyone within y levels below: team size x + x^2 + ... + x^y.
//
// How AGE runs it (apache/age master, age_vle.c and age_global_graph.c): a variable-length match (*1..y) first gets
// the connection's in-memory copy of the whole graph, built by scanning every vertex and edge label table (here
// 5,000 + 4,999 = 9,999 rows), then walks it depth first; it follows one REPORTS_TO edge into each person it finds,
// so edges walked = team size. The copy is reused until the graph changes: with a graph version counter (v1.8.0-rc0
// for PostgreSQL 18, and master) any Cypher write bumps the version; older releases rebuild whenever the statement's
// snapshot differs. A fixed one-hop match is a plain SQL join on start_id / end_id, which AGE indexes for every edge
// label (label_commands.c). Approvals walk up from the claimant: 1001 reaches 100 in one edge; 2001 sits under
// manager 200, walks y edges up and never reaches 100, so the match returns 0 rows and the app refuses with 403.
const ROOT = 100
const VERTICES = 5000
const EDGES = VERTICES - 1
const CACHED = VERTICES + EDGES
const fmt = (n: number) => n.toLocaleString('en-GB')

const story: Story = {
  flows: [
    {
      hops: ['manager', 'expenses', 'graph'],
      color: 'request',
      times: () => 1,
      tag: (r) => `team, ${r.y} levels`,
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.value} people`,
      log: { node: 'graph', line: (r) => `cypher('org', MATCH (m:Employee {id: ${ROOT}})<-[:REPORTS_TO*1..${r.y}]-(e) RETURN e.id) -> ${r.value} rows, ${r.value} edges walked in the cached graph (${fmt(CACHED)} rows)` },
    },
    {
      hops: ['expenses', 'graph'],
      color: 'request',
      times: () => 2,
      tag: 'path 1001?',
      back: true,
      backColor: 'hit',
      backTag: '1 edge',
      log: { node: 'expenses', line: (_r, i) => `POST /claims/${7731 + i}/approve by ${ROOT} for 1001: path of 1 edge -> 200 approved` },
    },
    {
      hops: ['expenses', 'graph'],
      color: 'request',
      times: () => 1,
      tag: 'path 2001?',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
      log: { node: 'graph', line: (r) => `cypher('org', MATCH p = (e {id: 2001})-[:REPORTS_TO*1..${r.y}]->(m {id: ${ROOT}}) RETURN length(p)) -> 0 rows, ${r.y} edges walked up, ${ROOT} never reached` },
    },
    {
      hops: ['manager', 'expenses'],
      color: 'request',
      times: () => 1,
      tag: 'approve 2001',
      dropAt: 1,
      dropTag: '403',
      log: { node: 'expenses', line: (r) => `POST /claims/7740/approve by ${ROOT} for 2001: no path within ${r.y} levels -> 403 Forbidden`, tone: 'warn' },
    },
    {
      hops: ['hr', 'graph'],
      color: 'sync',
      times: () => 1,
      tag: '1 edge moved',
      log: { node: 'hr', line: () => `reorg: 20013 REPORTS_TO 2001 -> 2002 (DELETE 1 edge, CREATE 1 edge); graph changed, next variable-length match reloads ${fmt(CACHED)} rows` },
    },
  ],
  readings: [
    { node: 'manager', label: 'Team size', value: (r) => r.value },
    { node: 'expenses', label: 'Frontier', value: (r) => r.x ** r.y },
    { node: 'graph', label: 'Edges walked', value: (r) => r.value },
    { node: 'graph', label: 'Graph rows cached', value: () => CACHED },
    { node: 'hr', label: 'Edges moved', value: () => 1 },
  ],
  config: {
    node: 'graph',
    path: 'org graph (Apache AGE)',
    text: (r) => [
      `SELECT * FROM cypher('org', $$`,
      `  MATCH (m:Employee {id: ${ROOT}})`,
      `        <-[:REPORTS_TO*1..${r.y}]-(e:Employee)`,
      `  RETURN e.id`,
      `$$) AS (id agtype);`,
      `-- load: ${fmt(VERTICES)} vertices + ${fmt(EDGES)} edges = ${fmt(CACHED)} rows,`,
      `--   kept in this connection until the graph changes`,
      `-- walk: ${Array.from({ length: r.y }, (_, d) => r.x ** (d + 1)).join(' + ')} = ${r.value} edges, ${r.value} people`,
    ].join('\n'),
  },
}

export default story
