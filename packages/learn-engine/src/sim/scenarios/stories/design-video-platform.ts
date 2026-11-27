import type { Story } from '../systemDesignStories'

// PeerTube with remote runners. x creators upload 1080p originals through the resumable endpoint; the instance has y
// resolutions enabled (1080p down to 144p), so the server creates x * y HLS jobs. A runner runs 2 at a time and posts
// each fragmented MP4 back; the server moves it to object storage. Viewers read byte ranges through an edge cache:
// the first request for a range misses and goes to the bucket, the next 3 hit. Same numbers as the lesson text
// (tools/rollout/design-video-platform.py).
const RES = [1080, 720, 480, 360, 240, 144]
const CONC = 2
const VIEWS = 4
const UUID = '9c1f4e2a'
const res = (r: { y: number }, i: number) => RES[i % r.y]
const video = (r: { y: number }, i: number) => Math.floor(i / r.y) + 1

const story: Story = {
  flows: [
    {
      hops: ['uploader', 'api'],
      color: 'request',
      times: (r) => r.x,
      tag: (_r, i) => `upload v${i + 1}`,
      back: true,
      backColor: 'hit',
      backTag: '200 video',
      log: { node: 'api', line: (_r, i) => `POST /api/v1/videos/upload-resumable 200 video=v${i + 1} 1920x1080` },
    },
    {
      // One HLS job per resolution per video, run by the runner and posted back on success.
      hops: ['api', 'runner'],
      color: 'request',
      times: (r) => r.value,
      tag: (r, i) => `${res(r, i)}p hls`,
      back: true,
      backColor: 'hit',
      backTag: (r, i) => `${res(r, i)}p done`,
      log: { node: 'runner', line: (r, i) => `vod-hls-transcoding v${video(r, i)} ${res(r, i)}p: ffmpeg done, POST /api/v1/runners/jobs/.../success` },
    },
    {
      hops: ['api', 'storage'],
      color: 'sync',
      times: (r) => r.value,
      tag: (r, i) => `${res(r, i)}p.mp4`,
      log: { node: 'storage', line: (r, i) => `PUT streaming-playlists/hls/${UUID}/${UUID}-${res(r, i)}-fragmented.mp4 200` },
    },
    {
      // The first viewer of a range: the edge has nothing yet and fetches it from the bucket.
      hops: ['viewer', 'edge', 'storage'],
      color: 'request',
      times: () => 1,
      tag: 'GET 720p range',
      back: true,
      backColor: 'miss',
      backTag: 'MISS',
      log: { node: 'edge', line: () => `MISS GET /hls/${UUID}/${UUID}-720-fragmented.mp4 Range: bytes=0-1048575`, tone: 'warn' },
    },
    {
      hops: ['viewer', 'edge'],
      color: 'request',
      times: () => VIEWS - 1,
      tag: 'GET 720p range',
      back: true,
      backColor: 'hit',
      backTag: 'HIT',
      log: { node: 'edge', line: () => `HIT  GET /hls/${UUID}/${UUID}-720-fragmented.mp4 Range: bytes=0-1048575` },
    },
  ],
  readings: [
    { node: 'uploader', label: 'Videos uploaded', value: (r) => r.x },
    { node: 'api', label: 'Transcoding jobs', value: (r) => r.value },
    { node: 'runner', label: 'Runner waves', value: (r) => Math.ceil(r.value / CONC) },
    { node: 'storage', label: 'Renditions stored', value: (r) => r.value },
    { node: 'edge', label: 'Edge hits', value: () => VIEWS - 1 },
  ],
  config: {
    node: 'api',
    path: 'config/production.yaml (excerpt)',
    text: (r) => [
      `transcoding:`,
      `  enabled: true`,
      `  remote_runners:`,
      `    enabled: true          # the server never runs ffmpeg itself`,
      `  hls:`,
      `    enabled: true`,
      `  resolutions:             # ${r.y} enabled, never above the source`,
      ...RES.slice(0, r.y).map((p) => `    ${p}p: true`),
    ].join('\n'),
  },
}

export default story
