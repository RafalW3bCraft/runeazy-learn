import type { Params } from '../../types'
import type { Scenario, SimContext, Stat } from '../types'
import { COLORS, every, p } from '../types'

export const WEB_DELIVERY_TOPICS = ['serialization', 'graphql', 'grpc-protobuf', 'webhooks', 'async-apis', 'oauth-oidc', 'edge-compute', 'video-streaming'] as const
export type WebDeliveryTopic = typeof WEB_DELIVERY_TOPICS[number]

/** Unsigned base-128 varint, for the nonnegative integers accepted by the lab. */
export function encodeVarint(value: number): number[] {
  const bytes: number[] = []
  let remaining = value
  do {
    const low = remaining % 128
    remaining = Math.floor(remaining / 128)
    bytes.push(low + (remaining ? 128 : 0))
  } while (remaining)
  return bytes
}

/** One field called values, encoded as JSON, packed repeated uint32, or Avro array<long>. */
export function serializeValues(count: number, value: number, format: string): Uint8Array {
  const values = Array.from({ length: count }, () => value)
  if (format === 'json') return new TextEncoder().encode(JSON.stringify({ values }))
  const payload = values.flatMap((item) => encodeVarint(format === 'avro' ? item * 2 : item))
  if (format === 'avro') return new Uint8Array([...encodeVarint(count * 2), ...payload, 0])
  return new Uint8Array([10, ...encodeVarint(payload.length), ...payload])
}

/** Avro records on Kafka carry the Confluent framing: a magic byte 0 and a 4-byte schema id before the payload. */
export const SCHEMA_ID = 7
export function serializationRecord(count: number, value: number, format: string) {
  const payload = serializeValues(count, value, format).length
  const header = format === 'avro' ? 5 : 0
  return { payload, header, record: payload + header }
}
const FORMAT_NAME: Record<string, string> = { json: 'JSON', protobuf: 'Protobuf', avro: 'Avro' }
const SCHEMA_FILE: Record<string, { path: string; text: string }> = {
  json: { path: '/srv/api/latency-sample.json', text: '{"values":[150,150,150,150]}\n// no schema: field names travel in every message' },
  protobuf: { path: '/srv/api/proto/latency.proto', text: 'syntax = "proto3";\npackage metrics.v1;\n\nmessage LatencySamples {\n  repeated uint32 values = 1; // packed by default\n}' },
  avro: { path: '/srv/api/avro/latency.avsc', text: '{\n  "type": "record",\n  "name": "LatencySamples",\n  "namespace": "metrics.v1",\n  "fields": [\n    { "name": "values", "type": { "type": "array", "items": "long" } }\n  ]\n}' },
}

export function graphqlResolution(users: number, batched: boolean) {
  const records = Array.from({ length: users }, (_, id) => ({ id, authorId: `author-${id}` }))
  const authorKeys = [...new Set(records.map((record) => record.authorId))]
  return { trips: 1 + (batched ? Number(authorKeys.length > 0) : records.length), authorKeys }
}

export function rpcDelivery(messages: number, workMs: number, deadlineMs: number, streaming: boolean) {
  const completed = Math.min(messages, Math.floor(deadlineMs / workMs))
  return { delivered: streaming ? completed : completed === messages ? messages : 0, status: completed < messages ? 'DEADLINE_EXCEEDED' : 'OK' }
}

export function webhookEffects(deliveries: number, deduplicate: boolean, validSignature: boolean) {
  const seen = new Set<string>()
  let effects = 0
  for (let attempt = 0; attempt < deliveries; attempt++) {
    const eventId = 'delivery-42'
    if (!validSignature || (deduplicate && seen.has(eventId))) continue
    seen.add(eventId)
    effects++
  }
  return effects
}

/** The HLS ladder in Mbps, and the segment length Apple's HLS authoring guidance targets. */
export const VIDEO_LADDER = [0.5, 1, 2, 4, 8], SEGMENT_SECONDS = 6
/**
 * One 6-second segment fetched with `buffer` seconds of video already buffered. A pinned rendition is fetched whatever
 * the network; adaptive bitrate picks the highest rung that fits in 80% of the measured speed. Playback stalls for
 * however long the download outlasts the buffer.
 */
export function videoSegment(bandwidth: number, requested: number, adaptive: boolean, buffer: number) {
  const bitrate = adaptive ? VIDEO_LADDER.filter((rate) => rate <= bandwidth * 0.8).at(-1) ?? VIDEO_LADDER[0] : requested
  const download = SEGMENT_SECONDS * bitrate / bandwidth
  return { bitrate, download, stall: Math.max(0, download - buffer) }
}

/**
 * One export job polled at the server's Retry-After interval, counted from the 202. The poll at or after the job's
 * end sees it finished: ceil(duration / interval) polls, all but the last answered "running".
 */
export function asyncPolls(duration: number, retryAfter: number) {
  const polls = Math.ceil(duration / retryAfter)
  return { polls, running: polls - 1, seenAt: polls * retryAfter, lag: polls * retryAfter - duration }
}
/** Seconds from the POST to the 202 leaving the API (an INSERT round trip first). Polls are counted from here. */
export const ASYNC_ACCEPT = 4

/** ID token checks in the order OpenID Connect Core 3.1.3.7 lists them: iss, then aud, then nonce. The first failure ends the login. */
export function idTokenCheck(issuer: boolean, audience: boolean, nonce: boolean) {
  const failed = !issuer ? 'iss' : !audience ? 'aud' : !nonce ? 'nonce' : null
  return { accepted: failed === null, failed }
}
const OIDC_ISSUER = 'https://sso.example.com/realms/shop'
const OIDC_ERROR: Record<string, string> = {
  iss: `oidc: id token issued by a different provider, expected "${OIDC_ISSUER}" got "https://sso.example.com/realms/test"`,
  aud: 'oidc: expected audience "shop-web" got ["admin-console"]',
  nonce: 'login rejected: id token nonce does not match the session nonce',
}

