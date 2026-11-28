# Lesson diagram inventory

This proposal covers the 366 available lessons in the RunEazy catalogue. Each row names the visual format and the worked example the learner should see.

- **3D** shows where components sit, how traffic moves and what a physical or network failure affects.
- **2D** shows exact order, values or structure with a timeline, graph, chart, table or data-structure view.
- **Both** uses 3D for placement, topology or a failure boundary and a synchronized 2D view for exact state or measurements.

Use one diagram when it answers the question. A 2D lesson idea uses its authored diagram. Add 3D only when seeing component placement, a request path, or a failure boundary changes what the learner can understand.

## Coverage

| Topic area | Lessons | 3D | 2D | Both |
| --- | ---: | ---: | ---: | ---: |
| System design foundations | 70 | 1 | 50 | 19 |
| Networking, distributed and parallel computing | 12 | 0 | 8 | 4 |
| Cloud computing and infrastructure | 18 | 4 | 4 | 10 |
| AI and AI infrastructure | 24 | 0 | 21 | 3 |
| AWS | 21 | 2 | 11 | 8 |
| Google Cloud | 20 | 2 | 11 | 7 |
| Microsoft Azure | 22 | 1 | 14 | 7 |
| Web protocols, server operations and caching | 25 | 0 | 23 | 2 |
| PostgreSQL tools | 8 | 0 | 7 | 1 |
| PostgreSQL internals | 14 | 0 | 13 | 1 |
| Managed PostgreSQL | 12 | 0 | 5 | 7 |
| Building a cloud | 22 | 1 | 5 | 16 |
| Managed Redis and Valkey | 13 | 0 | 5 | 8 |
| Redis and Valkey tools | 17 | 0 | 15 | 2 |
| Redis and Valkey internals | 19 | 0 | 16 | 3 |
| Managed Kubernetes | 4 | 0 | 0 | 4 |
| Databases, messaging and distributed agreement | 20 | 0 | 17 | 3 |
| Operations and system design exercises | 25 | 0 | 19 | 6 |
| **Total** | **366** | **11** | **244** | **111** |

## System design foundations

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Client & Server (`client-server`) | 2D | Trace GET /products and its 200 response, then open a cart using a session cookie and shared session store. | — |
| DNS (`dns`) | 2D | Follow a DNS lookup from browser to resolver to authoritative servers. Show TTL countdown and stale versus fresh answers. | — |
| Load Balancer (`load-balancer`) | Both | Route shoppers through a load balancer while one backend goes offline | Requests per backend before and after failover |
| Caching (`caching`) | 2D | Follow the first product request to the database and the second to cache. Show cold and warm request latency comparison. | — |
| Content Delivery Network (`cdn`) | Both | Serve Singapore shoppers from an edge node and refill it from the origin | Edge hit and miss latency breakdown |
| Database Replication (`replication`) | Both | Write an order, stop the primary, and promote a replica | Replication lag and acknowledged write positions |
| Sharding & Consistent Hashing (`sharding`) | Both | Add a fourth shard and move selected keys between servers | Before and after key assignment and movement count |
| CAP Theorem (`cap-theorem`) | Both | Split two regions while both receive a request for the last seat | Accept, reject and wait outcomes during partition |
| Message Queues (`message-queues`) | 2D | Trace publisher confirmation, HTTP 202 and worker acknowledgement. Vary worker capacity against continuing arrivals to drain a backlog. | — |
| Rate Limiting (`rate-limiting`) | 2D | Refill a token bucket while steady shoppers and a burst arrive | — |
| API Gateway & Microservices (`api-gateway`) | 3D | Route catalogue, cart and order requests through one API gateway | — |
| HTTP and HTTPS (`http-https`) | 2D | Follow an example request across browser, network and server with TLS enabled or disabled. Show schematic handshake and plaintext visibility by boundary. | — |
| APIs and REST (`apis-rest`) | 2D | Step through GET, POST and a conditional update against one order resource | — |
| Scaling up and scaling out (`scaling-up-out`) | Both | Compare one larger server with several smaller backends handling the same workload | Capacity and lost throughput after one server failure |
| SQL and NoSQL databases (`sql-nosql`) | 2D | Represent one shop workflow in an order table, catalogue document and cart key-value record | — |
| Design a URL shortener (`design-url-shortener`) | 2D | Create a short URL and trace a cached redirect under repeated clicks. Show identifier space and redirect latency. | — |
| Indexes and slow queries (`indexes-slow-queries`) | 2D | Compare scanning an order table with following an index for the same query | — |
| Transactions and locks (`transactions-locks`) | 2D | Interleave two debits against one balance and show the locked transaction schedule | — |
| Timeouts, retries and backoff (`timeouts-retries-backoff`) | 2D | Compare the time left for a retry after two backoffs and reserve time for the caller’s reply. | — |
| Publish and subscribe (`pub-sub`) | 2D | Publish one order event while the email subscriber is offline. Show subscriber offsets and catch-up sequence. | — |
| Real-time: WebSockets and polling (`realtime-websockets`) | 2D | Push a price update over an established browser socket. Show upgrade and message sequence beside polling. | — |
| Health checks and failover (`health-checks-failover`) | 2D | Disable a backend and watch probes remove it from rotation. Show failed probe threshold and routing cutoff timeline. | — |
| Idempotency: safe to do twice (`idempotency`) | 2D | Compare the pending API record to the provider ledger across a crash, then reconcile both possible outcomes. | — |
| Design a chat system (`design-chat-system`) | 2D | Deliver a saved chat message when the recipient reconnects. Show message IDs, acknowledgements and replay order. | — |
| Design a news feed (`design-news-feed`) | 2D | Compare feed fan-out for a normal author and a highly followed author. Show write amplification by follower count. | — |
| Circuit breakers and bulkheads (`circuit-breakers-bulkheads`) | 2D | Fill the ten review permits, reject the eleventh call locally and track how many of the twenty workers can still serve prices. | — |
| Load shedding and graceful degradation (`load-shedding`) | 2D | Raise incoming traffic until the service rejects excess work at the door. Show accepted, rejected and completed requests over time. | — |
| Safe deploys: blue-green, canary, rollback (`safe-deploys`) | Both | Roll a buggy release out to a small backend group and roll it back | Per-version errors and reply counts, abort threshold and post-rollback verification |
| Isolation levels and anomalies (`isolation-levels`) | 2D | Replay two last-seat transactions under different isolation rules | — |
| Distributed transactions and sagas (`sagas`) | 2D | Trace payment, inventory and courier services through a failed booking. Show saga steps and compensating refund sequence. | — |
| Outbox and change data capture (`outbox-cdc`) | 2D | Write an order and outbox row together, then publish the event. Show commit, publication and duplicate-delivery timeline. | — |
| Search and indexing (`search-indexing`) | 2D | Send a new product from catalogue write to index and search results. Show term postings and indexing lag. | — |
| Metrics, logs and traces (`observability`) | 2D | Follow a slow cart request through the services it touches. Show trace waterfall with the critical path highlighted. | — |
| SLOs and error budgets (`slos-error-budgets`) | 2D | Spend an availability error budget, then compare slow burn and sudden burn | — |
| Capacity planning and autoscaling (`capacity-autoscaling`) | Both | Raise traffic while new replicas start and become ready | Demand, ready capacity and backlog timeline |
| Authentication and authorisation (`authn-authz`) | 2D | Compare valid identity and ownership checks for two shoppers accessing one order | — |
| Design a payment system (`design-payment-system`) | 2D | Trace an uncertain charge across checkout, payment processor and ledger. Show payment state machine and reconciliation record. | — |
| Consensus: Raft and Paxos (`consensus-raft`) | Both | Elect a new Raft leader with five replicas and replay an uncommitted entry | Term, vote and log commit timeline |
| Clocks and event ordering (`clocks-ordering`) | 2D | Compare wall-clock timestamps and logical ordering for two causally related writes | — |
| Leader election and distributed locks (`leader-election-locks`) | 2D | Pause a lock owner, issue a newer lease and send both writes. Show lease expiry and fencing-token acceptance timeline. | — |
| Conflict-free data types (`crdts`) | 2D | Merge two per-replica counters and inspect the merged vector | — |
| Storage engines: LSM trees and B-trees (`storage-engines`) | 2D | Flush sorted tables and compact overlapping ranges while writes build up | — |
| Multi-region and geo-replication (`multi-region`) | Both | Send orders through two regions, then cut off one region | Replication progress and recovery gap |
| Backpressure and flow control (`backpressure`) | 2D | Increase uploads while the thumbnail worker stays at fixed capacity. Show buffer occupancy across acceptance, throttling and shedding. | — |
| Tail latency (`tail-latency`) | 2D | Compare latency percentiles for one request and a fan-out search | — |
| Stream processing and exactly-once (`stream-processing`) | 2D | Process ad events, restart a worker and replay from its checkpoint. Show offsets, duplicate events and aggregate totals. | — |
| Chaos engineering (`chaos-engineering`) | Both | Remove one checkout dependency in a scoped failure drill | Baseline, fault window and recovery measurements |
| Design a distributed key-value store (`design-kv-store`) | Both | Write a cart to replicas, fail one node and read it back | Acknowledgement and repair sequence |
| Back-of-the-envelope estimation (`back-of-envelope`) | 2D | Convert user activity to peak requests, bandwidth, storage and server headroom | — |
| Data modelling and denormalisation (`data-modelling`) | 2D | Change a customer name in a normalized model and a duplicated order view | — |
| Unique IDs at scale (`unique-ids`) | 2D | Build IDs from timestamp, worker and sequence bits, then roll a clock back | — |
| Object storage and large uploads (`object-storage`) | Both | Upload an object, distribute fragments and lose several disks | Data and parity stripe reconstruction grid |
| Event sourcing and CQRS (`event-sourcing-cqrs`) | 2D | Replay inventory events to rebuild current stock and a separate order view | — |
| Batch processing and data warehouses (`batch-processing`) | 2D | Split a year of orders across workers and merge daily totals. Show partition sizes, shuffle volume and skew. | — |
| Service discovery and service mesh (`service-discovery-mesh`) | 2D | Roll a payment instance while checkout discovers endpoints through the mesh. Show endpoint updates and request retry timing. | — |
| Design a nearby-places service (`design-proximity-service`) | Both | Plot cafés, search neighbouring cells and check exact distance | Cell boundaries and candidate versus accepted results |
| Cache invalidation and consistency (`cache-invalidation`) | 2D | Race a slow cache fill against an authoritative price update. Show read, invalidate and repopulate sequence. | — |
| Cache stampede and hot keys (`cache-stampede`) | 2D | Expire a popular key and group waiting requests behind one refill. Show database fetch count with and without coalescing. | — |
| Distributed caches: Redis and Memcached (`distributed-cache`) | Both | Add a cache node and move only affected key ownership | Hash ring and remapped keys |
| Local and shared caches (`multi-level-cache`) | Both | Serve from two local caches and one shared cache during a price update | Version and expiry timeline per layer |
| Networking basics: IP, TCP and UDP (`networking-basics`) | 2D | Send a packet through a router and compare loss handling for two transports. Show RTT, payload and throughput comparison. | — |
| How a browser loads a page (`page-load`) | 2D | Follow a page visit through DNS, connection setup, server and browser. Show navigation waterfall with the critical path. | — |
| Cookies and sessions (`cookies-sessions`) | 2D | Sign in on one backend and continue on another using shared session state. Show cookie attributes and session expiry sequence. | — |
| DDoS protection and web firewalls (`ddos-waf`) | Both | Trace a synthetic traffic surge through edge, firewall and origin | Traffic volume and capacity at each layer |
| Anycast and global traffic routing (`anycast-gslb`) | Both | Compare traffic selection by DNS with routing to an anycast address | DNS cache and routing convergence timelines |
| CI/CD pipelines (`ci-cd`) | 2D | Run one commit through sequential and parallel checks and compare failure feedback | — |
| Infrastructure as code (`infrastructure-as-code`) | 2D | Review a resource plan where a one-line change replaces a stateful resource | — |
| Alerting and on-call (`alerting-on-call`) | 2D | Deduplicate a burst of alerts by incident and route the remaining page | — |
| Incident response and postmortems (`incidents-postmortems`) | 2D | Reconstruct detection, mitigation and recovery for a checkout outage | — |
| Disaster recovery: RPO and RTO (`disaster-recovery`) | Both | Restore the shop into a separate recovery environment | RPO and RTO markers on the outage and restore timeline |

