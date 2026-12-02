import type { Lesson, NodeType, SceneNode, Vec3 } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import data from '@runeazy/learn-content/lessons/roadmaps.json'
import { MODEL } from './roadmap'

/**
 * The world: every topic as a place in one large system, instead of a stop on a road. Topics that belong to
 * the same part of a system (the front door, the databases, the queues) stand together on one platform, a
 * district. A request's way through a system runs across the districts, so where a topic stands says what it
 * is about. Nothing is numbered and nothing comes first: the learner goes wherever they like, and zooms in.
 */
export interface District {
  id: string
  name: string
  /** What happens in this part of a system, in a few words. */
  about: string
  topics: string[]
  /** Where it lies in the world, in cells: band (row of districts), and how many cells across each of its rows is. */
  band: number
  across: number
  /** Its own colour: the light of its platform and of its name. */
  tint: string
}

/** The districts, band by band, left to right. A request enters at the top left and ends in the data below. */
export const DISTRICTS: District[] = [
  { id: 'web', tint: '#6ea8ff', name: 'The web', about: 'How a client and a server talk', band: 0, across: 3, topics: ['networking-basics', 'client-server', 'page-load', 'http-https', 'http2-http3', 'cookies-sessions', 'apis-rest', 'realtime-websockets', 'authn-authz', "serialization", "graphql", "grpc-protobuf", "webhooks", "async-apis", "oauth-oidc", 'tcp-internals', 'ip-addressing-nat', 'tls', 'network-debugging', 'mtu-loss-latency'] },
  { id: 'edge', tint: '#5fd4e6', name: 'Names and the edge', about: 'Finding the server, answering from nearby', band: 0, across: 2, topics: ['dns', 'cdn', 'ddos-waf', 'anycast-gslb', 'internet-routing-bgp', "edge-compute", "video-streaming", 'realtime-media'] },
  { id: 'door', tint: '#a78bfa', name: 'The front door', about: 'What a request passes before a server', band: 0, across: 3, topics: ['rate-limiting', 'api-gateway', 'load-balancer', 'health-checks-failover', 'load-shedding', 'safe-deploys', "reverse-proxy", "sticky-sessions", "api-keys-signing", "graceful-shutdown", "feature-flags"] },
  { id: 'queues', tint: '#f5b955', name: 'Queues and streams', about: 'Work handed on and done later', band: 1, across: 3, topics: ['message-queues', 'pub-sub', 'outbox-cdc', 'sagas', 'event-sourcing-cqrs', 'stream-processing', 'batch-processing', 'task-queues', 'event-driven', 'kafka-partitions', 'delayed-messages', 'ordering-dedup', 'log-compaction', 'stream-joins', 'lambda-kappa'] },
  { id: 'cache', tint: '#ff8a65', name: 'Cache', about: 'Keeping answers close', band: 1, across: 2, topics: ['caching', 'cache-invalidation', 'cache-stampede', 'distributed-cache', 'multi-level-cache', "http-caching", "bloom-filters", "eviction-policies", 'redis-use-strings-and-counters', 'redis-use-hashes-lists-and-sets', 'redis-use-sorted-sets', 'redis-use-streams', 'redis-use-keys-ttls-and-scan', 'redis-use-sessions-in-redis', 'redis-use-distributed-locks', 'redis-use-pub-sub-and-simple-queues', 'redis-use-pipelining', 'redis-use-multi-exec-and-watch', 'redis-use-lua-scripts-and-functions', 'redis-use-big-keys-and-slow-commands', 'redis-use-maxmemory-and-eviction-policies', 'redis-use-choosing-rdb-aof-or-both', 'redis-use-replicas-and-sentinel', 'redis-use-cluster-mode-for-clients', 'redis-use-acls-and-tls', 'redis-inside-ae-the-event-loop', 'redis-inside-resp-and-the-query-buffer', 'redis-inside-i-o-threads', 'redis-inside-the-command-table', 'redis-inside-the-dict-and-incremental-rehashing', 'redis-inside-listpack-and-intset', 'redis-inside-quicklist', 'redis-inside-skiplists-for-sorted-sets', 'redis-inside-sds-strings', 'redis-inside-expiry-lazy-and-active', 'redis-inside-eviction-by-sampling', 'redis-inside-jemalloc-and-fragmentation', 'redis-inside-rdb-snapshots-and-fork', 'redis-inside-aof-and-rewrite', 'redis-inside-multi-part-aof', 'redis-inside-replication-and-the-backlog', 'redis-inside-how-sentinel-fails-over', 'redis-inside-cluster-16-384-hash-slots', 'redis-inside-the-cluster-bus-and-gossip'] },
  { id: 'servers', tint: '#6fdc8c', name: 'Servers', about: 'Doing the work, staying up under load', band: 1, across: 4, topics: ['scaling-up-out', 'capacity-autoscaling', 'timeouts-retries-backoff', 'circuit-breakers-bulkheads', 'idempotency', 'backpressure', 'tail-latency', 'service-discovery-mesh', 'threads-processes', 'locks-races', 'amdahls-law', 'simd-gpus', 'ai-gpus', 'cluster-scheduling', "concurrency-models", "stateless-stateful", "connection-pooling", "monolith-microservices", "containers-kubernetes", "job-scheduling", "load-testing", "workflow-engines", "profiling-gc"] },
  { id: 'agree', tint: '#f08bd0', name: 'Many machines, one truth', about: 'Getting separate machines to agree', band: 2, across: 3, topics: ['cap-theorem', 'consensus-raft', 'clocks-ordering', 'leader-election-locks', 'crdts', 'multi-region', 'quorums', 'two-phase-commit', 'gossip', 'consistency-models', 'paxos', 'failure-detection', 'merkle-anti-entropy'] },
  { id: 'data', tint: '#8fa2ff', name: 'Databases', about: 'Storing data and getting it back', band: 2, across: 4, topics: ['sql-nosql', 'indexes-slow-queries', 'transactions-locks', 'isolation-levels', 'storage-engines', 'replication', 'sharding', 'data-modelling', 'unique-ids', 'object-storage', 'pg-use-types-constraints-and-jsonb', 'pg-use-reading-explain', 'pg-use-migrations-without-downtime', 'pg-use-connection-pooling-with-pgbouncer', 'pg-use-backups-and-point-in-time-recovery', 'pg-use-watching-it-pg-stat-statements', 'pg-use-read-replicas-in-practice', 'pg-use-partitioning-big-tables', 'pg-inside-process-model', 'pg-inside-8-kb-pages-and-shared-buffers', 'pg-inside-heap-tuples-and-the-tuple-header', 'pg-inside-b-tree-indexes', 'pg-inside-mvcc-and-snapshots', 'pg-inside-wal-and-checkpoints', 'pg-inside-vacuum-and-autovacuum', 'pg-inside-locks-and-deadlocks', 'pg-inside-parser-rewriter-and-planner', 'pg-inside-statistics-and-cost-estimates', 'pg-inside-the-executor-and-its-nodes', 'pg-inside-streaming-replication', 'pg-inside-crash-recovery', 'pg-inside-logical-decoding', 'pg-cloud-provisioning-on-demand', 'pg-cloud-multi-tenancy', 'pg-cloud-connection-pooling-at-the-edge', 'pg-cloud-high-availability-with-patroni', 'pg-cloud-backups-and-point-in-time-restore', 'pg-cloud-upgrades-without-downtime', 'pg-cloud-noisy-neighbours', 'pg-cloud-storage-that-grows', 'pg-cloud-encryption-and-network-isolation', 'pg-cloud-monitoring-every-database', 'pg-cloud-metering-and-billing', 'pg-cloud-labs-on-demand', 'redis-cloud-provisioning-valkey-on-demand', 'redis-cloud-multi-tenancy', 'redis-cloud-settings-customers-may-change', 'redis-cloud-automatic-failover', 'redis-cloud-resharding-live', 'redis-cloud-backups-and-restore', 'redis-cloud-upgrades-without-downtime', 'redis-cloud-memory-limits-that-hold', 'redis-cloud-noisy-neighbours', 'redis-cloud-tls-acls-and-private-networks', 'redis-cloud-monitoring-every-cache', 'redis-cloud-metering-memory-and-requests', 'redis-cloud-labs-on-demand', 'document-databases', 'graph-databases', 'time-series', 'data-tiering', 'wide-column', 'distributed-indexes', 'distributed-sql', 'approximate-counting', 'social-graph'] },
  { id: 'run', tint: '#4fd1b5', name: 'Running it', about: 'Knowing how it is doing', band: 3, across: 3, topics: ['ci-cd', 'infrastructure-as-code', 'observability', 'alerting-on-call', 'slos-error-budgets', 'incidents-postmortems', 'disaster-recovery', 'chaos-engineering', 'testing-distributed-systems', "what-a-cloud-is", "iaas-paas-saas", "regions-availability-zones", "shared-responsibility", "managed-databases", "serverless-functions", "cloud-cost", "multi-cloud-lock-in", "inside-data-centre", "racks-top-of-rack", "zone-failure-domains", "hypervisors", "microvms", "vm-placement", "software-defined-networking", "network-block-storage", "control-data-plane", "cell-based-architecture", "machine-learning", "training-inference", "neural-networks", "embeddings", "tokens", "transformers-attention", "large-language-models", "fine-tuning", "prompting", "retrieval-augmented-generation", "agents-tool-use", "evaluating-ai", "gpu-memory-bandwidth", "gpu-cluster-networks", "ai-power-cooling", "model-parallelism", "training-checkpoints", "model-serving", "continuous-batching", "kv-cache", "quantisation", "vector-databases", "embedding-pipelines", "ai-cost-capacity", "aws-regions-and-availability-zones", "aws-iam", "aws-vpc", "aws-ec2", "aws-auto-scaling", "aws-lambda", "aws-ecs-and-fargate", "aws-eks", "aws-s3", "aws-ebs", "aws-rds-and-aurora", "aws-dynamodb", "aws-elasticache", "aws-elastic-load-balancing", "aws-route-53", "aws-cloudfront", "aws-api-gateway", "aws-sqs-and-sns", "aws-eventbridge-and-kinesis", "aws-cloudwatch", "aws-cloudformation", "gcp-projects-folders-and-organisations", "gcp-regions-and-zones", "gcp-cloud-iam", "gcp-vpc-networks", "gcp-compute-engine", "gcp-gke", "gcp-cloud-run", "gcp-cloud-run-functions", "gcp-cloud-storage", "gcp-persistent-disk", "gcp-cloud-sql", "gcp-spanner", "gcp-firestore-and-bigtable", "gcp-memorystore", "gcp-cloud-load-balancing", "gcp-cloud-dns", "gcp-cloud-cdn", "gcp-pub-sub", "gcp-bigquery", "gcp-cloud-monitoring-and-logging", "azure-subscriptions-and-resource-groups", "azure-regions-and-availability-zones", "azure-microsoft-entra-id-and-azure-rbac", "azure-virtual-network", "azure-virtual-machines-and-scale-sets", "azure-app-service", "azure-azure-functions", "azure-aks", "azure-container-apps", "azure-blob-storage", "azure-managed-disks", "azure-azure-sql-database", "azure-cosmos-db", "azure-azure-cache-for-redis", "azure-consistency-models", "azure-load-balancer-and-application-gateway", "azure-front-door", "azure-azure-dns", "azure-service-bus", "azure-event-hubs-and-event-grid", "azure-azure-monitor", "azure-bicep-and-arm-templates", 'cloud-build-regions-zones-and-cells', 'cloud-build-what-customers-buy', 'cloud-build-colocation-or-your-own-data-centre', 'cloud-build-power-and-cooling', 'cloud-build-bare-metal-provisioning', 'cloud-build-a-host-operating-system', 'cloud-build-firmware-and-hardware-failures', 'cloud-build-hypervisors-kvm-and-qemu', 'cloud-build-images-and-boot', 'cloud-build-leaf-spine-and-bgp', 'cloud-build-overlays-vxlan-open-vswitch-and-ovn', 'cloud-build-public-ips-and-nat', 'cloud-build-block-storage-with-ceph-rbd', 'cloud-build-erasure-coding', 'cloud-build-snapshots', 'cloud-build-the-cloud-api', 'cloud-build-identity-and-access', 'cloud-build-quotas-and-limits', 'cloud-build-multi-tenancy-and-isolation', 'cloud-build-upgrades-without-downtime', 'cloud-build-metering-and-billing', 'cloud-build-labs-on-demand', 'k8s-cloud-a-control-plane-per-customer', 'k8s-cloud-hosted-control-planes', 'k8s-cloud-node-pools', 'k8s-cloud-cluster-api', 'log-pipelines', 'secrets-management', 'encryption', 'privacy-compliance', 'cost-optimisation'] },
  { id: 'whole', tint: '#dfe4f5', name: 'Whole systems', about: 'Everything together, from a blank page', band: 3, across: 6, topics: ['back-of-envelope', 'design-url-shortener', 'design-chat-system', 'design-news-feed', 'design-payment-system', 'design-kv-store', 'search-indexing', 'design-proximity-service', 'design-pastebin', 'design-leaderboard', 'design-autocomplete', 'design-notifications', 'design-photo-sharing', 'design-web-crawler', 'design-ticket-booking', 'design-flash-sale', 'design-ride-hailing', 'design-video-platform', 'design-file-sync', 'design-collab-editing', 'design-monitoring', 'design-job-scheduler', 'design-ad-clicks', 'design-stock-exchange', 'design-message-queue', 'design-rate-limiter'] },
]

