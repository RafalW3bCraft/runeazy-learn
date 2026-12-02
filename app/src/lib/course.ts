import type { Lesson } from '@runeazy/learn-engine/types'
import { curriculum } from '@runeazy/learn-content/lessons'

/**
 * The ten parts of a system (districts), in the order a request meets them: the contents page's sections, the
 * lane's topic number, the landing page and the phone all follow it (DESIGN.md 3, "One order, one name, one Next").
 */
export interface District {
  id: string
  name: string
  /** What happens in this part of a system, in a few words. */
  about: string
  /** Its topics, in order. */
  topics: string[]
}

export const DISTRICTS: District[] = [
  { id: 'web', name: 'The web', about: 'How a client and a server talk', topics: ['networking-basics', 'client-server', 'page-load', 'http-https', 'http2-http3', 'cookies-sessions', 'apis-rest', 'realtime-websockets', 'authn-authz', "serialization", "graphql", "grpc-protobuf", "webhooks", "async-apis", "oauth-oidc", 'tcp-internals', 'ip-addressing-nat', 'tls', 'network-debugging', 'mtu-loss-latency'] },
  { id: 'edge', name: 'Names and the edge', about: 'Finding the server, answering from nearby', topics: ['dns', 'cdn', 'ddos-waf', 'anycast-gslb', 'internet-routing-bgp', "edge-compute", "video-streaming", 'realtime-media'] },
  {
    id: 'door',
    name: 'The front door',
    about: 'What a request passes before a server',
    topics: ['load-balancer', 'rate-limiting', 'api-gateway', 'health-checks-failover', 'load-shedding', 'safe-deploys', "reverse-proxy", "sticky-sessions", "api-keys-signing", "graceful-shutdown", "feature-flags"],
  },
  {
    id: 'servers',
    name: 'Servers',
    about: 'Doing the work, staying up under load',
    topics: ['scaling-up-out', 'timeouts-retries-backoff', 'idempotency', 'circuit-breakers-bulkheads', 'capacity-autoscaling', 'backpressure', 'tail-latency', 'service-discovery-mesh', 'threads-processes', 'locks-races', 'amdahls-law', 'simd-gpus', 'ai-gpus', 'cluster-scheduling', "concurrency-models", "stateless-stateful", "connection-pooling", "monolith-microservices", "containers-kubernetes", "job-scheduling", "load-testing", "workflow-engines", "profiling-gc"],
  },
  { id: 'cache', name: 'Cache', about: 'Keeping answers close', topics: ['caching', 'cache-invalidation', 'cache-stampede', 'distributed-cache', 'multi-level-cache', "http-caching", "bloom-filters", "eviction-policies", 'redis-use-strings-and-counters', 'redis-use-hashes-lists-and-sets', 'redis-use-sorted-sets', 'redis-use-streams', 'redis-use-keys-ttls-and-scan', 'redis-use-sessions-in-redis', 'redis-use-distributed-locks', 'redis-use-pub-sub-and-simple-queues', 'redis-use-pipelining', 'redis-use-multi-exec-and-watch', 'redis-use-lua-scripts-and-functions', 'redis-use-big-keys-and-slow-commands', 'redis-use-maxmemory-and-eviction-policies', 'redis-use-choosing-rdb-aof-or-both', 'redis-use-replicas-and-sentinel', 'redis-use-cluster-mode-for-clients', 'redis-use-acls-and-tls', 'redis-inside-ae-the-event-loop', 'redis-inside-resp-and-the-query-buffer', 'redis-inside-i-o-threads', 'redis-inside-the-command-table', 'redis-inside-the-dict-and-incremental-rehashing', 'redis-inside-listpack-and-intset', 'redis-inside-quicklist', 'redis-inside-skiplists-for-sorted-sets', 'redis-inside-sds-strings', 'redis-inside-expiry-lazy-and-active', 'redis-inside-eviction-by-sampling', 'redis-inside-jemalloc-and-fragmentation', 'redis-inside-rdb-snapshots-and-fork', 'redis-inside-aof-and-rewrite', 'redis-inside-multi-part-aof', 'redis-inside-replication-and-the-backlog', 'redis-inside-how-sentinel-fails-over', 'redis-inside-cluster-16-384-hash-slots', 'redis-inside-the-cluster-bus-and-gossip'] },
  {
    id: 'data',
    name: 'Databases',
    about: 'Storing data and getting it back',
    topics: ['replication', 'sharding', 'sql-nosql', 'data-modelling', 'indexes-slow-queries', 'transactions-locks', 'isolation-levels', 'storage-engines', 'unique-ids', 'object-storage', 'pg-use-types-constraints-and-jsonb', 'pg-use-reading-explain', 'pg-use-migrations-without-downtime', 'pg-use-connection-pooling-with-pgbouncer', 'pg-use-backups-and-point-in-time-recovery', 'pg-use-watching-it-pg-stat-statements', 'pg-use-read-replicas-in-practice', 'pg-use-partitioning-big-tables', 'pg-inside-process-model', 'pg-inside-8-kb-pages-and-shared-buffers', 'pg-inside-heap-tuples-and-the-tuple-header', 'pg-inside-b-tree-indexes', 'pg-inside-mvcc-and-snapshots', 'pg-inside-wal-and-checkpoints', 'pg-inside-vacuum-and-autovacuum', 'pg-inside-locks-and-deadlocks', 'pg-inside-parser-rewriter-and-planner', 'pg-inside-statistics-and-cost-estimates', 'pg-inside-the-executor-and-its-nodes', 'pg-inside-streaming-replication', 'pg-inside-crash-recovery', 'pg-inside-logical-decoding', 'pg-cloud-provisioning-on-demand', 'pg-cloud-multi-tenancy', 'pg-cloud-connection-pooling-at-the-edge', 'pg-cloud-high-availability-with-patroni', 'pg-cloud-backups-and-point-in-time-restore', 'pg-cloud-upgrades-without-downtime', 'pg-cloud-noisy-neighbours', 'pg-cloud-storage-that-grows', 'pg-cloud-encryption-and-network-isolation', 'pg-cloud-monitoring-every-database', 'pg-cloud-metering-and-billing', 'pg-cloud-labs-on-demand', 'redis-cloud-provisioning-valkey-on-demand', 'redis-cloud-multi-tenancy', 'redis-cloud-settings-customers-may-change', 'redis-cloud-automatic-failover', 'redis-cloud-resharding-live', 'redis-cloud-backups-and-restore', 'redis-cloud-upgrades-without-downtime', 'redis-cloud-memory-limits-that-hold', 'redis-cloud-noisy-neighbours', 'redis-cloud-tls-acls-and-private-networks', 'redis-cloud-monitoring-every-cache', 'redis-cloud-metering-memory-and-requests', 'redis-cloud-labs-on-demand', 'document-databases', 'graph-databases', 'time-series', 'data-tiering', 'wide-column', 'distributed-indexes', 'distributed-sql', 'approximate-counting', 'social-graph'],
  },
  { id: 'queues', name: 'Queues and streams', about: 'Work handed on and done later', topics: ['message-queues', 'pub-sub', 'sagas', 'outbox-cdc', 'event-sourcing-cqrs', 'stream-processing', 'batch-processing', 'task-queues', 'event-driven', 'kafka-partitions', 'delayed-messages', 'ordering-dedup', 'log-compaction', 'stream-joins', 'lambda-kappa'] },
  {
    id: 'agree',
    name: 'Many machines, one truth',
    about: 'Getting separate machines to agree',
    topics: ['cap-theorem', 'consensus-raft', 'clocks-ordering', 'leader-election-locks', 'crdts', 'multi-region', 'quorums', 'two-phase-commit', 'gossip', 'consistency-models', 'paxos', 'failure-detection', 'merkle-anti-entropy'],
  },
  { id: 'run', name: 'Running it', about: 'Knowing how it is doing', topics: ['ci-cd', 'infrastructure-as-code', 'observability', 'alerting-on-call', 'slos-error-budgets', 'incidents-postmortems', 'disaster-recovery', 'chaos-engineering', 'testing-distributed-systems', "what-a-cloud-is", "iaas-paas-saas", "regions-availability-zones", "shared-responsibility", "managed-databases", "serverless-functions", "cloud-cost", "multi-cloud-lock-in", "inside-data-centre", "racks-top-of-rack", "zone-failure-domains", "hypervisors", "microvms", "vm-placement", "software-defined-networking", "network-block-storage", "control-data-plane", "cell-based-architecture", "machine-learning", "training-inference", "neural-networks", "embeddings", "tokens", "transformers-attention", "large-language-models", "fine-tuning", "prompting", "retrieval-augmented-generation", "agents-tool-use", "evaluating-ai", "gpu-memory-bandwidth", "gpu-cluster-networks", "ai-power-cooling", "model-parallelism", "training-checkpoints", "model-serving", "continuous-batching", "kv-cache", "quantisation", "vector-databases", "embedding-pipelines", "ai-cost-capacity", "aws-regions-and-availability-zones", "aws-iam", "aws-vpc", "aws-ec2", "aws-auto-scaling", "aws-lambda", "aws-ecs-and-fargate", "aws-eks", "aws-s3", "aws-ebs", "aws-rds-and-aurora", "aws-dynamodb", "aws-elasticache", "aws-elastic-load-balancing", "aws-route-53", "aws-cloudfront", "aws-api-gateway", "aws-sqs-and-sns", "aws-eventbridge-and-kinesis", "aws-cloudwatch", "aws-cloudformation", "gcp-projects-folders-and-organisations", "gcp-regions-and-zones", "gcp-cloud-iam", "gcp-vpc-networks", "gcp-compute-engine", "gcp-gke", "gcp-cloud-run", "gcp-cloud-run-functions", "gcp-cloud-storage", "gcp-persistent-disk", "gcp-cloud-sql", "gcp-spanner", "gcp-firestore-and-bigtable", "gcp-memorystore", "gcp-cloud-load-balancing", "gcp-cloud-dns", "gcp-cloud-cdn", "gcp-pub-sub", "gcp-bigquery", "gcp-cloud-monitoring-and-logging", "azure-subscriptions-and-resource-groups", "azure-regions-and-availability-zones", "azure-microsoft-entra-id-and-azure-rbac", "azure-virtual-network", "azure-virtual-machines-and-scale-sets", "azure-app-service", "azure-azure-functions", "azure-aks", "azure-container-apps", "azure-blob-storage", "azure-managed-disks", "azure-azure-sql-database", "azure-cosmos-db", "azure-azure-cache-for-redis", "azure-consistency-models", "azure-load-balancer-and-application-gateway", "azure-front-door", "azure-azure-dns", "azure-service-bus", "azure-event-hubs-and-event-grid", "azure-azure-monitor", "azure-bicep-and-arm-templates", 'cloud-build-regions-zones-and-cells', 'cloud-build-what-customers-buy', 'cloud-build-colocation-or-your-own-data-centre', 'cloud-build-power-and-cooling', 'cloud-build-bare-metal-provisioning', 'cloud-build-a-host-operating-system', 'cloud-build-firmware-and-hardware-failures', 'cloud-build-hypervisors-kvm-and-qemu', 'cloud-build-images-and-boot', 'cloud-build-leaf-spine-and-bgp', 'cloud-build-overlays-vxlan-open-vswitch-and-ovn', 'cloud-build-public-ips-and-nat', 'cloud-build-block-storage-with-ceph-rbd', 'cloud-build-erasure-coding', 'cloud-build-snapshots', 'cloud-build-the-cloud-api', 'cloud-build-identity-and-access', 'cloud-build-quotas-and-limits', 'cloud-build-multi-tenancy-and-isolation', 'cloud-build-upgrades-without-downtime', 'cloud-build-metering-and-billing', 'cloud-build-labs-on-demand', 'k8s-cloud-a-control-plane-per-customer', 'k8s-cloud-hosted-control-planes', 'k8s-cloud-node-pools', 'k8s-cloud-cluster-api', 'log-pipelines', 'secrets-management', 'encryption', 'privacy-compliance', 'cost-optimisation'] },
  {
    id: 'whole',
    name: 'Whole systems',
    about: 'Everything together, from a blank page',
    topics: ['back-of-envelope', 'design-url-shortener', 'design-chat-system', 'design-news-feed', 'search-indexing', 'design-payment-system', 'design-kv-store', 'design-proximity-service', 'design-pastebin', 'design-leaderboard', 'design-autocomplete', 'design-notifications', 'design-photo-sharing', 'design-web-crawler', 'design-ticket-booking', 'design-flash-sale', 'design-ride-hailing', 'design-video-platform', 'design-file-sync', 'design-collab-editing', 'design-monitoring', 'design-job-scheduler', 'design-ad-clicks', 'design-stock-exchange', 'design-message-queue', 'design-rate-limiter'],
  },
]