## Networking, distributed and parallel computing

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| HTTP/2 and HTTP/3 (`http2-http3`) | 2D | Drop one transport packet and trace which HTTP streams pause and resume | — |
| Internet routing (BGP) (`internet-routing-bgp`) | Both | Withdraw a prefix and follow route propagation across networks | Selected path changes and convergence timeline |
| Quorums (`quorums`) | 2D | Count distinct replies before a deadline and reconcile the versions observed by the first R responders. | — |
| Two-phase commit (`two-phase-commit`) | Both | Interrupt the coordinator after participants prepare | Per-participant votes, locks and decision timeline |
| Gossip (`gossip`) | Both | Seed one update and follow peer exchanges while links are partitioned | Informed peer count over successive rounds |
| Testing distributed systems (`testing-distributed-systems`) | 2D | Replay a seeded sequence that loses an update and step through the divergent state | — |
| Threads and processes (`threads-processes`) | 2D | Compare the address spaces and stacks of two processes and two threads | — |
| Locks and races (`locks-races`) | 2D | Step two read-modify-write increments with and without a lock | — |
| Amdahl's law (`amdahls-law`) | 2D | Compare serial and parallel durations across one, four and eight cores. Show the speedup ceiling. | — |
| SIMD and GPUs (`simd-gpus`) | 2D | Show lane masks across two branches of one GPU warp | — |
| Why AI runs on GPUs (`ai-gpus`) | 2D | Move inference inputs from CPU and memory to GPU compute. Show batch size versus total latency and throughput. | — |
| Cluster scheduling (`cluster-scheduling`) | Both | Place jobs into nodes with spare CPU and constrained memory | Per-node CPU/memory capacity and pending-job queue |

## Cloud computing and infrastructure

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| What a cloud is (`what-a-cloud-is`) | 3D | Provision a VM, disk and private network in one tenant from a shared pool | — |
| IaaS, PaaS and SaaS (`iaas-paas-saas`) | 2D | Compare infrastructure, platform and software service responsibility stacks | — |
| Regions and availability zones (`regions-availability-zones`) | 3D | Place three replicas across zones and lose one zone | — |
| The shared responsibility model (`shared-responsibility`) | 2D | Assign identity, patching and data tasks to customer or provider by service layer | — |
| Managed databases (`managed-databases`) | Both | Deploy an application against a managed primary and standby | Before and after ownership and failover duties |
| Serverless functions (`serverless-functions`) | 2D | Send a burst of events to short-lived function instances. Show concurrency and allocated memory over invocation time. | — |
| Cost and the cloud bill (`cloud-cost`) | 2D | Reconcile tiny compute, storage and transfer records against a sample bill | — |
| Multi-cloud and lock-in (`multi-cloud-lock-in`) | Both | Move an application between providers while its managed dependencies remain | Dependency portability checklist and migration order |
| Inside a data centre (`inside-data-centre`) | 3D | Follow power, cooling and fibre from plant equipment to a row of racks | — |
| Servers, racks and top-of-rack switches (`racks-top-of-rack`) | Both | Send rack traffic through top-of-rack switches and shared uplinks | Server-facing bandwidth versus uplink capacity |
| Availability zones as failure domains (`zone-failure-domains`) | 3D | Place racks into independent buildings and remove one building | — |
| Hypervisors: KVM and Xen (`hypervisors`) | Both | Place two guests on a host and trace one virtual device request | Guest, hypervisor and hardware boundary diagram |
| MicroVMs: Firecracker (`microvms`) | Both | Boot one microVM and trace a disk request through its devices | Minimal virtual-device layout and boot timeline |
| Placing a VM (`vm-placement`) | Both | Place a VM with memory and affinity requirements across a small fleet | Host constraints and placement decisions |
| Software-defined networking (`software-defined-networking`) | Both | Deliver traffic between two tenant networks on shared switches | Overlay encapsulation and tenant identifiers |
| Network block storage (`network-block-storage`) | Both | Trace a guest block write to remote storage replicas | Write acknowledgements and guest-visible latency |
| Control plane and data plane (`control-data-plane`) | Both | Install a route through the control plane, then forward packets with it | Configuration timeline versus packet path |
| Cell-based architecture (`cell-based-architecture`) | Both | Assign tenants to cells and fail one cell | Affected tenants before and after cell isolation |