/**
 * One request to a Cloudflare Worker that reads a flag from Workers KV (local) and makes `calls` sequential database
 * queries. At the edge each query crosses the edge-to-database round trip; with Smart Placement the Worker runs next
 * to the database, so the request crosses it once and each query costs about 2 ms. 5 ms is the shopper's round trip
 * to the nearby data centre.
 */
export const EDGE_NEAR_MS = 5, EDGE_LOCAL_QUERY_MS = 2
export function edgeLatency(atEdge: boolean, calls: number, distance: number) {
  return atEdge ? { ms: EDGE_NEAR_MS + calls * distance, longHops: calls } : { ms: EDGE_NEAR_MS + distance + calls * EDGE_LOCAL_QUERY_MS, longHops: 1 }
}

export function webDeliveryReading(topic: WebDeliveryTopic, params: Params) {
  switch (topic) {
    case 'serialization': {
      const format = p(params, 'format', 'json')
      const bytes = serializeValues(p(params, 'count', 4), p(params, 'value', 150), format)
      return { label: 'Wire bytes', value: bytes.length, detail: `${format}: ${bytes.length} bytes`, blocked: false }
    }
    case 'graphql': {
      const result = graphqlResolution(p(params, 'users', 4), p(params, 'batch', false))
      return { label: 'Database round trips', value: result.trips, detail: p(params, 'batch', false) ? '1 users + 1 author batch' : '1 users + N author queries', blocked: false }
    }
    case 'grpc-protobuf': {
      const result = rpcDelivery(p(params, 'messages', 4), p(params, 'work', 80), p(params, 'deadline', 250), p(params, 'stream', false))
      return { label: 'Delivered items', value: result.delivered, detail: result.status, blocked: result.status !== 'OK' }
    }
    case 'webhooks': {
      const valid = p(params, 'signature', true)
      return { label: 'Business effects', value: webhookEffects(p(params, 'deliveries', 3), p(params, 'dedupe', false), valid), detail: valid ? 'Repeated event delivery-42' : 'Invalid signature rejected', blocked: !valid }
    }
    case 'async-apis': {
      const job = asyncPolls(p(params, 'duration', 6), p(params, 'poll', 2))
      return { label: 'Status polls', value: job.polls, detail: `Result seen at ${job.seenAt}s`, blocked: false }
    }
    case 'oauth-oidc': {
      const check = idTokenCheck(p(params, 'issuer', true), p(params, 'audience', true), p(params, 'nonce', true))
      return { label: 'Accepted sign-ins', value: check.accepted ? 1 : 0, detail: check.accepted ? 'iss, aud and nonce match' : `${check.failed} mismatch`, blocked: !check.accepted }
    }
    case 'edge-compute': {
      const run = edgeLatency(p(params, 'edge', true), p(params, 'calls', 1), p(params, 'distance', 80))
      return { label: 'Response latency', value: run.ms, detail: `${run.longHops} long round trip${run.longHops === 1 ? '' : 's'}`, blocked: false }
    }
    case 'video-streaming': {
      const segment = videoSegment(p(params, 'bandwidth', 2), Number(p(params, 'bitrate', '4')), p(params, 'adaptive', false), p(params, 'buffer', 6))
      return { label: 'Rebuffer seconds', value: segment.stall, detail: `${segment.bitrate} Mbps; ${segment.download.toFixed(2)}s download`, blocked: segment.stall > 0 }
    }
  }
}

/**
 * One Kafka record a tick: the API server encodes a batch of latency samples and produces it; the metrics consumer
 * fetches and decodes it. With Avro the writer registers its schema once and the reader fetches it once by id.
 */
function serializationTick(k: number, ctx: SimContext) {
  const format = p(ctx.params, 'format', 'json'), count = p(ctx.params, 'count', 4)
  const size = serializationRecord(count, p(ctx.params, 'value', 150), format)
  const offset = 1040 + k
  const avro = format === 'avro'
  if (avro && k === 0) {
    ctx.emit({ hops: ['producer', 'registry'], color: COLORS.sync, tag: 'register schema', back: true, backColor: COLORS.sync, backTag: `id ${SCHEMA_ID}` })
    ctx.log('registry', `POST /subjects/latency-samples-value/versions 200 {"id":${SCHEMA_ID}}`, 'info')
  }
  const start = avro && k === 0 ? 2.4 : 0
  ctx.emit({ hops: ['producer', 'broker'], color: COLORS.request, tag: `${size.record} B ${FORMAT_NAME[format] ?? format}`, delay: start })
  ctx.emit({ hops: ['broker', 'consumer'], color: COLORS.request, tag: `offset ${offset}`, delay: start + 1.7 })
  ctx.log('producer', `produced topic=latency-samples partition=0 offset=${offset} value_bytes=${size.record}`, 'info')
  if (avro && k === 0) {
    ctx.emit({ hops: ['consumer', 'registry'], color: COLORS.miss, tag: `GET schema ${SCHEMA_ID}`, back: true, backColor: COLORS.hit, backTag: 'schema 7', delay: start + 3.4 })
    ctx.log('consumer', `offset=${offset} schema id ${SCHEMA_ID} not cached: GET /schemas/ids/${SCHEMA_ID}`, 'warn')
  } else {
    ctx.log('consumer', `offset=${offset} decoded ${count} values from ${size.payload} B${avro ? ` (schema ${SCHEMA_ID} cached)` : ''}`, 'ok')
  }
}

/**
 * One GraphQL request for a list of posts with their authors. Without batching, the author resolver runs one query per
 * post (the N+1 problem); with DataLoader the resolver calls are collected in one tick and sent as one query.
 * Returns the seconds until the next request.
 */
