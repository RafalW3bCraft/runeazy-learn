import type { Subject, SubjectItem } from './explore'

/**
 * The tools, each taught twice (2026-11-18): Use it, for the person who runs it day to day (a DevOps engineer, a DBA,
 * a backend developer), and Inside it, for the engineer who wants to know how it works. Built topics are named by id;
 * anything else is [name, what it teaches] and shows as coming. All open source.
 */
type Item = string | [string, string]
type Lv = [name: string, about: string, items: Item[]]

const items = (list: Item[]): SubjectItem[] => list.map((i) => (typeof i === 'string' ? i : { name: i[0], about: i[1] }))

function tool(
  id: string,
  name: string,
  kind: Subject['kind'],
  about: string,
  signature: string,
  useFor: string,
  use: Lv[],
  insideFor: string,
  inside: Lv[],
): Subject {
  return {
    id,
    name,
    kind,
    about,
    signature,
    useFor,
    insideFor,
    levels: [
      ...use.map(([n, a, i]) => ({ name: n, about: a, items: items(i), track: 'use' as const })),
      ...inside.map(([n, a, i]) => ({ name: n, about: a, items: items(i), track: 'inside' as const })),
    ],
  }
}

const ENGINEERS = 'Engineers who want to know how it works'

export const TOOL_SUBJECTS: Subject[] = [
  // ── Build first: the biggest audience, and the best internals ──
  tool('linux', 'Linux', 'Build first', 'The operating system under most servers, phones (Android) and clouds.', 'cat file walks from the shell through a system call to the page cache and the disk, in 3D.',
    'Sysadmins and DevOps engineers', [
      ['Everyday Linux', 'Commands, files and processes', [['The shell', 'Commands, arguments and what really runs'], ['Files and permissions', 'Everything is a file, and who may touch it'], ['Processes and signals', 'ps, kill and what Ctrl-C does'], ['Pipes and redirection', 'Joining small programs into big ones']]],
      ['Running services', 'Keeping a server healthy', [['systemd and journald', 'Starting services and reading their logs'], ['Network tools', 'ip, ss, dig and curl'], 'observability']],
    ],
    ENGINEERS, [
      ['The kernel', 'What it does for every program', [['System calls', 'The one door into the kernel'], ['fork, exec and wait', 'How a process is born'], ['The scheduler (EEVDF)', 'How programs share a few cores']]],
      ['Memory and files', 'Where data really lives', [['Virtual memory and page tables', 'Every program thinks it owns all of RAM'], ['Page cache and writeback', 'Why the second read is fast'], ['File systems and inodes', 'How ext4 turns blocks into files']]],
      ['Network and isolation', 'Packets, and the walls round a container', [["A packet's path", 'Socket, TCP, network card'], 'networking-basics', ['Namespaces and cgroups', 'The two features that make containers'], ['Boot', 'From power on to a login prompt']]],
    ]),
  tool('git', 'Git', 'Build first', "How a whole project's history fits in a hidden folder.", 'Type git commit and watch three objects appear, with their real SHA-1 hashes.',
    'Every developer', [
      ['Everyday Git', 'Saving and sharing work', [['Commit, branch and merge', 'The daily loop'], ['Rebase and conflicts', 'Rewriting history safely'], ['Remotes and pull requests', 'Working with a team'], 'ci-cd']],
    ],
    ENGINEERS, [
      ['The object store', 'What git add and git commit write', [['Blobs, trees and commits', 'Content-addressed objects'], ['Refs, branches and HEAD', 'Small files holding a hash'], ['The index', 'The staging area, as a file']]],
      ['History and storage', 'Joining histories and staying small', [['The merge algorithm', 'Finding the common ancestor'], ['Packfiles and deltas', 'Millions of versions, stored small'], ['Reflog', 'Nothing is really lost']]],
    ]),
  tool('postgresql', 'PostgreSQL', 'Build first', 'The open-source relational database many companies run on.', 'An UPDATE leaves the old row in place and adds a new one; two sessions see different versions.',
    'Backend developers and DBAs', [
      ['Model and query', 'Tables, keys and fast queries', ['sql-nosql', 'data-modelling', 'indexes-slow-queries', ['Reading EXPLAIN', 'Why a query is slow, in its own words']]],
      ['Keep data right', 'Many users at once', ['transactions-locks', 'isolation-levels', ['Backups and point-in-time recovery', 'Getting back to any second']]],
      ['Run it at scale', 'More data and traffic than one machine', ['replication', 'sharding', ['Connection pooling', 'PgBouncer and why connections are costly']]],
    ],
    ENGINEERS, [
      ['Storage', 'How rows sit on disk', [['Process model', 'Postmaster and one backend per connection'], ['8 KB pages and shared buffers', 'The unit of every read'], ['Heap tuples', 'The row header that makes MVCC work'], ['B-tree indexes', 'From root page to leaf'], 'storage-engines']],
      ['Every write', 'What an UPDATE really does', [['MVCC: xmin, xmax and snapshots', 'Many versions of a row'], ['WAL and checkpoints', 'Write it down before you do it'], ['VACUUM and autovacuum', 'Cleaning up old versions'], ['Locks and deadlocks', 'Who waits for whom']]],
      ['Queries and copies', 'Planning, and keeping a copy', [['The planner', 'How a plan is chosen'], ['Streaming replication', 'Shipping the WAL to a replica']]],
    ]),
  tool('kubernetes', 'Kubernetes', 'Build first', 'Running many containers on many machines, and keeping them running.', 'Kill a pod and watch the control loop notice and replace it.',
    'DevOps engineers', [
      ['Run apps', 'Telling Kubernetes what you want', [['Pods and deployments', 'Your app, kept running'], ['Services and ingress', 'Reaching a pod that keeps moving'], ['ConfigMaps and Secrets', 'Settings outside the image'], ['kubectl', 'Asking the cluster questions']]],
      ['Ship and scale', 'Changing it safely', ['safe-deploys', 'capacity-autoscaling', ['Helm', 'Packaging an app for Kubernetes']]],
      ['Operate', 'When something is wrong', ['observability', 'service-discovery-mesh', ['Debugging a pod', 'CrashLoopBackOff, events and logs']]],
    ],
    'Engineers who want to understand Kubernetes', [
      ['The control plane', 'The brain of the cluster', [['The API server and etcd', 'One source of truth'], 'consensus-raft', ['Controllers reconcile', 'Desired against actual, forever'], ['The scheduler', 'Which machine runs your pod']]],
      ['On each node', 'Where pods really run', [['The kubelet and the runtime (CRI)', 'From a pod spec to running containers'], ['A pod is containers sharing namespaces', 'Why a pod is one network address'], ['Networking: CNI and kube-proxy', 'How every pod reaches every other'], ['Storage: CSI', 'Attaching a disk that follows the pod']]],
      ['Extending it', 'Teaching Kubernetes new things', [['Custom resources and operators', 'Your own controllers'], ['Admission webhooks', 'Checking every change before it lands']]],
    ]),
  tool('containers', 'Docker and containers', 'Build first', 'Docker, containerd and runc: a process in walls, with a packed-up file system.', 'The same process seen from inside the container (PID 1) and from the host (PID 48213).',
    'Developers and DevOps engineers', [
      ['Build and run', 'From code to a running container', [['Images and Dockerfiles', 'Building an image layer by layer'], ['Run, ports and volumes', 'Getting in and out of a container'], ['Docker Compose', 'Several containers together'], ['Registries', 'Where images live'], 'ci-cd']],
    ],
    ENGINEERS, [
      ['It is just Linux', 'The walls and the meters', [['Namespaces', 'What a container can see'], ['cgroups', 'What a container may use'], ['OverlayFS layers', 'One file system from many layers']]],
      ['The standards', 'How the pieces fit', [['The OCI image and runtime specs', 'What docker run hands to runc'], ['containerd and runc', 'The chain from CLI to process'], ['Container networking', 'veth pairs and bridges']]],
    ]),
  tool('redis', 'Redis and Valkey', 'Build first', 'Data in memory: caches, counters, queues and leaderboards.', 'Commands queue for one thread, and you watch each one take its turn.',
    'Backend developers', [
      ['Use it well', 'The jobs Redis does', ['caching', 'rate-limiting', 'cookies-sessions', ['Data types', 'Strings, hashes, lists, sets and sorted sets']]],
      ['At scale', 'Many users, many nodes', ['cache-stampede', 'distributed-cache']],
    ],
    ENGINEERS, [
      ['One thread', 'Why it is so fast', [['The event loop', 'One thread, no locks'], ['Encodings', 'listpack, hash table, skiplist']]],
      ['Memory and disk', 'Expiry, eviction and saving', [['Expiry: lazy and active', 'How a key dies'], ['Eviction by sampling', 'Approximate LRU'], ['RDB snapshots and fork', 'Copy-on-write saves'], ['AOF and rewrite', 'Logging every write']]],
      ['Many nodes', 'Copies and slots', [['Replication', 'Feeding a replica'], ['Cluster: 16,384 hash slots', 'Which node owns a key']]],
    ]),
  tool('kafka', 'Kafka', 'Build first', 'The log that many companies pass their events through.', 'A topic as a tape split into partitions; each consumer group keeps its own bookmark.',
    'Backend and data engineers', [
      ['Use it', 'Topics, producers and consumers', ['message-queues', 'pub-sub', ['Consumer groups', 'Sharing the work of a topic']]],
      ['Build with it', 'Events as the backbone', ['stream-processing', 'outbox-cdc', 'event-sourcing-cqrs']],
    ],
    ENGINEERS, [
      ['The log', 'How a message is stored', [['Log segments and indexes', 'Append-only files on disk'], ['Partitions and offsets', 'Order within a partition'], ['Log compaction', 'Keeping only the latest value']]],
      ['Staying up', 'Replicas and the controller', [['Replication and the ISR', 'Which replicas are in sync'], ['The KRaft controller', 'Metadata without ZooKeeper'], ['Zero-copy reads', 'From disk to socket without a copy']]],
    ]),
  tool('nginx', 'NGINX', 'Build first', 'The web server and reverse proxy in front of a large share of the web.', 'Four worker processes each hold thousands of connections with one event loop.',
    'DevOps engineers', [
      ['Use it', 'Proxying, TLS and balancing', [['Reverse proxy and TLS', 'One front door for many apps'], 'load-balancer', 'rate-limiting', 'http-https']],
    ],
    ENGINEERS, [
      ['Inside it', 'How so few processes serve so many', [['Workers and the master', 'One process per core'], ['The event loop (epoll)', 'Thousands of connections, one thread'], ['Upstream balancing', 'Choosing a backend'], ['Reloading without dropping', 'New config, old connections kept']]],
    ]),

  // ── DevOps and platform ──
  tool('terraform', 'OpenTofu', 'DevOps and platform', "Infrastructure written as code. OpenTofu is Terraform's open-source fork; the language and commands carry over.", 'tofu plan as a three-column diff: code, state, cloud.',
    'DevOps engineers', [['Use it', 'Code, plan, apply', ['infrastructure-as-code', ['Providers and resources', 'Describing the cloud'], ['Modules and environments', 'The same code for staging and production'], ['Remote state and locking', 'Working as a team']]]],
    ENGINEERS, [['Inside it', 'Graph, state and diff', [['The resource graph', 'What must exist first'], ['The state file', 'What it believes is there'], ['Plan as a three-way diff', 'Code, state and the real cloud'], ['Apply walks the graph in parallel', 'Many changes at once'], ['Drift', 'When someone changed it by hand']]]]),
  tool('ansible', 'Ansible', 'DevOps and platform', 'Configuring many machines over SSH, with no agent on them.', 'Run a playbook twice; the second run is all "ok" and nothing changes.',
    'DevOps engineers and sysadmins', [['Use it', 'Inventories and playbooks', [['Inventory and groups', 'Which machines'], ['Playbooks and roles', 'What to do, reusable'], ['Check mode', 'What would change']]]],
    ENGINEERS, [['Inside it', 'Push, run, report', [['Push over SSH', 'No agent to install'], ['A module is copied over and run', 'What really happens on the host'], ['Idempotence: ok versus changed', 'Safe to run again'], 'idempotency', ['Facts and handlers', 'Learning about a host, and reacting']]]]),
  tool('argocd', 'Argo CD', 'DevOps and platform', 'GitOps for Kubernetes: Git says what should run, and Argo makes it so.', 'Someone edits the cluster by hand; Argo shows OutOfSync and pulls it back.',
    'DevOps engineers', [['Use it', 'Deploying from Git', ['ci-cd', ['Applications and sync', 'Pointing Argo at a repo'], ['Rollbacks', 'Going back a commit']]]],
    ENGINEERS, [['Inside it', 'A reconcile loop', [['Desired state from Git', 'Rendering manifests'], ['Diffing against the cluster', 'What OutOfSync means'], ['Sync waves and hooks', 'Order of changes']]]]),
  tool('prometheus', 'Prometheus', 'DevOps and platform', 'Metrics scraping and alerting, the standard in cloud-native systems.', 'The server pulls /metrics every 15 s; samples land in two-hour blocks.',
    'DevOps engineers and SREs', [['Use it', 'Metrics and alerts', ['observability', 'alerting-on-call', 'slos-error-budgets', ['PromQL', 'Asking questions of metrics']]]],
    ENGINEERS, [['Inside it', 'Scrape, store, query', [['Scraping and service discovery', 'Finding what to pull'], ['The TSDB', 'Head block, chunks and compaction'], ['Query evaluation', 'How PromQL runs']]]]),
  tool('opentelemetry', 'OpenTelemetry', 'DevOps and platform', 'One standard for traces, metrics and logs.', "One request's trace as nested spans across services.",
    'Developers and SREs', [['Use it', 'Tracing a request', ['observability', ['Instrumenting a service', 'Adding spans'], ['The collector', 'Receiving and exporting']]]],
    ENGINEERS, [['Inside it', 'Spans and context', [['Context propagation', 'Passing the trace id along'], ['Sampling', 'Keeping the traces that matter'], ['The data model', 'Spans, events and attributes']]]]),
  tool('envoy', 'Envoy and Istio', 'DevOps and platform', 'The proxy under most service meshes, and the mesh built on it.', 'A request passes a chain of filters: TLS, routing, retries, rate limit, then the upstream.',
    'Platform engineers', [['Use it', 'Traffic between services', ['service-discovery-mesh', 'timeouts-retries-backoff', 'circuit-breakers-bulkheads', ['Mutual TLS', 'Services proving who they are']]]],
    ENGINEERS, [['Inside it', 'Filters and config', [['Listeners and filter chains', 'The path of a request'], ['xDS', 'Config pushed while running'], ['Sidecar and ambient modes', 'Where the proxy runs']]]]),
  tool('etcd', 'etcd', 'DevOps and platform', 'The consistent key-value store that holds every Kubernetes object.', 'Three members, one leader: a write is committed when a majority has it.',
    'Kubernetes operators', [['Use it', 'Running it safely', [['Backups and restore', 'Saving the cluster'], ['Sizing and compaction', 'Keeping it small']]]],
    ENGINEERS, [['Inside it', 'Raft and watches', ['consensus-raft', ['The Raft log', 'Committing by majority'], ['MVCC key space and watch', 'Every change, streamed'], ['Leases', 'Keys that expire']]]]),
  tool('opensearch', 'OpenSearch and Lucene', 'DevOps and platform', 'Full-text search and log analytics, built on the Lucene library.', 'Text becomes an inverted index: each word points to the documents that hold it.',
    'Developers and DevOps engineers', [['Use it', 'Search and logs', ['search-indexing', ['Mappings and analysers', 'How text is cut into words'], ['Shards and replicas', 'Spreading an index']]]],
    ENGINEERS, [['Inside it', 'Index and query', [['The inverted index', 'Word to documents'], ['Segments and merges', 'Write once, merge later'], ['Scatter and gather', 'One query over many shards']]]]),
  tool('identity', 'Keycloak and OpenBao', 'DevOps and platform', 'Single sign-on, and secrets that are never written into code.', 'A login as a choreography of redirects, codes and tokens between three parties.',
    'Developers and platform engineers', [['Use it', 'Logins and secrets', ['authn-authz', ['Single sign-on with OIDC', 'One login for many apps'], ['Storing secrets', 'Short-lived database passwords']]]],
    ENGINEERS, [['Inside it', 'Tokens and seals', [['The OAuth code flow', 'Every redirect, explained'], ['Sealed until enough keys arrive', "Shamir's secret sharing"], ['Leases and revocation', 'Secrets that expire']]]]),

  // ── Deeper internals ──
  tool('sqlite', 'SQLite', 'Deeper internals', 'A whole SQL database in one file: the best first lesson in database internals.', 'The file as a stack of pages; a query walks the B-tree from root page to leaf.',
    'App and mobile developers', [['Use it', 'A database in a file', [['When SQLite is the right choice', 'Apps, phones and tests'], ['WAL mode', 'Readers and a writer together']]]],
    ENGINEERS, [['Inside it', 'Pages, B-trees, journal', [['The file format', 'Pages and the header'], ['B-trees and B+trees', 'Tables and indexes'], ['The journal and WAL', 'Surviving a crash'], ['The VFS', 'How it talks to the disk']]]]),
  tool('rocksdb', 'RocksDB', 'Deeper internals', 'The LSM-tree engine inside many databases.', 'Writes fill a memtable, flush to sorted files, and compaction merges layers downward.',
    'Database builders', [['Use it', 'An embedded key-value store', [['Embedding RocksDB', 'A store inside your program']]]],
    ENGINEERS, [['Inside it', 'The LSM tree', ['storage-engines', ['Memtable and SSTables', 'Fast writes, sorted files'], ['Compaction', 'Merging layers'], ['Bloom filters', 'Skipping files that cannot hold a key']]]]),
  tool('cassandra', 'Cassandra', 'Deeper internals', 'A wide-column store on a ring of equal nodes.', 'Keys land on a ring; a write goes to three replicas and a quorum answers.',
    'Backend and data engineers', [['Use it', 'Modelling for queries', ['data-modelling', ['Partition keys', 'Designing for the query']]]],
    ENGINEERS, [['Inside it', 'Ring, gossip, quorum', ['sharding', ['Gossip', 'How nodes learn about each other'], ['Tunable consistency', 'ONE, QUORUM, ALL'], ['Hinted handoff and repair', 'Catching up after a failure']]]]),
  tool('mysql', 'MySQL and InnoDB', 'Deeper internals', 'The relational database behind much of the web, and its storage engine.', 'Rows live inside the primary-key B-tree; the undo log rebuilds old versions.',
    'Backend developers and DBAs', [['Use it', 'Queries and replicas', ['indexes-slow-queries', 'replication']]],
    ENGINEERS, [['Inside it', 'InnoDB', [['The clustered index', 'Rows inside the primary key'], ['Undo and redo logs', 'Old versions, and crash recovery'], ['The buffer pool', 'Pages in memory']]]]),
  tool('analytics', 'ClickHouse and DuckDB', 'Deeper internals', 'Column stores that scan billions of rows in seconds.', 'Columns stored apart; a query streams vectors of values through operators.',
    'Data engineers and analysts', [['Use it', 'Fast analytics', ['batch-processing', ['When to use a column store', 'Analytics, not transactions']]]],
    ENGINEERS, [['Inside it', 'Columns and vectors', [['Column storage and compression', 'One column at a time'], ['Vectorised execution', '2,048 values per step'], ['Sparse indexes and skipping', 'Reading only what matters']]]]),
  tool('ceph', 'Ceph', 'Deeper internals', 'One storage system for blocks, files and objects.', 'CRUSH computes where each object lives, so there is no lookup table.',
    'Storage and platform engineers', [['Use it', 'Running storage', ['object-storage', ['Pools and placement groups', 'Organising data']]]],
    ENGINEERS, [['Inside it', 'RADOS and CRUSH', [['CRUSH placement', 'Computing where data goes'], ['Self-healing replicas', 'A disk dies; copies re-form'], ['Erasure coding', 'Fewer copies, same safety']]]]),
  tool('virtualisation', 'KVM, QEMU and Firecracker', 'Deeper internals', 'How one server runs many virtual machines: the heart of every cloud.', 'A guest instruction runs directly until it touches hardware, then exits to the hypervisor.',
    'Platform and cloud engineers', [['Use it', 'Running VMs', [['Creating a VM', 'CPU, memory and a disk image'], ['MicroVMs for short jobs', 'Firecracker in a lab']]]],
    ENGINEERS, [['Inside it', 'Hypervisors', [['Hardware virtualisation and VM exits', 'When the guest needs help'], ['Virtual devices (virtio)', 'Fast disks and networks for guests'], ['Booting in 125 ms', 'What Firecracker leaves out']]]]),
  tool('ebpf', 'Cilium and eBPF', 'Deeper internals', 'Small programs running inside the Linux kernel, for networking, security and tracing.', "A program in the kernel decides each packet's fate before it reaches a socket.",
    'Platform engineers and SREs', [['Use it', 'Networking and tracing', [['Cilium as the Kubernetes network', 'Policies and load balancing'], ['Tracing with eBPF tools', 'Seeing inside a live system']]]],
    ENGINEERS, [['Inside it', 'Programs in the kernel', [['The verifier', 'Why kernel programs are safe'], ['Hooks: XDP, tc and kprobes', 'Where programs attach'], ['Maps', 'Sharing data with user space']]]]),
  tool('runtimes', 'Language runtimes', 'Deeper internals', 'The JVM, the Go runtime, V8 for Node.js and CPython: what runs your code.', 'A garbage collector pauses the world for 2 ms; watch the heap before and after.',
    'Backend developers', [['Use it', 'Tuning and profiling', [['Profiling a slow service', 'Where the time goes'], ['Memory and GC settings', 'Heap sizes and pauses'], 'tail-latency']]],
    ENGINEERS, [['Inside it', 'Collectors, compilers, schedulers', [['Garbage collectors', 'Mark, sweep and generations'], ['JIT compilers', 'From bytecode to machine code'], ['The goroutine scheduler', 'Millions of goroutines on a few threads'], ["Node's event loop", 'One thread and a queue'], ["CPython's GIL", 'Why threads share one lock']]]]),
  tool('dataproc', 'Spark and Flink', 'Deeper internals', 'Big batch jobs and live streams, spread over a cluster.', 'A job becomes a graph of stages; one shuffle moves data between them.',
    'Data engineers', [['Use it', 'Jobs and streams', ['batch-processing', 'stream-processing']]],
    ENGINEERS, [['Inside it', 'Graphs, shuffles, checkpoints', [['DAGs and stages', 'How a job is split'], ['The shuffle', 'Data moving between workers'], ['Checkpoints and watermarks', 'Exactly-once and late events']]]]),
  tool('temporal', 'Temporal', 'Deeper internals', 'Durable workflows that survive crashes and restarts.', 'A worker crashes mid-workflow; a new one replays the history and carries on.',
    'Backend developers', [['Use it', 'Long-running work', ['sagas', ['Workflows and activities', 'What runs where']]]],
    ENGINEERS, [['Inside it', 'Event history', [['Replay from history', 'Rebuilding state after a crash'], ['Determinism', 'Why workflow code must be pure'], ['Task queues', 'How work reaches workers']]]]),
  tool('openstack', 'OpenStack', 'Deeper internals', 'A complete open-source cloud.', 'One API call becomes a VM on a hypervisor, a network and a volume.',
    'Cloud engineers', [['Use it', 'Running a private cloud', [['Projects, images and flavours', 'Launching a server']]]],
    ENGINEERS, [['Inside it', 'A cloud from the inside', [['Nova, Neutron and Cinder', 'Compute, network and disks'], ['Scheduling a VM', 'Finding a host with room'], ['The message bus', 'How services talk']]]]),
  tool('android', 'Android', 'Deeper internals', 'Linux in your pocket, and the apps on top of it.', 'Tap an icon and follow it from touch to the first frame.',
    'App developers', [['Use it', 'Building apps', [['Activities and lifecycle', 'Why apps pause and resume'], 'apis-rest', 'realtime-websockets', ['Push notifications', 'How a message wakes your phone']]]],
    ENGINEERS, [['Inside it', 'The layers under an app', [['Zygote and app start', 'Why apps start fast'], ['ART', 'The runtime'], ['Binder', 'How apps talk to the system']]]]),

  // ── AI tools ──
  tool('pytorch', 'PyTorch', 'AI tools', 'The framework most AI models are trained in.', 'A tensor flows forward, and autograd walks back through every step.',
    'ML engineers', [['Use it', 'Training a model', [['Tensors and modules', 'Building a network'], ['The training loop', 'Loss, backward, step']]]],
    ENGINEERS, [['Inside it', 'Autograd and kernels', [['Autograd', 'Recording every operation'], ['CUDA kernels', 'Work on the GPU'], ['Distributed training', 'Many GPUs, one model']]]]),
  tool('vllm', 'vLLM', 'AI tools', 'Fast serving for large language models.', 'Requests join and leave a running batch, and the KV cache is paged like virtual memory.',
    'ML and platform engineers', [['Use it', 'Serving a model', [['Serving an LLM', 'An OpenAI-style API'], 'load-balancer', 'rate-limiting']]],
    ENGINEERS, [['Inside it', 'Batching and paging', [['Continuous batching', 'No request waits for a whole batch'], ['PagedAttention', 'The KV cache in pages'], ['Prefix caching', 'Reusing shared prompts']]]]),
  tool('llamacpp', 'llama.cpp', 'AI tools', 'Running language models on ordinary computers.', 'A 7-billion-parameter model squeezed to 4 bits per weight runs on a laptop.',
    'Developers', [['Use it', 'Local models', [['Running a model locally', 'Downloading and chatting']]]],
    ENGINEERS, [['Inside it', 'Small and fast', [['Quantisation', 'Fewer bits per weight'], ['The inference loop', 'One token at a time'], ['CPU and GPU kernels', 'Matrix maths, fast']]]]),
  tool('ray', 'Ray', 'AI tools', 'Distributed Python for AI and data work.', 'One Python function fans out over a cluster and the results come back.',
    'ML engineers', [['Use it', 'Scaling Python', [['Tasks and actors', 'Parallel Python']]]],
    ENGINEERS, [['Inside it', 'Scheduling and objects', [['The scheduler', 'Placing tasks'], ['The object store', 'Sharing results without copying']]]]),
  tool('vectorsearch', 'pgvector and FAISS', 'AI tools', 'Finding the nearest meaning among millions of vectors.', 'A query walks the layers of an HNSW graph to its nearest neighbours.',
    'Developers building AI features', [['Use it', 'Search by meaning', [['Embeddings in PostgreSQL', 'pgvector'], ['Retrieval for RAG', 'Finding the right passages']]]],
    ENGINEERS, [['Inside it', 'Vector indexes', [['HNSW graphs', 'Small-world layers'], ['IVF and product quantisation', 'Clusters and compressed vectors'], ['Recall against speed', 'Approximate on purpose']]]]),
]