## AI and AI infrastructure

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| What machine learning is (`machine-learning`) | 2D | Fit a small classifier, then test it on held-out examples | — |
| Training and inference (`training-inference`) | 2D | Compare parameter updates during training with predictions using fixed parameters | — |
| Neural networks (`neural-networks`) | 2D | Step one input through a tiny weighted network and show activations | — |
| Embeddings (`embeddings`) | 2D | Plot example embeddings and rank neighbours by similarity | — |
| Tokens (`tokens`) | 2D | Split the same text into tokens and count context positions | — |
| Transformers and attention (`transformers-attention`) | 2D | Highlight an attention matrix, causal mask and weighted value mixture | — |
| Large language models (`large-language-models`) | 2D | Extend a prompt one token at a time and display next-token scores | — |
| Fine-tuning (`fine-tuning`) | 2D | Compare model outputs before and after a small fine-tuning example | — |
| Prompting (`prompting`) | 2D | Assemble instructions, examples and input and inspect two structured outputs | — |
| Retrieval-augmented generation (`retrieval-augmented-generation`) | 2D | Trace a question through retrieval, reranking and generation. Show retrieved passages, grounding and answer evidence. | — |
| Agents and tool use (`agents-tool-use`) | 2D | Step a bounded assistant through tool selection, result and stopping decision | — |
| Evaluating AI systems (`evaluating-ai`) | 2D | Run the same evaluation cases against two model versions and compare errors | — |
| GPUs and memory bandwidth (`gpu-memory-bandwidth`) | 2D | Trace tensors between device memory and compute units. Show bytes moved versus compute and memory ceilings. | — |
| GPU clusters and their networks (`gpu-cluster-networks`) | Both | Run a collective across accelerators inside and across hosts | Collective stages and link utilisation |
| Power and cooling for AI (`ai-power-cooling`) | Both | Trace a GPU rack's electrical and cooling paths | Rack load and cooling headroom |
| Data, tensor and pipeline parallelism (`model-parallelism`) | Both | Place model stages and tensor shards across a small GPU cluster | Data, tensor and pipeline parallel timing lanes |
| Checkpoints and failures (`training-checkpoints`) | 2D | Write training checkpoints and lose one worker mid-run. Show checkpoint time, restart point and lost compute. | — |
| Model serving (`model-serving`) | 2D | Route inference through a serving gateway, queue and GPU workers. Show queue, prefill and decode latency breakdown. | — |
| Batching and continuous batching (`continuous-batching`) | 2D | Add and retire demands on a per-token decode scheduler as requests finish | — |
| The KV cache (`kv-cache`) | 2D | Show key/value memory growing per token and reuse cached sequence prefixes | — |
| Quantisation (`quantisation`) | 2D | Quantise a weight block and compare storage, reconstruction error and outputs | — |
| Vector databases (`vector-databases`) | 2D | Compare exact neighbour search against a graph walk on a small vector set | — |
| Embedding pipelines (`embedding-pipelines`) | 2D | Trace document updates through chunker, embedding workers and vector index. Show document version, stale embeddings and refresh timeline. | — |
| Cost and capacity for AI (`ai-cost-capacity`) | 2D | Compare request mix, GPU utilisation and cost per completed response | — |

## AWS

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Regions and availability zones (`aws-regions-and-availability-zones`) | 3D | Run an AWS web service across availability zones and remove one zone | — |
| IAM (`aws-iam`) | 2D | Evaluate a role session against a resource policy and explicit deny | — |
| VPC (`aws-vpc`) | Both | Trace public and private EC2 traffic through subnets and gateways | Route, security group and network ACL decision table |
| EC2 (`aws-ec2`) | 3D | Boot an EC2 instance from an AMI and attach its NIC and disk | — |
| Auto Scaling (`aws-auto-scaling`) | Both | Increase traffic to an Auto Scaling group behind a load balancer | Desired, pending and healthy instance counts |
| Lambda (`aws-lambda`) | 2D | Deliver an upload event to Lambda and a thumbnail destination. Show cold/warm execution phases and memory-duration comparison. | — |
| ECS and Fargate (`aws-ecs-and-fargate`) | 2D | Fit several ECS tasks into a service deployment on Fargate. Show task resource reservations and replacement timeline. | — |
| EKS (`aws-eks`) | Both | Schedule pods to EKS worker nodes and remove a node | Pod requests, capacity and rescheduling events |
| Amazon S3 (`aws-s3`) | 2D | Multipart-upload an object to S3 and request it back. Show part numbers, failed part retry and completion manifest. | — |
| EBS (`aws-ebs`) | Both | Attach EBS to an instance and trace a burst of I/O | Volume throughput, IOPS and latency |
| RDS and Aurora (`aws-rds-and-aurora`) | Both | Compare an RDS failover with an Aurora cluster writer switch | Failover stages and customer-visible recovery |
| DynamoDB (`aws-dynamodb`) | 2D | Send DynamoDB writes to a concentrated partition key and then spread them. Show per-key traffic and modelled throttling. | — |
| ElastiCache (`aws-elasticache`) | 2D | Serve product lookups through ElastiCache and its data source. Show working-set size, evictions and cache hit rate. | — |
| Elastic Load Balancing (`aws-elastic-load-balancing`) | Both | Compare HTTP routing with connection-level load balancing to target groups | Rule table and target health transitions |
| Route 53 (`aws-route-53`) | Both | Switch a Route 53 endpoint after a failed health check | Probe and cached-answer expiration timeline |
| CloudFront (`aws-cloudfront`) | Both | Fetch a product image through CloudFront to its origin | Cache key components and hit/miss timing |
| API Gateway (`aws-api-gateway`) | 2D | Send API Gateway requests to two different integrations. Show request authorization, throttling and integration outcomes. | — |
| SQS and SNS (`aws-sqs-and-sns`) | 2D | Fan out an SNS order event to SQS queues, then pause a consumer. Show visibility timeout, retry and dead-letter flow. | — |
| EventBridge and Kinesis (`aws-eventbridge-and-kinesis`) | 2D | Route an order via an EventBridge rule and ingest analytics into Kinesis. Show event matching versus partition lag and replay. | — |
| CloudWatch (`aws-cloudwatch`) | 2D | Turn sample CloudWatch metrics and logs into an alarm and show evaluation windows | — |
| CloudFormation (`aws-cloudformation`) | 2D | Review a CloudFormation change set, then animate resource dependencies and rollback | — |

