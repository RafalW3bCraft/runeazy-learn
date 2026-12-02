import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { ROADMAP } from '@runeazy/learn-content/lessons/roadmap'
import { COURSE, DISTRICTS, PARTS, courseSections, nextTopic, previousTopic, topicNumber } from '../src/lib/course'

/** The contents page's order (DESIGN.md 12.4 "place"). */
const CONTENTS = [
  'networking-basics', 'client-server', 'page-load', 'http-https', 'http2-http3', 'cookies-sessions', 'apis-rest', 'realtime-websockets', 'authn-authz', "serialization", "graphql", "grpc-protobuf", "webhooks", "async-apis", "oauth-oidc", 'tcp-internals', 'ip-addressing-nat', 'tls', 'network-debugging', 'mtu-loss-latency', 'dns', 'cdn', 'ddos-waf', 'anycast-gslb', 'internet-routing-bgp', "edge-compute", "video-streaming", 'realtime-media', 'load-balancer', 'rate-limiting', 'api-gateway',
  'health-checks-failover', 'load-shedding', 'safe-deploys', "reverse-proxy", "sticky-sessions", "api-keys-signing", "graceful-shutdown", "feature-flags", 'scaling-up-out', 'timeouts-retries-backoff', 'idempotency', 'circuit-breakers-bulkheads',
  'capacity-autoscaling', 'backpressure', 'tail-latency', 'service-discovery-mesh', 'threads-processes', 'locks-races', 'amdahls-law', 'simd-gpus', 'ai-gpus', 'cluster-scheduling', "concurrency-models", "stateless-stateful", "connection-pooling", "monolith-microservices", "containers-kubernetes", "job-scheduling", "load-testing", "workflow-engines", "profiling-gc", 'caching', 'cache-invalidation', 'cache-stampede', 'distributed-cache', 'multi-level-cache', "http-caching", "bloom-filters", "eviction-policies", 'redis-use-strings-and-counters', 'redis-use-hashes-lists-and-sets', 'redis-use-sorted-sets', 'redis-use-streams', 'redis-use-keys-ttls-and-scan', 'redis-use-sessions-in-redis', 'redis-use-distributed-locks', 'redis-use-pub-sub-and-simple-queues', 'redis-use-pipelining', 'redis-use-multi-exec-and-watch', 'redis-use-lua-scripts-and-functions', 'redis-use-big-keys-and-slow-commands', 'redis-use-maxmemory-and-eviction-policies', 'redis-use-choosing-rdb-aof-or-both', 'redis-use-replicas-and-sentinel', 'redis-use-cluster-mode-for-clients', 'redis-use-acls-and-tls', 'redis-inside-ae-the-event-loop', 'redis-inside-resp-and-the-query-buffer', 'redis-inside-i-o-threads', 'redis-inside-the-command-table', 'redis-inside-the-dict-and-incremental-rehashing', 'redis-inside-listpack-and-intset', 'redis-inside-quicklist', 'redis-inside-skiplists-for-sorted-sets', 'redis-inside-sds-strings', 'redis-inside-expiry-lazy-and-active', 'redis-inside-eviction-by-sampling', 'redis-inside-jemalloc-and-fragmentation', 'redis-inside-rdb-snapshots-and-fork', 'redis-inside-aof-and-rewrite', 'redis-inside-multi-part-aof', 'redis-inside-replication-and-the-backlog', 'redis-inside-how-sentinel-fails-over', 'redis-inside-cluster-16-384-hash-slots', 'redis-inside-the-cluster-bus-and-gossip', 'replication', 'sharding', 'sql-nosql', 'data-modelling',
  'indexes-slow-queries', 'transactions-locks', 'isolation-levels', 'storage-engines', 'unique-ids', 'object-storage', 'pg-use-types-constraints-and-jsonb', 'pg-use-reading-explain', 'pg-use-migrations-without-downtime', 'pg-use-connection-pooling-with-pgbouncer', 'pg-use-backups-and-point-in-time-recovery', 'pg-use-watching-it-pg-stat-statements', 'pg-use-read-replicas-in-practice', 'pg-use-partitioning-big-tables', 'pg-inside-process-model', 'pg-inside-8-kb-pages-and-shared-buffers', 'pg-inside-heap-tuples-and-the-tuple-header', 'pg-inside-b-tree-indexes', 'pg-inside-mvcc-and-snapshots', 'pg-inside-wal-and-checkpoints', 'pg-inside-vacuum-and-autovacuum', 'pg-inside-locks-and-deadlocks', 'pg-inside-parser-rewriter-and-planner', 'pg-inside-statistics-and-cost-estimates', 'pg-inside-the-executor-and-its-nodes', 'pg-inside-streaming-replication', 'pg-inside-crash-recovery', 'pg-inside-logical-decoding', 'pg-cloud-provisioning-on-demand', 'pg-cloud-multi-tenancy', 'pg-cloud-connection-pooling-at-the-edge', 'pg-cloud-high-availability-with-patroni', 'pg-cloud-backups-and-point-in-time-restore', 'pg-cloud-upgrades-without-downtime', 'pg-cloud-noisy-neighbours', 'pg-cloud-storage-that-grows', 'pg-cloud-encryption-and-network-isolation', 'pg-cloud-monitoring-every-database', 'pg-cloud-metering-and-billing', 'pg-cloud-labs-on-demand', 'redis-cloud-provisioning-valkey-on-demand', 'redis-cloud-multi-tenancy', 'redis-cloud-settings-customers-may-change', 'redis-cloud-automatic-failover', 'redis-cloud-resharding-live', 'redis-cloud-backups-and-restore', 'redis-cloud-upgrades-without-downtime', 'redis-cloud-memory-limits-that-hold', 'redis-cloud-noisy-neighbours', 'redis-cloud-tls-acls-and-private-networks', 'redis-cloud-monitoring-every-cache', 'redis-cloud-metering-memory-and-requests', 'redis-cloud-labs-on-demand', 'document-databases', 'graph-databases', 'time-series', 'data-tiering', 'wide-column', 'distributed-indexes', 'distributed-sql', 'approximate-counting', 'social-graph', 'message-queues', 'pub-sub', 'sagas',
  'outbox-cdc', 'event-sourcing-cqrs', 'stream-processing', 'batch-processing', 'task-queues', 'event-driven', 'kafka-partitions', 'delayed-messages', 'ordering-dedup', 'log-compaction', 'stream-joins', 'lambda-kappa', 'cap-theorem', 'consensus-raft', 'clocks-ordering', 'leader-election-locks',
  'crdts', 'multi-region', 'quorums', 'two-phase-commit', 'gossip', 'consistency-models', 'paxos', 'failure-detection', 'merkle-anti-entropy', 'ci-cd', 'infrastructure-as-code', 'observability', 'alerting-on-call', 'slos-error-budgets', 'incidents-postmortems', 'disaster-recovery', 'chaos-engineering', 'testing-distributed-systems', "what-a-cloud-is", "iaas-paas-saas", "regions-availability-zones", "shared-responsibility", "managed-databases", "serverless-functions", "cloud-cost", "multi-cloud-lock-in", "inside-data-centre", "racks-top-of-rack", "zone-failure-domains", "hypervisors", "microvms", "vm-placement", "software-defined-networking", "network-block-storage", "control-data-plane", "cell-based-architecture", "machine-learning", "training-inference", "neural-networks", "embeddings", "tokens", "transformers-attention", "large-language-models", "fine-tuning", "prompting", "retrieval-augmented-generation", "agents-tool-use", "evaluating-ai", "gpu-memory-bandwidth", "gpu-cluster-networks", "ai-power-cooling", "model-parallelism", "training-checkpoints", "model-serving", "continuous-batching", "kv-cache", "quantisation", "vector-databases", "embedding-pipelines", "ai-cost-capacity", "aws-regions-and-availability-zones", "aws-iam", "aws-vpc", "aws-ec2", "aws-auto-scaling", "aws-lambda", "aws-ecs-and-fargate", "aws-eks", "aws-s3", "aws-ebs", "aws-rds-and-aurora", "aws-dynamodb", "aws-elasticache", "aws-elastic-load-balancing", "aws-route-53", "aws-cloudfront", "aws-api-gateway", "aws-sqs-and-sns", "aws-eventbridge-and-kinesis", "aws-cloudwatch", "aws-cloudformation", "gcp-projects-folders-and-organisations", "gcp-regions-and-zones", "gcp-cloud-iam", "gcp-vpc-networks", "gcp-compute-engine", "gcp-gke", "gcp-cloud-run", "gcp-cloud-run-functions", "gcp-cloud-storage", "gcp-persistent-disk", "gcp-cloud-sql", "gcp-spanner", "gcp-firestore-and-bigtable", "gcp-memorystore", "gcp-cloud-load-balancing", "gcp-cloud-dns", "gcp-cloud-cdn", "gcp-pub-sub", "gcp-bigquery", "gcp-cloud-monitoring-and-logging", "azure-subscriptions-and-resource-groups", "azure-regions-and-availability-zones", "azure-microsoft-entra-id-and-azure-rbac", "azure-virtual-network", "azure-virtual-machines-and-scale-sets", "azure-app-service", "azure-azure-functions", "azure-aks", "azure-container-apps", "azure-blob-storage", "azure-managed-disks", "azure-azure-sql-database", "azure-cosmos-db", "azure-azure-cache-for-redis", "azure-consistency-models", "azure-load-balancer-and-application-gateway", "azure-front-door", "azure-azure-dns", "azure-service-bus", "azure-event-hubs-and-event-grid", "azure-azure-monitor", "azure-bicep-and-arm-templates", 'cloud-build-regions-zones-and-cells', 'cloud-build-what-customers-buy', 'cloud-build-colocation-or-your-own-data-centre', 'cloud-build-power-and-cooling', 'cloud-build-bare-metal-provisioning', 'cloud-build-a-host-operating-system', 'cloud-build-firmware-and-hardware-failures', 'cloud-build-hypervisors-kvm-and-qemu', 'cloud-build-images-and-boot', 'cloud-build-leaf-spine-and-bgp', 'cloud-build-overlays-vxlan-open-vswitch-and-ovn', 'cloud-build-public-ips-and-nat', 'cloud-build-block-storage-with-ceph-rbd', 'cloud-build-erasure-coding', 'cloud-build-snapshots', 'cloud-build-the-cloud-api', 'cloud-build-identity-and-access', 'cloud-build-quotas-and-limits', 'cloud-build-multi-tenancy-and-isolation', 'cloud-build-upgrades-without-downtime', 'cloud-build-metering-and-billing', 'cloud-build-labs-on-demand', 'k8s-cloud-a-control-plane-per-customer', 'k8s-cloud-hosted-control-planes', 'k8s-cloud-node-pools', 'k8s-cloud-cluster-api', 'log-pipelines', 'secrets-management', 'encryption', 'privacy-compliance', 'cost-optimisation', 'back-of-envelope', 'design-url-shortener', 'design-chat-system',
  'design-news-feed', 'search-indexing', 'design-payment-system', 'design-kv-store', 'design-proximity-service', 'design-pastebin', 'design-leaderboard', 'design-autocomplete', 'design-notifications', 'design-photo-sharing', 'design-web-crawler', 'design-ticket-booking', 'design-flash-sale', 'design-ride-hailing', 'design-video-platform', 'design-file-sync', 'design-collab-editing', 'design-monitoring', 'design-job-scheduler', 'design-ad-clicks', 'design-stock-exchange', 'design-message-queue', 'design-rate-limiter',
]
import { SEARCH_ITEMS } from '../src/lib/search'