/** A name of a word or two for each place, short enough to stand under its part in the world. */
export const SHORT: Record<string, string> = {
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

  "http-caching": "HTTP cache",
  "bloom-filters": "Bloom filters",
  "eviction-policies": "Cache policies",

  "job-scheduling": "Job scheduling",
  "load-testing": "Load testing",
  "workflow-engines": "Durable workflows",
  "profiling-gc": "Profiling and GC",

  "concurrency-models": "Concurrency",
  "stateless-stateful": "Service state",
  "connection-pooling": "Connection pools",
  "monolith-microservices": "Service boundaries",
  "containers-kubernetes": "Containers and K8s",

  "reverse-proxy": "Reverse proxy",
  "sticky-sessions": "Session affinity",
  "api-keys-signing": "Request signing",
  "graceful-shutdown": "Graceful shutdown",
  "feature-flags": "Feature flags",

  "serialization": "Serialization",
  "graphql": "GraphQL",
  "grpc-protobuf": "gRPC",
  "webhooks": "Webhooks",
  "async-apis": "Async APIs",
  "oauth-oidc": "OAuth and OIDC",
  "edge-compute": "Edge functions",
  "video-streaming": "Adaptive video",

  "aws-regions-and-availability-zones": "Regions and availa",
  "aws-iam": "IAM",
  "aws-vpc": "VPC",
  "aws-ec2": "EC2",
  "aws-auto-scaling": "Auto Scaling",
  "aws-lambda": "Lambda",
  "aws-ecs-and-fargate": "ECS and Fargate",
  "aws-eks": "EKS",
  "aws-s3": "Amazon S3",
  "aws-ebs": "EBS",
  "aws-rds-and-aurora": "RDS and Aurora",
  "aws-dynamodb": "DynamoDB",
  "aws-elasticache": "ElastiCache",
  "aws-elastic-load-balancing": "Elastic Load Balan",
  "aws-route-53": "Route 53",
  "aws-cloudfront": "CloudFront",
  "aws-api-gateway": "API Gateway",
  "aws-sqs-and-sns": "SQS and SNS",
  "aws-eventbridge-and-kinesis": "EventBridge and Ki",
  "aws-cloudwatch": "CloudWatch",
  "aws-cloudformation": "CloudFormation",
  "gcp-projects-folders-and-organisations": "Projects, folders ",
  "gcp-regions-and-zones": "Regions and zones",
  "gcp-cloud-iam": "Cloud IAM",
  "gcp-vpc-networks": "VPC networks",
  "gcp-compute-engine": "Compute Engine",
  "gcp-gke": "GKE",
  "gcp-cloud-run": "Cloud Run",
  "gcp-cloud-run-functions": "Cloud Run function",
  "gcp-cloud-storage": "Cloud Storage",
  "gcp-persistent-disk": "Persistent Disk",
  "gcp-cloud-sql": "Cloud SQL",
  "gcp-spanner": "Spanner",
  "gcp-firestore-and-bigtable": "Firestore and Bigt",
  "gcp-memorystore": "Memorystore",
  "gcp-cloud-load-balancing": "Cloud Load Balanci",
  "gcp-cloud-dns": "Cloud DNS",
  "gcp-cloud-cdn": "Cloud CDN",
  "gcp-pub-sub": "Pub/Sub",
  "gcp-bigquery": "BigQuery",
  "gcp-cloud-monitoring-and-logging": "Cloud Monitoring a",
  "azure-subscriptions-and-resource-groups": "Subscriptions and ",
  "azure-regions-and-availability-zones": "Regions and availa",
  "azure-microsoft-entra-id-and-azure-rbac": "Microsoft Entra ID",
  "azure-virtual-network": "Virtual Network",
  "azure-virtual-machines-and-scale-sets": "Virtual Machines a",
  "azure-app-service": "App Service",
  "azure-azure-functions": "Azure Functions",
  "azure-aks": "AKS",
  "azure-container-apps": "Container Apps",
  "azure-blob-storage": "Blob Storage",
  "azure-managed-disks": "Managed Disks",
  "azure-azure-sql-database": "Azure SQL Database",
  "azure-cosmos-db": "Cosmos DB",
  "azure-azure-cache-for-redis": "Azure Cache for Re",
  "azure-consistency-models": "Consistency models",
  "azure-load-balancer-and-application-gateway": "Load Balancer and ",
  "azure-front-door": "Front Door",
  "azure-azure-dns": "Azure DNS",
  "azure-service-bus": "Service Bus",
  "azure-event-hubs-and-event-grid": "Event Hubs and Eve",
  "azure-azure-monitor": "Azure Monitor",
  "azure-bicep-and-arm-templates": "Bicep and ARM temp",

  "what-a-cloud-is": "What a cloud is",
  "iaas-paas-saas": "IaaS, PaaS and Saa",
  "regions-availability-zones": "Regions and availa",
  "shared-responsibility": "The shared respons",
  "managed-databases": "Managed databases",
  "serverless-functions": "Serverless functio",
  "cloud-cost": "Cost and the cloud",
  "multi-cloud-lock-in": "Multi-cloud and lo",
  "inside-data-centre": "Inside a data cent",
  "racks-top-of-rack": "Servers, racks and",
  "zone-failure-domains": "Availability zones",
  "hypervisors": "Hypervisors: KVM a",
  "microvms": "MicroVMs: Firecrac",
  "vm-placement": "Placing a VM",
  "software-defined-networking": "Software-defined n",
  "network-block-storage": "Network block stor",
  "control-data-plane": "Control plane and ",
  "cell-based-architecture": "Cell-based archite",
  "machine-learning": "What machine learn",
  "training-inference": "Training and infer",
  "neural-networks": "Neural networks",
  "embeddings": "Embeddings",
  "tokens": "Tokens",
  "transformers-attention": "Transformers and a",
  "large-language-models": "Large language mod",
  "fine-tuning": "Fine-tuning",
  "prompting": "Prompting",
  "retrieval-augmented-generation": "Retrieval-augmente",
  "agents-tool-use": "Agents and tool us",
  "evaluating-ai": "Evaluating AI syst",
  "gpu-memory-bandwidth": "GPUs and memory ba",
  "gpu-cluster-networks": "GPU clusters and t",
  "ai-power-cooling": "Power and cooling ",
  "model-parallelism": "Data, tensor and p",
  "training-checkpoints": "Checkpoints and fa",
  "model-serving": "Model serving",
  "continuous-batching": "Batching and conti",
  "kv-cache": "The KV cache",
  "quantisation": "Quantisation",
  "vector-databases": "Vector databases",
  "embedding-pipelines": "Embedding pipeline",
  "ai-cost-capacity": "Cost and capacity ",

  'quorums': "Quorums",
  'two-phase-commit': "Two-phase commit",
  'gossip': "Gossip",
  'testing-distributed-systems': "Distributed tests",
  'threads-processes': "Threads",
  'locks-races': "Locks & races",
  'amdahls-law': "Amdahl's law",
  'simd-gpus': "SIMD & GPUs",
  'ai-gpus': "AI on GPUs",
  'cluster-scheduling': "Cluster scheduler",

  'http2-http3': 'HTTP/2 & HTTP/3', 'internet-routing-bgp': 'BGP routing',
  'client-server': 'Client & server', 'http-https': 'HTTP & HTTPS', 'apis-rest': 'APIs & REST', 'realtime-websockets': 'WebSockets', 'authn-authz': 'Sign-in & access',
  dns: 'DNS', cdn: 'CDN',
  'rate-limiting': 'Rate limiting', 'api-gateway': 'API gateway', 'load-balancer': 'Load balancer', 'health-checks-failover': 'Health checks', 'load-shedding': 'Load shedding', 'safe-deploys': 'Safe deploys',
  'scaling-up-out': 'Scaling', 'capacity-autoscaling': 'Autoscaling', 'timeouts-retries-backoff': 'Timeouts & retries', 'circuit-breakers-bulkheads': 'Circuit breakers', idempotency: 'Idempotency', backpressure: 'Backpressure', 'tail-latency': 'Tail latency', 'service-discovery-mesh': 'Service mesh',
  'networking-basics': 'Networking', 'tcp-internals': 'Inside TCP', 'ip-addressing-nat': 'IP and NAT', 'tls': 'TLS', 'network-debugging': 'Net debugging', 'mtu-loss-latency': 'MTU and loss', 'page-load': 'Page load', 'cookies-sessions': 'Cookies', 'ddos-waf': 'DDoS & WAF', 'anycast-gslb': 'Anycast',
  'ci-cd': 'CI/CD', 'infrastructure-as-code': 'Infra as code', 'alerting-on-call': 'Alerting', 'incidents-postmortems': 'Incidents', 'disaster-recovery': 'Disaster recovery',
  caching: 'Caching', 'cache-invalidation': 'Invalidation', 'cache-stampede': 'Stampedes', 'distributed-cache': 'Cache clusters', 'multi-level-cache': 'Cache layers',
  'message-queues': 'Message queues', 'pub-sub': 'Pub/sub', 'outbox-cdc': 'Outbox & CDC', sagas: 'Sagas', 'stream-processing': 'Streams', 'event-sourcing-cqrs': 'Event sourcing', 'batch-processing': 'Batch jobs',
  'sql-nosql': 'SQL & NoSQL', 'indexes-slow-queries': 'Indexes', 'transactions-locks': 'Transactions', 'isolation-levels': 'Isolation levels', 'storage-engines': 'Storage engines', replication: 'Replication', sharding: 'Sharding', 'data-modelling': 'Data modelling', 'unique-ids': 'Unique IDs', 'object-storage': 'Object storage',
  'cap-theorem': 'CAP theorem', 'consensus-raft': 'Consensus', 'clocks-ordering': 'Clocks', 'leader-election-locks': 'Leader election', crdts: 'CRDTs', 'multi-region': 'Multi-region',
  observability: 'Observability', 'slos-error-budgets': 'SLOs', 'chaos-engineering': 'Chaos engineering',
  'design-url-shortener': 'URL shortener', 'design-chat-system': 'Chat system', 'design-news-feed': 'News feed', 'design-payment-system': 'Payments', 'design-kv-store': 'Key-value store', 'search-indexing': 'Search', 'back-of-envelope': 'Estimation', 'design-proximity-service': 'Nearby places',
}

