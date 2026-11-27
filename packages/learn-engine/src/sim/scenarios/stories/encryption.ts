import type { Story } from '../systemDesignStories'

// Envelope encryption with Vault Transit behind TLS 1.3. A browser posts x records through Envoy (TLS 1.3 only; a
// client that tops out at TLS 1.2 is refused with a protocol_version alert) to the records API. One data key serves y
// consecutive records, so the API calls transit/datakey ceil(x / y) times, encrypts each record locally with
// AES-256-GCM and stores ciphertext plus wrapped key in PostgreSQL. A read unwraps its data key with transit/decrypt;
// after the rotation to v4 a job rewraps an old v3 key; backups copy ciphertext only. Same numbers as the lesson text
// (tools/rollout/encryption.py).
const NEW = 4
const OLD = 3
const rec = (i: number) => `rec-${1001 + i}`

const story: Story = {
  flows: [
    {
      hops: ['browser', 'edge'],
      color: 'sync',
      times: () => 1,
      tag: 'TLS 1.3',
      back: true,
      backColor: 'hit',
      backTag: 'Finished',
      log: { node: 'edge', line: () => `downstream TLS handshake ok: TLSv1.3 TLS_AES_128_GCM_SHA256 X25519 sni=records.example.com` },
    },
    {
      // An old client with no version in common.
      hops: ['browser', 'edge'],
      color: 'miss',
      times: () => 1,
      tag: 'TLS 1.2',
      dropAt: 1,
      dropTag: 'alert 70',
      log: { node: 'edge', line: () => `downstream TLS handshake failed: UNSUPPORTED_PROTOCOL (client max TLSv1.2), sent alert protocol_version`, tone: 'warn' },
    },
    {
      hops: ['browser', 'edge', 'app'],
      color: 'request',
      times: (r) => r.x,
      tag: 'POST',
      back: true,
      backColor: 'hit',
      backTag: '201',
      log: { node: 'edge', line: (_r, i) => `"POST /v1/records HTTP/2" 201 id=${rec(i)} tls=TLSv1.3 upstream=records-api:8443 (mTLS)` },
    },
    {
      // One data key per y records.
      hops: ['app', 'kms'],
      color: 'sync',
      times: (r) => r.value,
      tag: 'datakey',
      back: true,
      backColor: 'hit',
      backTag: `vault:v${NEW}`,
      log: { node: 'kms', line: (r, i) => `write transit/datakey/plaintext/records -> key_version=${NEW} (data key ${i + 1} of ${r.value}, for ${Math.min(r.y, r.x - i * r.y)} records)` },
    },
    {
      hops: ['app', 'db'],
      color: 'request',
      times: (r) => r.x,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'db', line: (r, i) => `INSERT INTO records (id, ciphertext, wrapped_dek) VALUES ('${rec(i)}', <bytea>, 'vault:v${NEW}:...') -- data key ${Math.floor(i / r.y) + 1}` },
    },
    {
      hops: ['app', 'kms'],
      color: 'request',
      times: () => 1,
      tag: 'decrypt',
      back: true,
      backColor: 'hit',
      backTag: 'data key',
      log: { node: 'app', line: () => `GET /v1/records/rec-1001: unwrap via transit/decrypt/records, AES-256-GCM tag ok, 33 bytes` },
    },
    {
      hops: ['app', 'kms'],
      color: 'sync',
      times: () => 1,
      tag: `rewrap v${OLD}`,
      back: true,
      backColor: 'hit',
      backTag: `v${NEW}`,
      log: { node: 'kms', line: () => `write transit/rewrap/records ciphertext=vault:v${OLD}:8Qd2... -> vault:v${NEW}:Lw0a... (0 records re-encrypted)` },
    },
    {
      hops: ['db', 'backup'],
      color: 'sync',
      times: () => 1,
      tag: 'backup',
      log: { node: 'backup', line: (r) => `pgbackrest --stanza=records --type=incr backup: ${r.x} new rows, ciphertext and wrapped keys only` },
    },
  ],
  readings: [
    { node: 'browser', label: 'Requests', value: (r) => r.x },
    { node: 'edge', label: 'TLS version', value: () => 1.3 },
    { node: 'app', label: 'Data keys', value: (r) => r.value },
    { node: 'kms', label: 'Key version', value: () => NEW },
    { node: 'db', label: 'Rows', value: (r) => r.x },
    { node: 'backup', label: 'Readable rows', value: () => 0 },
  ],
  config: {
    node: 'kms',
    path: 'vault read transit/keys/records',
    text: (r) => [
      `type                     aes256-gcm96`,
      `latest_version           ${NEW}`,
      `min_decryption_version   ${OLD}`,
      `auto_rotate_period       2160h   # 90 days`,
      `exportable               false`,
      `# ${r.x} records, ${r.y} per data key -> ${r.value} data keys`,
      `# rotation: ${r.value} rewraps, 0 records re-encrypted`,
    ].join('\n'),
  },
}

export default story
