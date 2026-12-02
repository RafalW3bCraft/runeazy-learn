import type { Lesson } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { DISTRICTS, layOut, modelOf, type District, type World } from './world'

/**
 * The real world: a second world beside the world of topics. Its places are real systems that their makers
 * have described in public, and its platforms are the companies that run them. Every topic of the curriculum
 * has one such system (its `realworld.json`): here they stand together, so a learner can go from company to
 * company and see what each one built, without going through the topics first.
 *
 * A place in this world has the id of its topic: opening it opens that topic's Real world step, and from there
 * the idea behind the system is one zoom away.
 */
export interface RealSystem {
  /** The id of the topic whose real-world case this is. */
  id: string
  lesson: Lesson
  /** The company, under one name however the case writes it. */
  company: string
  system: string
  /** A name of a word or two, to stand under its part in the world. */
  short: string
  headline: string
  /** The year its figures are from. */
  asOf: string
}

/**
 * One company for names the cases write in more than one way: Facebook and Meta are one, Amazon and Amazon Web
 * Services are one (DESIGN.md 9, By company). The key is also the name shown.
 */
const SAME: Record<string, string> = { Meta: 'Facebook', 'Meta (Facebook)': 'Facebook', 'Amazon Web Services': 'Amazon' }
export const companyKey = (name: string): string => SAME[name.trim()] ?? name.trim()