function graphqlCycle(k: number, ctx: SimContext) {
  const posts = p(ctx.params, 'users', 4), batched = p(ctx.params, 'batch', false)
  const ids = Array.from({ length: posts }, (_, i) => i + 1)
  const queries = graphqlResolution(posts, batched).trips
  ctx.emit({ hops: ['app', 'server'], color: COLORS.request, tag: 'POST /graphql' })
  ctx.emit({ hops: ['server', 'db'], color: COLORS.request, tag: `SELECT posts LIMIT ${posts}`, back: true, backColor: COLORS.hit, backTag: `${posts} rows`, delay: 1.4 })
  ctx.log('db', `LOG:  statement: SELECT id, title, author_id FROM posts ORDER BY id DESC LIMIT ${posts}`, 'info')
  let done: number
  if (!batched) {
    ids.forEach((_, i) => ctx.emit({ hops: ['server', 'db'], color: COLORS.miss, delay: 5 + i * 0.18, back: true, backColor: COLORS.hit, ...(i === 0 ? { tag: `SELECT author \u00d7${posts}` } : {}) }))
    for (const id of ids.slice(0, 3)) ctx.log('db', `LOG:  statement: SELECT id, name FROM authors WHERE id = ${id}`, 'warn')
    if (posts > 3) ctx.log('db', `... ${posts - 3} more queries like it, one per post`, 'warn')
    done = 5 + posts * 0.18 + 3.7
  } else {
    ids.forEach((_, i) => ctx.emit({ hops: ['server', 'loader'], color: COLORS.sync, delay: 5 + i * 0.08, ...(i === 0 ? { tag: `load() \u00d7${posts}` } : {}) }))
    ctx.emit({ hops: ['loader', 'db'], color: COLORS.request, delay: 6.6 + posts * 0.08, tag: `id = ANY(${posts} ids)`, back: true, backColor: COLORS.hit, backTag: `${posts} authors` })
    ctx.log('loader', `batch of ${posts} keys collected in one tick: [${ids.join(',')}]`, 'info')
    ctx.log('db', `LOG:  statement: SELECT id, name FROM authors WHERE id = ANY('{${ids.join(',')}}')`, 'ok')
    done = 6.6 + posts * 0.08 + 3
  }
  ctx.emit({ hops: ['server', 'app'], color: COLORS.hit, tag: '200 data', delay: done })
  ctx.log('server', `POST /graphql op=PostsWithAuthors 200 sql_queries=${queries} request=${k + 1}`, batched ? 'ok' : 'warn')
  return done + 2.2
}

/** Database queries the inventory service starts before it finishes or its context is cancelled at the deadline. */
export function grpcQueriesStarted(messages: number, workMs: number, deadlineMs: number) {
  return Math.min(messages, Math.ceil(deadlineMs / workMs))
}

/**
 * One CheckStock call from checkout to inventory through Envoy. The server looks up each item (one query per item);
 * a streaming call sends each stock level as soon as it is ready, a unary call sends one response at the end. At the
 * deadline the client gives up with DEADLINE_EXCEEDED and cancels the stream. Not to scale: one item is one second.
 */
function grpcCycle(k: number, ctx: SimContext) {
  const messages = p(ctx.params, 'messages', 4), work = p(ctx.params, 'work', 80), deadline = p(ctx.params, 'deadline', 250), streaming = p(ctx.params, 'stream', false)
  const result = rpcDelivery(messages, work, deadline, streaming)
  const exceeded = result.status !== 'OK'
  const arrive = 2.4, item = 1.1
  const finished = Math.min(messages, Math.floor(deadline / work))
  const started = grpcQueriesStarted(messages, work, deadline)
  const cutoff = arrive + (deadline / work) * item
  ctx.emit({ hops: ['client', 'proxy', 'server'], color: COLORS.request, tag: `CheckStock ${deadline}ms` })
  for (let i = 0; i < started; i++) {
    const cancelled = i >= finished
    ctx.emit({ hops: ['server', 'db'], color: cancelled ? COLORS.miss : COLORS.request, delay: arrive + i * item, speed: 2.6, ...(i === 0 ? { tag: `item ${i + 1}` } : {}),
      ...(cancelled ? { dropAt: 1, dropTag: 'canceled' } : { back: true, backColor: COLORS.hit }) })
    if (streaming && !cancelled) ctx.emit({ hops: ['server', 'proxy', 'client'], color: COLORS.hit, tag: `item ${i + 1}`, delay: arrive + (i + 1) * item })
  }
  if (exceeded) {
    ctx.emit({ hops: ['client', 'proxy', 'server'], color: COLORS.error, tag: 'cancel', delay: cutoff })
    ctx.log('client', `rpc error: code = DeadlineExceeded desc = context deadline exceeded (${result.delivered} of ${messages} items received)`, 'err')
    ctx.log('server', `CheckStock: context canceled after ${finished} of ${messages} items`, 'warn')
    ctx.log('db', `ERROR:  canceling statement due to user request`, 'warn')
  } else {
    ctx.emit({ hops: ['server', 'proxy', 'client'], color: COLORS.hit, tag: streaming ? 'OK' : `${messages} items, OK`, delay: arrive + messages * item })
    ctx.log('client', `CheckStock OK: ${messages} items in ${messages * work} ms (deadline ${deadline} ms)`, 'ok')
  }
  ctx.log('proxy', `"POST /inventory.v1.InventoryService/CheckStock HTTP/2" 200 grpc-status=${exceeded ? 4 : 0} call=${k + 1}`, exceeded ? 'warn' : 'info')
  return (exceeded ? cutoff + 2.6 : arrive + messages * item + 2.6) + 1.2
}

/**
 * One Stripe event (checkout.session.completed for order 1042) delivered `deliveries` times, as Stripe does when it
 * gets no 2xx in time. The endpoint verifies the Stripe-Signature header, optionally records the event id in
 * PostgreSQL (INSERT ... ON CONFLICT DO NOTHING), enqueues the fulfilment job and answers 200 at once.
 */