## Google Cloud

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Projects, folders and organisations (`gcp-projects-folders-and-organisations`) | 2D | Move a GCP project between folders and compute its inherited policy | — |
| Regions and zones (`gcp-regions-and-zones`) | 3D | Place a Compute Engine workload in two zones and remove one zone | — |
| Cloud IAM (`gcp-cloud-iam`) | 2D | Evaluate a GCP principal's role bindings on a resource hierarchy | — |
| VPC networks (`gcp-vpc-networks`) | Both | Trace a GCP packet between subnets in different regions | Firewall, route and next-hop decision table |
| Compute Engine (`gcp-compute-engine`) | 3D | Create a Compute Engine VM from an image, disk and network interface | — |
| GKE (`gcp-gke`) | Both | Schedule a GKE deployment, drain one worker and watch it recover | Pod states, node reservations and rescheduling events |
| Cloud Run (`gcp-cloud-run`) | 2D | Send a surge to Cloud Run and add serving instances. Show concurrency, startup delay and instance count. | — |
| Cloud Run functions (`gcp-cloud-run-functions`) | 2D | Send storage events to a Cloud Run function. Show per-event retry, processing and timeout sequence. | — |
| Cloud Storage (`gcp-cloud-storage`) | 2D | Upload objects to Cloud Storage and show lifecycle transition. Show versions, storage classes and retained bytes over time. | — |
| Persistent Disk (`gcp-persistent-disk`) | Both | Attach a Persistent Disk to a VM and recover its data onto a replacement VM | Disk lifecycle and I/O capacity comparison |
| Cloud SQL (`gcp-cloud-sql`) | Both | Fail the Cloud SQL primary and reconnect clients to the replacement | Recovery and client retry timeline |
| Spanner (`gcp-spanner`) | Both | Commit a Spanner transaction spanning two key ranges | Commit time, replication round and read timestamp sequence |
| Firestore and Bigtable (`gcp-firestore-and-bigtable`) | 2D | Model shopping documents in Firestore and device readings by Bigtable row key | — |
| Memorystore (`gcp-memorystore`) | 2D | Start with an empty Memorystore cache and refill after eviction. Show hit ratio and origin load by workload phase. | — |
| Cloud Load Balancing (`gcp-cloud-load-balancing`) | Both | Send clients through a global load balancer to two healthy regions | Routing and health decisions for each request |
| Cloud DNS (`gcp-cloud-dns`) | 2D | Resolve a Cloud DNS private-zone record from authorised and outside networks. Show zone selection and TTL timeline. | — |
| Cloud CDN (`gcp-cloud-cdn`) | Both | Serve a static image through a Cloud CDN cache and revalidate it | Freshness, hits and origin fetches |
| Pub/Sub (`gcp-pub-sub`) | 2D | Publish a GCP Pub/Sub event to two subscriptions and pause one subscriber. Show acknowledgement and redelivery timing. | — |
| BigQuery (`gcp-bigquery`) | 2D | Run a BigQuery query before and after date partition pruning and read bytes scanned | — |
| Cloud Monitoring and Logging (`gcp-cloud-monitoring-and-logging`) | 2D | Align a Cloud Monitoring threshold with service error logs and an incident window | — |

## Microsoft Azure

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Subscriptions and resource groups (`azure-subscriptions-and-resource-groups`) | 2D | Organise resources into Azure subscriptions and resource groups and show scope inheritance | — |
| Regions and availability zones (`azure-regions-and-availability-zones`) | 3D | Place an Azure workload across zones and simulate losing one zone | — |
| Microsoft Entra ID and Azure RBAC (`azure-microsoft-entra-id-and-azure-rbac`) | 2D | Carry an Entra identity through Azure RBAC role, action and scope evaluation | — |
| Virtual Network (`azure-virtual-network`) | Both | Send traffic between peered Azure virtual networks | Network security group, route and flow decisions |
| Virtual Machines and Scale Sets (`azure-virtual-machines-and-scale-sets`) | Both | Raise demand on a Virtual Machine Scale Set | Requested, provisioning and serving instances over time |
| App Service (`azure-app-service`) | 2D | Deploy a new application into an App Service slot and switch traffic. Show slot state and deployment health checks. | — |
| Azure Functions (`azure-azure-functions`) | 2D | Trigger an Azure Function from a queue across a work burst. Show invocation, retry and allocation timing. | — |
| AKS (`azure-aks`) | Both | Drain an AKS node and reschedule its pods | Node and pod states before and after drain |
| Container Apps (`azure-container-apps`) | 2D | Send requests to two Azure Container Apps revisions during a rollout. Show revision traffic split and replica counts. | — |
| Blob Storage (`azure-blob-storage`) | 2D | Stage and commit blocks for an Azure Blob upload. Show block manifest, versions and lifecycle transitions. | — |
| Managed Disks (`azure-managed-disks`) | Both | Attach an Azure managed disk and replace the VM while retaining the disk | Disk limits and end-to-end I/O latency |
| Azure SQL Database (`azure-azure-sql-database`) | Both | Move Azure SQL traffic to a secondary and have the app reconnect | Replication progress, failover and reconnect timeline |
| Cosmos DB (`azure-cosmos-db`) | 2D | Write Cosmos DB requests across logical partitions and change the partition key distribution. Show request units and throttling per key range. | — |
| Azure Cache for Redis (`azure-azure-cache-for-redis`) | 2D | Send Azure Cache requests for a changing working set. Show evictions, cache hits and backend traffic. | — |
| Consistency models (`azure-consistency-models`) | 2D | Compare observed values for strong, session and eventual reads after one write | — |
| Load Balancer and Application Gateway (`azure-load-balancer-and-application-gateway`) | Both | Route TCP traffic through Azure Load Balancer and HTTP paths through Application Gateway | Layer-4 target selection and layer-7 route comparisons |
| Front Door (`azure-front-door`) | Both | Fail one origin behind Azure Front Door while routing global users | Origin health, failover and edge cache outcomes |
| Azure DNS (`azure-azure-dns`) | 2D | Resolve an Azure DNS name from public and private client contexts. Show zone selection and stale-answer timing. | — |
| Service Bus (`azure-service-bus`) | 2D | Process Service Bus orders, expire a lock and redeliver one message. Show lock, renewal and dead-letter sequence. | — |
| Event Hubs and Event Grid (`azure-event-hubs-and-event-grid`) | 2D | Send telemetry to Event Hubs and route a separate change event through Event Grid. Show consumer offsets versus event delivery attempts. | — |
| Azure Monitor (`azure-azure-monitor`) | 2D | Correlate a rising Azure Monitor metric with logs for one failing endpoint | — |
| Bicep and ARM templates (`azure-bicep-and-arm-templates`) | 2D | Show a Bicep deployment dependency graph and compare a what-if result with applied state | — |

