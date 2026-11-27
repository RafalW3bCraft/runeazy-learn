import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, RateMeter, clock, every, num, p } from '../types'

/**
 * Object storage and large uploads: the shop's sellers upload product photos and videos into the bucket
 * `shop-media` of a Ceph cluster: a RADOS Gateway (the S3 API and the bucket index) in front of five storage nodes.
 * Buyers see the photos through a CDN.
 *
 * Uploads: a seller starts one every 2 s (UPLOAD_RATE), of "File size" MB. Through the app server, every byte goes
 * browser → app → gateway, and all such uploads share the app server's 100 MB/s link (fair share). With a
 * presigned URL the app server only signs (a tiny request) and the browser sends straight to the gateway. One
 * connection carries 10 MB/s (CONN); a multipart upload sends up to 4 parts at once (PARALLEL), each its own PUT
 * with a short start (PART_RTT), after an initiate request, and ends with a complete request.
 *
 * Failures: the seller's connection drops on average once every DROP_MB megabytes sent. A plain PUT then starts the
 * whole file again; a multipart upload sends only the part it was on again. Everything thrown away is "re-sent".
 * A PUT, or a part, is tried at most TRIES times; then the browser gives up. Changing how the page uploads (path,
 * multipart, part size, durability) reloads the page: uploads in progress start again with the new setting.
 *
 * Durability: 3 replicas (size 3, min_size 2: three full copies, any one can be read) or erasure coding 3+2
 * (five shards of a third of the object each, any three rebuild it, min_size 4). A write needs at least min_size
 * live nodes, or the gateway refuses it. Objects already stored are not moved when a node goes down (the stage does
 * not model Ceph's recovery), so "Objects readable" shows what the scheme survives. An object is read while one
 * copy, or any three shards, are up, as MinIO does; real Ceph is stricter and also pauses reads of a placement
 * group below min_size (the content says so). Changing durability rewrites the bucket in the new pool at once.
 *
 * Views: 3 a second through the CDN, most of them for 20 popular product photos. The CDN keeps an object 60 s;
 * a miss goes to the gateway, which reads one copy, or three shards.
 */
const OSDS = ['osd1', 'osd2', 'osd3', 'osd4', 'osd5']
const IP = (n: number) => `10.0.3.${11 + n}`
const [UPLOAD_RATE, CONN, PARALLEL, DROP_MB, APP_CAP] = [0.5, 10, 4, 200, 100]
const [PART_RTT, INIT_RTT, BACKOFF, TRIES, CHUNK] = [0.15, 0.3, 1, 4, 25]
const [VIEWS, CDN_TTL, PAGE_MS, SEEDS, POPULAR, KEEP] = [3, 60, 30, 200, 20, 300]
const FAST = 2.5

type Mode = 'replica3' | 'ec32'
const SCHEME: Record<Mode, { width: number; need: number; min: number; k: number }> = {
  replica3: { width: 3, need: 1, min: 2, k: 1 },
  ec32: { width: 5, need: 3, min: 4, k: 3 },
}

interface Obj { id: number; key: string; size: number; mode: Mode; nodes: number[] }
interface Up {
  id: number; key: string; size: number; start: number; app: boolean; multi: boolean; partMB: number; parts: number
  next: number; done: number; sent: number; tries: number; mode: Mode; nodes: number[]; phase: 'sign' | 'send' | 'complete'
  wait: number; uploadId: string
}
interface Tx { up: Up; part: number; bytes: number; done: number; wait: number; tries: number; chunk: number; again: boolean }
interface S {
  acc: { t: number }; views: { t: number }; seq: number; reqs: number; mode: string; scheme: Mode | ''
  objects: Obj[]; fresh: Obj[]; ups: Up[]; txs: Tx[]; cdn: Map<number, number>; hits: boolean[]
  took: { t: number; s: number }[]; gaveUp: number; wasDown: boolean[]
  bytes: { app: [number, number][]; resent: [number, number][] }; tickApp: number
  m: Record<'presign' | 's3' | 'refused' | 'origin' | 'failedViews', RateMeter>; writes: RateMeter[]
}
type Ctx = SimContext

