/**
 * The Open Source Shelf (plan of 2026-11-18): open-source projects to teach from the inside, layer by layer, with the
 * scene that makes each one click in 3D and whether its licence lets RunEazy host it later as a lab or a service.
 * Licences as of November 2026; read each project's LICENSE before hosting it. All are coming.
 */
export type Hosting = 'yes' | 'share' | 'no'

export const HOSTING: Record<Hosting, { label: string; about: string }> = {
  yes: { label: 'Host freely', about: 'MIT, BSD, Apache, MPL, PostgreSQL or GPL: can run as a service.' },
  share: { label: 'Host, share changes', about: 'AGPL: can run as a service, but changes to the code must be published.' },
  no: { label: 'Teach only', about: 'Source-available (BSL, SSPL, RSAL) or proprietary: explain it, host an open alternative.' },
}

export const SHELF_LAYERS: [string, string][] = [
  ['hw', 'Chips and devices'], ['os', 'Operating system and virtual machines'], ['vcs', 'Version control'],
  ['db', 'Databases and storage engines'], ['kv', 'Caches'], ['msg', 'Messaging and streams'], ['search', 'Search'],
  ['obj', 'Files and object storage'], ['ctr', 'Containers'], ['orch', 'Orchestration'], ['net', 'Networking and proxies'],
  ['iac', 'Infrastructure as code'], ['cicd', 'Delivery and GitOps'], ['obs', 'Observability'], ['sec', 'Identity and secrets'],
  ['jobs', 'Jobs and workflows'], ['cloud', 'A whole cloud'],
]

export interface Project {
  layer: string
  name: string
  licence: string
  host: Hosting
  what: string
  /** The scene that makes it click in 3D. */
  scene: string
  note?: string
  /** The subject in Learn by topic that teaches it, where there is one. */
  subject?: string
}

type Row = [layer: string, name: string, licence: string, host: Hosting, what: string, scene: string, note?: string, subject?: string]