function webhookCycle(k: number, ctx: SimContext) {
  const deliveries = p(ctx.params, 'deliveries', 3), dedupe = p(ctx.params, 'dedupe', false), valid = p(ctx.params, 'signature', true)
  const order = 1042 + k, event = `evt_${(0x1a2b + k * 7919).toString(36)}`
  const gap = 3.4
  for (let attempt = 0; attempt < deliveries; attempt++) {
    const at = attempt * gap
    const tag = attempt === 0 ? event : `${event} again`
    if (!valid) {
      ctx.emit({ hops: ['stripe', 'receiver'], color: COLORS.request, tag, delay: at, dropAt: 1, dropTag: '400 bad signature' })
      continue
    }
    ctx.emit({ hops: ['stripe', 'receiver'], color: COLORS.request, tag, delay: at })
    const seen = dedupe && attempt > 0
    let next = at + 1.3
    if (dedupe) {
      ctx.emit({ hops: ['receiver', 'dedupe'], color: COLORS.request, delay: next, back: true, backColor: seen ? COLORS.miss : COLORS.hit, backTag: seen ? 'INSERT 0 0' : 'INSERT 0 1' })
      next += 2.4
    }
    if (!seen) {
      ctx.emit({ hops: ['receiver', 'queue', 'worker'], color: attempt > 0 ? COLORS.miss : COLORS.request, delay: next, tag: attempt > 0 ? `ship ${order} again` : `ship ${order}` })
    }
    ctx.emit({ hops: ['receiver', 'stripe'], color: COLORS.hit, tag: '200', delay: next })
  }
  if (!valid) {
    ctx.log('receiver', `POST /webhooks/stripe 400 signature verification failed (${deliveries} attempts)`, 'err')
  } else {
    ctx.log('receiver', `POST /webhooks/stripe 200 ${event} checkout.session.completed attempts=${deliveries}`, 'info')
    if (dedupe) {
      ctx.log('dedupe', `INSERT INTO processed_events VALUES ('${event}') ON CONFLICT DO NOTHING -> INSERT 0 1`, 'ok')
      if (deliveries > 1) ctx.log('dedupe', `${deliveries - 1} more deliveries of ${event} -> INSERT 0 0, skipped`, 'info')
    }
    const shipments = webhookEffects(deliveries, dedupe, valid)
    ctx.log('worker', `order ${order}: ${shipments} shipment${shipments === 1 ? '' : 's'} created${shipments > 1 ? ' (duplicates!)' : ''}`, shipments > 1 ? 'warn' : 'ok')
  }
  return deliveries * gap + 3.5
}

/**
 * One report export, Azure-style asynchronous request-reply: POST /exports inserts a queued job row, publishes the job
 * and answers 202 with Location and Retry-After. The client polls GET /jobs/{id} every Retry-After seconds; the API
 * answers 200 "running" until the worker has stored the file and marked the row succeeded, then 303 to the file.
 * Job seconds are real seconds, counted from the 202; the hops themselves are not to scale.
 */
function asyncCycle(k: number, ctx: SimContext) {
  const duration = p(ctx.params, 'duration', 6), every = p(ctx.params, 'poll', 2)
  const job = asyncPolls(duration, every), id = 42 + k, A = ASYNC_ACCEPT
  ctx.emit({ hops: ['client', 'api'], color: COLORS.request, tag: 'POST /exports' })
  ctx.emit({ hops: ['api', 'jobs'], color: COLORS.request, tag: 'INSERT queued', back: true, backColor: COLORS.hit, backTag: `id ${id}`, delay: 1.3 })
  ctx.emit({ hops: ['api', 'client'], color: COLORS.hit, tag: `202 /jobs/${id}`, reply: true, delay: A })
  ctx.emit({ hops: ['api', 'queue', 'worker'], color: COLORS.request, tag: `job ${id}`, speed: 2, delay: A })
  ctx.emit({ hops: ['worker', 'jobs'], color: COLORS.sync, tag: 'running', speed: 2, delay: A + 1.4 })
  ctx.emit({ hops: ['worker', 'results'], color: COLORS.request, tag: `PUT ${id}.csv`, speed: 2, delay: A + duration - 1.3 })
  ctx.emit({ hops: ['worker', 'jobs'], color: COLORS.sync, tag: 'succeeded', speed: 2, delay: A + duration })
  for (let i = 1; i <= job.polls; i++) {
    const done = i === job.polls
    ctx.emit({ hops: ['client', 'api', 'jobs'], color: COLORS.request, back: true, backColor: done ? COLORS.hit : COLORS.miss,
      ...(i === 1 || done ? { tag: `GET /jobs/${id}` } : {}), backTag: done ? '303 See Other' : '200 running', delay: A + i * every })
  }
  const fetch = A + job.seenAt + 5.4
  ctx.emit({ hops: ['client', 'results'], color: COLORS.request, tag: `GET ${id}.csv`, back: true, backColor: COLORS.hit, backTag: '200 4.2 MB', speed: 2, delay: fetch })
  ctx.log('api', `POST /exports 202 Location: /jobs/${id} Retry-After: ${every}`, 'info')
  ctx.log('worker', `Task exports.build[${id}] succeeded in ${duration.toFixed(1)}s`, 'ok')
  if (job.running > 0) ctx.log('api', `GET /jobs/${id} 200 {"status":"running"} \u00d7${job.running}`, job.running > 3 ? 'warn' : 'info')
  ctx.log('api', `GET /jobs/${id} 303 See Other (poll ${job.polls}, ${job.seenAt}s after 202)`, 'ok')
  ctx.log('results', `PUT /exports/${id}.csv 200, then GET via presigned URL 200`, 'info')
  return fetch + 4.2 + 2
}

/**
 * One sign-in with Keycloak: authorization code flow with PKCE. The web app redirects the browser to Keycloak, the
 * browser comes back with a code, the app exchanges code and verifier for tokens and checks the ID token's claims.
 * Accepted: a session goes into Redis and the app calls the orders service with the access token, which checks it
 * against Keycloak's signing keys (fetched once, then cached). A failed claim check ends the login with 401.
 */