/** The way a request travels between districts: a line with messages moving along it. */
export const FLOWS: [from: string, to: string][] = [
  ['web', 'edge'],
  ['edge', 'door'],
  ['door', 'servers'],
  ['servers', 'cache'],
  ['cache', 'queues'],
  ['servers', 'data'],
  ['data', 'agree'],
]

/**
 * The ways a request really travels, place by place: drawn over the world as arcs with messages flying along them.
 * The first is a page being fetched, from the client down to the copies of the data; the second is work the
 * servers hand on to be done later.
 */
export const ROUTES: string[][] = [
  ['client-server', 'dns', 'cdn', 'rate-limiting', 'api-gateway', 'load-balancer', 'scaling-up-out', 'caching', 'sql-nosql', 'replication'],
  ['scaling-up-out', 'message-queues', 'pub-sub', 'stream-processing'],
]

/** The fields of computer science this platform is for. Only the first is built. */
export const FIELDS: { id: string; name: string; ready: boolean }[] = [
  { id: 'system-design', name: 'System design', ready: true },
  { id: 'networks', name: 'Networks', ready: false },
  { id: 'databases', name: 'Databases', ready: false },
  { id: 'operating-systems', name: 'Operating systems', ready: false },
  { id: 'algorithms', name: 'Algorithms', ready: false },
  { id: 'security', name: 'Security', ready: false },
]