/** A topic in the course: its number and its part of a system. */
export interface CourseTopic {
  id: string
  title: string
  /** The district (part of a system) it belongs to, by name. */
  module: string
  /** Its place in the course, counted from 1. */
  number: number
  lesson: Lesson
}

const byId = new Map(curriculum.filter((c) => c.lesson).map((c) => [c.id, c]))

/**
 * The course: every topic, numbered 1 to 48 in the order a request meets them (the districts, in order). The topic
 * arrows, the lane's number, the contents page, the next topic at the end of a topic and search all take it from
 * here, so they always agree. A topic of the curriculum that no district names comes last, so none is ever lost.
 */
export const COURSE: CourseTopic[] = (() => {
  const named = DISTRICTS.flatMap((d) => d.topics.filter((id) => byId.has(id)).map((id) => ({ id, module: d.name })))
  const rest = [...byId.keys()].filter((id) => !named.some((t) => t.id === id)).map((id) => ({ id, module: DISTRICTS.at(-1)!.name }))
  return [...named, ...rest].map(({ id, module }, i) => {
    const c = byId.get(id)!
    return { id, title: c.title, module, number: i + 1, lesson: c.lesson! }
  })
})()

const places = new Map(COURSE.map((topic, i) => [topic.id, i]))

/** A topic's place in the course, counted from 1; 0 for anything that is not a topic. */
export const topicNumber = (id: string | null | undefined): number => (id && places.has(id) ? places.get(id)! + 1 : 0)