function oauthCycle(k: number, ctx: SimContext) {
  const check = idTokenCheck(p(ctx.params, 'issuer', true), p(ctx.params, 'audience', true), p(ctx.params, 'nonce', true))
  ctx.emit({ hops: ['browser', 'app'], color: COLORS.request, tag: 'GET /login' })
  ctx.emit({ hops: ['app', 'browser'], color: COLORS.sync, tag: '302 to Keycloak', reply: true, delay: 1.5 })
  ctx.emit({ hops: ['browser', 'keycloak'], color: COLORS.request, tag: 'GET /auth', delay: 3 })
  ctx.emit({ hops: ['keycloak', 'browser'], color: COLORS.sync, tag: '302 ?code=', reply: true, delay: 6.4 })
  ctx.emit({ hops: ['browser', 'app'], color: COLORS.request, tag: 'GET /callback', delay: 9.4 })
  ctx.emit({ hops: ['app', 'keycloak'], color: COLORS.request, tag: 'POST /token', back: true, backColor: COLORS.hit, backTag: 'id_token', delay: 10.9 })
  ctx.log('keycloak', `type=LOGIN realm=shop clientId=shop-web login=${k + 1}`, 'info')
  ctx.log('keycloak', 'type=CODE_TO_TOKEN realm=shop clientId=shop-web pkce=S256', 'info')
  const checked = 15.6
  if (!check.accepted) {
    ctx.emit({ hops: ['app', 'browser'], color: COLORS.error, tag: `401 bad ${check.failed}`, reply: true, delay: checked })
    ctx.log('app', OIDC_ERROR[check.failed!], 'err')
    return checked + 4
  }
  ctx.emit({ hops: ['app', 'sessions'], color: COLORS.request, tag: 'SET session', back: true, backColor: COLORS.hit, backTag: 'OK', delay: checked })
  ctx.emit({ hops: ['app', 'browser'], color: COLORS.hit, tag: 'Set-Cookie', reply: true, delay: checked + 2.4 })
  ctx.emit({ hops: ['app', 'orders'], color: COLORS.request, tag: 'Bearer eyJ…', delay: checked + 2.4 })
  const answered = checked + (k === 0 ? 8 : 4.3)
  if (k === 0) ctx.emit({ hops: ['orders', 'keycloak'], color: COLORS.miss, tag: 'GET /certs', back: true, backColor: COLORS.hit, backTag: 'JWKS', delay: checked + 4.3 })
  ctx.emit({ hops: ['orders', 'app'], color: COLORS.hit, tag: '200 orders', reply: true, delay: answered })
  ctx.log('app', 'id token ok: iss=' + OIDC_ISSUER + ' aud=shop-web nonce ok; session created', 'ok')
  ctx.log('orders', k === 0 ? 'kid "rs-2026-11" not cached: GET /realms/shop/protocol/openid-connect/certs' : 'access token verified with cached key rs-2026-11; GET /orders 200', k === 0 ? 'warn' : 'ok')
  return answered + 3.5
}

/**
 * One page request through a Cloudflare Worker. It always reads a feature flag from Workers KV in the same data
 * centre. At the edge it then runs each database query across the long link to the database; placed near the data
 * (Smart Placement) the request crosses that link once and the queries are short local hops.
 */
function edgeCycle(k: number, ctx: SimContext) {
  const atEdge = p(ctx.params, 'edge', true), calls = p(ctx.params, 'calls', 1), distance = p(ctx.params, 'distance', 80)
  const run = edgeLatency(atEdge, calls, distance)
  ctx.emit({ hops: ['shopper', 'edge'], color: COLORS.request, tag: 'GET /account' })
  ctx.emit({ hops: ['edge', 'flags'], color: COLORS.request, speed: 2, back: true, backColor: COLORS.hit, ...(k === 0 ? { backTag: 'KV hit' } : {}), delay: 1.4 })
  let t = 3.8
  if (atEdge) {
    for (let i = 0; i < calls; i++) {
      ctx.emit({ hops: ['edge', 'db'], color: COLORS.miss, tag: `query ${i + 1}`, back: true, backColor: COLORS.miss, backTag: `+${distance} ms`, speed: 1.4, delay: t })
      t += 4.2
    }
  } else {
    ctx.emit({ hops: ['edge', 'near'], color: COLORS.miss, tag: `+${distance} ms`, speed: 1.4, delay: t })
    t += 3.1
    for (let i = 0; i < calls; i++) {
      ctx.emit({ hops: ['near', 'db'], color: COLORS.request, ...(i === 0 ? { tag: `${calls} queries` } : {}), back: true, backColor: COLORS.hit, speed: 3, delay: t })
      t += 1.6
    }
    ctx.emit({ hops: ['near', 'edge'], color: COLORS.hit, reply: true, speed: 1.4, delay: t })
    t += 3.1
  }
  ctx.emit({ hops: ['edge', 'shopper'], color: COLORS.hit, tag: `200 in ${run.ms} ms`, reply: true, delay: t })
  ctx.log('edge', `GET /account 200 colo=${atEdge ? 'LHR' : 'IAD (smart placement)'} queries=${calls} wall=${run.ms}ms`, run.ms > 200 ? 'warn' : 'ok')
  if (calls > 0) ctx.log('db', `${calls} quer${calls === 1 ? 'y' : 'ies'} from ${atEdge ? `London, ${distance} ms away each` : 'the same region, about 2 ms each'}`, atEdge && calls > 1 ? 'warn' : 'info')
  else ctx.log('flags', 'answered from KV and cache in the same data centre: no database call', 'ok')
  return t + 3.2
}

/**
 * One segment of an HLS video. The first time round the player fetches the master playlist and the edge cache misses
 * and fills from the origin; after that segments are cache hits. The segment's trip back to the player takes half its
 * real download time, so a slow download is visibly slow. A download that outlasts the buffer stalls playback.
 */