/** Size of one topic's cell on a platform, and the room between platforms and bands. */
export const CELL = { w: 4.7, d: 3.3, pad: 0.6, gap: 2.0, bandGap: 5.4 }

export interface Place {
  id: string
  lesson: Lesson
  /** A name of a word or two. */
  short: string
  /** Its name stands above it, not under it: the back row of a platform with two rows, so no name lies between the rows. */
  nameAbove: boolean
  /** The part that stands for the topic, at its place in the world. */
  node: SceneNode
  district: string
}

export interface Platform {
  district: District
  x: number
  z: number
  w: number
  d: number
  places: Place[]
}

export interface World {
  platforms: Platform[]
  places: Place[]
  flows: { from: Vec3; to: Vec3 }[]
  /** The whole world's size, centred on 0,0. */
  width: number
  depth: number
}

const planned: Record<string, NodeType> = {}
for (const road of Object.values(data as Record<string, { modules: { topics: { id: string; model?: string }[] }[] }>))
  for (const m of road.modules) for (const t of m.topics) if (t.model) planned[t.id] = t.model as NodeType

/** The part that stands for a topic wherever it is shown as a place. */
export const modelOf = (topic: string): NodeType => MODEL[topic] ?? planned[topic] ?? 'cloud'

/** What stands at a place: the topic it opens, its short name, and the part drawn there. */
export type Standing = Pick<Place, 'lesson' | 'short'> & { type: NodeType; label: string; tech?: string }