/**
 * One order of topics, the course of lessons/roadmap.ts: the contents, the next topic at the end of a topic and
 * search all follow it, for every topic. (The redesign retired the topic arrows, the old topic list and the old real
 * panel's "Topic n of 48"; their checks went with them; the title block's Next at the end of a topic is nextTopic, checked above.)
 */

describe('the course', () => {
  // The design changed the order on purpose (DESIGN.md 12.4 "place"): the order a request meets the topics, by the
  // ten parts of a system, not the fifteen modules of the roadmap (which stay as the level roads).
  it('is the 371 topics, in the order of the contents page, in its ten parts, numbered 1 to 371', () => {
    expect(COURSE.length).toBe(371)
    expect(COURSE.length).toBe(lessons.length)
    expect(new Set(COURSE.map((t) => t.id))).toEqual(new Set(ROADMAP.map((r) => r.id)))
    expect(COURSE.map((t) => t.id)).toEqual(CONTENTS)
    expect(COURSE.map((t) => t.number)).toEqual(Array.from({ length: 371 }, (_, i) => i + 1))
    expect([...new Set(COURSE.map((t) => t.module))]).toEqual(DISTRICTS.map((d) => d.name))
    expect(PARTS.map((p) => p.items.length)).toEqual([20, 8, 11, 23, 44, 66, 15, 13, 145, 26])
    expect(PARTS.flatMap((p) => p.items.map((t) => t.id))).toEqual(CONTENTS)
    expect(topicNumber('caching')).toBe(63)
    for (const t of COURSE) expect(t.lesson.meta.id).toBe(t.id)
  })

  it('goes one topic forward and one back from every topic, and nowhere past the ends', () => {
    for (const [i, t] of COURSE.entries()) {
      expect(topicNumber(t.id)).toBe(i + 1)
      expect(nextTopic(t.id)?.id, `after ${t.id}`).toBe(COURSE[i + 1]?.id)
      expect(previousTopic(t.id)?.id, `before ${t.id}`).toBe(COURSE[i - 1]?.id)
      if (i > 0) expect(nextTopic(previousTopic(t.id)!.id)?.id).toBe(t.id)
    }
    expect(previousTopic(COURSE[0].id)).toBeUndefined()
    expect(nextTopic(COURSE.at(-1)!.id)).toBeUndefined()
    expect(topicNumber('no-such-topic')).toBe(0)
    expect(nextTopic('no-such-topic')).toBeUndefined()
    expect(previousTopic(null)).toBeUndefined()
  })

  it('is listed under its modules with the numbers running 1 to 371 down the list', () => {
    const sections = courseSections()
    expect(sections.flatMap((s) => s.topics.map((t) => t.id))).toEqual(COURSE.map((t) => t.id))
    for (const [i, s] of sections.entries()) if (i > 0) expect(s.module, 'a heading is not repeated right after itself').not.toBe(sections[i - 1].module)
  })
})

describe.each(COURSE.map((t) => [t.id, t] as const))('%s: search places it in its map', (id, t) => {
  // No "topic n of 366" any more (2026-11-18): a topic sits on several maps; search names the System design part it is in.
  it('search names its part of System design', () => {
    expect(SEARCH_ITEMS.find((i) => i.kind === 'topic' && i.lessonId === id)?.context).toBe(`System design › ${t.module}`)
  })
})
