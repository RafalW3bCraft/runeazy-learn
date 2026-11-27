import type { Story } from '../systemDesignStories'

// An expenses app keeps the org chart in PostgreSQL with Apache AGE: (:Employee)-[:REPORTS_TO]->(:Employee), x
// reports per manager. Manager 100 lists everyone within y levels below (team size x + x^2 + ... + x^y, one index scan
// of the edge table per vertex expanded, 1 + x + ... + x^(y-1)); approvals run a path check: 1001 has a path and is
// allowed, 2001 sits under another manager, the match returns 0 rows and the app refuses with 403. HR sync moves one
// edge per reorg. Same numbers as the lesson text (tools/rollout/graph-databases.py).
const ROOT = 100
const scans = (x: number, y: number) => Array.from({ length: y }, (_, d) => x ** d).reduce((a, b) => a + b, 0)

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
      log: { node: 'graph', line: (r) => `cypher('org', MATCH (m:Employee {id: ${ROOT}})<-[:REPORTS_TO*1..${r.y}]-(e) RETURN e.id) -> ${r.value} rows, ${scans(r.x, r.y)} index scans on end_id` },
    },
    {
      hops: ['expenses', 'graph'],
      color: 'request',
      times: () => 2,
      tag: 'path 1001?',
      back: true,
      backColor: 'hit',
      backTag: '1 hop',
      log: { node: 'expenses', line: (_r, i) => `POST /claims/${7731 + i}/approve by ${ROOT} for 1001: path length 1 -> 200 approved` },
    },
    {
      hops: ['expenses', 'graph'],
      color: 'request',
      times: () => 1,
      tag: 'path 2001?',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
      log: { node: 'graph', line: (r) => `cypher('org', MATCH p = (e {id: 2001})-[:REPORTS_TO*1..${r.y}]->(m {id: ${ROOT}}) RETURN length(p)) -> 0 rows` },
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
      log: { node: 'hr', line: () => `reorg: 20013 REPORTS_TO 2001 -> 2002 (DELETE 1 edge, CREATE 1 edge)` },
    },
  ],
  readings: [
    { node: 'manager', label: 'Team size', value: (r) => r.value },
    { node: 'expenses', label: 'Frontier', value: (r) => r.x ** r.y },
    { node: 'graph', label: 'Index scans', value: (r) => scans(r.x, r.y) },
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
      `-- ${r.x} reports per manager, ${r.y} levels`,
      `-- ${Array.from({ length: r.y }, (_, d) => r.x ** (d + 1)).join(' + ')} = ${r.value} people`,
      `-- ${scans(r.x, r.y)} index scans on "REPORTS_TO"(end_id)`,
    ].join('\n'),
  },
}

export default story