## Web protocols, server operations and caching

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Serialization: JSON, Protobuf, Avro (`serialization`) | 2D | Encode the same tuple as JSON and a binary format and label each byte range | — |
| GraphQL (`graphql`) | 2D | Expand a GraphQL query into a resolver tree and batch its database lookups | — |
| gRPC and Protocol Buffers (`grpc-protobuf`) | 2D | Race gRPC unary and streaming responses against a deadline | — |
| Webhooks (`webhooks`) | 2D | Deliver the same webhook repeatedly to a receiver with durable deduplication. Show delivery attempts and business-effect counter. | — |
| Long-running requests and async APIs (`async-apis`) | 2D | Send a long job request to a worker and compare polling with a callback. Show job states and time until client learns completion. | — |
| OAuth 2.0, OpenID Connect and single sign-on (`oauth-oidc`) | 2D | Trace browser, app and identity provider through the authorization-code flow | — |
| Edge computing and edge functions (`edge-compute`) | Both | Run an edge function near a user while its data remains at a distant origin | Latency tree and colocated-data comparison |
| Video streaming and adaptive bitrate (`video-streaming`) | 2D | Deliver video segments through a CDN as bandwidth changes. Show buffer level, rendition and download duration. | — |
| Reverse proxies (`reverse-proxy`) | 2D | Forward two URL paths through a proxy and reveal the rewritten upstream path. Show route matching order and upstream status. | — |
| Sticky sessions and session affinity (`sticky-sessions`) | 2D | Send a signed-in client to different backends with and without affinity. Show cookie affinity and session-state lookup. | — |
| API keys and request signing (`api-keys-signing`) | 2D | Compare valid and rejected application signatures by timestamp, key and scope | — |
| Graceful shutdown and connection draining (`graceful-shutdown`) | 2D | Drain a service replica while fresh and in-flight requests arrive. Show readiness, shutdown grace and interrupted requests timeline. | — |
| Feature flags (`feature-flags`) | 2D | Assign users to rollout buckets and compare assignments before and after a threshold change | — |
| Processes, threads and event loops (`concurrency-models`) | 2D | Schedule CPU work and waiting tasks on one event loop and a worker pool | — |
| Stateless and stateful services (`stateless-stateful`) | 2D | Send cart updates to two app instances and move cart state to shared storage. Show per-instance state and user-visible contents. | — |
| Connection pooling (`connection-pooling`) | 2D | Connect clients through a pool to a database with bounded capacity. Show waiters, occupied connections and service rate. | — |
| Monoliths and microservices (`monolith-microservices`) | 2D | Trace checkout once within one process and once across multiple services. Show hop latency and partial-failure comparison. | — |
| Containers and Kubernetes (`containers-kubernetes`) | Both | Create a deployment and follow a controller placing pods onto nodes | Desired, scheduled and ready counts |
| Job scheduling and cron at scale (`job-scheduling`) | 2D | Claim one scheduled run from two schedulers and compare duplicate executions | — |
| Load testing (`load-testing`) | 2D | Plot offered load and reported latency for open and closed workload models | — |
| Workflow engines and durable execution (`workflow-engines`) | 2D | Replay a workflow history after a crash and verify the payment activity runs once | — |
| Performance profiling and garbage collection (`profiling-gc`) | 2D | Replay allocations and garbage-collection pauses on a request trace | — |
| Browser and HTTP caching (`http-caching`) | 2D | Compare fresh cache hits, stale revalidation and unconditional requests | — |
| Bloom filters and probabilistic structures (`bloom-filters`) | 2D | Set hash positions in a bit array and show a reproducible false positive | — |
| Eviction policies: LRU, LFU and TinyLFU (`eviction-policies`) | 2D | Replay the same access stream under three eviction and admission policies | — |

## PostgreSQL tools

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Types, constraints and JSONB (`pg-use-types-constraints-and-jsonb`) | 2D | Insert sample rows, show constraint violations and query inside JSONB | — |
| Reading EXPLAIN (`pg-use-reading-explain`) | 2D | Expand an EXPLAIN tree to compare estimated rows, actual rows and elapsed time | — |
| Migrations without downtime (`pg-use-migrations-without-downtime`) | 2D | Run an index migration beside writes and track locks and waiting transactions | — |
| Connection pooling with PgBouncer (`pg-use-connection-pooling-with-pgbouncer`) | 2D | Send many clients through PgBouncer to a smaller backend pool. Show transaction boundaries and queued clients. | — |
| Backups and point-in-time recovery (`pg-use-backups-and-point-in-time-recovery`) | 2D | Restore a base backup and replay archived WAL to a chosen target time | — |
| Watching it: pg_stat_statements (`pg-use-watching-it-pg-stat-statements`) | 2D | Rank query fingerprints by total runtime, call count and mean runtime | — |
| Read replicas in practice (`pg-use-read-replicas-in-practice`) | Both | Commit on the primary and immediately read from a lagging replica | Commit and replay positions on one timeline |
| Partitioning big tables (`pg-use-partitioning-big-tables`) | 2D | Prune date partitions for a query, then compare a predicate that scans more data | — |

## PostgreSQL internals

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Process model (`pg-inside-process-model`) | 2D | Accept client connections and give each an assigned PostgreSQL backend. Show process identities and connection lifetime lanes. | — |
| 8 KB pages and shared buffers (`pg-inside-8-kb-pages-and-shared-buffers`) | 2D | Trace two sequential scans through page IDs and shared-buffer hit state | — |
| Heap tuples and the tuple header (`pg-inside-heap-tuples-and-the-tuple-header`) | 2D | Decode a tuple header and check visibility against a specific snapshot | — |
| B-tree indexes (`pg-inside-b-tree-indexes`) | 2D | Traverse B-tree pages from root to a selected leaf and heap pointer | — |
| MVCC and snapshots (`pg-inside-mvcc-and-snapshots`) | 2D | Keep a reader snapshot open while another transaction updates a row | — |
| WAL and checkpoints (`pg-inside-wal-and-checkpoints`) | 2D | Mark WAL positions for a checkpoint, dirty pages and post-crash redo | — |
| VACUUM and autovacuum (`pg-inside-vacuum-and-autovacuum`) | 2D | Hold and release an old snapshot while vacuum checks dead versions | — |
| Locks and deadlocks (`pg-inside-locks-and-deadlocks`) | 2D | Build a wait-for cycle from two transactions and step through victim selection | — |
| Parser, rewriter and planner (`pg-inside-parser-rewriter-and-planner`) | 2D | Follow a SQL query from parse tree through rewrite rules to alternative execution plans | — |
| Statistics and cost estimates (`pg-inside-statistics-and-cost-estimates`) | 2D | Change a histogram and compare estimated row counts and plan costs | — |
| The executor and its nodes (`pg-inside-the-executor-and-its-nodes`) | 2D | Step tuples through a scan, join and sort executor tree | — |
| Streaming replication (`pg-inside-streaming-replication`) | Both | Compare sent, written, flushed and replayed byte positions across two samples | Sent, received, flushed and applied WAL positions |
| Crash recovery (`pg-inside-crash-recovery`) | 2D | Replay only necessary WAL records after a crash and inspect recovered pages | — |
| Logical decoding (`pg-inside-logical-decoding`) | 2D | Pause a logical consumer and measure how its slot pins the WAL prefix | — |

## Managed PostgreSQL

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Provisioning on demand (`pg-cloud-provisioning-on-demand`) | Both | Provision a database, retry the request and resolve to the original instance | Idempotency record and provision stages |
| Multi-tenancy (`pg-cloud-multi-tenancy`) | Both | Place two tenants in a shared database cluster with explicit boundaries | Tenant identity, role and row-policy decision table |
| Connection pooling at the edge (`pg-cloud-connection-pooling-at-the-edge`) | 2D | Multiplex remote tenants through edge PgBouncer to database backends. Show per-tenant wait time and connection occupancy. | — |
| High availability with Patroni (`pg-cloud-high-availability-with-patroni`) | Both | Partition the primary from quorum and promote a Patroni standby | Leader lock, fencing and traffic switch sequence |
| Backups and point-in-time restore (`pg-cloud-backups-and-point-in-time-restore`) | Both | Restore a tenant database to an isolated replacement instance | Backup and WAL archive coverage for the target timestamp |
| Upgrades without downtime (`pg-cloud-upgrades-without-downtime`) | Both | Build a replacement cluster and switch traffic only after catch-up | Replication lag, readiness and switchover checklist |
| Noisy neighbours (`pg-cloud-noisy-neighbours`) | 2D | Send two tenant workloads into the same database pool and apply a quota. Show per-tenant saturation and wait time before and after isolation. | — |
| Storage that grows (`pg-cloud-storage-that-grows`) | Both | Expand a managed database disk through volume, filesystem and server layers | Capacity readings at each expansion step |
| Encryption and network isolation (`pg-cloud-encryption-and-network-isolation`) | Both | Trace tenant connections from a private network to encrypted database storage | Protection matrix for each boundary |
| Monitoring every database (`pg-cloud-monitoring-every-database`) | 2D | Find a slow tenant inside healthy fleet-wide averages using segmented metrics | — |
| Metering and billing (`pg-cloud-metering-and-billing`) | 2D | Integrate each allocation change across a storage metering interval | — |
| Labs on demand (`pg-cloud-labs-on-demand`) | 2D | Create a temporary learner database and reclaim it on expiry. Show lease ownership, expiry and cleanup state. | — |

