import type { Story } from '../systemDesignStories'

// Pastes are written as a body object plus a row; readers open x pastes made one a minute, read 30 seconds after the
// newest. Pastes younger than the expiry come from the cache; older ones get 404 from the expiry check, and the
// sweeper deletes their rows and bodies afterwards.
// The same ids as the lesson text (tools/rollout/design-pastebin.py).
const IDS = ['QWRIlPaH', 'dILXX0SK', '0l8UHWIF', 'Grc7fzNs', 'kMXMQcZj', 'U3x6Oh4t', 'p3mjWV0a', 'thogM6HR', '1TBQjA9X', 'IYwJig0A', '3i5UHsuX', 'AUbpK83y']
const id = (i: number) => IDS[i % IDS.length]
const served = (r: { x: number; value: number }) => r.x - r.value
const clock = (m: number) => `12:${String(m).padStart(2, '0')}`

const story: Story = {
  flows: [
    {
      hops: ['browser', 'api', 'blobs'],
      color: 'request',
      times: () => 1,
      tag: 'new paste',
      back: true,
      backColor: 'hit',
      backTag: (r) => `201 /p/${id(r.x)}`,
      log: { node: 'blobs', line: (r) => `PUT /pastes/${id(r.x)}  200 OK  (body stored)` },
    },
    {
      hops: ['api', 'meta'],
      color: 'request',
      times: () => 1,
      tag: 'INSERT row',
      log: { node: 'meta', line: (r) => `INSERT INTO pastes (id, expires_at) VALUES ('${id(r.x)}', now() + '${r.y} min'); -- INSERT 0 1` },
    },
    {
      // The newest pastes: younger than the expiry, answered from the cache.
      hops: ['browser', 'api', 'cache'],
      color: 'request',
      times: served,
      tag: (r, i) => `GET /p/${id(r.x - 1 - i)}`,
      back: true,
      backColor: 'hit',
      backTag: 'paste text',
      log: { node: 'cache', line: (r, i) => `GET paste:${id(r.x - 1 - i)}  -> hit, TTL ${(r.y - i) * 60 - 30}s` },
    },
    {
      // The oldest pastes: past expires_at, refused even though the row is still there.
      hops: ['browser', 'api', 'meta'],
      color: 'request',
      times: (r) => r.value,
      tag: (_r, i) => `GET /p/${id(i)}`,
      back: true,
      backColor: 'miss',
      backTag: '404: expired',
      log: { node: 'api', line: (r, i) => `GET /p/${id(i)} 404 expired_at=${clock(i + r.y)} now=${clock(r.x - 1)}:30`, tone: 'warn' },
    },
    {
      hops: ['sweeper', 'meta'],
      color: 'sync',
      times: (r) => r.value,
      tag: 'DELETE expired',
      log: { node: 'sweeper', line: (_r, i) => `DELETE FROM pastes WHERE expires_at <= now() ... RETURNING id; -- ${id(i)}` },
    },
    {
      hops: ['sweeper', 'blobs'],
      color: 'sync',
      times: (r) => r.value,
      tag: 'delete body',
    },
  ],
  readings: [
    { node: 'browser', label: 'Pastes opened', value: (r) => r.x },
    { node: 'cache', label: 'Pastes served', value: served },
    { node: 'api', label: 'Pastes expired', value: (r) => r.value },
    { node: 'sweeper', label: 'Rows deleted', value: (r) => r.value },
  ],
  config: {
    node: 'api',
    path: '/etc/paste/paste.yaml',
    text: (r) => [
      `id: { alphabet: base62, length: 8 }   # 62^8 ids, primary key`,
      `max_size: 10MiB                      # 413 above this`,
      `expiry_minutes: ${r.y}`,
      `cache_ttl: min(time_left, 1h)         # never outlives the paste`,
      `on_read: 404 if expires_at <= now()`,
      `sweeper: { every: 60s, batch: 500 }`,
    ].join('\n'),
  },
}

export default story
