/** The 150-topic system design plan, part by part, in order: [id, title]. */
export const PLAN150: Record<string, [string, string][]> = {
 "web": [
  [
   "networking-basics",
   "Networking basics: IP, TCP and UDP"
  ],
  [
   "tcp-internals",
   "Inside TCP"
  ],
  [
   "ip-addressing-nat",
   "IPv4, IPv6 and NAT"
  ],
  [
   "tls",
   "TLS: the handshake and certificates"
  ],
  [
   "network-debugging",
   "Debugging a network"
  ],
  [
   "mtu-loss-latency",
   "MTU, packet loss and latency"
  ],
  [
   "client-server",
   "Client & Server"
  ],
  [
   "page-load",
   "How a browser loads a page"
  ],
  [
   "http-https",
   "HTTP and HTTPS"
  ],
  [
   "cookies-sessions",
   "Cookies and sessions"
  ],
  [
   "apis-rest",
   "APIs and REST"
  ],
  [
   "serialization",
   "Serialization: JSON, Protobuf, Avro"
  ],
  [
   "graphql",
   "GraphQL"
  ],
  [
   "grpc-protobuf",
   "gRPC and Protocol Buffers"
  ],
  [
   "http2-http3",
   "HTTP/2 and HTTP/3"
  ],
  [
   "webhooks",
   "Webhooks"
  ],
  [
   "async-apis",
   "Long-running requests and async APIs"
  ],
  [
   "realtime-websockets",
   "Real-time: WebSockets and polling"
  ],
  [
   "authn-authz",
   "Authentication and authorisation"
  ],
  [
   "oauth-oidc",
   "OAuth 2.0, OpenID Connect and single sign-on"
  ]
 ],
 "edge": [
  [
   "dns",
   "DNS"
  ],
  [
   "cdn",
   "Content Delivery Network"
  ],
  [
   "ddos-waf",
   "DDoS protection and web firewalls"
  ],
  [
   "anycast-gslb",
   "Anycast and global traffic routing"
  ],
  [
   "edge-compute",
   "Edge computing and edge functions"
  ],
  [
   "video-streaming",
   "Video streaming and adaptive bitrate"
  ]
 ],
 "door": [
  [
   "reverse-proxy",
   "Reverse proxies"
  ],
  [
   "load-balancer",
   "Load Balancer"
  ],
  [
   "sticky-sessions",
   "Sticky sessions and session affinity"
  ],
  [
   "rate-limiting",
   "Rate Limiting"
  ],
  [
   "api-keys-signing",
   "API keys and request signing"
  ],
  [
   "api-gateway",
   "API Gateway & Microservices"
  ],
  [
   "health-checks-failover",
   "Health checks and failover"
  ],
  [
   "graceful-shutdown",
   "Graceful shutdown and connection draining"
  ],
  [
   "feature-flags",
   "Feature flags"
  ],
  [
   "load-shedding",
   "Load shedding and graceful degradation"
  ],
  [
   "safe-deploys",
   "Safe deploys: blue-green, canary, rollback"
  ]
 ],
 "servers": [
  [
   "concurrency-models",
   "Processes, threads and event loops"
  ],
  [
   "stateless-stateful",
   "Stateless and stateful services"
  ],
  [
   "connection-pooling",
   "Connection pooling"
  ],
  [
   "scaling-up-out",
   "Scaling up and scaling out"
  ],
  [
   "monolith-microservices",
   "Monoliths and microservices"
  ],
  [
   "containers-kubernetes",
   "Containers and Kubernetes"
  ],
  [
   "serverless-functions",
   "Serverless functions"
  ],
  [
   "timeouts-retries-backoff",
   "Timeouts, retries and backoff"
  ],
  [
   "idempotency",
   "Idempotency: safe to do twice"
  ],
  [
   "circuit-breakers-bulkheads",
   "Circuit breakers and bulkheads"
  ],
  [
   "job-scheduling",
   "Job scheduling and cron at scale"
  ],
  [
   "load-testing",
   "Load testing"
  ],
  [
   "capacity-autoscaling",
   "Capacity planning and autoscaling"
  ],
  [
   "backpressure",
   "Backpressure and flow control"
  ],
  [
   "tail-latency",
   "Tail latency"
  ],
  [
   "service-discovery-mesh",
   "Service discovery and service mesh"
  ],
  [
   "workflow-engines",
   "Workflow engines and durable execution"
  ],
  [
   "profiling-gc",
   "Performance profiling and garbage collection"
  ],
  [
   "cell-based-architecture",
   "Cell-based architecture"
  ]
 ],
 "cache": [
  [
   "http-caching",
   "Browser and HTTP caching"
  ],
  [
   "caching",
   "Caching"
  ],
  [
   "cache-invalidation",
   "Cache invalidation and consistency"
  ],
  [
   "cache-stampede",
   "Cache stampede and hot keys"
  ],
  [
   "distributed-cache",
   "Distributed caches: Redis and Memcached"
  ],
  [
   "multi-level-cache",
   "Local and shared caches"
  ],
  [
   "bloom-filters",
   "Bloom filters and probabilistic structures"
  ],
  [
   "eviction-policies",
   "Eviction policies: LRU, LFU and noeviction"
  ]
 ],
 "data": [
  [
   "sql-nosql",
   "SQL and NoSQL databases"
  ],
  [
   "key-value-stores",
   "Key-value stores"
  ],
  [
   "data-modelling",
   "Data modelling and denormalisation"
  ],
  [
   "indexes-slow-queries",
   "Indexes and slow queries"
  ],
  [
   "document-databases",
   "Document databases"
  ],
  [
   "graph-databases",
   "Graph databases"
  ],
  [
   "time-series",
   "Time-series databases"
  ],
  [
   "replication",
   "Database Replication"
  ],
  [
   "sharding",
   "Sharding & Consistent Hashing"
  ],
  [
   "transactions-locks",
   "Transactions and locks"
  ],
  [
   "isolation-levels",
   "Isolation levels and anomalies"
  ],
  [
   "schema-migrations",
   "Schema migrations without downtime"
  ],
  [
   "backups-pitr",
   "Backups and point-in-time recovery"
  ],
  [
   "data-tiering",
   "Data retention, archiving and tiered storage"
  ],
  [
   "unique-ids",
   "Unique IDs at scale"
  ],
  [
   "object-storage",
   "Object storage and large uploads"
  ],
  [
   "storage-engines",
   "Storage engines: LSM trees and B-trees"
  ],
  [
   "mvcc",
   "MVCC: many versions of a row"
  ],
  [
   "wide-column",
   "Wide-column stores"
  ],
  [
   "distributed-indexes",
   "Secondary indexes in a distributed database"
  ],
  [
   "distributed-sql",
   "Distributed SQL with CockroachDB"
  ],
  [
   "vector-search",
   "Vector databases and similarity search"
  ],
  [
   "approximate-counting",
   "Counting at scale with HyperLogLog"
  ]
 ],
 "queues": [
  [
   "task-queues",
   "Task queues and background jobs"
  ],
  [
   "message-queues",
   "Message Queues"
  ],
  [
   "pub-sub",
   "Publish and subscribe"
  ],
  [
   "event-driven",
   "Event-driven architecture"
  ],
  [
   "kafka-partitions",
   "Kafka partitions, consumer groups and lag"
  ],
  [
   "delayed-messages",
   "Delayed and scheduled messages"
  ],
  [
   "sagas",
   "Distributed transactions and sagas"
  ],
  [
   "outbox-cdc",
   "Outbox and change data capture"
  ],
  [
   "ordering-dedup",
   "Message ordering and deduplication"
  ],
  [
   "event-sourcing-cqrs",
   "Event sourcing and CQRS"
  ],
  [
   "log-compaction",
   "Log compaction and retention"
  ],
  [
   "stream-processing",
   "Stream processing and exactly-once"
  ],
  [
   "stream-joins",
   "Stream joins and windows"
  ],
  [
   "batch-processing",
   "Batch processing and data warehouses"
  ],
  [
   "lambda-kappa",
   "Lambda and Kappa architectures"
  ]
 ],
 "agree": [
  [
   "cap-theorem",
   "CAP Theorem"
  ],
  [
   "quorums",
   "Quorums: reading and writing to a majority"
  ],
  [
   "consistency-models",
   "Consistency models"
  ],
  [
   "two-phase-commit",
   "Two-phase commit"
  ],
  [
   "consensus-raft",
   "Consensus: Raft and Paxos"
  ],
  [
   "paxos",
   "Paxos, step by step"
  ],
  [
   "clocks-ordering",
   "Clocks and event ordering"
  ],
  [
   "leader-election-locks",
   "Leader election and distributed locks"
  ],
  [
   "failure-detection",
   "Failure detection"
  ],
  [
   "gossip",
   "Gossip and membership"
  ],
  [
   "merkle-anti-entropy",
   "Merkle trees and anti-entropy"
  ],
  [
   "crdts",
   "Conflict-free data types"
  ],
  [
   "multi-region",
   "Multi-region and geo-replication"
  ]
 ],
 "run": [
  [
   "ci-cd",
   "CI/CD pipelines"
  ],
  [
   "infrastructure-as-code",
   "Infrastructure as code"
  ],
  [
   "observability",
   "Metrics, logs and traces"
  ],
  [
   "log-pipelines",
   "Log pipelines"
  ],
  [
   "alerting-on-call",
   "Alerting and on-call"
  ],
  [
   "slos-error-budgets",
   "SLOs and error budgets"
  ],
  [
   "incidents-postmortems",
   "Incident response and postmortems"
  ],
  [
   "disaster-recovery",
   "Disaster recovery: RPO and RTO"
  ],
  [
   "secrets-management",
   "Secrets management"
  ],
  [
   "encryption",
   "Encryption in transit and at rest"
  ],
  [
   "privacy-compliance",
   "Privacy and compliance: PII and GDPR"
  ],
  [
   "cost-optimisation",
   "Cost optimisation"
  ],
  [
   "multi-tenancy",
   "Multi-tenancy"
  ],
  [
   "chaos-engineering",
   "Chaos engineering"
  ]
 ],
 "whole": [
  [
   "back-of-envelope",
   "Back-of-the-envelope estimation"
  ],
  [
   "design-url-shortener",
   "Design a URL shortener"
  ],
  [
   "design-pastebin",
   "Design a pastebin"
  ],
  [
   "design-leaderboard",
   "Design a leaderboard"
  ],
  [
   "design-autocomplete",
   "Design search autocomplete"
  ],
  [
   "design-chat-system",
   "Design a chat system"
  ],
  [
   "design-news-feed",
   "Design a news feed"
  ],
  [
   "design-notifications",
   "Design a notification system"
  ],
  [
   "design-photo-sharing",
   "Design a photo-sharing app"
  ],
  [
   "search-indexing",
   "Search and indexing"
  ],
  [
   "design-web-crawler",
   "Design a web crawler"
  ],
  [
   "design-ticket-booking",
   "Design a ticket booking system"
  ],
  [
   "design-flash-sale",
   "Design a flash sale"
  ],
  [
   "design-proximity-service",
   "Design a nearby-places service"
  ],
  [
   "design-payment-system",
   "Design a payment system"
  ],
  [
   "design-kv-store",
   "Design a distributed key-value store"
  ],
  [
   "design-ride-hailing",
   "Design a ride-hailing service"
  ],
  [
   "design-video-platform",
   "Design a video platform"
  ],
  [
   "design-file-sync",
   "Design file sync"
  ],
  [
   "design-collab-editing",
   "Design collaborative editing"
  ],
  [
   "design-monitoring",
   "Design a metrics and monitoring system"
  ],
  [
   "design-job-scheduler",
   "Design a distributed job scheduler"
  ],
  [
   "design-ad-clicks",
   "Design ad click aggregation"
  ],
  [
   "design-stock-exchange",
   "Design a stock exchange"
  ],
  [
   "design-message-queue",
   "Design a distributed message queue"
  ],
  [
   "design-rate-limiter",
   "Design a global rate limiter"
  ]
 ]
}

const LESSON_ALIASES: Partial<Record<string, string>> = {
  'key-value-stores': 'design-kv-store',
  'schema-migrations': 'pg-use-migrations-without-downtime',
  'backups-pitr': 'pg-use-backups-and-point-in-time-recovery',
  mvcc: 'pg-inside-mvcc-and-snapshots',
  'vector-search': 'vector-databases',
  'multi-tenancy': 'cloud-build-multi-tenancy-and-isolation',
  'blob-storage': 'object-storage',
  'testing-distributed': 'testing-distributed-systems',
}

/** Some plan entries describe concepts that already have a lesson under another ID. */
export function systemDesignLessonId(id: string): string {
  return LESSON_ALIASES[id] ?? id
}