/** A name of a word or two for each real system, by the topic it belongs to. */
export const REAL_SHORT: Record<string, string> = {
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
  'tcp-internals': 'CUBIC',
  'ip-addressing-nat': 'NAT gateway',
  'tls': 'DST Root expiry',
  'network-debugging': 'Facebook outage',
  'mtu-loss-latency': 'PMTUD and ECMP',
  'redis-use-strings-and-counters': 'Atomic counters',
  'redis-use-hashes-lists-and-sets': 'Collections',
  'redis-use-sorted-sets': 'Sorted rankings',
  'redis-use-streams': 'Stream groups',
  'redis-use-keys-ttls-and-scan': 'Keys and SCAN',
  'redis-use-sessions-in-redis': 'Shared sessions',
  'redis-use-distributed-locks': 'Lease ownership',
  'redis-use-pub-sub-and-simple-queues': 'Delivery choices',
  'redis-use-pipelining': 'Command pipeline',
  'redis-use-multi-exec-and-watch': 'Optimistic check',
  'redis-use-lua-scripts-and-functions': 'Server-side logi',
  'redis-use-big-keys-and-slow-commands': 'Slow operations',
  'redis-use-maxmemory-and-eviction-policies': 'Memory policies',
  'redis-use-choosing-rdb-aof-or-both': 'Durable historie',
  'redis-use-replicas-and-sentinel': 'Replica failover',
  'redis-use-cluster-mode-for-clients': 'Cluster clients',
  'redis-use-acls-and-tls': 'Permissions and ',
  'redis-inside-ae-the-event-loop': 'Event loop',
  'redis-inside-resp-and-the-query-buffer': 'RESP parsing',
  'redis-inside-i-o-threads': 'I/O helpers',
  'redis-inside-the-command-table': 'Command dispatch',
  'redis-inside-the-dict-and-incremental-rehashing': 'Incremental dict',
  'redis-inside-listpack-and-intset': 'Compact encoding',
  'redis-inside-quicklist': 'Packed list node',
  'redis-inside-skiplists-for-sorted-sets': 'Skiplist levels',
  'redis-inside-sds-strings': 'Dynamic strings',
  'redis-inside-expiry-lazy-and-active': 'Expiry cleanup',
  'redis-inside-eviction-by-sampling': 'Sampled eviction',
  'redis-inside-jemalloc-and-fragmentation': 'Allocator pages',
  'redis-inside-rdb-snapshots-and-fork': 'Snapshot COW',
  'redis-inside-aof-and-rewrite': 'AOF compaction',
  'redis-inside-multi-part-aof': 'AOF manifests',
  'redis-inside-replication-and-the-backlog': 'Replica backlog',
  'redis-inside-how-sentinel-fails-over': 'Sentinel electio',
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
  "workflow-engines": "Durable workflow",
  "profiling-gc": "Profiling and GC",

  "concurrency-models": "Concurrency",
  "stateless-stateful": "Service state",
  "connection-pooling": "Connection pools",
  "monolith-microservices": "Service boundari",
  "containers-kubernetes": "Containers and K",

  "reverse-proxy": "Reverse proxy",
  "sticky-sessions": "Session affinity",
  "api-keys-signing": "Request signing",
  "graceful-shutdown": "Graceful shutdow",
  "feature-flags": "Feature flags",

  "serialization": "Serialization",
  "graphql": "GraphQL",
  "grpc-protobuf": "gRPC",
  "webhooks": "Webhooks",
  "async-apis": "Async APIs",
  "oauth-oidc": "OAuth and OIDC",
  "edge-compute": "Edge functions",
  "video-streaming": "Adaptive video",

  "aws-regions-and-availability-zones": "Regions and avai",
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
  "aws-elastic-load-balancing": "Elastic Load Bal",
  "aws-route-53": "Route 53",
  "aws-cloudfront": "CloudFront",
  "aws-api-gateway": "API Gateway",
  "aws-sqs-and-sns": "SQS and SNS",
  "aws-eventbridge-and-kinesis": "EventBridge and ",
  "aws-cloudwatch": "CloudWatch",
  "aws-cloudformation": "CloudFormation",
  "gcp-projects-folders-and-organisations": "Projects, folder",
  "gcp-regions-and-zones": "Regions and zone",
  "gcp-cloud-iam": "Cloud IAM",
  "gcp-vpc-networks": "VPC networks",
  "gcp-compute-engine": "Compute Engine",
  "gcp-gke": "GKE",
  "gcp-cloud-run": "Cloud Run",
  "gcp-cloud-run-functions": "Cloud Run functi",
  "gcp-cloud-storage": "Cloud Storage",
  "gcp-persistent-disk": "Persistent Disk",
  "gcp-cloud-sql": "Cloud SQL",
  "gcp-spanner": "Spanner",
  "gcp-firestore-and-bigtable": "Firestore and Bi",
  "gcp-memorystore": "Memorystore",
  "gcp-cloud-load-balancing": "Cloud Load Balan",
  "gcp-cloud-dns": "Cloud DNS",
  "gcp-cloud-cdn": "Cloud CDN",
  "gcp-pub-sub": "Pub/Sub",
  "gcp-bigquery": "BigQuery",
  "gcp-cloud-monitoring-and-logging": "Cloud Monitoring",
  "azure-subscriptions-and-resource-groups": "Subscriptions an",
  "azure-regions-and-availability-zones": "Regions and avai",
  "azure-microsoft-entra-id-and-azure-rbac": "Microsoft Entra ",
  "azure-virtual-network": "Virtual Network",
  "azure-virtual-machines-and-scale-sets": "Virtual Machines",
  "azure-app-service": "App Service",
  "azure-azure-functions": "Azure Functions",
  "azure-aks": "AKS",
  "azure-container-apps": "Container Apps",
  "azure-blob-storage": "Blob Storage",
  "azure-managed-disks": "Managed Disks",
  "azure-azure-sql-database": "Azure SQL Databa",
  "azure-cosmos-db": "Cosmos DB",
  "azure-azure-cache-for-redis": "Azure Cache for ",
  "azure-consistency-models": "Consistency mode",
  "azure-load-balancer-and-application-gateway": "Load Balancer an",
  "azure-front-door": "Front Door",
  "azure-azure-dns": "Azure DNS",
  "azure-service-bus": "Service Bus",
  "azure-event-hubs-and-event-grid": "Event Hubs and E",
  "azure-azure-monitor": "Azure Monitor",
  "azure-bicep-and-arm-templates": "Bicep and ARM te",

  "what-a-cloud-is": "What a cloud is",
  "iaas-paas-saas": "IaaS, PaaS and S",
  "regions-availability-zones": "Static stability",
  "shared-responsibility": "The shared respo",
  "managed-databases": "Managed database",
  "serverless-functions": "Serverless funct",
  "cloud-cost": "Cost and the clo",
  "multi-cloud-lock-in": "Multi-cloud and ",
  "inside-data-centre": "Inside a data ce",
  "racks-top-of-rack": "Servers, racks a",
  "zone-failure-domains": "Availability zon",
  "hypervisors": "Hypervisors: KVM",
  "microvms": "MicroVMs: Firecr",
  "vm-placement": "Placing a VM",
  "software-defined-networking": "Software-defined",
  "network-block-storage": "Network block st",
  "control-data-plane": "Control plane an",
  "cell-based-architecture": "Cell-based archi",
  "machine-learning": "What machine lea",
  "training-inference": "Training and inf",
  "neural-networks": "Neural networks",
  "embeddings": "Embeddings",
  "tokens": "Tokens",
  "transformers-attention": "Transformers and",
  "large-language-models": "Large language m",
  "fine-tuning": "Fine-tuning",
  "prompting": "Prompting",
  "retrieval-augmented-generation": "Retrieval-augmen",
  "agents-tool-use": "Agents and tool ",
  "evaluating-ai": "Evaluating AI sy",
  "gpu-memory-bandwidth": "GPUs and memory ",
  "gpu-cluster-networks": "GPU clusters and",
  "ai-power-cooling": "Power and coolin",
  "model-parallelism": "Data, tensor and",
  "training-checkpoints": "Checkpoints and ",
  "model-serving": "Model serving",
  "continuous-batching": "Batching and con",
  "kv-cache": "The KV cache",
  "quantisation": "Quantisation",
  "vector-databases": "Vector databases",
  "embedding-pipelines": "Embedding pipeli",
  "ai-cost-capacity": "Cost and capacit",

  'quorums': "Dynamo quorum",
  'two-phase-commit': "Prepared TX",
  'gossip': "Membership",
  'testing-distributed-systems': "Simulation",
  'threads-processes': "Pthreads",
  'locks-races': "Mutexes",
  'amdahls-law': "Parallel speedup",
  'simd-gpus': "CUDA warps",
  'ai-gpus': "Matrix maths",
  'cluster-scheduling': "Kube scheduler",

  'http2-http3': 'Google QUIC', 'internet-routing-bgp': 'DNS withdrawal',
  'back-of-envelope': 'Web stack 2016', 'data-modelling': 'TAO', 'unique-ids': 'Snowflake ids', 'object-storage': 'Vaults',
  'event-sourcing-cqrs': 'LMAX', 'batch-processing': 'Hive warehouse', 'service-discovery-mesh': 'SmartStack', 'design-proximity-service': 'H3',
  'load-balancer': 'Maglev', 'slos-error-budgets': 'Error budgets', 'authn-authz': 'Zanzibar', 'clocks-ordering': 'TrueTime', 'leader-election-locks': 'Chubby', 'tail-latency': 'Tail at Scale',
  cdn: 'Open Connect', 'circuit-breakers-bulkheads': 'Hystrix', 'outbox-cdc': 'DBLog', 'capacity-autoscaling': 'Scryer', 'chaos-engineering': 'Chaos Monkey',
  'api-gateway': 'API gateway', 'load-shedding': 'Cinnamon', sagas: 'Cadence', 'stream-processing': 'Ad events',
  replication: 'MySQL fleet', 'rate-limiting': 'API rate limits', 'search-indexing': 'Code search',
  'message-queues': 'Kafka', 'design-news-feed': 'FollowFeed', 'design-kv-store': 'Voldemort',
  'cap-theorem': 'Dynamo', 'health-checks-failover': 'Health checks', 'timeouts-retries-backoff': 'SDK retries', 'multi-region': 'Global tables',
  sharding: 'Message store', backpressure: 'Push messages',
  'transactions-locks': 'Inventory', idempotency: 'Payment Service',
  'design-chat-system': 'Messaging', 'safe-deploys': 'Deploys',
  'apis-rest': 'The API', 'design-payment-system': 'Ledger',
  caching: 'Memcache', 'cache-invalidation': 'Polaris', 'cache-stampede': 'groupcache', 'distributed-cache': 'EVCache', 'ddos-waf': 'Cloud Armor', 'cookies-sessions': 'SameSite Lax', 'networking-basics': 'QUIC', 'page-load': 'LCP A/B test', 'anycast-gslb': 'Bing anycast', 'ci-cd': 'Merge queue', 'incidents-postmortems': 'WAF outage', 'disaster-recovery': 'Site restores', 'infrastructure-as-code': 'Atlantis', 'alerting-on-call': 'Pager noise', 'multi-level-cache': 'L1/L2 cache', 'storage-engines': 'MyRocks',
  'design-url-shortener': 'bit.ly', dns: '1.1.1.1', 'isolation-levels': 'CockroachDB', 'realtime-websockets': 'Multiplayer', 'indexes-slow-queries': 'PostgreSQL',
  'consensus-raft': 'etcd', 'http-https': 'Certificates', 'sql-nosql': 'PostgreSQL', crdts: 'Roshi', 'pub-sub': 'Event Delivery', 'scaling-up-out': 'The servers',
  observability: 'Zipkin', 'client-server': 'Wikipedia.org',
}