/** Room between platforms and between bands, where a world needs less than the usual. */
export type Spacing = Pick<typeof CELL, 'gap' | 'bandGap'>

/**
 * Lay a world out: bands of platforms, each platform a grid of its places. `standing` says what stands at a
 * place (nothing, if it does not exist); `flows` are the lines between districts.
 */
export function layOut(districts: District[], standing: (id: string) => Standing | undefined, flowsBetween: [from: string, to: string][] = [], spacing: Spacing = CELL): World {
  const bands = [...new Set(districts.map((d) => d.band))].sort((a, b) => a - b)
  const sized = districts.map((district) => {
    const rows = Math.ceil(district.topics.length / district.across)
    return { district, rows, w: district.across * CELL.w + CELL.pad * 2, d: rows * CELL.d + CELL.pad * 2 }
  })
  const widths = bands.map((b) => sized.filter((s) => s.district.band === b).reduce((n, s, i) => n + s.w + (i ? spacing.gap : 0), 0))
  const depths = bands.map((b) => Math.max(...sized.filter((s) => s.district.band === b).map((s) => s.d)))
  const width = Math.max(...widths)
  const depth = depths.reduce((n, d, i) => n + d + (i ? spacing.bandGap : 0), 0)
  const platforms: Platform[] = []
  let z = -depth / 2
  bands.forEach((band, b) => {
    let x = -widths[b] / 2
    for (const s of sized.filter((p) => p.district.band === band)) {
      const places: Place[] = s.district.topics.flatMap((id, i) => {
        const what = standing(id)
        if (!what) return []
        const pos: Vec3 = [x + CELL.pad + ((i % s.district.across) + 0.5) * CELL.w, 0, z + CELL.pad + (Math.floor(i / s.district.across) + 0.5) * CELL.d]
        return [{ id, lesson: what.lesson, short: what.short, nameAbove: s.rows > 1 && Math.floor(i / s.district.across) === 0, district: s.district.id, node: { id, type: what.type, pos, label: what.label, tech: what.tech } }]
      })
      // A platform shallower than its band sits in the middle of the band's depth.
      platforms.push({ district: s.district, x, z: z + (depths[b] - s.d) / 2, w: s.w, d: s.d, places: places.map((p) => ({ ...p, node: { ...p.node, pos: [p.node.pos[0], 0, p.node.pos[2] + (depths[b] - s.d) / 2] } })) })
      x += s.w + spacing.gap
    }
    z += depths[b] + spacing.bandGap
  })
  const centre = (id: string) => {
    const p = platforms.find((q) => q.district.id === id)!
    return [p.x + p.w / 2, p.z + p.d / 2, p.w / 2, p.d / 2] as const
  }
  // A flow runs from the edge of one platform to the edge of the next, along the straight line between their middles.
  const flows = flowsBetween.map(([a, b]) => {
    const [ax, az, aw, ad] = centre(a)
    const [bx, bz, bw, bd] = centre(b)
    const dx = bx - ax
    const dz = bz - az
    const out = (hw: number, hd: number) => Math.min(Math.abs(dx) > 0.01 ? hw / Math.abs(dx) : Infinity, Math.abs(dz) > 0.01 ? hd / Math.abs(dz) : Infinity)
    const ta = out(aw, ad)
    const tb = out(bw, bd)
    return { from: [ax + dx * ta, 0.05, az + dz * ta] as Vec3, to: [bx - dx * tb, 0.05, bz - dz * tb] as Vec3 }
  })
  return { platforms, places: platforms.flatMap((p) => p.places), flows, width, depth }
}

let made: World | undefined

/** The world of topics: every topic of the curriculum, on the platform of its district. Built once. */
export function world(): World {
  if (made) return made
  const byId = new Map(lessons.map((l) => [l.meta.id, l]))
  made = layOut(
    DISTRICTS,
    (id) => {
      const lesson = byId.get(id)
      if (!lesson) return undefined
      const type = modelOf(id)
      return { lesson, short: SHORT[id] ?? lesson.meta.title, type, label: lesson.meta.title, tech: lesson.scene.nodes.find((n) => n.type === type && n.tech)?.tech }
    },
    FLOWS,
  )
  return made
}

/** The district a topic stands in. */
export const districtOf = (topic: string) => DISTRICTS.find((d) => d.topics.includes(topic))