const live = (ctx: Ctx) => OSDS.map((_, i) => i).filter((i) => !ctx.failed.has(OSDS[i]))
const modeOf = (params: Params) => p(params, 'durability', 'replica3') as Mode
const settings = (params: Params) => `${p(params, 'path', 'app')}|${p(params, 'multipart', false)}|${p(params, 'part', 16)}|${modeOf(params)}`
const readable = (o: Obj, ctx: Ctx) => o.nodes.filter((n) => !ctx.failed.has(OSDS[n])).length >= SCHEME[o.mode].need
const sum = (xs: [number, number][], now: number, window: number) => xs.filter(([t]) => now - t <= window).reduce((a, [, b]) => a + b, 0) / window
const hex = (ctx: Ctx, n: number) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(ctx.rand() * 16)]).join('')
const seller = (id: number) => `203.0.113.${(id % 200) + 20}`
const stamp = (t: number) => `17/Nov/2026:${clock(t)} +0000`

function shuffle(ctx: Ctx, xs: number[]) {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
/** CRUSH, roughly: the copies or shards of an object go to different nodes, chosen among those up. */
const place = (ctx: Ctx, mode: Mode, nodes: number[]) => shuffle(ctx, nodes).slice(0, SCHEME[mode].width)

/** The bucket as it stands: 160 product photos of 4 MB and 40 videos of 120 MB, written while every node was up. */
function seed(s: S, ctx: Ctx, mode: Mode) {
  s.scheme = mode
  s.fresh = []
  s.objects = Array.from({ length: SEEDS }, (_, id) => {
    const photo = id < 160
    return { id, key: `products/${4000 + id}/${photo ? 'photo-1.jpg' : 'video.mp4'}`, size: photo ? 4 : 120, mode, nodes: place(ctx, mode, [0, 1, 2, 3, 4]) }
  })
  s.cdn.clear()
}

/** The path one upload's bytes take to the gateway. */
const hopsOf = (up: Up) => (up.app ? ['browser', 'app', 'gw'] : ['browser', 'gw'])

function refuse(s: S, ctx: Ctx, key: string, app: boolean) {
  s.m.refused.mark(ctx.time)
  const up = live(ctx).length
  ctx.log('gw', `req ${++s.reqs} 0.002s s3:put_obj ${key}: pg 7.${hex(ctx, 2)} is inactive, only ${up} of ${SCHEME[modeOf(ctx.params)].width} placements up (min_size ${SCHEME[modeOf(ctx.params)].min}): 503 Service Unavailable`, 'err')
  ctx.emit({ hops: app ? ['browser', 'app', 'gw'] : ['browser', 'gw'], color: COLORS.error, speed: FAST, dropAt: app ? 2 : 1 })
}

/** A seller picks a file and the page starts uploading it, the way the controls say. */
function start(s: S, ctx: Ctx, from?: Pick<Up, 'id' | 'key' | 'size' | 'start'>) {
  const id = from?.id ?? 4417 + s.seq++
  const size = from?.size ?? p(ctx.params, 'size', 100)
  const key = from?.key ?? `products/${id}/${size >= 50 ? 'video.mp4' : 'photo-1.jpg'}`
  const app = p(ctx.params, 'path', 'app') === 'app'
  const mode = modeOf(ctx.params)
  const up = live(ctx)
  if (up.length < SCHEME[mode].min) return refuse(s, ctx, key, app)
  const multi = p(ctx.params, 'multipart', false) && size > 5
  const partMB = p(ctx.params, 'part', 16)
  const u: Up = {
    id, key, size, start: from?.start ?? ctx.time, app, multi, partMB, parts: multi ? Math.ceil(size / partMB) : 1, next: 0, done: 0, sent: 0, tries: 0,
    mode, nodes: place(ctx, mode, up), phase: 'sign', wait: !app || multi ? INIT_RTT : 0, uploadId: `2~${hex(ctx, 24)}`,
  }
  s.ups.push(u)
  if (!app) {
    // POST /api/uploads: the app server checks the seller may upload, and signs the URL (or, for multipart, starts the upload and signs the parts).
    s.m.presign.mark(ctx.time)
    ctx.emit({ hops: ['browser', 'app'], color: COLORS.request, speed: FAST, back: true, backColor: COLORS.hit })
    ctx.log('app', `POST /api/uploads 200 4 ms product=${id} size=${size}MB ${multi ? `multipart parts=${u.parts}` : 'single PUT'}`, 'info')
  }
  if (multi) {
    s.m.s3.mark(ctx.time)
    ctx.emit({ hops: app ? ['app', 'gw'] : ['app', 'gw'], color: COLORS.request, speed: FAST, back: true, backColor: COLORS.hit })
  }
}

/** Open as many PUTs as the upload may have at once: one for a plain upload, up to four parts for multipart. */
function spawn(s: S, ctx: Ctx, up: Up) {
  const open = s.txs.filter((t) => t.up === up).length
  for (let k = open; k < (up.multi ? PARALLEL : 1) && up.next < up.parts; k++) {
    const part = up.next++
    const bytes = up.multi ? Math.min(up.partMB, up.size - part * up.partMB) : up.size
    // Presigned multipart: the browser asks the app server for each part's signed URL.
    if (up.multi && !up.app) s.m.presign.mark(ctx.time)
    s.txs.push({ up, part, bytes, done: 0, wait: up.multi ? PART_RTT : 0, tries: 0, chunk: 0, again: false })
  }
}

/** A part (or the whole object) has reached the gateway, which writes it to its copies or shards. */
function stored(s: S, ctx: Ctx, tx: Tx) {
  const up = tx.up
  s.m.s3.mark(ctx.time)
  up.done++
  for (const n of up.nodes) {
    if (ctx.failed.has(OSDS[n])) continue
    s.writes[n].mark(ctx.time)
    ctx.emit({ hops: ['gw', OSDS[n]], color: COLORS.sync, speed: FAST })
  }
  if (up.done < up.parts) return spawn(s, ctx, up)
  if (up.multi) {
    // CompleteMultipartUpload: the gateway stitches the parts into one object, listed under one key.
    up.phase = 'complete'
    up.wait = INIT_RTT
    s.m.s3.mark(ctx.time)
    return
  }
  finish(s, ctx, up)
}

function finish(s: S, ctx: Ctx, up: Up) {
  s.ups = s.ups.filter((u) => u !== up)
  const nodes = up.nodes.filter((n) => !ctx.failed.has(OSDS[n]))
  if (nodes.length < SCHEME[up.mode].min) return refuse(s, ctx, up.key, up.app)
  const took = ctx.time - up.start
  s.took.push({ t: ctx.time, s: took })
  if (s.took.length > 40) s.took.shift()
  if (up.mode === s.scheme) {
    s.fresh.push({ id: up.id, key: up.key, size: up.size, mode: up.mode, nodes })
    if (s.fresh.length > KEEP) s.fresh.shift()
  }
  const req = up.multi ? `POST /shop-media/${up.key}?uploadId=${up.uploadId.slice(0, 10)}` : `PUT /shop-media/${up.key}`
  ctx.log('gw', `beast: ${seller(up.id)} - shop-sellers [${stamp(ctx.time)}] "${req} HTTP/1.1" 200 ${up.multi ? 0 : up.size * 1048576} - "${up.app ? 'aws-sdk-js/3.645.0' : 'Mozilla/5.0'}" - latency=${took.toFixed(3)}s`, 'info')
  if (up.app) ctx.log('app', `PUT /api/products/${up.id}/media 201 ${Math.round(took * 1000)} ms (${up.size} MB proxied to s3.shop.example.com)`, took > 30 ? 'warn' : 'info')
  ctx.emit({ hops: up.app ? ['gw', 'app', 'browser'] : ['gw', 'browser'], color: COLORS.hit, speed: FAST, reply: true })
}

/** The seller's connection dropped in the middle of a PUT: what it had sent is thrown away and sent again. */
function drop(s: S, ctx: Ctx, tx: Tx) {
  const up = tx.up
  s.bytes.resent.push([ctx.time, tx.done])
  ctx.log('gw', `req ${++s.reqs} ${(tx.done / CONN).toFixed(3)}s s3:put_obj ${up.key}${up.multi ? ` part ${tx.part + 1}` : ''}: ERROR: client_io->read() returned err=-104 (Connection reset by peer) after ${Math.round(tx.done)} MB`, 'err')
  ctx.emit({ hops: up.app ? ['browser', 'app'] : ['browser', 'gw'], color: COLORS.error, speed: FAST, dropAt: 1 })
  const tries = up.multi ? ++tx.tries : ++up.tries
  if (tries >= TRIES) {
    // The page shows "Upload failed". A multipart upload left like this keeps its parts until it is aborted.
    s.gaveUp++
    s.ups = s.ups.filter((u) => u !== up)
    s.txs = s.txs.filter((t) => t.up !== up)
    ctx.log('app', `upload of ${up.key} given up after ${tries} tries${up.multi ? `, ${up.done} of ${up.parts} parts left on the gateway` : ''}`, 'err')
    return
  }
  Object.assign(tx, { done: 0, chunk: 0, wait: BACKOFF, again: true })
}

function view(s: S, ctx: Ctx) {
  const pool = ctx.rand() < 0.7 || !s.fresh.length ? s.objects.slice(0, POPULAR) : ctx.rand() < 0.5 ? s.fresh : s.objects
  const o = pool[Math.floor(ctx.rand() * pool.length)]
  const hit = (s.cdn.get(o.id) ?? -1) > ctx.time
  s.hits.push(hit)
  if (s.hits.length > 40) s.hits.shift()
  if (hit) return ctx.emit({ hops: ['browser', 'cdn'], color: COLORS.request, speed: FAST, back: true, backColor: COLORS.hit })
  s.m.origin.mark(ctx.time)
  s.m.s3.mark(ctx.time)
  const up = o.nodes.filter((n) => !ctx.failed.has(OSDS[n]))
  if (up.length < SCHEME[o.mode].need) {
    s.m.failedViews.mark(ctx.time)
    ctx.log('gw', `beast: 10.0.2.40 - cdn [${stamp(ctx.time)}] "GET /shop-media/${o.key} HTTP/1.1" 503 - - "CloudFront" - ${o.mode === 'ec32' ? `${up.length} of 5 shards up, 3 needed` : 'no copy up'}`, 'err')
    return ctx.emit({ hops: ['browser', 'cdn', 'gw'], color: COLORS.request, speed: FAST, dropAt: 2 })
  }
  s.cdn.set(o.id, ctx.time + CDN_TTL)
  // Three replicas: the primary copy answers. Erasure coding: three shards are read and decoded.
  const reads = o.mode === 'ec32' ? up.slice(0, 3) : up.slice(0, 1)
  ctx.emit({ hops: ['browser', 'cdn', 'gw', OSDS[reads[0]]], color: COLORS.miss, speed: FAST, back: true, backColor: COLORS.hit })
  for (const n of reads.slice(1)) ctx.emit({ hops: ['gw', OSDS[n]], color: COLORS.miss, speed: FAST, delay: 0.8, back: true, backColor: COLORS.hit })
}

function cephConf(ctx: Ctx) {
  const mode = modeOf(ctx.params)
  return [
    '[global]',
    'fsid = 4b6c1e2a-9f3d-4c8e-a1d7-5e2f0c9b7a31',
    'mon_host = 10.0.3.2,10.0.3.3,10.0.3.4',
    mode === 'replica3' ? 'osd_pool_default_size = 3          # three full copies' : '# pool default.rgw.buckets.data is erasure coded:',
    mode === 'replica3' ? 'osd_pool_default_min_size = 2      # writes need two copies up' : '#   ceph osd erasure-code-profile set shop-ec \\',
    ...(mode === 'ec32' ? ['#     k=3 m=2 plugin=jerasure crush-failure-domain=host', '#   min_size = k+1 = 4: writes need four shards up'] : []),
    'osd_crush_chooseleaf_type = 1      # copies and shards on different hosts',
    '',
    '[client.rgw.gw1]',
    'rgw_frontends = beast ssl_port=443 ssl_certificate=/etc/ceph/s3.pem',
    'rgw_dns_name = s3.shop.example.com',
    'rgw_multipart_min_part_size = 5242880   # 5 MiB, as in S3',
    'rgw_lc_debug_interval = -1',
  ].join('\n')
}

function uploadsConf(ctx: Ctx) {
  const multi = p(ctx.params, 'multipart', false)
  return [
    '// /srv/shop/config/uploads.js: how the seller page uploads media',
    'module.exports = {',
    `  path: '${p(ctx.params, 'path', 'app') === 'app' ? 'proxy' : 'presigned'}',${p(ctx.params, 'path', 'app') === 'app' ? '        // browser -> this server -> S3' : '    // browser -> S3, this server only signs'}`,
    "  endpoint: 'https://s3.shop.example.com',",
    "  bucket: 'shop-media',",
    '  presignExpiresSeconds: 900,',
    `  multipart: ${multi},`,
    `  partSizeMB: ${p(ctx.params, 'part', 16)},${multi ? '' : '          // unused while multipart is off'}`,
    `  parallelParts: ${PARALLEL},`,
    `  maxTries: ${TRIES},`,
    '}',
  ].join('\n')
}

const LIFECYCLE = `{
  "Rules": [
    {
      "ID": "abort-stuck-uploads",
      "Filter": { "Prefix": "" },
      "Status": "Enabled",
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 7 }
    },
    {
      "ID": "old-originals-to-cold",
      "Filter": { "Prefix": "originals/" },
      "Status": "Enabled",
      "Transitions": [{ "Days": 90, "StorageClass": "COLD" }]
    }
  ]
}`

export const objectStorage: Scenario<S> = {
  init: () => ({
    acc: { t: 0 }, views: { t: 0 }, seq: 0, reqs: 8800, mode: '', scheme: '', objects: [], fresh: [], ups: [], txs: [], cdn: new Map(), hits: [], took: [], gaveUp: 0,
    wasDown: OSDS.map(() => false), bytes: { app: [], resent: [] }, tickApp: 0,
    m: { presign: new RateMeter(), s3: new RateMeter(), refused: new RateMeter(), origin: new RateMeter(), failedViews: new RateMeter() },
    writes: OSDS.map(() => new RateMeter()),
  }),

  tick(s, ctx, dt) {
    const mode = modeOf(ctx.params)
    if (s.scheme !== mode) seed(s, ctx, mode)
    // Changing how the page uploads reloads it: what was on its way starts again under the new setting.
    const now = settings(ctx.params)
    if (s.mode && now !== s.mode) {
      const restart = s.ups
      for (const up of restart) s.bytes.resent.push([ctx.time, up.sent + s.txs.filter((t) => t.up === up).reduce((a, t) => a + t.done, 0)])
      ;[s.ups, s.txs] = [[], []]
      for (const up of restart) start(s, ctx, up)
    }
    s.mode = now

    OSDS.forEach((id, n) => {
      const down = ctx.failed.has(id)
      if (down && !s.wasDown[n]) {
        ctx.log(id, `ceph-osd[2214]: ${clock(ctx.time)} osd.${n + 1} *** Got signal Terminated ***`, 'err')
        const peer = OSDS.findIndex((x) => !ctx.failed.has(x))
        if (peer >= 0) ctx.log(OSDS[peer], `osd.${peer + 1} heartbeat_check: no reply from ${IP(n)}:6802 osd.${n + 1} since ${clock(ctx.time)}`, 'warn')
      }
      if (!down && s.wasDown[n]) ctx.log(id, `osd.${n + 1} state: booting -> active, rejoined the cluster`, 'ok')
      s.wasDown[n] = down
    })

    every(s.acc, UPLOAD_RATE * ctx.traffic, dt, () => start(s, ctx))

    for (const up of [...s.ups]) {
      if (up.phase === 'send') continue
      up.wait -= dt
      if (up.wait > 0) continue
      if (up.phase === 'sign') {
        up.phase = 'send'
        spawn(s, ctx, up)
      } else finish(s, ctx, up)
    }

    // Every PUT through the app server shares its link; a presigned PUT has the seller's connection to itself.
    const viaApp = s.txs.filter((t) => t.up.app && t.wait <= 0).length
    const appRate = viaApp ? Math.min(CONN, APP_CAP / viaApp) : CONN
    let appBytes = 0
    for (const tx of [...s.txs]) {
      if (!s.txs.includes(tx)) continue
      if (tx.wait > 0) {
        tx.wait -= dt
        continue
      }
      const d = Math.min((tx.up.app ? appRate : CONN) * dt, tx.bytes - tx.done)
      if (ctx.rand() < d / DROP_MB) {
        drop(s, ctx, tx)
        continue
      }
      tx.done += d
      tx.chunk += d
      if (tx.up.app) appBytes += d
      if (tx.chunk >= CHUNK || tx.done >= tx.bytes) {
        tx.chunk = 0
        ctx.emit({ hops: hopsOf(tx.up), color: tx.again ? COLORS.miss : COLORS.write, speed: FAST })
      }
      if (tx.done >= tx.bytes) {
        s.txs = s.txs.filter((t) => t !== tx)
        tx.up.sent += tx.bytes
        stored(s, ctx, tx)
      }
    }
    s.bytes.app.push([ctx.time, appBytes])
    s.bytes.app = s.bytes.app.filter(([t]) => ctx.time - t <= 3)
    s.bytes.resent = s.bytes.resent.filter(([t]) => ctx.time - t <= 10)

    every(s.views, VIEWS * ctx.traffic, dt, () => view(s, ctx))
  },

  onCommand(s, id, ctx) {
    if (id === 'upload') {
      const multi = p(ctx.params, 'multipart', false)
      const size = p(ctx.params, 'size', 100)
      if (p(ctx.params, 'path', 'app') === 'app') {
        ctx.print('HTTP/1.1 404 Not Found', 'err')
        ctx.print('{"error":"presigned uploads are off: this shop proxies uploads through PUT /api/products/:id/media"}')
        ctx.print('# Upload path is "Through the app server": set it to presigned to get a signed URL', 'warn')
        return
      }
      const date = `20261117T${clock(ctx.time).replace(/:/g, '')}Z`
      const sign = (q: string) =>
        `https://s3.shop.example.com/shop-media/products/4417/video.mp4?${q}X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=SHOPUPLOADER%2F20261117%2Fdefault%2Fs3%2Faws4_request&X-Amz-Date=${date}&X-Amz-Expires=900&X-Amz-SignedHeaders=host&X-Amz-Signature=${hex(ctx, 64)}`
      ctx.emit({ hops: ['browser', 'app'], color: COLORS.request, speed: FAST, back: true, backColor: COLORS.hit, tag: 'POST /api/uploads', backTag: '200 signed URL' })
      ctx.print('HTTP/1.1 200 OK', 'ok')
      ctx.print('Content-Type: application/json')
      if (!multi) {
        ctx.print(`{"method":"PUT","url":"${sign('')}"}`)
        ctx.print(`# the browser now PUTs all ${size} MB to that URL: the app server never sees the bytes`, 'info')
      } else {
        const id = `2~${hex(ctx, 24)}`
        const parts = Math.ceil(size / p(ctx.params, 'part', 16))
        ctx.print(`{"uploadId":"${id}","partSizeMB":${p(ctx.params, 'part', 16)},"parts":${parts},"urls":[`)
        for (let i = 1; i <= Math.min(2, parts); i++) ctx.print(`  "${sign(`partNumber=${i}&uploadId=${id}&`)}",`)
        ctx.print(`  ... ${Math.max(0, parts - 2)} more ]}`)
        ctx.print('# each part is PUT on its own; when all are in, the app server calls CompleteMultipartUpload', 'info')
      }
    }
    if (id === 'mpu') {
      const ups = s.ups.filter((u) => u.multi)
      if (!ups.length) {
        ctx.print('{\n    "Uploads": []\n}')
        ctx.print(p(ctx.params, 'multipart', false) ? '# none in progress right now' : '# Multipart upload is off: every upload is one PUT', 'info')
        return
      }
      ctx.print('{\n    "Bucket": "shop-media",\n    "Uploads": [')
      for (const u of ups.slice(0, 4)) {
        ctx.print(`        { "UploadId": "${u.uploadId}", "Key": "${u.key}", "Initiated": "2026-11-17T${clock(u.start)}.000Z", "StorageClass": "STANDARD" },`)
        ctx.print(`        # ${u.done} of ${u.parts} parts in, ${s.txs.filter((t) => t.up === u).length} on their way`, 'info')
      }
      if (ups.length > 4) ctx.print(`        ... ${ups.length - 4} more`)
      ctx.print('    ]\n}')
    }
    if (id === 'df') {
      const all = [...s.objects, ...s.fresh]
      const stored = all.reduce((a, o) => a + o.size, 0) / 1024
      const raw = all.reduce((a, o) => a + (o.size * o.nodes.length) / SCHEME[o.mode].k, 0) / 1024
      const up = live(ctx).length
      ctx.print('--- RAW STORAGE ---')
      ctx.print('CLASS     SIZE    AVAIL     USED  RAW USED  %RAW USED')
      ctx.print(`hdd    ${up * 18} TiB  ${(up * 18 - raw / 1024).toFixed(1)} TiB  ${raw.toFixed(1)} GiB  ${raw.toFixed(1)} GiB       ${((100 * raw) / 1024 / Math.max(1, up * 18)).toFixed(2)}`)
      ctx.print('')
      ctx.print('--- POOLS ---')
      ctx.print('POOL                       ID  PGS   STORED  OBJECTS     USED')
      ctx.print(`default.rgw.buckets.data    7  128  ${stored.toFixed(1)} GiB  ${String(all.length).padStart(7)}  ${raw.toFixed(1)} GiB`)
      ctx.print(`# ${(raw / Math.max(stored, 0.001)).toFixed(2)} GB of disk for every GB stored (${modeOf(ctx.params) === 'replica3' ? 'three copies' : '3 data + 2 parity shards'})`, 'info')
    }
    if (id === 'tree') {
      ctx.print('ID   CLASS  WEIGHT    TYPE NAME        STATUS  REWEIGHT')
      ctx.print('-1          90.95000  root default')
      OSDS.forEach((n, i) => {
        ctx.print(`-${i + 3}          18.19000      host stor${i + 1}`)
        ctx.print(` ${i + 1}    hdd  18.19000          osd.${i + 1}   ${ctx.failed.has(n) ? 'down' : '  up'}   1.00000`, ctx.failed.has(n) ? 'err' : 'info')
      })
    }
    if (id === 'cdn') {
      const o = s.objects[0]
      const until = s.cdn.get(o.id) ?? -1
      const hit = until > ctx.time
      const ok = hit || readable(o, ctx)
      ctx.emit({ hops: hit ? ['browser', 'cdn'] : ['browser', 'cdn', 'gw'], color: COLORS.request, speed: FAST, back: ok, backColor: COLORS.hit, dropAt: ok ? undefined : 2, tag: 'GET photo-1.jpg', backTag: hit ? '200 · HIT' : '200 · MISS', dropTag: '503' })
      if (!hit && ok) s.cdn.set(o.id, ctx.time + CDN_TTL)
      ctx.print(ok ? 'HTTP/2 200' : 'HTTP/2 503', ok ? 'ok' : 'err')
      ctx.print(`content-type: image/jpeg\ncontent-length: 4194304\netag: "9b2cf535f27731c974343645a3985328"`)
      ctx.print(`cache-control: public, max-age=${CDN_TTL}\nx-cache: ${hit ? 'Hit' : ok ? 'Miss' : 'Error'} from cdn.shop.example.com${hit ? `\nage: ${Math.max(0, Math.round(CDN_TTL - (until - ctx.time)))}` : ''}`)
    }
  },

  stats(s, ctx) {
    const recent = s.took.filter((x) => ctx.time - x.t <= 30)
    const took = recent.length ? recent.reduce((a, x) => a + x.s, 0) / recent.length : 0
    const app = sum(s.bytes.app, ctx.time, 3)
    const used = Math.min(1, app / APP_CAP)
    const page = Math.round(PAGE_MS / (1 - Math.min(used, 0.95)))
    const resent = sum(s.bytes.resent, ctx.time, 10)
    const all = [...s.objects, ...s.fresh]
    const ok = all.length ? Math.round((100 * all.filter((o) => readable(o, ctx)).length) / all.length) : 100
    const stored = all.reduce((a, o) => a + o.size, 0)
    const raw = all.reduce((a, o) => a + (o.size * o.nodes.length) / SCHEME[o.mode].k, 0)
    const hit = s.hits.length ? Math.round((100 * s.hits.filter(Boolean).length) / s.hits.length) : 0
    const rate = (k: keyof S['m']) => s.m[k].rate(ctx.time)
    const perSec = (node: string, label: string, n: number, bad = false): Stat => ({ node, label, value: num(n), num: n, tone: bad && n > 0 ? 'bad' : undefined })
    return [
      { node: 'browser', label: 'Upload time', value: recent.length ? `${num(took)} s` : '–', num: Math.round(took * 10) / 10, tone: took > 60 ? 'bad' : undefined },
      { node: 'browser', label: 'Uploads in progress', value: String(s.ups.length), num: s.ups.length },
      { node: 'browser', label: 'Re-sent / s', value: `${Math.round(resent)} MB`, num: Math.round(resent), tone: resent > 50 ? 'bad' : undefined },
      { node: 'browser', label: 'Uploads given up', value: String(s.gaveUp), num: s.gaveUp, tone: s.gaveUp > 0 ? 'bad' : undefined },
      perSec('browser', 'Failed views / s', rate('failedViews'), true),
      { node: 'app', label: 'Upload traffic', value: `${Math.round(app)} MB/s`, num: Math.round(app) },
      { node: 'app', label: 'Link used', value: `${Math.round(used * 100)}%`, num: Math.round(used * 100), tone: used > 0.8 ? 'bad' : 'good' },
      { node: 'app', label: 'Page time', value: `${page} ms`, num: page, tone: page > 150 ? 'bad' : undefined },
      perSec('app', 'Presign requests / s', rate('presign')),
      perSec('gw', 'S3 requests / s', rate('s3')),
      perSec('gw', 'Uploads refused / s', rate('refused'), true),
      { node: 'gw', label: 'Objects readable', value: `${ok}%`, num: ok, tone: ok < 100 ? 'bad' : 'good' },
      { node: 'gw', label: 'Raw per GB stored', value: `${(raw / Math.max(stored, 1)).toFixed(2)} GB`, num: Math.round((100 * raw) / Math.max(stored, 1)) / 100 },
      { node: 'cdn', label: 'Hit ratio', value: s.hits.length ? `${hit}%` : '–', num: hit },
      perSec('cdn', 'Origin fetches / s', rate('origin')),
      ...OSDS.flatMap((id, n): Stat[] => {
        const gb = all.reduce((a, o) => a + (o.nodes.includes(n) ? o.size / SCHEME[o.mode].k : 0), 0) / 1024
        return [
          { node: id, label: 'Disk used', value: `${gb.toFixed(1)} GB`, num: Math.round(gb * 10) / 10, tone: ctx.failed.has(id) ? 'bad' : undefined },
          perSec(id, 'Shard writes / s', s.writes[n].rate(ctx.time)),
        ]
      }),
    ]
  },

  config: (_s, ctx) => [
    { node: 'gw', path: '/etc/ceph/ceph.conf', text: cephConf(ctx) },
    { node: 'gw', path: '/srv/shop/infra/s3/lifecycle.json', text: LIFECYCLE },
    { node: 'app', path: '/srv/shop/config/uploads.js', text: uploadsConf(ctx) },
  ],
}