/** The logo that stands on a company's parts, where the stage has one (engine/tech.ts). */
const LOGO: Record<string, string> = {
  Google: 'google', Netflix: 'netflix', Uber: 'uber', GitHub: 'github', Facebook: 'meta', Discord: 'discord', Shopify: 'shopify', Stripe: 'stripe',
  Bitly: 'bitly', Cloudflare: 'cloudflare', 'Cockroach Labs': 'cockroachdb', Figma: 'figma', GitLab: 'gitlab', Kubernetes: 'kubernetes',
  "Let's Encrypt": 'letsencrypt', Notion: 'notion', SoundCloud: 'soundcloud', Spotify: 'spotify', 'Stack Overflow': 'stackoverflow', Twitter: 'x', Wikipedia: 'wikipedia', Atlassian: 'atlassian',
}

let systems: RealSystem[] | undefined

/** Every real system, in the order of the topics. */
export function realSystems(): RealSystem[] {
  systems ??= lessons.flatMap((lesson) => {
    const real = lesson.real
    if (!real) return []
    const id = lesson.meta.id
    return [{ id, lesson, company: companyKey(real.company), system: real.system, short: REAL_SHORT[id] ?? real.system, headline: real.headline, asOf: real.asOf }]
  })
  return systems
}

export const realSystem = (id: string | null | undefined) => realSystems().find((s) => s.id === id)

