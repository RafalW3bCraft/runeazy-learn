import { merkleComparisons, paxosConflict, sketchOccupancy, streamJoin } from './systemDesignMath'

export const SYSTEM_DESIGN_MODELS = {
  "document-databases": {
    x: 8, y: 1, xLabel: "Embedded items", yLabel: "Item size KiB",
    metric: "Full read KiB",
    calculate: (x: number, y: number) => 2 + x * y,
  },
  "graph-databases": {
    x: 3, y: 2, xLabel: "Reports per manager", yLabel: "Levels down",
    // Everyone within y levels below one manager in an org chart where each manager has x reports: x + x^2 + ... + x^y.
    metric: "Team size",
    calculate: (x: number, y: number) => Array.from({ length: y }, (_, d) => x ** (d + 1)).reduce((a, b) => a + b, 0),
  },
  "time-series": {
    x: 10, y: 5, xLabel: "Selected series", yLabel: "Window minutes",
    metric: "Samples scanned",
    calculate: (x: number, y: number) => x * y,
  },
  "data-tiering": {
    x: 14, y: 7, xLabel: "Retention days", yLabel: "Hot window days",
    metric: "Archived GiB",
    calculate: (x: number, y: number) => 10 * Math.max(0, x - y),
  },
  "wide-column": {
    x: 60, y: 4, xLabel: "Points per hour", yLabel: "Bucket hours",
    metric: "Rows per partition",
    calculate: (x: number, y: number) => x * y,
  },
  "distributed-indexes": {
    x: 8, y: 0, xLabel: "Shard count", yLabel: "Lookup vindex",
    // Vitess: a lookup by a non-sharding column scatters to all x shards; a unique lookup vindex routes it to the one shard.
    metric: "Shards queried",
    calculate: (x: number, y: number) => y ? 1 : x,
  },
  "distributed-sql": {
    x: 2, y: 3, xLabel: "Ranges written", yLabel: "Replication factor",
    // CockroachDB: each written range appends one Raft entry on each of its y replicas on the commit path.
    metric: "Raft appends",
    calculate: (x: number, y: number) => x * y,
  },
  "approximate-counting": {
    x: 12, y: 8, xLabel: "Page views", yLabel: "Registers",
    // A HyperLogLog-style sketch of y registers fed x page views, three per visitor (the lesson's Valkey PFADD).
    metric: "Occupied registers",
    calculate: (x: number, y: number) => sketchOccupancy(x, y),
  },
  "task-queues": {
    x: 3, y: 25, xLabel: "Stripe errors", yLabel: "Max attempts",
    // River: after error n a job waits n^4 seconds; with x errors and y max attempts only min(x, y - 1) waits happen.
    metric: "Retry wait s",
    calculate: (x: number, y: number) => Array.from({ length: Math.max(0, Math.min(x, y - 1)) }, (_, i) => (i + 1) ** 4).reduce((a, b) => a + b, 0),
  },
  "event-driven": {
    x: 12, y: 3, xLabel: "Events published", yLabel: "Consumers",
    // NATS JetStream: each event is stored once in the stream and read by every consumer through its own position.
    metric: "Deliveries",
    calculate: (x: number, y: number) => x * y,
  },
  "kafka-partitions": {
    x: 6, y: 4, xLabel: "Topic partitions", yLabel: "Group consumers",
    // Kafka RangeAssignor: 1,800 records/s spread over x partitions; member i of y gets x // y partitions (+1 if
    // i < x % y) and processes 500/s. Lag grows by each member's load above 500, summed and rounded.
    metric: "Lag per s",
    calculate: (x: number, y: number) => Math.floor(Array.from({ length: y }, (_, i) => Math.max(0, (Math.floor(x / y) + (i < x % y ? 1 : 0)) * 1800 / x - 500)).reduce((a, b) => a + b, 0) + 0.5),
  },
  "delayed-messages": {
    x: 12, y: 4, xLabel: "Orders due at once", yLabel: "Expiry workers",
    // RabbitMQ quorum queue: x messages fall due in the same second; y workers with prefetch 1 take 2 s each, so the
    // last one starts (ceil(x / y) - 1) * 2 s after its delivery time.
    metric: "Max late s",
    calculate: (x: number, y: number) => (Math.ceil(x / y) - 1) * 2,
  },
  "ordering-dedup": {
    x: 2, y: 1, xLabel: "Lost acks", yLabel: "Idempotence",
    // Kafka idempotent producer: a retried batch whose ack was lost is dropped by the broker (same producer id and
    // sequence) when idempotence is on (y = 1); with it off each of the x retries is appended again.
    metric: "Duplicates",
    calculate: (x: number, y: number) => (y ? 0 : x),
  },
  "log-compaction": {
    x: 5, y: 4, xLabel: "Distinct keys", yLabel: "Updates per key",
    // Kafka cleanup.policy=compact: x keys written y times each, all in closed segments; the cleaner keeps one per key.
    metric: "Removed",
    calculate: (x: number, y: number) => x * (y - 1),
  },
  "stream-joins": {
    x: 4, y: 2, xLabel: "Window seconds", yLabel: "Grace seconds",
    // Kafka Streams JoinWindows.ofTimeDifferenceAndGrace(x, y) over six impression and click pairs (streamJoin).
    metric: "Joined",
    calculate: (x: number, y: number) => streamJoin(x, y).joined,
  },
  "lambda-kappa": {
    x: 7, y: 8, xLabel: "History days", yLabel: "Replay speed",
    // Kappa replay: a new job starts x days (x * 24 h of traffic) behind and replays at y times live speed while live
    // traffic keeps arriving, so it gains y - 1 hours per hour.
    metric: "Catch-up h",
    calculate: (x: number, y: number) => Math.ceil((x * 24) / (y - 1)),
  },
  "consistency-models": {
    x: 1, y: 1, xLabel: "Read level", yLabel: "Write level",
    // Cassandra, replication factor 3: right after a write acknowledged by y replicas, three reads each ask x replicas
    // (starting at a different one); a read is stale when none it asks has the write: max(0, 4 - x - y) of 3.
    metric: "Stale reads",
    calculate: (x: number, y: number) => Math.max(0, 4 - x - y),
  },
  "paxos": {
    x: 2, y: 1, xLabel: "Phase 2 accepts", yLabel: "Adopt prior value",
    // Cassandra LWT race: ballot 4 (alice) accepted by replicas 1 and 2; ballot 5 proposes alice when y is on, bob when
    // off, and x replicas accept it. Two or more accepts of bob choose a second value (tools/rollout/paxos.py).
    metric: "Conflicts",
    calculate: (x: number, y: number) => paxosConflict(x, y),
  },
  "failure-detection": {
    x: 20, y: 8, xLabel: "Pause seconds", yLabel: "Convict threshold",
    // Cassandra's phi accrual detector with heartbeats about once a second: phi = (silence / 1 s) / ln 10, one decimal.
    // The node is convicted when phi passes the threshold (y); phi itself does not depend on it.
    metric: "Phi",
    calculate: (x: number, _y: number) => Math.round((x / Math.LN10) * 10) / 10,
  },
  "merkle-anti-entropy": {
    x: 2, y: 3, xLabel: "Differing leaves", yLabel: "Tree depth",
    // Cassandra repair: hash comparisons to walk two Merkle trees of depth y whose first x leaves differ.
    metric: "Compared",
    calculate: (x: number, y: number) => merkleComparisons(x, y),
  },
  "log-pipelines": {
    x: 40, y: 20, xLabel: "Batches in per second", yLabel: "Loki takes per second",
    // OpenTelemetry Collector to Loki: a 60 s burst of x batches/s against y/s; the sending queue holds 1,000 batches.
    metric: "Dropped",
    calculate: (x: number, y: number) => Math.max(0, 60 * (x - y) - 1000),
  },
  "secrets-management": {
    x: 6, y: 1, xLabel: "Pods", yLabel: "Database credentials",
    // Vault database secrets engine: y = 1 gives each of x pods its own leased PostgreSQL login, so revoking a leaked
    // one locks out 1 pod; y = 0 is one shared password, and rotating it locks out all x.
    metric: "Locked out",
    calculate: (x: number, y: number) => y ? 1 : x,
  },
  "encryption": {
    x: 12, y: 1, xLabel: "Records written", yLabel: "Records per data key",
    // Envelope encryption: one data key serves y consecutive records, so x records need ceil(x / y) datakey calls
    // to Vault Transit, and a key rotation needs the same number of rewraps.
    metric: "Data keys",
    calculate: (x: number, y: number) => Math.ceil(x / Math.max(1, y)),
  },
  "privacy-compliance": {
    x: 30, y: 1, xLabel: "Daily backups kept", yLabel: "Per-user key",
    // GDPR erasure: live stores delete through the fan-out, but each of the x backups still holds the user's rows.
    // With a per-user key (y = 1) deleting it puts them all beyond use; without one, all x stay readable until expiry.
    metric: "Readable backups",
    calculate: (x: number, y: number) => y ? 0 : x,
  },
  "cost-optimisation": {
    x: 1000, y: 0, xLabel: "CPU request per pod", yLabel: "Spot share",
    // 96 pods requesting x millicores on nodes with 8,000m allocatable need ceil(96x / 8000) nodes; y% of them (rounded
    // down) run on spot. Cost index: 100 per on-demand node-month, 30 per spot node-month (an example ratio).
    metric: "Cost index",
    calculate: (x: number, y: number) => {
      const nodes = Math.ceil((96 * x) / 8000)
      const spot = Math.floor((nodes * y) / 100)
      return (nodes - spot) * 100 + spot * 30
    },
  },
  "realtime-media": {
    x: 5, y: 3, xLabel: "Participants", yLabel: "Cameras on",
    // LiveKit SFU: x microphones and up to x cameras are published once each and forwarded to the x - 1 others.
    metric: "Tracks forwarded",
    calculate: (x: number, y: number) => (x + Math.min(x, y)) * (x - 1),
  },
  "social-graph": {
    x: 8, y: 3, xLabel: "Local followers", yLabel: "Remote servers",
    // Mastodon fan-out on write: one home feed write per recently active local follower plus the author's own, and one
    // ActivityPub delivery per remote server's shared inbox.
    metric: "Fan-out writes",
    calculate: (x: number, y: number) => x + 1 + y,
  },
  "design-pastebin": {
    x: 7, y: 5, xLabel: "Pastes opened", yLabel: "Expiry minutes",
    metric: "Pastes expired",
    calculate: (x: number, y: number) => Math.max(0, x - y),
  },
  "design-leaderboard": {
    x: 40, y: 1, xLabel: "Your score", yLabel: "Ties share a rank",
    metric: "Your rank",
    calculate: (x: number, y: number) => 1 + [55, 48, 40, 40, 32, 25, 18, 10].filter(score => score > x || (!y && score === x)).length,
  },
  "design-autocomplete": {
    x: 2, y: 5, xLabel: "Letters typed", yLabel: "Suggestion limit",
    metric: "Suggestions returned",
    calculate: (x: number, y: number) => Math.min(y, ['chrome', 'cat', 'css', 'car', 'cache', 'card', 'cassandra', 'caching', 'cargo', 'cache invalidation', 'cactus'].filter(term => term.startsWith('cache'.slice(0, x))).length),
  },
  "design-notifications": {
    x: 8, y: 1, xLabel: "Recipients", yLabel: "Replace by tag",
    metric: "Notifications shown",
    calculate: (x: number, y: number) => x + (y ? 0 : Math.min(x, 2)),
  },
  "design-photo-sharing": {
    x: 4, y: 2, xLabel: "Photos uploaded", yLabel: "Sizes per photo",
    metric: "Derivatives made",
    calculate: (x: number, y: number) => x * y,
  },
  "design-web-crawler": {
    x: 9, y: 2, xLabel: "Fetch list size", yLabel: "Pages per host",
    metric: "Pages fetched",
    calculate: (x: number, y: number) => Math.min(x, 3 * Math.min(y, 4)),
  },
  "design-ticket-booking": {
    x: 12, y: 7, xLabel: "Checkout attempts", yLabel: "Available seats",
    metric: "Rejected checkouts",
    calculate: (x: number, y: number) => Math.max(0, x - y),
  },
  "design-flash-sale": {
    x: 16, y: 6, xLabel: "Buyers arriving", yLabel: "Admitted at once",
    metric: "Confirmed sales",
    calculate: (x: number, y: number) => Math.min(8, x, y),
  },
  "design-ride-hailing": {
    x: 12, y: 8, xLabel: "Riders in area", yLabel: "Free drivers",
    metric: "Riders still waiting",
    calculate: (x: number, y: number) => Math.max(0, x - y),
  },
  "design-video-platform": {
    x: 3, y: 4, xLabel: "Videos uploaded", yLabel: "Resolutions enabled",
    metric: "Transcoding jobs",
    calculate: (x: number, y: number) => x * y,
  },
  "design-file-sync": {
    x: 12, y: 3, xLabel: "Blocks in file", yLabel: "Blocks edited",
    metric: "Blocks uploaded",
    calculate: (x: number, y: number) => Math.min(x, y),
  },
  "design-collab-editing": {
    x: 3, y: 2, xLabel: "Ann types", yLabel: "Bo types offline",
    metric: "Doc length",
    calculate: (x: number, y: number) => 5 + x + y,
  },
  "design-monitoring": {
    x: 12, y: 8, xLabel: "Instances", yLabel: "Route labels",
    metric: "Active series",
    calculate: (x: number, y: number) => x * (y + 5),
  },
  "design-job-scheduler": {
    x: 3, y: 1, xLabel: "Scheduler replicas", yLabel: "Unique run key",
    metric: "Runs created",
    calculate: (x: number, y: number) => 3 * (y ? 1 : x),
  },
  "design-ad-clicks": {
    x: 4, y: 1, xLabel: "Resent clicks", yLabel: "Deduplication",
    metric: "Reported clicks",
    calculate: (x: number, y: number) => 10 + (y ? 0 : x),
  },
  "design-stock-exchange": {
    x: 7, y: 11, xLabel: "Buy quantity", yLabel: "Limit price",
    metric: "Shares filled",
    calculate: (x: number, y: number) => Math.min(x, [2, 3, 4].slice(0, Math.max(0, y - 9)).reduce((sum, size) => sum + size, 0)),
  },
  "design-message-queue": {
    x: 3, y: 2, xLabel: "In-sync replicas", yLabel: "Min in-sync replicas",
    metric: "Writes acked",
    calculate: (x: number, y: number) => (x >= y ? 5 : 0),
  },
  "design-rate-limiter": {
    x: 3, y: 1, xLabel: "Active regions", yLabel: "Shared budget",
    metric: "Excess admitted",
    calculate: (x: number, y: number) => y ? 0 : Math.max(0, 5 * x - 5),
  },
} as const

export type SystemDesignTopic = keyof typeof SYSTEM_DESIGN_MODELS
