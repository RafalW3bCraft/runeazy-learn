import type { Lesson, Level, NodeType } from '@runeazy/learn-engine/types'
import { getLesson } from './index'
import data from './roadmaps.json'

/**
 * One roadmap per level: the complete list of topics a learner at that level should cover, in order, grouped
 * into modules. It is written out in full in roadmaps.json, including topics that are not built yet: those are
 * shown on the road as planned stops, so the learner (and whoever writes the next lesson) can see the whole
 * journey.
 *
 * A topic whose `id` matches a lesson is built and can be opened. The Beginner and Associate roads are fully
 * built. A built topic
 * belongs on a level's road when it has examples for that level; what differs between roads is the examples a
 * topic opens with and the planned topics around it.
 */
interface RawTopic {
  id: string
  /** Planned topics only: built ones take their title and summary from the lesson. */
  title?: string
  /** Planned topics only: a name of a word or two, for the label on a crowded road. */
  short?: string
  about?: string
  /** Planned topics only: the part that stands for it on the 3D road. */
  model?: string
}
interface RawRoad {
  name: string
  goal: string
  about: string
  modules: { name: string; topics: RawTopic[] }[]
}

export interface RoadTopic {
  id: string
  /** Its place on this level's road, counted from 1. */
  number: number
  title: string
  /** A name of a word or two, for the label on a crowded road. */
  short: string
  module: string
  /** One or two sentences on what it covers. */
  about: string
  /** The lesson, when the topic is built. */
  lesson?: Lesson
  /** Built topics: the titles of the examples for this level. */
  examples: string[]
  /** Planned topics: the part that stands for it on the 3D road. */
  model?: NodeType
}

export interface LevelRoad {
  level: Level
  name: string
  /** What this level is for, in a few words: "Design for failure". */
  goal: string
  about: string
  topics: RoadTopic[]
  modules: { name: string; ids: string[] }[]
}