function videoCycle(k: number, ctx: SimContext) {
  const bandwidth = p(ctx.params, 'bandwidth', 2), buffer = p(ctx.params, 'buffer', 6)
  const seg = videoSegment(bandwidth, Number(p(ctx.params, 'bitrate', '4')), p(ctx.params, 'adaptive', false), buffer)
  const kbps = seg.bitrate * 1000, n = k + 1, file = `${kbps}k/seg_${String(n).padStart(5, '0')}.m4s`
  const megabytes = (SEGMENT_SECONDS * seg.bitrate / 8).toFixed(2)
  let t = 0
  if (k === 0) {
    ctx.emit({ hops: ['encoder', 'storage'], color: COLORS.sync, tag: '5 renditions' })
    ctx.emit({ hops: ['player', 'cdn'], color: COLORS.request, tag: 'master.m3u8', back: true, backColor: COLORS.hit, backTag: '5 renditions' })
    t = 3
  }
  ctx.emit({ hops: ['player', 'cdn'], color: COLORS.request, tag: `GET ${kbps}k seg ${n}`, delay: t })
  let start = t + 1.3
  if (k === 0) {
    ctx.emit({ hops: ['cdn', 'origin', 'storage'], color: COLORS.miss, tag: 'MISS', back: true, backColor: COLORS.hit, backTag: 'fill', delay: start })
    start += 6
  }
  const travel = Math.min(9, Math.max(0.6, seg.download / 2))
  const stalled = seg.stall > 0
  ctx.emit({ hops: ['cdn', 'player'], color: stalled ? COLORS.miss : COLORS.hit, tag: `${megabytes} MB`, reply: true, speed: 1.25 / travel, delay: start })
  ctx.log('cdn', `"GET /v/1042/${file} HTTP/2" 200 ${Math.round(Number(megabytes) * 1e6)} cache=${k === 0 ? 'MISS' : 'HIT'}`, 'info')
  ctx.log('player', `level ${VIDEO_LADDER.indexOf(seg.bitrate)} (${kbps} kbps) seg ${n} loaded in ${seg.download.toFixed(1)}s, buffer ${buffer}s` + (stalled ? `: stalled ${seg.stall.toFixed(1)}s` : ''), stalled ? 'warn' : 'ok')
  return start + travel + Math.max(0.8, (SEGMENT_SECONDS - seg.download) / 2) + 0.6
}