## Building a cloud

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Regions, zones and cells (`cloud-build-regions-zones-and-cells`) | 3D | Zoom from region to zone to cell and remove exactly one cell | — |
| What customers buy (`cloud-build-what-customers-buy`) | 2D | Compare the layers a customer operates when buying a VM, database or application service | — |
| Colocation or your own data centre (`cloud-build-colocation-or-your-own-data-centre`) | Both | Lay out a small colocation room with racks, uplinks and power feeds | Rack power budget and owned versus rented capacity |
| Power and cooling (`cloud-build-power-and-cooling`) | Both | Follow power and cooling through facility equipment to racks | IT load, overhead and PUE calculation |
| Bare-metal provisioning (`cloud-build-bare-metal-provisioning`) | Both | Boot a bare-metal host from the provisioning network, fail install and retry | Provisioning state, ownership and image verification |
| A host operating system (`cloud-build-a-host-operating-system`) | Both | Roll a host image through a canary rack then the rest of the fleet | Host revision and rollback progress |
| Firmware and hardware failures (`cloud-build-firmware-and-hardware-failures`) | Both | Drain a host with a firmware problem and try relocating its VMs | Available spare capacity and rejected placements |
| Hypervisors: KVM and QEMU (`cloud-build-hypervisors-kvm-and-qemu`) | Both | Place guests on a KVM host and trace a QEMU device request | Host reservations and guest memory accounting |
| Images and boot (`cloud-build-images-and-boot`) | Both | Fetch and verify a VM boot image from image storage | Image digest, cache state and guest boot checks |
| Leaf-spine and BGP (`cloud-build-leaf-spine-and-bgp`) | Both | Route traffic over leaf-spine paths and fail one spine | Equal-cost path table and surviving bandwidth |
| Overlays: VXLAN, Open vSwitch and OVN (`cloud-build-overlays-vxlan-open-vswitch-and-ovn`) | Both | Send frames between identical tenant IPs on isolated VXLAN overlays | Inner/outer headers, VNI and virtual-switch rules |
| Public IPs and NAT (`cloud-build-public-ips-and-nat`) | Both | Trace private clients through a public NAT gateway | Address-port mappings, lease expiry and exhaustion |
| Block storage with Ceph RBD (`cloud-build-block-storage-with-ceph-rbd`) | Both | Send an RBD write to a Ceph pool and fail a storage member | Replica acknowledgements and minimum write threshold |
| Erasure coding (`cloud-build-erasure-coding`) | Both | Distribute an encoded stripe and lose selected storage hosts | Fragment availability and recovery threshold grid |
| Snapshots (`cloud-build-snapshots`) | 2D | Compare snapshot and active block maps before and after a redirected write | — |
| The cloud API (`cloud-build-the-cloud-api`) | Both | Retry the cloud API call that creates a VM, disk and interface | Idempotency key, resource states and cleanup sequence |
| Identity and access (`cloud-build-identity-and-access`) | 2D | Evaluate an authenticated cloud user against action, resource and tenant conditions | — |
| Quotas and limits (`cloud-build-quotas-and-limits`) | 2D | Fill a shared provisioning queue with competing tenants and apply per-tenant quotas | — |
| Multi-tenancy and isolation (`cloud-build-multi-tenancy-and-isolation`) | Both | Place tenant VMs on shared infrastructure with separated networks and storage | Access matrix and attempted cross-tenant reads |
| Upgrades without downtime (`cloud-build-upgrades-without-downtime`) | Both | Run an old and new service generation while shifting traffic | Readiness, error rate and rollback signals |
| Metering and billing (`cloud-build-metering-and-billing`) | 2D | Integrate changing resource allocation over time and generate invoice lines | — |
| Labs on demand (`cloud-build-labs-on-demand`) | Both | Create an isolated learner sandbox and reclaim its resources | Lease expiry, renewal and cleanup sequence |

## Managed Redis and Valkey

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Provisioning Valkey on demand (`redis-cloud-provisioning-valkey-on-demand`) | Both | Create a managed Valkey instance with memory, network and credentials | Duplicate provisioning request and resource state timeline |
| Multi-tenancy (`redis-cloud-multi-tenancy`) | Both | Put two customer caches on the same host and isolate their access paths | Tenant, credentials and memory boundary checks |
| Settings customers may change (`redis-cloud-settings-customers-may-change`) | 2D | Run proposed cache settings through a safety policy and preview applied values | — |
| Automatic failover (`redis-cloud-automatic-failover`) | Both | Isolate a managed cache primary and promote a reachable replica | Failure detection, election authority and lost-write window |
| Resharding live (`redis-cloud-resharding-live`) | Both | Move Redis keys between shards while one client holds a stale slot map | Key migration and ASK/MOVED redirect sequence |
| Backups and restore (`redis-cloud-backups-and-restore`) | Both | Restore a managed cache snapshot onto a clean instance | Snapshot cut time and acknowledged writes lost after it |
| Upgrades without downtime (`redis-cloud-upgrades-without-downtime`) | Both | Replicate to an upgraded cache node, then switch clients | Compatibility, replication offset and cutover timeline |
| Memory limits that hold (`redis-cloud-memory-limits-that-hold`) | 2D | Stack live data, fragmentation and copy-on-write against the container limit | — |
| Noisy neighbours (`redis-cloud-noisy-neighbours`) | 2D | Send a large command and small commands from different cache tenants. Show per-tenant queue wait and tail latency. | — |
| TLS, ACLs and private networks (`redis-cloud-tls-acls-and-private-networks`) | Both | Trace a managed cache connection through private routing, TLS and ACL checks | Transport, identity and command-permission matrix |
| Monitoring every cache (`redis-cloud-monitoring-every-cache`) | 2D | Compare healthy aggregate hit rate with a single tenant's eviction and latency spike | — |
| Metering memory and requests (`redis-cloud-metering-memory-and-requests`) | 2D | Calculate memory-time and request totals from a sample Valkey usage trace | — |
| Labs on demand (`redis-cloud-labs-on-demand`) | Both | Provision an isolated cache lab, renew its lease and reclaim it | Expiry and cleanup state transitions |

## Redis and Valkey tools

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Strings and counters (`redis-use-strings-and-counters`) | 2D | Compare concurrent GET/SET increments with atomic INCR on the same key | — |
| Hashes, lists and sets (`redis-use-hashes-lists-and-sets`) | 2D | Insert and remove duplicate values in a hash, list and set | — |
| Sorted sets (`redis-use-sorted-sets`) | 2D | Change one player's sorted-set score and update rank and ties | — |
| Streams (`redis-use-streams`) | 2D | Deliver a stream entry, leave it pending, claim it and acknowledge it | — |
| Keys, TTLs and SCAN (`redis-use-keys-ttls-and-scan`) | 2D | Step a SCAN cursor through changing keys and mark duplicates and expiry | — |
| Sessions in Redis (`redis-use-sessions-in-redis`) | 2D | Sign in on one app instance and reuse a Redis session on another. Show session key and TTL across sign-in, refresh and expiry. | — |
| Distributed locks (`redis-use-distributed-locks`) | 2D | Expire one owner's lease, grant it to another and verify an ownership-checked release | — |
| Pub/sub and simple queues (`redis-use-pub-sub-and-simple-queues`) | 2D | Disconnect a subscriber while publishing via Pub/Sub and writing to a durable queue. Show delivered, missed and retained messages. | — |
| Pipelining (`redis-use-pipelining`) | 2D | Compare four Redis commands sent individually and in one pipeline on a network timeline | — |
| MULTI, EXEC and WATCH (`redis-use-multi-exec-and-watch`) | 2D | Interleave WATCH, a competing update and EXEC, then retry the transaction | — |
| Lua scripts and functions (`redis-use-lua-scripts-and-functions`) | 2D | Run a cache function while unrelated commands wait on the execution timeline | — |
| Big keys and slow commands (`redis-use-big-keys-and-slow-commands`) | 2D | Mix one large response with many small requests and compare their latency | — |
| maxmemory and eviction policies (`redis-use-maxmemory-and-eviction-policies`) | 2D | Fill a cache and compare eviction candidates under all-keys and volatile-only policies | — |
| Choosing RDB, AOF or both (`redis-use-choosing-rdb-aof-or-both`) | 2D | Place writes against RDB and AOF durability points, then restart | — |
| Replicas and Sentinel (`redis-use-replicas-and-sentinel`) | Both | Stop a Redis primary and follow Sentinel-driven promotion | Down states, votes and client discovery sequence |
| Cluster mode for clients (`redis-use-cluster-mode-for-clients`) | Both | Route commands from a Redis client to a multi-shard cluster | Hash slots, redirects and CROSSSLOT outcomes |
| ACLs and TLS (`redis-use-acls-and-tls`) | 2D | Connect over TLS and compare Redis ACL rules for reads and writes | — |

