import type { Story } from '../systemDesignStories'

// The phone backs up x new photos (4032 x 3024 HEIC). Each original is stored untouched and gets a row; one more
// upload is a re-send of an old photo, refused by the unique (owner, checksum) index. Each new photo gets a metadata
// job, then a thumbnail job that writes y sizes (360p WebP, 1440p JPEG, full-size JPEG). Workers run 3 jobs at once.
// The same names as the lesson text (tools/rollout/design-photo-sharing.py).
const SIZES = ['360p webp', '1440p jpeg', '3024p jpeg']
const DIMS = ['480x360', '1920x1440', '4032x3024']
const CONCURRENCY = 3
const name = (i: number) => `IMG_${4120 + (i % 12)}.HEIC`
const asset = (i: number) => `a${String(7 + (i % 12)).padStart(2, '0')}`

const story: Story = {
  flows: [
    {
      hops: ['phone', 'api', 'store'],
      color: 'request',
      times: (r) => r.x,
      tag: (_r, i) => name(i),
      back: true,
      backColor: 'hit',
      backTag: '201 created',
      log: { node: 'store', line: (_r, i) => `PUT originals/42/${asset(i)}.heic  200 OK  (12.2 MP, untouched)` },
    },
    {
      hops: ['api', 'db'],
      color: 'request',
      times: (r) => r.x,
      tag: 'INSERT asset',
      log: { node: 'db', line: (_r, i) => `INSERT INTO assets (id, owner_id, checksum) VALUES ('${asset(i)}', 42, '\\x...'); -- INSERT 0 1` },
    },
    {
      // A photo the server already has: same bytes, same SHA-1, refused by the unique index.
      hops: ['phone', 'api', 'db'],
      color: 'request',
      times: () => 1,
      tag: 'IMG_4093 again',
      back: true,
      backColor: 'miss',
      backTag: 'duplicate',
      log: { node: 'api', line: () => `POST /api/assets 200 {"id":"a03","status":"duplicate"} (unique owner+checksum)`, tone: 'warn' },
    },
    {
      hops: ['api', 'queue'],
      color: 'sync',
      times: (r) => r.x,
      tag: 'job: metadata',
    },
    {
      hops: ['queue', 'worker'],
      color: 'sync',
      times: (r) => r.x,
      tag: (_r, i) => `thumbnails ${asset(i)}`,
      log: { node: 'queue', line: (r, i) => `thumbnails: active ${Math.min(CONCURRENCY, r.x - i)}/${CONCURRENCY}  waiting ${Math.max(0, r.x - i - 1)}` },
    },
    {
      // Every size of every new photo: x * y files.
      hops: ['worker', 'store'],
      color: 'sync',
      times: (r) => r.value,
      tag: (r, i) => SIZES[i % r.y],
      log: { node: 'worker', line: (r, i) => `${asset(Math.floor(i / r.y))} ${SIZES[i % r.y]} ${DIMS[i % r.y]} written` },
    },
    {
      hops: ['worker', 'db'],
      color: 'sync',
      times: (r) => r.x,
      tag: 'UPDATE paths',
    },
    {
      // The timeline asks for thumbnails, never the originals.
      hops: ['phone', 'api', 'store'],
      color: 'request',
      times: (r) => Math.min(r.x, 3),
      tag: 'GET thumbnail',
      back: true,
      backColor: 'hit',
      backTag: '360p webp',
    },
  ],
  readings: [
    { node: 'phone', label: 'Photos uploaded', value: (r) => r.x },
    { node: 'api', label: 'Duplicates refused', value: () => 1 },
    { node: 'db', label: 'Rows written', value: (r) => r.x },
    { node: 'queue', label: 'Thumbnail waves', value: (r) => Math.ceil(r.x / CONCURRENCY) },
    { node: 'worker', label: 'Derivatives made', value: (r) => r.value },
    { node: 'store', label: 'Files stored', value: (r) => r.x * (1 + r.y) },
  ],
  config: {
    node: 'worker',
    path: '/etc/photos/media.yaml',
    text: (r) => [
      `sizes:                               # by short edge`,
      ...SIZES.slice(0, r.y).map((s) => `  - ${s}`),
      `quality: 80`,
      `jobs: { queue: redis, thumbnail_concurrency: ${CONCURRENCY} }`,
      `upload: { store_original: as_is, dedupe: sha1 per owner }`,
    ].join('\n'),
  },
}

export default story