/** The other systems of the same company. */
export const sameCompany = (id: string) => {
  const here = realSystem(id)
  return here ? realSystems().filter((s) => companyKey(s.company) === companyKey(here.company) && s.id !== id) : []
}

/** How wide a band of platforms may get before the next company starts a new band, in cells. */
const BAND_CELLS = 8
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * The companies as districts: those with the most systems first, packed into bands. A company's platform is
 * as many cells across as it takes to keep it to one or two rows.
 */
export function companies(systems = realSystems()): District[] {
  const by = new Map<string, RealSystem[]>()
  for (const s of systems) by.set(s.company, [...(by.get(s.company) ?? []), s])
  const ordered = [...by.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  let band = 0
  let used = 0
  return ordered.map(([name, own], i) => {
    const across = own.length > 4 ? 3 : own.length > 2 ? 2 : own.length
    if (used + across > BAND_CELLS) {
      band++
      used = 0
    }
    used += across
    return { id: slug(name), name, about: own.length === 1 ? '1 system' : `${own.length} systems`, topics: own.map((s) => s.id), band, across, tint: DISTRICTS[i % DISTRICTS.length].tint }
  })
}

/** The company a real system belongs to, as a district of the real world. */
export const companyOf = (id: string) => companies().find((c) => c.topics.includes(id))

let made: World | undefined

/** The real world, laid out: every company a platform, every real system a place on it. Built once. */
export function realWorld(): World {
  if (made) return made
  const byId = new Map(realSystems().map((s) => [s.id, s]))
  made = layOut(
    companies(),
    (id) => {
      const s = byId.get(id)
      return s && { lesson: s.lesson, short: s.short, type: modelOf(id), label: `${s.company}: ${s.system}`, tech: LOGO[s.company] }
    },
    [],
    { gap: 1.5, bandGap: 4.6 },
  )
  return made
}