const ROWS: Row[] = [
  ['hw', 'PicoRV32', 'ISC', 'yes', 'A small RISC-V CPU core written in Verilog.', 'An instruction travels through fetch, decode, execute and write-back; registers light up as they change.'],
  ['hw', 'Yosys + Verilator', 'ISC · LGPL-3.0/Artistic-2.0', 'yes', 'Turn hardware code into gates; simulate it cycle by cycle.', 'An adder written in code becomes a field of logic gates, then signals ripple through them each clock tick.'],
  ['hw', 'Zephyr RTOS', 'Apache-2.0', 'yes', 'Real-time operating system for microcontrollers.', 'Threads with priorities on one tiny core; an interrupt jumps the queue.'],
  ['hw', 'FreeRTOS', 'MIT', 'yes', 'The most-used microcontroller kernel.', 'Tasks, queues and a tick timer on a 3D board; a blocked task wakes when a message lands.'],
  ['hw', 'MicroPython', 'MIT', 'yes', 'Python on a microcontroller.', 'A line typed in the REPL becomes bytecode, then a pin on the board goes high.'],
  ['hw', 'Home Assistant', 'Apache-2.0', 'yes', 'Home automation hub.', 'A 3D house: a sensor event flows through automations to switch a light.'],
  ['hw', 'Node-RED', 'Apache-2.0', 'yes', 'Flow-based wiring for devices and APIs.', 'Messages travel along the wires of a flow, one node at a time.'],
  ['os', 'xv6', 'MIT', 'yes', 'A tiny Unix written for teaching at MIT; about 10,000 lines.', 'The whole kernel fits in one scene: processes, page tables, the file system and traps.', undefined, 'linux'],
  ['os', 'Linux kernel', 'GPL-2.0', 'yes', 'The kernel under almost every server.', 'A cat command crosses from user space into the kernel, hits the page cache, then the disk.', undefined, 'linux'],
  ['os', 'systemd', 'LGPL-2.1+', 'yes', 'Starts and supervises everything after boot.', 'Units as boxes wired by dependencies; boot fills them in parallel; a crashed service restarts.', undefined, 'linux'],
  ['os', 'BusyBox', 'GPL-2.0', 'yes', 'Hundreds of Unix tools in one small binary.', 'Build a whole Linux system from a kernel and one binary; watch init start the shell.'],
  ['os', 'QEMU + KVM', 'GPL-2.0', 'yes', "Machine emulator and the kernel's hypervisor.", 'A guest instruction runs directly until it touches hardware, then exits to the hypervisor and back.'],
  ['os', 'Firecracker', 'Apache-2.0', 'yes', 'MicroVMs that boot in about 125 ms; built for AWS Lambda.', 'Hundreds of tiny VMs packed on one host, each with its own kernel. Also the engine for short-lived labs.'],
  ['os', 'OpenZFS', 'CDDL-1.0', 'yes', 'File system and volume manager with checksums everywhere.', 'Copy-on-write: a write never overwrites a block; a snapshot is free because old blocks stay.'],
  ['vcs', 'Git', 'GPL-2.0', 'yes', 'Version control: content-addressed objects and refs.', 'git commit writes a blob, a tree and a commit with real hashes; a branch is a 41-byte file.', undefined, 'git'],
  ['vcs', 'Gitea', 'MIT', 'yes', 'Self-hosted Git service.', 'A push travels over SSH into a bare repository, then hooks fire webhooks and CI.'],
  ['db', 'SQLite', 'Public domain', 'yes', 'A whole SQL database in one file.', 'The file as a stack of 4 KB pages; a query walks the B-tree from root page to leaf.'],
  ['db', 'PostgreSQL', 'PostgreSQL', 'yes', 'The open-source relational database.', 'An UPDATE leaves the old row and adds a new one; two sessions see different versions (MVCC).', undefined, 'postgresql'],
  ['db', 'MySQL', 'GPL-2.0', 'yes', 'Relational database; InnoDB storage engine.', 'Rows live inside the primary-key B-tree; the undo log rebuilds old versions for readers.'],
  ['db', 'MariaDB', 'GPL-2.0', 'yes', 'Community fork of MySQL.', 'Same InnoDB scene; a good place to compare engines side by side.'],
  ['db', 'RocksDB', 'Apache-2.0 / GPL-2.0', 'yes', 'LSM-tree key-value engine inside many databases.', 'Writes fill a memtable, flush to sorted files, and compaction merges layers downward.'],
  ['db', 'DuckDB', 'MIT', 'yes', 'In-process analytics database.', 'Columns stored apart; a query streams vectors of 2,048 values through operators.'],
  ['db', 'ClickHouse', 'Apache-2.0', 'yes', 'Column store for huge analytics tables.', 'Parts merge in the background; a query skips most of the data using sparse indexes.'],
  ['db', 'Apache Cassandra', 'Apache-2.0', 'yes', 'Wide-column store on a hash ring.', 'Keys land on a ring of nodes; a write goes to three replicas and a quorum answers.'],
  ['db', 'TiDB + TiKV', 'Apache-2.0', 'yes', 'Distributed SQL on a Raft-replicated key-value store.', 'Regions of keys split and move between stores; each is a Raft group electing a leader.'],
  ['db', 'etcd', 'Apache-2.0', 'yes', 'Consistent key-value store; the memory of Kubernetes.', 'Three members, one leader: a write is appended to the Raft log and committed by a majority.', undefined, 'kubernetes'],
  ['kv', 'Valkey', 'BSD-3-Clause', 'yes', 'Open fork of Redis, under the Linux Foundation.', 'One thread takes commands in turn; when memory is full it samples keys to evict.', undefined, 'redis'],
  ['kv', 'Redis 8', 'AGPLv3 (or RSAL/SSPL)', 'share', 'The original in-memory store.', 'Same scene as Valkey.', 'Host Valkey to stay permissive; host Redis 8 under AGPL and publish any changes.', 'redis'],
  ['kv', 'Memcached', 'BSD-3-Clause', 'yes', 'The simplest cache: slabs of memory.', 'Memory carved into slab classes by item size; a big item cannot use a small slab.'],
  ['msg', 'Apache Kafka', 'Apache-2.0', 'yes', 'Distributed log for event streams.', 'A topic as a tape split into partitions; each consumer group keeps its own bookmark.', undefined, 'kafka'],
  ['msg', 'RabbitMQ', 'MPL-2.0', 'yes', 'Message broker with exchanges and queues.', 'A message hits an exchange and is routed by binding keys into queues; an unacked one goes back.'],
  ['msg', 'NATS', 'Apache-2.0', 'yes', 'Light publish-subscribe messaging; JetStream adds storage.', 'Subjects as a tree of wildcards; a message fans out to every match.'],
  ['msg', 'Apache Pulsar', 'Apache-2.0', 'yes', 'Streaming with storage split from brokers.', 'Brokers hold no data; segments live in BookKeeper, so a broker can die and nothing moves.'],
  ['search', 'Apache Lucene', 'Apache-2.0', 'yes', 'The search library under most search engines.', 'Text becomes an inverted index: each word points to the documents that contain it; segments merge.'],
  ['search', 'OpenSearch', 'Apache-2.0', 'yes', 'Open search and analytics engine.', 'An index split into shards across nodes; a query scatters and the results gather.'],
  ['search', 'Elasticsearch', 'AGPLv3 (or SSPL/ELv2)', 'share', 'Search engine.', 'Same scene as OpenSearch.', 'AGPL option added in 2024; OpenSearch is the permissive choice.'],
  ['obj', 'Ceph', 'LGPL-2.1/3.0', 'yes', 'One storage system for blocks, files and objects.', 'CRUSH computes where each object lives, so there is no lookup table; a failed disk heals from replicas.'],
  ['obj', 'SeaweedFS', 'Apache-2.0', 'yes', 'Simple, fast object and file store.', 'Small files packed into big volumes; a lookup is one hop to the right volume.'],
  ['obj', 'Garage', 'AGPLv3', 'share', 'Light S3-compatible store for small clusters.', 'Objects spread over nodes in different places; one site going dark loses nothing.'],
  ['ctr', 'runc', 'Apache-2.0', 'yes', 'Starts a container: the reference runtime.', 'The same process seen from inside (PID 1) and from the host; namespaces as walls, cgroups as meters.', undefined, 'containers'],
  ['ctr', 'containerd', 'Apache-2.0', 'yes', 'The container daemon under Docker and Kubernetes.', 'An image is pulled layer by layer and stacked with OverlayFS into one root file system.', undefined, 'containers'],
  ['ctr', 'Moby (Docker Engine)', 'Apache-2.0', 'yes', 'The open engine behind Docker.', 'docker run as a chain: CLI, daemon, containerd, runc, your process.', undefined, 'containers'],
  ['ctr', 'Podman', 'Apache-2.0', 'yes', 'Daemonless, rootless containers.', 'The same run with no daemon, as a normal user: user namespaces map root to you.'],
  ['ctr', 'BuildKit', 'Apache-2.0', 'yes', 'Builds images as a graph of steps.', 'A Dockerfile becomes a graph; unchanged steps are cache hits and independent ones run in parallel.'],
  ['ctr', 'Harbor', 'Apache-2.0', 'yes', 'Container registry.', 'Image layers stored once by digest and shared between many images.'],
  ['orch', 'Kubernetes', 'Apache-2.0', 'yes', 'Container orchestrator.', 'Desired versus actual: kill a pod and watch controllers, the scheduler and the kubelet repair it.', undefined, 'kubernetes'],
  ['orch', 'k3s', 'Apache-2.0', 'yes', 'Small Kubernetes in one binary.', 'The same control plane folded into one process: ideal for per-learner lab clusters.', undefined, 'kubernetes'],
  ['net', 'NGINX', 'BSD-2-Clause', 'yes', 'Web server and reverse proxy.', 'Few worker processes, each with an event loop holding thousands of connections.'],
  ['net', 'HAProxy', 'GPL-2.0', 'yes', 'Load balancer.', 'Health checks mark a server down; traffic shifts by the balancing algorithm in real time.'],
  ['net', 'Envoy', 'Apache-2.0', 'yes', 'Proxy for service meshes.', 'A request passes a chain of filters: TLS, routing, retries, rate limit, then the upstream.'],
  ['net', 'Caddy', 'Apache-2.0', 'yes', 'Web server with automatic HTTPS.', 'The certificate dance: ACME challenge, issue, renew before expiry.'],
  ['net', 'Traefik', 'MIT', 'yes', 'Proxy that configures itself from Docker and Kubernetes.', 'A new container appears and a route appears with it.'],
  ['net', 'CoreDNS', 'Apache-2.0', 'yes', "DNS server; Kubernetes' cluster DNS.", 'A query walks a chain of plugins: cache, rewrite, kubernetes, forward.'],
  ['net', 'BIND 9', 'MPL-2.0', 'yes', 'The classic DNS server.', 'A resolver walks root, .com, then the zone, caching each answer with its TTL.'],
  ['net', 'Cilium', 'Apache-2.0 (eBPF: GPL-2.0/BSD)', 'yes', 'Kubernetes networking with eBPF.', "Small programs loaded into the kernel decide each packet's fate before it reaches a socket."],
  ['net', 'WireGuard', 'GPL-2.0', 'yes', 'Simple, fast VPN.', 'Packets sealed by key pairs travel through an encrypted tunnel between two peers.'],
  ['net', 'Istio', 'Apache-2.0', 'yes', 'Service mesh.', 'Every call goes through proxies that add TLS, retries and metrics without the app knowing.'],
  ['iac', 'OpenTofu', 'MPL-2.0', 'yes', 'Open fork of Terraform, same language and commands.', 'tofu plan as a three-way diff (code, state, real cloud); apply walks the graph in parallel.', undefined, 'terraform'],
  ['iac', 'Ansible', 'GPL-3.0', 'yes', 'Configuration over SSH, no agent.', 'A playbook pushes modules to many hosts; the second run is all "ok", nothing changed.', undefined, 'ansible'],
  ['iac', 'Pulumi', 'Apache-2.0', 'yes', 'Infrastructure in real programming languages.', 'A program builds a resource graph; the engine diffs it with the last state.'],
  ['iac', 'Crossplane', 'Apache-2.0', 'yes', 'Cloud resources as Kubernetes objects.', 'A database claim in YAML; a controller keeps the real cloud database matching it.'],
  ['cicd', 'Argo CD', 'Apache-2.0', 'yes', 'GitOps for Kubernetes.', 'Git is desired state; the cluster drifts, Argo shows "OutOfSync" and pulls it back.'],
  ['cicd', 'Flux', 'Apache-2.0', 'yes', 'GitOps toolkit.', 'The same loop, built from small controllers you can watch one by one.'],
  ['cicd', 'Jenkins', 'MIT', 'yes', 'Automation server.', 'A pipeline as stages on a conveyor; agents pick up work from a queue.'],
  ['cicd', 'Tekton', 'Apache-2.0', 'yes', 'Pipelines as Kubernetes objects.', 'Each step is a container in a pod; tasks pass results down the graph.'],
  ['obs', 'Prometheus', 'Apache-2.0', 'yes', 'Metrics scraping and time-series database.', 'The server pulls /metrics every 15 s; samples land in 2-hour blocks that compact over time.'],
  ['obs', 'OpenTelemetry', 'Apache-2.0', 'yes', 'Standard for traces, metrics and logs.', "One request's trace as nested spans across services, drawn as a 3D call tree in time."],
  ['obs', 'Jaeger', 'Apache-2.0', 'yes', 'Distributed tracing backend.', 'Spans arrive out of order and are assembled into one trace.'],
  ['obs', 'Grafana', 'AGPLv3', 'share', 'Dashboards.', 'A panel query goes to Prometheus and comes back as points on a chart.', 'Host unchanged, or publish your changes.'],
  ['obs', 'Loki', 'AGPLv3', 'share', 'Log store that indexes labels only.', 'Logs as compressed chunks; only the labels are indexed, so storage stays cheap.'],
  ['obs', 'Vector', 'MPL-2.0', 'yes', 'Moves logs and metrics from sources to sinks.', 'Events flow through transforms with back-pressure when a sink is slow.'],
  ['sec', 'Keycloak', 'Apache-2.0', 'yes', 'Identity and single sign-on.', 'An OAuth login as a choreography of redirects, codes and tokens between three parties.'],
  ['sec', 'OpenBao', 'MPL-2.0', 'yes', 'Open fork of HashiCorp Vault.', 'Sealed until enough key shares arrive (Shamir); then it hands out short-lived secrets.'],
  ['sec', 'cert-manager', 'Apache-2.0', 'yes', 'Certificates for Kubernetes.', 'A certificate object; a controller renews it before expiry, every time.'],
  ['sec', 'Boulder', 'MPL-2.0', 'yes', "Let's Encrypt's certificate authority.", 'How a CA proves you own a domain, then signs and logs the certificate.'],
  ['jobs', 'Temporal', 'MIT', 'yes', 'Durable workflows that survive crashes.', 'A workflow is replayed from its event history after a crash and continues where it stopped.'],
  ['jobs', 'Apache Airflow', 'Apache-2.0', 'yes', 'Schedules data pipelines.', 'A DAG of tasks runs each night; a failed task retries and its children wait.'],
  ['cloud', 'OpenStack', 'Apache-2.0', 'yes', 'A complete open-source cloud.', 'How a cloud works inside: an API call becomes a VM on a hypervisor, a network and a volume.', undefined, 'cloud-infra'],
  ['cloud', 'Apache CloudStack', 'Apache-2.0', 'yes', 'Another full cloud platform, simpler to run.', 'Zones, pods and clusters as nested boxes; a VM request finds a host with room.'],
]

export const SHELF: Project[] = ROWS.map(([layer, name, licence, host, what, scene, note, subject]) => ({ layer, name, licence, host, what, scene, note, subject }))

/** The fourteen to start with: every layer covered, all hostable, each with a scene only 3D shows well. */
export const SHELF_START = ['Git', 'xv6', 'Linux kernel', 'SQLite', 'PostgreSQL', 'Valkey', 'runc', 'Kubernetes', 'etcd', 'OpenTofu', 'Ansible', 'NGINX', 'Apache Kafka', 'Firecracker']