/** Built topics whose full title is too long for a crowded road. */
const SHORT: Record<string, string> = {
  'tls': "TLS",
  'network-debugging': "Network debugging",
  'mtu-loss-latency': "MTU and loss",
  'document-databases': "Document stores",
  'graph-databases': "Graph databases",
  'time-series': "Time-series data",
  'data-tiering': "Storage tiers",
  'wide-column': "Wide columns",
  'distributed-indexes': "Secondary index",
  'distributed-sql': "Distributed SQL",
  'approximate-counting': "Distinct counts",
  'task-queues': "Background jobs",
  'event-driven': "Event contracts",
  'kafka-partitions': "Kafka groups",
  'delayed-messages': "Delayed delivery",
  'ordering-dedup': "Order and dedup",
  'log-compaction': "Log compaction",
  'stream-joins': "Stream windows",
  'lambda-kappa': "Lambda and Kappa",
  'consistency-models': "Consistency",
  'paxos': "Paxos rounds",
  'failure-detection': "Detecting faults",
  'merkle-anti-entropy': "Merkle repair",
  'log-pipelines': "Log pipelines",
  'secrets-management': "Secret rotation",
  'encryption': "Data encryption",
  'privacy-compliance': "Data minimising",
  'cost-optimisation': "Cloud cost",
  'realtime-media': "Live media",
  'social-graph': "Social graph",
  'design-pastebin': "Pastebin design",
  'design-leaderboard': "Leaderboard",
  'design-autocomplete': "Autocomplete",
  'design-notifications': "Notifications",
  'design-photo-sharing': "Photo sharing",
  'design-web-crawler': "Web crawler",
  'design-ticket-booking': "Ticket booking",
  'design-flash-sale': "Flash sale",
  'design-ride-hailing': "Ride dispatch",
  'design-video-platform': "Video platform",
  'design-file-sync': "File sync",
  'design-collab-editing': "Shared editing",
  'design-monitoring': "Monitoring",
  'design-job-scheduler': "Job scheduler",
  'design-ad-clicks': "Click totals",
  'design-stock-exchange': "Trade matching",
  'design-message-queue': "Message queue",
  'design-rate-limiter': "Global rate cap",
  'redis-use-strings-and-counters': 'Atomic counters',
  'redis-use-hashes-lists-and-sets': 'Collections',
  'redis-use-sorted-sets': 'Sorted rankings',
  'redis-use-streams': 'Stream groups',
  'redis-use-keys-ttls-and-scan': 'Keys and SCAN',
  'redis-use-sessions-in-redis': 'Shared sessions',
  'redis-use-distributed-locks': 'Lease ownership',
  'redis-use-pub-sub-and-simple-queues': 'Delivery choices',
  'redis-use-pipelining': 'Command pipelines',
  'redis-use-multi-exec-and-watch': 'Optimistic checks',
  'redis-use-lua-scripts-and-functions': 'Server-side logic',
  'redis-use-big-keys-and-slow-commands': 'Slow operations',
  'redis-use-maxmemory-and-eviction-policies': 'Memory policies',
  'redis-use-choosing-rdb-aof-or-both': 'Durable histories',
  'redis-use-replicas-and-sentinel': 'Replica failover',
  'redis-use-cluster-mode-for-clients': 'Cluster clients',
  'redis-use-acls-and-tls': 'Permissions and TL',
  'redis-inside-ae-the-event-loop': 'Event loop',
  'redis-inside-resp-and-the-query-buffer': 'RESP parsing',
  'redis-inside-i-o-threads': 'I/O helpers',
  'redis-inside-the-command-table': 'Command dispatch',
  'redis-inside-the-dict-and-incremental-rehashing': 'Incremental dict',
  'redis-inside-listpack-and-intset': 'Compact encodings',
  'redis-inside-quicklist': 'Packed list nodes',
  'redis-inside-skiplists-for-sorted-sets': 'Skiplist levels',
  'redis-inside-sds-strings': 'Dynamic strings',
  'redis-inside-expiry-lazy-and-active': 'Expiry cleanup',
  'redis-inside-eviction-by-sampling': 'Sampled eviction',
  'redis-inside-jemalloc-and-fragmentation': 'Allocator pages',
  'redis-inside-rdb-snapshots-and-fork': 'Snapshot COW',
  'redis-inside-aof-and-rewrite': 'AOF compaction',
  'redis-inside-multi-part-aof': 'AOF manifests',
  'redis-inside-replication-and-the-backlog': 'Replica backlog',
  'redis-inside-how-sentinel-fails-over': 'Sentinel elections',
  'redis-inside-cluster-16-384-hash-slots': 'Hash slots',
  'redis-inside-the-cluster-bus-and-gossip': 'Cluster gossip',
  'k8s-cloud-a-control-plane-per-customer': 'Tenant control',
  'k8s-cloud-hosted-control-planes': 'Hosted planes',
  'k8s-cloud-node-pools': 'Worker pools',
  'k8s-cloud-cluster-api': 'Cluster API',

  'redis-cloud-provisioning-valkey-on-demand': 'Cache provision',
  'redis-cloud-multi-tenancy': 'Cache isolation',
  'redis-cloud-settings-customers-may-change': 'Cache settings',
  'redis-cloud-automatic-failover': 'Cache failover',
  'redis-cloud-resharding-live': 'Live resharding',
  'redis-cloud-backups-and-restore': 'Cache restore',
  'redis-cloud-upgrades-without-downtime': 'Cache upgrades',
  'redis-cloud-memory-limits-that-hold': 'Cache memory',
  'redis-cloud-noisy-neighbours': 'Cache CPU queues',
  'redis-cloud-tls-acls-and-private-networks': 'Cache security',
  'redis-cloud-monitoring-every-cache': 'Cache telemetry',
  'redis-cloud-metering-memory-and-requests': 'Cache metering',
  'redis-cloud-labs-on-demand': 'Cache sandboxes',

  'cloud-build-regions-zones-and-cells': 'Failure domains',
  'cloud-build-what-customers-buy': 'Service boundary',
  'cloud-build-colocation-or-your-own-data-centre': 'Colocation',
  'cloud-build-power-and-cooling': 'Power and heat',
  'cloud-build-bare-metal-provisioning': 'Bare metal boot',
  'cloud-build-a-host-operating-system': 'Host OS drift',
  'cloud-build-firmware-and-hardware-failures': 'Host failures',
  'cloud-build-hypervisors-kvm-and-qemu': 'KVM and QEMU',
  'cloud-build-images-and-boot': 'VM images',
  'cloud-build-leaf-spine-and-bgp': 'Leaf-spine BGP',
  'cloud-build-overlays-vxlan-open-vswitch-and-ovn': 'Tenant overlays',
  'cloud-build-public-ips-and-nat': 'Public IP NAT',
  'cloud-build-block-storage-with-ceph-rbd': 'Ceph RBD',
  'cloud-build-erasure-coding': 'Erasure coding',
  'cloud-build-snapshots': 'Disk snapshots',
  'cloud-build-the-cloud-api': 'Cloud API',
  'cloud-build-identity-and-access': 'Cloud access',
  'cloud-build-quotas-and-limits': 'Cloud quotas',
  'cloud-build-multi-tenancy-and-isolation': 'Cloud isolation',
  'cloud-build-upgrades-without-downtime': 'Fleet upgrades',
  'cloud-build-metering-and-billing': 'Cloud metering',
  'cloud-build-labs-on-demand': 'Cloud sandboxes',

  'pg-use-types-constraints-and-jsonb': 'Types and JSONB',
  'pg-use-reading-explain': 'Reading EXPLAIN',
  'pg-use-migrations-without-downtime': 'Live migrations',
  'pg-use-connection-pooling-with-pgbouncer': 'PgBouncer pools',
  'pg-use-backups-and-point-in-time-recovery': 'PITR recovery',
  'pg-use-watching-it-pg-stat-statements': 'Query statistics',
  'pg-use-read-replicas-in-practice': 'Read replicas',
  'pg-use-partitioning-big-tables': 'Partitions',
  'pg-inside-process-model': 'Backend process',
  'pg-inside-8-kb-pages-and-shared-buffers': 'Pages and cache',
  'pg-inside-heap-tuples-and-the-tuple-header': 'Tuple headers',
  'pg-inside-b-tree-indexes': 'B-tree pages',
  'pg-inside-mvcc-and-snapshots': 'MVCC snapshots',
  'pg-inside-wal-and-checkpoints': 'WAL checkpoints',
  'pg-inside-vacuum-and-autovacuum': 'VACUUM cleanup',
  'pg-inside-locks-and-deadlocks': 'Deadlock graph',
  'pg-inside-parser-rewriter-and-planner': 'SQL planning',
  'pg-inside-statistics-and-cost-estimates': 'Planner stats',
  'pg-inside-the-executor-and-its-nodes': 'Executor nodes',
  'pg-inside-streaming-replication': 'WAL streaming',
  'pg-inside-crash-recovery': 'Crash recovery',
  'pg-inside-logical-decoding': 'Logical decoding',
  'pg-cloud-provisioning-on-demand': 'Provisioning',
  'pg-cloud-multi-tenancy': 'Tenant isolation',
  'pg-cloud-connection-pooling-at-the-edge': 'Edge pools',
  'pg-cloud-high-availability-with-patroni': 'Patroni HA',
  'pg-cloud-backups-and-point-in-time-restore': 'Managed restore',
  'pg-cloud-upgrades-without-downtime': 'Upgrade cutover',
  'pg-cloud-noisy-neighbours': 'Tenant quotas',
  'pg-cloud-storage-that-grows': 'Storage growth',
  'pg-cloud-encryption-and-network-isolation': 'Data protection',
  'pg-cloud-monitoring-every-database': 'Fleet monitoring',
  'pg-cloud-metering-and-billing': 'Usage metering',
  'pg-cloud-labs-on-demand': 'Learner labs',

  'networking-basics': 'Networking',
  'page-load': 'Page load',
  'cookies-sessions': 'Cookies',
  'ddos-waf': 'DDoS & WAF',
  'anycast-gslb': 'Anycast',
  'ci-cd': 'CI/CD',
  'infrastructure-as-code': 'Infra as code',
  'alerting-on-call': 'Alerting',
  'incidents-postmortems': 'Incidents',
  'disaster-recovery': 'Disaster recovery',
  'cache-invalidation': 'Invalidation',
  'cache-stampede': 'Stampedes',
  'distributed-cache': 'Cache clusters',
  'multi-level-cache': 'Cache layers',
  'back-of-envelope': 'Estimation',
  'data-modelling': 'Data modelling',
  'unique-ids': 'Unique IDs',
  'object-storage': 'Object storage',
  'event-sourcing-cqrs': 'Event sourcing',
  'batch-processing': 'Batch jobs',
  'service-discovery-mesh': 'Service mesh',
  'design-proximity-service': 'Nearby places',
  cdn: 'CDN',
  replication: 'Replication',
  sharding: 'Sharding',
  'api-gateway': 'API Gateway',
  'http-https': 'HTTP & HTTPS',
  'apis-rest': 'APIs & REST',
  'scaling-up-out': 'Scaling',
  'sql-nosql': 'SQL & NoSQL',
  'design-url-shortener': 'URL shortener',
  'indexes-slow-queries': 'Indexes',
  'transactions-locks': 'Transactions',
  'timeouts-retries-backoff': 'Timeouts & retries',
  'pub-sub': 'Pub/sub',
  'realtime-websockets': 'WebSockets',
  'health-checks-failover': 'Health checks',
  'idempotency': 'Idempotency',
  'design-chat-system': 'Chat system',
  'design-news-feed': 'News feed',
}

const ROADS = data as Record<Level, RawRoad>
const built = new Map<Level, LevelRoad>()

export function levelRoad(level: Level): LevelRoad {
  const known = built.get(level)
  if (known) return known
  const raw = ROADS[level]
  const topics: RoadTopic[] = []
  for (const module of raw.modules) {
    for (const t of module.topics) {
      const lesson = getLesson(t.id)
      topics.push({
        id: t.id,
        number: topics.length + 1,
        title: lesson?.meta.title ?? t.title ?? t.id,
        short: SHORT[t.id] ?? t.short ?? lesson?.meta.title ?? t.title ?? t.id,
        module: module.name,
        about: lesson?.meta.summary ?? t.about ?? '',
        lesson,
        examples: lesson?.walkthroughs.filter((w) => w.level === level).map((w) => w.title) ?? [],
        model: t.model as NodeType | undefined,
      })
    }
  }
  const road: LevelRoad = {
    level,
    name: raw.name,
    goal: raw.goal,
    about: raw.about,
    topics,
    modules: raw.modules.map((m) => ({ name: m.name, ids: m.topics.map((t) => t.id) })),
  }
  built.set(level, road)
  return road
}