## Redis and Valkey internals

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| ae: the event loop (`redis-inside-ae-the-event-loop`) | 2D | Schedule ready sockets and timers on the ae event loop | — |
| RESP and the query buffer (`redis-inside-resp-and-the-query-buffer`) | 2D | Feed partial RESP frames and reveal when the socket buffer forms a complete command | — |
| I/O threads (`redis-inside-i-o-threads`) | 2D | Trace read/parse I/O and serial command execution on separate lanes | — |
| The command table (`redis-inside-the-command-table`) | 2D | Walk Redis command lookup, arity validation, ACL and dispatch | — |
| The dict and incremental rehashing (`redis-inside-the-dict-and-incremental-rehashing`) | 2D | Search and move buckets across both dictionaries during incremental rehash | — |
| listpack and intset (`redis-inside-listpack-and-intset`) | 2D | Inspect packed entries and compare integer and mixed-type encodings byte by byte | — |
| quicklist (`redis-inside-quicklist`) | 2D | Append entries into quicklist blocks and show the resulting pointer chain | — |
| Skiplists for sorted sets (`redis-inside-skiplists-for-sorted-sets`) | 2D | Traverse skiplist levels to find a member by score and rank | — |
| SDS strings (`redis-inside-sds-strings`) | 2D | Append bytes to an SDS buffer and distinguish reuse from reallocation | — |
| Expiry: lazy and active (`redis-inside-expiry-lazy-and-active`) | 2D | Compare expiry on lookup with periodic sampling of expired keys | — |
| Eviction by sampling (`redis-inside-eviction-by-sampling`) | 2D | Sample candidate keys and compare the victim with exact oldest-first eviction | — |
| jemalloc and fragmentation (`redis-inside-jemalloc-and-fragmentation`) | 2D | Place allocations into allocator bins and compare live bytes with resident pages | — |
| RDB snapshots and fork (`redis-inside-rdb-snapshots-and-fork`) | 2D | Fork an RDB snapshot and show parent writes copying shared memory pages | — |
| AOF and rewrite (`redis-inside-aof-and-rewrite`) | 2D | Replay an AOF log, then compare a rewritten log producing the same state | — |
| Multi-part AOF (`redis-inside-multi-part-aof`) | 2D | Follow an AOF manifest through base, incremental files and interrupted rewrite | — |
| Replication and the backlog (`redis-inside-replication-and-the-backlog`) | Both | Disconnect a replica and reconnect it before or after the backlog wraps | Replication IDs and retained offset range |
| How Sentinel fails over (`redis-inside-how-sentinel-fails-over`) | Both | Split Sentinels over two network partitions and compare their observations | Subjective down, objective down and election timeline |
| Cluster: 16,384 hash slots (`redis-inside-cluster-16-384-hash-slots`) | 2D | Highlight the key bytes hashed with and without a tag and locate the resulting slot | — |
| The cluster bus and gossip (`redis-inside-the-cluster-bus-and-gossip`) | Both | Break cluster-bus links and trace peer gossip around the remaining topology | Node reports and propagation rounds |

## Managed Kubernetes

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| A control plane per customer (`k8s-cloud-a-control-plane-per-customer`) | Both | Disconnect a tenant control plane while its workers continue serving | API write, scheduling and existing workload availability |
| Hosted control planes (`k8s-cloud-hosted-control-planes`) | Both | Place tenant control-plane pods across a provider's hosting cluster | Pod spread, tenant boundaries and blast radius |
| Node pools (`k8s-cloud-node-pools`) | Both | Scale a managed node pool and introduce one capacity or readiness constraint | Desired, allocated, joined and ready nodes |
| Cluster API (`k8s-cloud-cluster-api`) | Both | Trace Cluster API reconcilers creating and retrying one Machine | Object ownership, conditions and infrastructure identity |

## Databases, messaging and distributed agreement

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Document databases (`document-databases`) | 2D | Expand an order document, then compare full reads against projected fields and references | — |
| Graph databases (`graph-databases`) | 2D | Traverse a small recommendation graph two hops and count visited vertices and edges | — |
| Time-series databases (`time-series`) | 2D | Widen a metrics query window and highlight extra time-series buckets and scanned samples | — |
| Data retention, archiving and tiered storage (`data-tiering`) | 2D | Move the same objects through hot, warm and cold tiers as their ages change | — |
| Wide-column stores (`wide-column`) | 2D | Grow one device's wide partition and compare hourly time buckets | — |
| Secondary indexes in a distributed database (`distributed-indexes`) | Both | Find an email address across distributed shards using scatter-gather and an index | Shard fan-out, index maintenance and query costs |
| Distributed SQL: Spanner and CockroachDB (`distributed-sql`) | Both | Commit a distributed SQL transaction over two key ranges | Participant spans, acknowledgements and commit latency |
| Counting at scale: HyperLogLog and sketches (`approximate-counting`) | 2D | Hash duplicate events into sketch registers and compare the estimate with an exact count | — |
| Task queues and background jobs (`task-queues`) | 2D | Build a background jobs queue with limited workers. Show arrivals, completions and queue depth. | — |
| Event-driven architecture (`event-driven`) | 2D | Publish one order event to inventory, shipping and email handlers. Show fan-out tree and downstream work count. | — |
| Kafka partitions, consumer groups and lag (`kafka-partitions`) | 2D | Compare partition ownership and two timed offset readings. Diagnose the growing lag on one partition and verify catch-up | — |
| Delayed and scheduled messages (`delayed-messages`) | 2D | Advance time to make individual scheduled jobs eligible for delivery | — |
| Message ordering and deduplication (`ordering-dedup`) | 2D | Replay a duplicate event and compare ordered processing with durable deduplication | — |
| Log compaction and retention (`log-compaction`) | 2D | Compact a keyed log while preserving original offsets and tombstone semantics | — |
| Stream joins and windows (`stream-joins`) | 2D | Join streams with separate time windows and lateness tolerances | — |
| Lambda and Kappa architectures (`lambda-kappa`) | 2D | Compare rebuilding a materialized view from batch plus stream with replaying one retained log | — |
| Consistency models (`consistency-models`) | 2D | Compare what the writer and a fresh reader can see after the same write and during a leader outage | — |
| Paxos, step by step (`paxos`) | 2D | Send prepare and accept messages to three Paxos acceptors across two ballots. Show promise and accepted-value ledger by ballot. | — |
| Failure detection (`failure-detection`) | Both | Delay heartbeats from a still-running node and observe suspicion | Heartbeat gaps, threshold and false positives |
| Merkle trees and anti-entropy (`merkle-anti-entropy`) | 2D | Compare Merkle roots and descend only the mismatching branches | — |

## Operations and system design exercises