interface State { timer: { t: number }; elapsed: number; signature: string; emitted: number; next: number; cycleAt: number }
export function webDeliveryScenario(topic: WebDeliveryTopic): Scenario<State> {
  return {
    init: () => ({ timer: { t: 0 }, elapsed: 0, signature: '', emitted: 0, next: 0, cycleAt: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) {
        state.signature = signature
        state.elapsed = 0
        state.emitted = 0
        state.timer.t = 0
        state.next = 0
      }
      state.elapsed += dt
      if (topic === 'graphql' || topic === 'grpc-protobuf' || topic === 'webhooks' || topic === 'async-apis' || topic === 'oauth-oidc' || topic === 'edge-compute' || topic === 'video-streaming') {
        if (state.elapsed >= state.next) {
          state.cycleAt = state.elapsed
          state.next = state.elapsed + (topic === 'graphql' ? graphqlCycle : topic === 'webhooks' ? webhookCycle : topic === 'async-apis' ? asyncCycle : topic === 'oauth-oidc' ? oauthCycle : topic === 'edge-compute' ? edgeCycle : topic === 'video-streaming' ? videoCycle : grpcCycle)(state.emitted++, ctx)
        }
        return
      }
      every(state.timer, ctx.traffic * 0.6, dt, () => {
        serializationTick(state.emitted, ctx)
        state.emitted++
      })
    },
    config(_state, ctx) {
      if (topic === 'webhooks') {
        return [{ node: 'receiver', path: 'webhooks/stripe.go', text: 'event, err := webhook.ConstructEvent(body,\n    r.Header.Get("Stripe-Signature"), endpointSecret)\nif err != nil {\n    w.WriteHeader(http.StatusBadRequest) // 400\n    return\n}' + (p(ctx.params, 'dedupe', false) ? '\ntag, _ := db.Exec(ctx, `INSERT INTO processed_events (event_id)\n    VALUES ($1) ON CONFLICT DO NOTHING`, event.ID)\nif tag.RowsAffected() == 0 {\n    w.WriteHeader(http.StatusOK) // seen: just acknowledge\n    return\n}' : '') + '\nqueue.Publish("fulfil", event.ID)\nw.WriteHeader(http.StatusOK)' }]
      }
      if (topic === 'grpc-protobuf') {
        const stream = p(ctx.params, 'stream', false)
        return [{ node: 'server', path: 'proto/inventory/v1/inventory.proto', text: `syntax = "proto3";\npackage inventory.v1;\n\nservice InventoryService {\n  rpc CheckStock(CheckStockRequest)\n      returns (${stream ? 'stream StockLevel' : 'CheckStockResponse'});\n}\n\nmessage CheckStockRequest {\n  repeated uint32 item_ids = 1;\n}\nmessage StockLevel {\n  uint32 item_id = 1;\n  int32 available = 2;\n}${stream ? '' : '\nmessage CheckStockResponse {\n  repeated StockLevel levels = 1;\n}'}` },
          { node: 'client', path: 'checkout/stock.go', text: `ctx, cancel := context.WithTimeout(ctx,\n    ${p(ctx.params, 'deadline', 250)}*time.Millisecond)\ndefer cancel()\n${stream ? 'stream, err := inv.CheckStock(ctx, req)\n// stream.Recv() until io.EOF or an error' : 'resp, err := inv.CheckStock(ctx, req)\n// all items, or an error and none'}` }]
      }
      if (topic === 'graphql') {
        const posts = p(ctx.params, 'users', 4)
        return [{ node: 'server', path: '/srv/graphql/schema.graphql', text: `type Query {\n  posts(first: Int!): [Post!]!\n}\ntype Post {\n  id: ID!\n  title: String!\n  author: Author!\n}\ntype Author {\n  id: ID!\n  name: String!\n}\n\n# the page sends:\nquery PostsWithAuthors {\n  posts(first: ${posts}) { title author { name } }\n}` }]
      }
      if (topic === 'async-apis') {
        const every = p(ctx.params, 'poll', 2)
        return [{ node: 'api', path: 'exports/handler.go', text: `func create(w http.ResponseWriter, r *http.Request) {\n\tid := jobs.Insert(r.Context(), "queued")\n\tqueue.Publish("exports.build", id)\n\tw.Header().Set("Location", "/jobs/"+id)\n\tw.Header().Set("Retry-After", "${every}")\n\tw.WriteHeader(http.StatusAccepted) // 202\n}\n\nfunc status(w http.ResponseWriter, r *http.Request) {\n\tjob := jobs.Get(r.Context(), r.PathValue("id"))\n\tif job.Status != "succeeded" {\n\t\tw.Header().Set("Retry-After", "${every}")\n\t\tjson.NewEncoder(w).Encode(job) // 200 running\n\t\treturn\n\t}\n\thttp.Redirect(w, r, presign(job.ResultKey),\n\t\thttp.StatusSeeOther) // 303\n}` }]
      }
      if (topic === 'oauth-oidc') {
        return [{ node: 'app', path: 'auth/callback.go', text: 'if r.URL.Query().Get("state") != sess.State {\n\thttp.Error(w, "bad state", http.StatusBadRequest)\n\treturn\n}\ntok, err := oauthCfg.Exchange(ctx, r.URL.Query().Get("code"),\n\toauth2.VerifierOption(sess.PKCEVerifier))\nraw, _ := tok.Extra("id_token").(string)\n// signature (JWKS), iss, aud = "shop-web", exp\nidt, err := provider.Verifier(&oidc.Config{\n\tClientID: "shop-web"}).Verify(ctx, raw)\nif err != nil || idt.Nonce != sess.Nonce {\n\thttp.Error(w, "login failed", http.StatusUnauthorized)\n\treturn\n}' },
          { node: 'keycloak', path: 'GET /realms/shop/.well-known/openid-configuration', text: `{\n  "issuer": "${OIDC_ISSUER}",\n  "authorization_endpoint": ".../protocol/openid-connect/auth",\n  "token_endpoint": ".../protocol/openid-connect/token",\n  "jwks_uri": ".../protocol/openid-connect/certs",\n  "code_challenge_methods_supported": ["plain", "S256"]\n}` }]
      }
      if (topic === 'edge-compute') {
        const calls = p(ctx.params, 'calls', 1)
        const queries = ['users', 'carts', 'orders', 'addresses'].slice(0, calls).map((table, i) => `    const r${i + 1} = await sql\`SELECT * FROM ${table}\n      WHERE user_id = \${uid}\`  // round trip ${i + 1}`)
        return [{ node: 'edge', path: 'wrangler.toml', text: `name = "shop-edge"\nmain = "src/index.ts"\ncompatibility_date = "2026-11-01"\n\n[[kv_namespaces]]\nbinding = "FLAGS"\nid = "8a1f0c…"\n${p(ctx.params, 'edge', true) ? '\n# no [placement]: runs in the data centre\n# closest to each shopper' : '\n[placement]\nmode = "smart"  # run near the database'}` },
          { node: 'edge', path: 'src/index.ts', text: ['export default {', '  async fetch(req, env) {', '    const flags = await env.FLAGS.get("account", "json")', ...queries, '    return render(flags' + (calls ? ', ' + queries.map((_, i) => `r${i + 1}`).join(', ') : '') + ')', '  },', '}'].join('\n') }]
      }
      if (topic === 'video-streaming') {
        const res: Record<number, string> = { 0.5: '640x360', 1: '960x540', 2: '1280x720', 4: '1920x1080', 8: '1920x1080' }
        const seg = videoSegment(p(ctx.params, 'bandwidth', 2), Number(p(ctx.params, 'bitrate', '4')), p(ctx.params, 'adaptive', false), p(ctx.params, 'buffer', 6))
        return [{ node: 'storage', path: '/v/1042/master.m3u8', text: ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-INDEPENDENT-SEGMENTS', ...VIDEO_LADDER.flatMap((rate) => [`#EXT-X-STREAM-INF:BANDWIDTH=${rate * 1100000},AVERAGE-BANDWIDTH=${rate * 1000000},`, `  CODECS="avc1.640028,mp4a.40.2",RESOLUTION=${res[rate]}`, `${rate * 1000}k/index.m3u8`])].join('\n') },
          { node: 'player', path: `/v/1042/${seg.bitrate * 1000}k/index.m3u8`, text: `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:${SEGMENT_SECONDS}\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6.000,\nseg_00001.m4s\n#EXTINF:6.000,\nseg_00002.m4s\n...\n#EXT-X-ENDLIST` }]
      }
      if (topic !== 'serialization') return []
      const format = p(ctx.params, 'format', 'json')
      const bytes = serializeValues(p(ctx.params, 'count', 4), p(ctx.params, 'value', 150), format)
      const framed = format === 'avro' ? [0, 0, 0, 0, SCHEMA_ID, ...bytes] : [...bytes]
      const lines: string[] = []
      for (let offset = 0; offset < framed.length; offset += 16) {
        lines.push(framed.slice(offset, offset + 16).map((value) => value.toString(16).padStart(2, '0')).join(' '))
      }
      return [{ node: 'producer', ...SCHEMA_FILE[format] ?? SCHEMA_FILE.json }, { node: 'broker', path: 'kcat -C -t latency-samples -o -1 -e | xxd', text: lines.join('\n') }]
    },
    stats(state, ctx): Stat[] {
      if (topic === 'serialization') {
        const format = p(ctx.params, 'format', 'json'), count = p(ctx.params, 'count', 4)
        const size = serializationRecord(count, p(ctx.params, 'value', 150), format)
        return [
          { node: 'producer', label: 'Wire bytes', value: String(size.payload), num: size.payload },
          { node: 'broker', label: 'Record value', value: `${size.record} B`, num: size.record },
          { node: 'consumer', label: 'Bytes per value', value: (size.payload / count).toFixed(1), num: size.payload / count },
          { node: 'registry', label: 'Schema fetches', value: format === 'avro' ? '1' : 'none', num: format === 'avro' ? 1 : 0 },
        ]
      }
      if (topic === 'webhooks') {
        const deliveries = p(ctx.params, 'deliveries', 3), dedupe = p(ctx.params, 'dedupe', false), valid = p(ctx.params, 'signature', true)
        const shipments = webhookEffects(deliveries, dedupe, valid)
        return [
          { node: 'worker', label: 'Shipments per order', value: String(shipments), num: shipments, tone: shipments === 1 ? 'good' : 'bad' },
          { node: 'stripe', label: 'Deliveries per event', value: String(deliveries), num: deliveries },
          { node: 'receiver', label: 'Signature', value: valid ? 'valid' : '400', tone: valid ? 'good' : 'bad' },
          { node: 'dedupe', label: 'Duplicates skipped', value: !dedupe ? 'off' : String(valid ? deliveries - 1 : 0), num: dedupe && valid ? deliveries - 1 : 0 },
          { node: 'queue', label: 'Jobs enqueued', value: String(shipments), num: shipments },
        ]
      }
      if (topic === 'grpc-protobuf') {
        const messages = p(ctx.params, 'messages', 4), work = p(ctx.params, 'work', 80), deadline = p(ctx.params, 'deadline', 250)
        const result = rpcDelivery(messages, work, deadline, p(ctx.params, 'stream', false))
        const exceeded = result.status !== 'OK'
        return [
          { node: 'client', label: 'Delivered items', value: String(result.delivered), num: result.delivered, tone: exceeded ? 'bad' : 'good' },
          { node: 'client', label: 'Status', value: result.status, tone: exceeded ? 'bad' : 'good', ...(exceeded ? { failure: 'CheckStock: DEADLINE_EXCEEDED' } : {}) },
          { node: 'proxy', label: 'grpc-timeout', value: `${deadline}m` },
          { node: 'server', label: 'Server work', value: `${messages * work} ms`, num: messages * work },
          { node: 'db', label: 'Queries started', value: `${grpcQueriesStarted(messages, work, deadline)} of ${messages}`, num: grpcQueriesStarted(messages, work, deadline) },
        ]
      }
      if (topic === 'graphql') {
        const posts = p(ctx.params, 'users', 4), batched = p(ctx.params, 'batch', false)
        const trips = graphqlResolution(posts, batched).trips
        return [
          { node: 'db', label: 'Database round trips', value: String(trips), num: trips, tone: trips > 2 ? 'bad' : 'good' },
          { node: 'server', label: 'Author resolver calls', value: String(posts), num: posts },
          { node: 'loader', label: 'Keys per batch', value: batched ? String(posts) : 'off', num: batched ? posts : 0 },
          { node: 'app', label: 'HTTP requests', value: '1', num: 1 },
        ]
      }
      if (topic === 'async-apis') {
        const duration = p(ctx.params, 'duration', 6), every = p(ctx.params, 'poll', 2)
        const job = asyncPolls(duration, every)
        const since = state.elapsed - state.cycleAt - ASYNC_ACCEPT
        const sent = state.emitted >= 2 ? job.polls : Math.max(0, Math.min(job.polls, Math.floor((since + 1e-9) / every)))
        const phase = since < 0 ? 'queued' : since < duration ? 'running' : 'succeeded'
        return [
          { node: 'client', label: 'Status polls', value: String(sent), num: sent },
          { node: 'api', label: 'Answered running', value: `${job.running} of ${job.polls}`, num: job.running, tone: job.running > 3 ? 'bad' : 'neutral' },
          { node: 'jobs', label: 'Job state', value: phase, tone: phase === 'succeeded' ? 'good' : 'neutral' },
          { node: 'worker', label: 'Export takes', value: `${duration} s`, num: duration },
          { node: 'results', label: 'Seen late by', value: `${job.lag} s`, num: job.lag, tone: job.lag > 2 ? 'bad' : 'good' },
        ]
      }
      if (topic === 'oauth-oidc') {
        const check = idTokenCheck(p(ctx.params, 'issuer', true), p(ctx.params, 'audience', true), p(ctx.params, 'nonce', true))
        const ok = check.accepted
        return [
          { node: 'browser', label: 'Accepted sign-ins', value: String(ok ? 1 : 0), num: ok ? 1 : 0, tone: ok ? 'good' : 'bad' },
          { node: 'app', label: 'ID token check', value: ok ? 'passed' : `${check.failed} mismatch`, tone: ok ? 'good' : 'bad', ...(ok ? {} : { failure: `Sign-in rejected: ${check.failed} mismatch` }) },
          { node: 'keycloak', label: 'Access token lifespan', value: '5 min' },
          { node: 'sessions', label: 'Sessions created', value: String(ok ? 1 : 0), num: ok ? 1 : 0 },
          { node: 'orders', label: 'Key fetches', value: ok ? '1' : 'none', num: ok ? 1 : 0 },
        ]
      }
      if (topic === 'edge-compute') {
        const atEdge = p(ctx.params, 'edge', true), calls = p(ctx.params, 'calls', 1), distance = p(ctx.params, 'distance', 80)
        const run = edgeLatency(atEdge, calls, distance)
        return [
          { node: 'shopper', label: 'Response latency', value: `${run.ms} ms`, num: run.ms, tone: run.ms > 150 ? 'bad' : 'good' },
          { node: 'edge', label: 'Long round trips', value: String(run.longHops), num: run.longHops, tone: run.longHops > 1 ? 'bad' : 'neutral' },
          { node: 'db', label: 'Queries per request', value: String(calls), num: calls },
          { node: 'flags', label: 'Flag read', value: '1 ms' },
          { node: 'near', label: 'Placement', value: atEdge ? 'off' : 'smart' },
        ]
      }
      if (topic === 'video-streaming') {
        const seg = videoSegment(p(ctx.params, 'bandwidth', 2), Number(p(ctx.params, 'bitrate', '4')), p(ctx.params, 'adaptive', false), p(ctx.params, 'buffer', 6))
        const stall = Number(seg.stall.toFixed(2))
        return [
          { node: 'player', label: 'Rebuffer seconds', value: String(stall), num: stall, tone: stall > 0 ? 'bad' : 'good', ...(stall > 0 ? { failure: `Playback stalled ${stall} s per segment` } : {}) },
          { node: 'player', label: 'Rendition', value: `${seg.bitrate} Mbps`, num: seg.bitrate },
          { node: 'cdn', label: 'Segment download', value: `${seg.download.toFixed(1)} s`, num: seg.download, tone: seg.download > SEGMENT_SECONDS ? 'bad' : 'good' },
          { node: 'origin', label: 'Cache fills', value: '1', num: 1 },
          { node: 'storage', label: 'Rendition Mbps', value: '0.5 to 8' },
          { node: 'encoder', label: 'Segment length', value: `${SEGMENT_SECONDS} s`, num: SEGMENT_SECONDS },
        ]
      }
      return []
    },
  }
}
