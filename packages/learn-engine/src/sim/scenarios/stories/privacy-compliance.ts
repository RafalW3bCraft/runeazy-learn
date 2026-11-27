import type { Story } from '../systemDesignStories'

// A GDPR erasure request for user 48213. The privacy service logs it (due one month after receipt), publishes
// user.erased to Kafka, and the PostgreSQL consumer deletes the customer row and anonymises 14 orders kept for tax law,
// then confirms. With a per-user key (y = 1) the service deletes user-48213 in Vault Transit and a restore test finds
// only ciphertext in the x daily backups; without one (y = 0) the restore test finds the rows readable in every
// backup. Readable backups = y ? 0 : x. Same numbers as the lesson text (tools/rollout/privacy-compliance.py).
const USER = 48213
const ORDERS = 14

const story: Story = {
  flows: [
    {
      hops: ['user', 'privacy'],
      color: 'request',
      times: () => 1,
      tag: 'erase me',
      back: true,
      backColor: 'hit',
      backTag: '202',
      log: { node: 'privacy', line: () => `DSR-1187 erasure received subject=sub_7f3a9c due=2026-12-24 (Art. 12(3): one month)` },
    },
    {
      hops: ['privacy', 'bus'],
      color: 'sync',
      times: () => 1,
      tag: 'user.erased',
      log: { node: 'bus', line: () => `produce topic=privacy.erasure key=user-${USER} partition=3 offset=88214` },
    },
    {
      hops: ['bus', 'db'],
      color: 'request',
      times: () => 1,
      tag: 'delete',
      back: true,
      backColor: 'hit',
      backTag: 'done',
      log: { node: 'db', line: () => `DELETE FROM customers WHERE id = ${USER} (1 row); UPDATE orders SET name = NULL, address = NULL (${ORDERS} rows); replicas follow via WAL` },
    },
    {
      hops: ['privacy', 'keys'],
      color: 'sync',
      times: (r) => (r.y ? 1 : 0),
      tag: 'delete key',
      back: true,
      backColor: 'hit',
      backTag: 'deleted',
      log: { node: 'keys', line: () => `vault delete transit/keys/user-${USER} (deletion_allowed=true): Success! Data deleted` },
    },
    {
      hops: ['db', 'backup'],
      color: 'sync',
      times: () => 1,
      tag: 'nightly',
      log: { node: 'backup', line: (r) => `pgbackrest backup --type=full: ok, expiring backups older than ${r.x} days` },
    },
    {
      // Per-user key shredded: the restore test finds ciphertext and no key.
      hops: ['privacy', 'backup'],
      color: 'request',
      times: (r) => (r.y ? 1 : 0),
      tag: 'restore test',
      back: true,
      backColor: 'miss',
      backTag: 'ciphertext',
      log: { node: 'privacy', line: (r) => `restore test: user ${USER} rows in ${r.x} backups, decrypt failed: encryption key not found -> beyond use` },
    },
    {
      // No per-user key: the erased user is still readable in every backup until it expires.
      hops: ['privacy', 'backup'],
      color: 'request',
      times: (r) => (r.y ? 0 : 1),
      tag: 'restore test',
      back: true,
      backColor: 'error',
      backTag: 'readable',
      log: { node: 'privacy', line: (r) => `restore test: user ${USER} READABLE in ${r.x} backups, last expires in ${r.x} days`, tone: 'err' },
    },
  ],
  readings: [
    { node: 'user', label: 'Requests', value: () => 1 },
    { node: 'privacy', label: 'Days left', value: () => 30 },
    { node: 'keys', label: 'Keys deleted', value: (r) => (r.y ? 1 : 0) },
    { node: 'bus', label: 'Confirmed', value: () => 1 },
    { node: 'db', label: 'Rows erased', value: () => 1 + ORDERS },
    { node: 'backup', label: 'Readable backups', value: (r) => r.value },
  ],
  config: {
    node: 'privacy',
    path: 'privacy/stores.yaml',
    text: (r) => [
      `customers:  {store: postgres, erase: delete}`,
      `orders:     {store: postgres, erase: anonymise, keep: tax law}`,
      `replicas:   {store: postgres, erase: wal-replay}`,
      `profile-ev: {store: kafka, erase: ${r.y ? 'shred' : 'expire'}, retention: 7d}`,
      `backups:    {store: minio, erase: ${r.y ? 'shred' : 'expire'}, retention: ${r.x}d}`,
      `# readable backups after erasure: ${r.value}`,
    ].join('\n'),
  },
}

export default story