/** The course entry of a topic. */
export const courseTopic = (id: string | null | undefined): CourseTopic | undefined => (id && places.has(id) ? COURSE[places.get(id)!] : undefined)

/** The topic after this one in the course; none after the last, or for anything that is not a topic. */
export function nextTopic(id: string | null | undefined): CourseTopic | undefined {
  const at = topicNumber(id)
  return at ? COURSE[at] : undefined
}

/** The topic before this one in the course; none before the first, or for anything that is not a topic. */
export function previousTopic(id: string | null | undefined): CourseTopic | undefined {
  const at = topicNumber(id)
  return at > 1 ? COURSE[at - 2] : undefined
}

/** The ten parts of a system with their topics, in order: what the home page's contents are made of. */
export const PARTS: (District & { items: CourseTopic[] })[] = DISTRICTS.map((d) => ({ ...d, items: COURSE.filter((t) => t.module === d.name) }))

/** The course as the topic list shows it: every topic in order, under the name of its part of a system. */
export function courseSections(): { module: string; topics: CourseTopic[] }[] {
  const sections: { module: string; topics: CourseTopic[] }[] = []
  for (const topic of COURSE) {
    const last = sections.at(-1)
    if (last && last.module === topic.module) last.topics.push(topic)
    else sections.push({ module: topic.module, topics: [topic] })
  }
  return sections
}