| Topic | Format | Worked example | 2D companion when paired |
| --- | --- | --- | --- |
| Log pipelines (`log-pipelines`) | 2D | Ship logs through an agent, buffer and slow storage sink. Show backlog, retention and dropped logs. | — |
| Secrets management (`secrets-management`) | 2D | Rotate an application secret across a staggered fleet rollout. Show credential overlap and failed callers over time. | — |
| Encryption in transit and at rest (`encryption`) | 2D | Follow data across network, application and storage trust boundaries. Show coverage matrix for TLS and at-rest encryption. | — |
| Privacy and compliance: PII and GDPR (`privacy-compliance`) | Both | Trace a sample personal record to primary, replicas and backups | Retention/deletion timeline and remaining copies |
| Cost optimisation (`cost-optimisation`) | 2D | Compare cost per delivered request and idle spend under two scaling policies | — |
| Real-time voice and video (`realtime-media`) | Both | Route a small video call peer-to-peer and through an SFU | Upload streams, bitrate and per-participant bandwidth |
| Social graph storage (`social-graph`) | 2D | Publish a post into a social graph and route fan-out to follower stores. Show follower distribution and number of writes. | — |
| Design a pastebin (`design-pastebin`) | 2D | Create, read and expire a paste through application and storage nodes. Show TTL eligibility, cleanup time and remaining pastes. | — |
| Design a leaderboard (`design-leaderboard`) | 2D | Apply live score changes and compare ranks before and after tie-breaking | — |
| Design search autocomplete (`design-autocomplete`) | 2D | Walk a trie as a user types a prefix and rerank the matching suggestions | — |
| Design a notification system (`design-notifications`) | 2D | Route one notification through push, email and retry workers. Show delivery state, retries and duplicate suppression. | — |
| Design a photo-sharing app (`design-photo-sharing`) | 2D | Upload a photo through object storage, image workers and delivery cache. Show transform count and derivative sizes. | — |
| Design a web crawler (`design-web-crawler`) | 2D | Dispatch public example URLs across host-specific crawl queues. Show per-host budget, queue order and deduplication. | — |
| Design a ticket booking system (`design-ticket-booking`) | 2D | Route two buyers to checkout while they compete for the final seat. Show seat reservation, hold expiry and purchase state. | — |
| Design a flash sale (`design-flash-sale`) | 2D | Send burst traffic through a waiting room into checkout capacity. Show admission rate, queue size and rejected work. | — |
| Design a ride-hailing service (`design-ride-hailing`) | Both | Place riders and drivers on a map and change match availability | Eligibility matrix, matching distance and coverage |
| Design a video platform (`design-video-platform`) | 2D | Upload a video, transcode it into renditions and deliver playback. Show encoding queue and rendition ladder. | — |
| Design file sync (`design-file-sync`) | Both | Modify a file on one device and sync only changed chunks to another | Chunk hashes, manifest diff and bytes transferred |
| Design collaborative editing (`design-collab-editing`) | 2D | Edit one document on two temporarily disconnected devices and merge. Show operation ordering and per-replica document state. | — |
| Design a metrics and monitoring system (`design-monitoring`) | 2D | Scrape service metrics, ingest them and route one alert. Show label combinations, active series and query results. | — |
| Design a distributed job scheduler (`design-job-scheduler`) | 2D | Race two schedulers to dispatch the same job run to workers. Show claim, lease and successful-run timeline. | — |
| Design ad click aggregation (`design-ad-clicks`) | 2D | Ingest duplicate click events between collector, log and aggregate. Show raw versus unique click counts. | — |
| Design a stock exchange (`design-stock-exchange`) | 2D | Match a limit order against price levels and show partial fills in the order book | — |
| Design a distributed message queue (`design-message-queue`) | Both | Write to a replicated queue, remove a broker and compare acknowledgements | Replica log offsets and quorum availability |
| Design a global rate limiter (`design-rate-limiter`) | Both | Send bursts to three regional gateways under local and shared token budgets | Admitted and rejected requests against the global cap |

## Diagram design criteria

- Give the example a reproducible starting state and one question. Show the action, the state change and the outcome in that order.
- Name components by their role in the example. For a file sync lesson, use the devices, manifest store and chunk store involved in the sync.
- Carry identifiable packets, records or resources through each step. Let learners inspect what moved and what was held, rejected or retried.
- Drive paired views from the same simulation state so moving a control updates the scene and its chart or timeline together.
- Show the expected outcome and why it changes. Label illustrative numbers and use units appropriate to the topic.
- Keep the initial view legible on a phone. Labels and event state should remain readable when the learner pauses or steps through the example.

## Catalogue-wide Ideas review

- Refreshed 278 lessons that previously used bar charts throughout. Each starts with a topic-specific sequence, state table or hierarchy. Where the experiments expose numeric results, the worked examples show the settings and results side by side.
- Added an overview diagram to 69 lessons with existing diagrams for individual ideas. The other 19 already had suitable overview and idea diagrams.
- The 244 topics marked 2D use the authored diagrams on the Ideas screen. The format recommendations above also guide Examples and Try.
- The AWS, Google Cloud and Azure availability-zone lessons now have a live layout with one replica per visible zone. Withdrawing a zone marks its path unavailable and subsequent requests use surviving replicas. The lesson shows an illustrative deployment within a region.

## First designs

| Topic | Initial view | Learner action | What the diagram should show |
| --- | --- | --- | --- |
| PostgreSQL MVCC | Two transaction lanes with snapshot markers and a row-version chain | Start a reader, commit an update in a second transaction, then run a fresh read | The original snapshot and the new snapshot select different visible row versions. The chain identifies the selected version for each read. |
| Amdahl's law | One 100 ms job drawn on lanes for one, four and eight cores | Step through runs across the three core counts | The serial 20 ms segment remains fixed. The 80 ms of parallel work becomes 20 ms on four cores and 10 ms on eight. |
| Design a stock exchange | Three sell levels with resting quantity and filled quantity at each price | Step a seven-unit buy through the book with a limit of 11 | Two units fill at 10, three at 11, and the four units at 12 remain in the book. |

## Next batch

| Topic | Diagram | What the learner can follow |
| --- | --- | --- |
| DNS | Message sequence, hierarchy, and TTL timeline | Resolve an address before requesting the page and see where a cached answer stops a lookup. |
| Bloom filters | Indexed bit array | Compare an inserted key, an absent key with all bits set, and an absent key with a zero bit. |
| PostgreSQL B-tree indexes | Highlighted page tree | Find key 16 by visiting three pages and skipping seven of the eight leaves. |
| Redis and Valkey incremental rehashing | Before-and-after bucket table and lookup sequence | Move keys from one bucket, then find one key in the new table and one in the old table. |
| Stream joins | Pair table and time window | See which keyed pairs pass the event-time window and the lateness limit independently. |
| Paxos | Ballot sequence and acceptor ledger | See how the overlapping quorum recovers the previous value and what happens when the carry-forward rule is broken. |

## Diagram review batch

| Topic | Diagram | What the learner can follow |
| --- | --- | --- |
| Leaf-spine and BGP | 3D switching fabric in Examples and Try, with 2D route diagrams in Ideas | Follow separate paths from one leaf to the other. Withdraw a spine and see its links drop out, then count the remaining routes. |
| PostgreSQL locks and deadlocks | Wait-for graph and transaction timeline | See a second wait close the cycle and a transaction abort release the blocked work. |
| Merkle trees and anti-entropy | Expanding hash tree | Open the differing branch, skip matching subtrees, and count seven comparisons to find two changed leaves. |
| Redis and Valkey skiplists | Stacked forward-link levels | Find member 13 by jumping to 8 and 12 before dropping to the lowest level. |
| Search autocomplete | Prefix tree and ranked results | Type from `ca` to `cache` and compare which entries match and which fit the result limit. |

## Messaging and consistency batch

| Topic | Diagram | What the learner can follow |
| --- | --- | --- |
| Kafka partitions, consumer groups and lag | Assignment and offset tables | See which consumers own partitions, when additional consumers sit idle, and how groups advance offsets independently. |
| Delayed messages | Timeline and due-time table | Compare messages due at seconds 12 and 13, then distinguish eligibility from worker pickup. |
| Ordering and deduplication | Message sequence and durable effect record | Lose an acknowledgement after commit and see the retry preserve one applied effect. |
| Log compaction | Offset table and replay slots | Remove superseded records, keep the original survivor offsets, and rebuild the latest state. |
| Consistency models | Read sequence and version table | Compare two readers after one completed write and test session routing when the leader becomes unreachable. |
