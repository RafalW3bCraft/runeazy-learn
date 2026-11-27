import type { Reading, Story } from '../systemDesignStories'

// HashiCorp Vault's database secrets engine (OpenBao has the same API). Each of x orders pods has a Vault Agent
// sidecar that logs in with the pod's service account token (Vault checks it with a Kubernetes TokenReview). With
// per-pod credentials (y = 1) the agent reads database/creds/orders and Vault creates a PostgreSQL role for that pod,
// with a 1 h lease the agent renews; a leaked one is revoked and only that pod is refused (28P01). With a shared
// password (y = 0) agents read one kv-v2 secret, and rotating it after the leak locks out all x pods (r.value).
// Same numbers as tools/rollout/secrets-management.py.
const perPod = (r: Reading) => r.y === 1
const user = (i: number) => `v-kubernetes-orders-${['3f92', '0a04', '6025', '5860', '5269', '5a39'][i % 6]}`

const story: Story = {
  flows: [
    {
      hops: ['agent', 'vault', 'k8s'],
      color: 'request',
      times: () => 1,
      tag: 'login',
      back: true,
      backColor: 'hit',
      backTag: 'token',
      log: { node: 'vault', line: () => 'auth/kubernetes/login role=orders sa=shop/orders -> policies=[orders] ttl=1h' },
    },
    {
      // Per pod: Vault creates this pod's PostgreSQL login and returns it with a lease.
      hops: ['agent', 'vault', 'pg'],
      color: 'request',
      times: (r) => (perPod(r) ? Math.min(r.x, 2) : 0),
      tag: 'creds',
      back: true,
      backColor: 'hit',
      backTag: 'lease 1h',
      log: { node: 'vault', line: (_r, i) => `database/creds/orders: CREATE ROLE "${user(i)}" VALID UNTIL +1h, lease_duration=3600` },
    },
    {
      // Shared: every agent reads the same static kv-v2 secret, which has no lease.
      hops: ['agent', 'vault'],
      color: 'request',
      times: (r) => (perPod(r) ? 0 : 2),
      tag: 'kv get',
      back: true,
      backColor: 'hit',
      backTag: 'password',
      log: { node: 'vault', line: () => 'GET secret/data/orders/db (kv-v2, no lease): same password for every pod' },
    },
    {
      hops: ['pods', 'pg'],
      color: 'request',
      times: () => 2,
      tag: 'SELECT',
      back: true,
      backColor: 'hit',
      backTag: 'rows',
      log: { node: 'pods', line: (r, i) => `SELECT id, total FROM orders WHERE id = ${7101 + i} as ${perPod(r) ? user(i) : 'orders_app'}: 1 row` },
    },
    {
      hops: ['agent', 'vault'],
      color: 'sync',
      times: (r) => (perPod(r) ? 1 : 0),
      tag: 'renew',
      back: true,
      backColor: 'sync',
      backTag: '+1h',
      log: { node: 'agent', line: () => 'renewed lease database/creds/orders/4052f0fe ttl=1h (max_ttl 24h)' },
    },
    {
      // The leak: revoke one lease (DROP ROLE), or rotate the shared password (ALTER ROLE).
      hops: ['vault', 'pg'],
      color: 'sync',
      times: () => 1,
      tag: (r) => (perPod(r) ? 'DROP ROLE' : 'ALTER ROLE'),
      log: {
        node: 'vault',
        line: (r) => (perPod(r)
          ? `vault lease revoke database/creds/orders/ae731f63: DROP ROLE "${user(2)}"`
          : 'leak: ALTER ROLE orders_app PASSWORD rotated; kv secret/orders/db updated'),
        tone: 'warn',
      },
    },
    {
      // Pods still holding a revoked or rotated password are refused at their next connection.
      hops: ['pods', 'pg'],
      color: 'miss',
      times: (r) => Math.min(r.value, 3),
      tag: 'connect',
      dropAt: 1,
      dropTag: '28P01',
      log: { node: 'pg', line: (r, i) => `FATAL: password authentication failed for user "${perPod(r) ? user(2) : 'orders_app'}" (pod ${i + 1} of ${r.value})`, tone: 'err' },
    },
  ],
  readings: [
    { node: 'pods', label: 'Locked out', value: (r) => r.value },
    { node: 'agent', label: 'TTL min', value: (r) => (perPod(r) ? 60 : 0) },
    { node: 'vault', label: 'Leases', value: (r) => (perPod(r) ? r.x : 0) },
    { node: 'k8s', label: 'Logins', value: (r) => r.x },
    { node: 'pg', label: 'Roles', value: (r) => (perPod(r) ? r.x : 1) },
  ],
  config: {
    node: 'vault',
    path: 'vault read database/roles/orders',
    text: (r) =>
      (perPod(r)
        ? [
            'db_name              orders-pg',
            'default_ttl          1h',
            'max_ttl              24h',
            'creation_statements  [CREATE ROLE "{{name}}" WITH LOGIN ...]',
            `# ${r.x} pods -> ${r.x} leases, ${r.x} login roles; a leak locks out ${r.value}`,
          ]
        : [
            '# shared: vault kv get secret/orders/db',
            'username   orders_app',
            'password   (one value for every pod, no lease)',
            `# ${r.x} pods share it; rotating it locks out ${r.value}`,
          ]
      ).join('\n'),
  },
}

export default story
