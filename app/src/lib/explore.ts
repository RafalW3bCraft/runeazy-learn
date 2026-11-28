import { getLesson } from '@runeazy/learn-content/lessons'
import { HOOKS } from '@runeazy/learn-content/lessons/explain/hook'
import { CASE_TOPICS } from './casebook'
import { DISTRICTS } from './course'
import { PLAN150, systemDesignLessonId } from './plan150'
import { TOOL_SUBJECTS } from './tools'
import { SHORT } from './world'

/**
 * PROTOTYPE (2026-11-18), "Behind the screen": the app as a place to explore, not a course. Everything a person
 * can learn sits at a depth behind the screen they are holding, from the app on it down to the cloud it runs on.
 * Built topics come from the course; the rest are the fields still to come (Android, iOS, Linux, hardware, labs).
 */

export interface Spot {
  id: string
  /** The puzzle that pulls a person in: the topic's hook question, or the question a coming topic will answer. */
  question: string
  name: string
  /** Built: a topic that opens. Coming: a field still to write. */
  ready: boolean
}

export interface Layer {
  id: string
  /** How deep behind the screen, in a few words. */
  name: string
  about: string
  spots: Spot[]
}

const built = (id: string): Spot => ({ id, question: HOOKS[id]?.question ?? getLesson(id)?.meta.title ?? id, name: SHORT[id] ?? getLesson(id)?.meta.title ?? id, ready: !!getLesson(id) })
const coming = (id: string, name: string, question: string): Spot => ({ id, name, question, ready: false })
const district = (id: string) => DISTRICTS.find((d) => d.id === id)!.topics.map(built)

export const LAYERS: Layer[] = [
  {
    id: 'screen',
    name: 'On the screen',
    about: 'The app and the page you are looking at',
    spots: [
      ...district('web'),
      coming('android-app', 'Android', 'What happens between tapping an icon and the app on screen?'),
      coming('ios-app', 'iOS', 'Why does an iPhone app stay smooth while it loads?'),
    ],
  },
  {
    id: 'device',
    name: 'Inside the device',
    about: 'The operating system and the hardware under it',
    spots: [
      coming('linux', 'Linux', 'What does Linux do in the moment you run a program?'),
      built('threads-processes'),
      coming('ram', 'RAM', 'Why is reading RAM 1,000 times faster than an SSD?'),
      coming('cpu', 'CPU', 'How does a CPU do billions of things a second?'),
      built('ai-gpus'),
      built('amdahls-law'),
    ],
  },
  { id: 'network', name: 'Across the network', about: 'Finding the server and reaching it fast', spots: district('edge') },
  { id: 'door', name: 'At the front door', about: 'Where requests are let in, spread out or turned away', spots: district('door') },
  { id: 'servers', name: 'In the servers', about: 'Where the work is done', spots: district('servers').filter((spot) => !['threads-processes', 'ai-gpus', 'amdahls-law'].includes(spot.id)) },
  { id: 'data', name: 'Where data lives', about: 'Caches and databases', spots: [...district('cache'), ...district('data')] },
  { id: 'many', name: 'Many machines', about: 'Work handed on, and machines that must agree', spots: [...district('queues'), ...district('agree')] },
  {
    id: 'cloud',
    name: 'In the cloud',
    about: 'Shipping it, running it, and the data centre under it',
    spots: [
      ...district('run'),
      coming('docker', 'Docker', 'What is really inside a container?'),
      coming('kubernetes', 'Kubernetes', 'Who decides which machine your container runs on?'),
      coming('aws-lab', 'AWS lab', 'Can you build a whole shop on AWS in one hour?'),
      coming('gcp-lab', 'Google Cloud lab', 'What does Google Cloud do when you press Deploy?'),
    ],
  },
  { id: 'whole', name: 'Whole systems', about: 'Everything together, from a blank page', spots: district('whole') },
]

/** Problems people arrive with, in their own words, and the topic that answers each (also used by the app's search). */
export const PROBLEMS: [string, string][] = [
  ['my page is slow', 'page-load'],
  ['my website is slow', 'page-load'],
  ['store user sessions', 'cookies-sessions'],
  ['keep users logged in', 'cookies-sessions'],
  ['run jobs later', 'message-queues'],
  ['send emails in the background', 'message-queues'],
  ['my database is slow', 'indexes-slow-queries'],
  ['too many reads on the database', 'caching'],
  ['stale data in the cache', 'cache-invalidation'],
  ['the site goes down when one server dies', 'health-checks-failover'],
  ['too much traffic', 'load-balancer'],
  ['stop abuse of my api', 'rate-limiting'],
  ['we are under attack', 'ddos-waf'],
  ['users far away are slow', 'cdn'],
  ['charged twice', 'idempotency'],
  ['search text', 'search-indexing'],
  ['real time chat', 'realtime-websockets'],
  ['database is too big for one machine', 'sharding'],
  ['ship code safely', 'safe-deploys'],
  ['ship code every day', 'ci-cd'],
  ['know when something breaks', 'alerting-on-call'],
  ['we had an outage', 'incidents-postmortems'],
  ['lost a whole region', 'disaster-recovery'],
  ['unique ids', 'unique-ids'],
  ['store photos and videos', 'object-storage'],
  ['my calls to another service hang', 'timeouts-retries-backoff'],
]

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

export interface Found {
  spot: Spot
  layer: Layer
  /** The words that matched: the problem as people say it, or the puzzle. */
  why: string
}

/** Find spots for a problem or a question, by every word of it. Problems in people's own words count most. */
export function findSpots(query: string): Found[] {
  const words = fold(query).split(' ').filter((w) => w.length > 1)
  if (!words.length) return []
  const at = new Map<string, { score: number; why: string }>()
  const note = (id: string, score: number, why: string) => {
    const was = at.get(id)
    if (!was || was.score < score) at.set(id, { score, why })
  }
  const hits = (text: string) => words.filter((w) => fold(text).split(' ').some((t) => t.startsWith(w))).length
  for (const [problem, id] of PROBLEMS) {
    const n = hits(problem)
    if (n) note(id, n * 3 + (n === words.length ? 4 : 0), `“${problem}”`)
  }
  for (const layer of LAYERS)
    for (const spot of layer.spots) {
      const title = getLesson(spot.id)?.meta.title ?? spot.name
      const n = hits(`${spot.question} ${title} ${spot.name}`)
      if (n) note(spot.id, n * 2 + (n === words.length ? 2 : 0), spot.question)
    }
  const all = LAYERS.flatMap((layer) => layer.spots.map((spot) => ({ spot, layer })))
  return [...at.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 6)
    .map(([id, { why }]) => ({ ...all.find((x) => x.spot.id === id)!, why }))
}

/** A tool to pick for a topic's problem. PROTOTYPE data, to be checked before it ships. */
export interface Tool {
  name: string
  best: string
  avoid: string
  licence: string
  /** The trait every row is compared on, per topic. */
  traits: string[]
}

export const TOOLS: Record<string, { columns: string[]; tools: Tool[] }> = {
  'message-queues': {
    columns: ['Keeps messages after reading', 'Ordering', 'Effort to run'],
    tools: [
      { name: 'Apache Kafka', best: 'High-volume event streams that many readers replay', avoid: 'A few jobs a minute for a small team', licence: 'Apache 2.0', traits: ['Yes, for days or forever', 'Per partition', 'High'] },
      { name: 'RabbitMQ', best: 'Task queues with routing, retries and dead letters', avoid: 'Replaying old events', licence: 'MPL 2.0', traits: ['No (streams aside)', 'Per queue', 'Medium'] },
      { name: 'NATS', best: 'Light, fast messaging between services', avoid: 'When every message must be stored (use JetStream)', licence: 'Apache 2.0', traits: ['With JetStream', 'Per subject', 'Low'] },
      { name: 'Redis Streams', best: 'Small queues when Redis is already there', avoid: 'Data larger than memory', licence: 'Check: changed in 2024 and 2025', traits: ['Yes, while it fits in memory', 'Per stream', 'Low'] },
    ],
  },
  caching: {
    columns: ['Data types', 'Survives a restart', 'Spread over machines'],
    tools: [
      { name: 'Valkey', best: 'A Redis-compatible cache under an open licence', avoid: 'When you need a Redis-only module', licence: 'BSD 3-clause', traits: ['Many', 'Optional', 'Cluster mode'] },
      { name: 'Redis', best: 'Caching with rich data types and modules', avoid: 'If its licence does not suit you', licence: 'Check: changed in 2024 and 2025', traits: ['Many', 'Optional', 'Cluster mode'] },
      { name: 'Memcached', best: 'Plain, very fast key-value caching', avoid: 'Lists, sets or keeping data on restart', licence: 'BSD 3-clause', traits: ['Strings only', 'No', 'By the client'] },
    ],
  },
}

/**
 * "Learn by topic": the same topics, organised for going deep on one subject. A subject is a concept (System design,
 * Networking) or an open-source project (Linux, PostgreSQL). Its levels run from using it down to its source, so a
 * person sees the whole subject, starts at the top and goes as deep as they like. A topic may sit in several
 * subjects: Caching is in System design and in Redis.
 */
/** A built topic (its id), something still to write, or (Build a cloud) a product with its own Make it cloud track. */
export type SubjectItem = string | { name: string; about: string; product?: string }

export type SubjectKind = 'Concept' | 'Cloud and AI' | 'Build first' | 'DevOps and platform' | 'Deeper internals' | 'AI tools'

/** A tool is taught twice: Use it (for the person who runs it) and Inside it (for the engineer who wants to know how). */
export type Track = 'use' | 'inside' | 'cloud'

export interface Subject {
  id: string
  name: string
  /** Ideas, Cloud and AI, or the tools (by how soon to build them; src/lib/tools.ts). */
  kind: SubjectKind
  about: string
  /** The one scene that makes it click. */
  signature?: string
  /** Tools: who Use it is for, and who Inside it is for. */
  useFor?: string
  insideFor?: string
  /** Prototype: who Make it cloud is for. */
  cloudFor?: string
  levels: { name: string; about: string; items: SubjectItem[]; track?: Track }[]
}

const soon = (name: string, about: string): SubjectItem => ({ name, about })

/** "Backend developers" reads "backend developers" after "for"; names like DevOps, Kubernetes or AWS keep their capitals. */
export const lowerRole = (who: string) => (/^(DevOps|Kubernetes|AWS|Azure|Google|ML|SRE)/.test(who) ? who : who.charAt(0).toLowerCase() + who.slice(1))

/** A topic's title wherever it lives: built, in the 150 plan, or needed by a real case. */
export function topicTitle(id: string): string {
  const built = getLesson(systemDesignLessonId(id))?.meta.title
  if (built) return built
  for (const part of Object.values(PLAN150)) for (const [pid, title] of part) if (pid === id) return title
  return CASE_TOPICS.find(([cid]) => cid === id)?.[1] ?? id
}

export const SUBJECTS: Subject[] = [
  {
    id: 'system-design',
    name: 'System design',
    kind: 'Concept',
    about: 'Follow a request through a large system, then practise designing the pieces yourself.',
    signature: 'A request travels from a phone through every part, and you watch where the time goes.',
    levels: DISTRICTS.map((d) => {
      const planned = [...(PLAN150[d.id] ?? []), ...CASE_TOPICS.filter(([, , part]) => part === d.id)]
      const topics = new Map(planned.map(([id, title]) => [systemDesignLessonId(id), title]))
      const items = [...topics].map(([id, title]) => getLesson(id) ? id : soon(title, 'Still to be written'))
      return { name: d.name, about: d.about, items }
    }),
  },
  {
    id: 'networking',
    name: 'Networking',
    kind: 'Concept',
    about: 'How bytes find their way from one machine to another.',
    levels: [
      { name: 'The basics', about: 'Addresses, packets and connections', items: ['networking-basics', 'client-server', 'dns', soon('IPv4, IPv6 and NAT', 'Addresses, subnets, and sharing one public address'), soon('Inside TCP', 'Handshakes, windows, retransmits and congestion control')] },
      { name: 'The web on top', about: 'The protocols your browser speaks', items: ['http-https', soon('TLS', 'Certificates, the TLS 1.3 handshake and mutual TLS'), 'http2-http3', 'page-load', 'cookies-sessions', 'realtime-websockets'] },
      { name: 'At internet scale', about: 'Reaching the whole world, and surviving it', items: ['cdn', 'anycast-gslb', 'ddos-waf', 'load-balancer', 'internet-routing-bgp'] },
      { name: 'When it breaks', about: 'Finding where the bytes stop', items: [soon('Debugging a network', 'ping, traceroute, dig, curl, ss and tcpdump'), soon('MTU, packet loss and latency', 'Why a link drops large packets or slows under load'), 'timeouts-retries-backoff'] },
    ],
  },
  {
    id: 'distributed',
    name: 'Distributed computing',
    kind: 'Concept',
    about: 'Many machines working as one, while some of them fail.',
    levels: [
      { name: 'Why it is hard', about: 'Failures, delays and no shared clock', items: ['cap-theorem', 'clocks-ordering', 'failure-detection', 'timeouts-retries-backoff', 'idempotency'] },
      { name: 'Spreading data', about: 'Copies and pieces on many machines', items: ['replication', 'sharding', 'consistency-models', 'quorums'] },
      { name: 'Agreeing', about: 'How machines decide one truth', items: ['consensus-raft', 'leader-election-locks', 'two-phase-commit'] },
      { name: 'Living with disagreement', about: 'Designs that do not need everyone to agree', items: ['crdts', 'multi-region', 'sagas', 'gossip'] },
      { name: 'Proving it works', about: 'Finding the bugs before users do', items: ['chaos-engineering', 'testing-distributed-systems'] },
    ],
  },
  {
    id: 'parallel',
    name: 'Parallel computing',
    kind: 'Concept',
    about: 'Doing many things at the same moment on one machine or many.',
    levels: [
      { name: 'On one machine', about: 'Cores, threads and the memory they share', items: ['threads-processes', 'locks-races', 'amdahls-law'] },
      { name: 'On a GPU', about: 'Thousands of small cores', items: ['simd-gpus', 'ai-gpus'] },
      { name: 'On many machines', about: 'Splitting the work over a cluster', items: ['batch-processing', 'stream-processing', 'sharding', 'cluster-scheduling'] },
    ],
  },
  // Cloud and AI: renting computers by the minute, how a cloud is built, and how AI works and runs.
  {
    id: 'cloud-computing',
    name: 'Cloud computing',
    kind: 'Cloud and AI',
    about: 'Renting computers, storage and networks by the minute instead of buying them, and what changes when you do.',
    signature: 'Traffic doubles at 9 pm; watch servers appear, then disappear when it calms, and the bill follow.',
    levels: [
      { name: 'The basics', about: 'What a cloud gives you', items: ['what-a-cloud-is', 'iaas-paas-saas', 'regions-availability-zones', 'shared-responsibility'] },
      { name: 'Building on it', about: 'The pieces most systems use', items: ['scaling-up-out', 'load-balancer', 'object-storage', 'managed-databases', 'containers-kubernetes', 'serverless-functions', 'infrastructure-as-code'] },
      { name: 'Running it well', about: 'Staying up, staying safe and paying less', items: ['capacity-autoscaling', 'multi-region', 'disaster-recovery', 'observability', 'cloud-cost', 'multi-cloud-lock-in'] },
    ],
  },
  {
    id: 'cloud-infra',
    name: 'Cloud infrastructure',
    kind: 'Cloud and AI',
    about: 'How a cloud is built inside: data centres, hypervisors, virtual networks and storage that never loses a byte.',
    signature: 'One click on "Launch instance" becomes a VM on a real server, a virtual network and a disk, in seconds.',
    levels: [
      { name: 'The building', about: 'Power, cooling and racks', items: ['inside-data-centre', 'racks-top-of-rack', 'zone-failure-domains'] },
      { name: 'Virtual machines', about: 'Many computers on one', items: ['hypervisors', 'microvms', 'vm-placement'] },
      { name: 'Virtual networks and storage', about: 'Networks and disks made of software', items: ['cloud-build-leaf-spine-and-bgp', 'software-defined-networking', 'network-block-storage', 'object-storage', 'replication', 'cloud-build-erasure-coding'] },
      { name: 'Running a cloud', about: 'The cloud as one giant system', items: ['control-data-plane', 'cell-based-architecture', 'cloud-build-quotas-and-limits', 'health-checks-failover', 'chaos-engineering'] },
    ],
  },
  {
    id: 'aws',
    name: 'AWS',
    kind: 'Cloud and AI',
    about: 'Amazon Web Services, the largest cloud: what each main service is, and the idea under it.',
    signature: 'Launch an EC2 instance and watch it land in one availability zone, behind a load balancer that spans three.',
    useFor: 'Developers and DevOps engineers on AWS',
    levels: [
      { track: 'use', name: 'The basics', about: 'Where things live and who may touch them', items: ["aws-regions-and-availability-zones", "aws-iam", "aws-vpc"] },
      { track: 'use', name: 'Compute', about: 'Running your code', items: ["aws-ec2", "aws-auto-scaling", "aws-lambda", "aws-ecs-and-fargate", "aws-eks", 'capacity-autoscaling'] },
      { track: 'use', name: 'Storage and data', about: 'Files, disks and databases', items: ["aws-s3", "aws-ebs", "aws-rds-and-aurora", "aws-dynamodb", "aws-elasticache", 'object-storage'] },
      { track: 'use', name: 'Networking and delivery', about: 'Getting requests to you', items: ["aws-elastic-load-balancing", "aws-route-53", "aws-cloudfront", "aws-api-gateway", 'load-balancer', 'dns', 'cdn'] },
      { track: 'use', name: 'Messaging and operations', about: 'Work handed on, and watching it run', items: ["aws-sqs-and-sns", "aws-eventbridge-and-kinesis", "aws-cloudwatch", "aws-cloudformation", 'message-queues', 'observability'] },
    ],
  },
  {
    id: 'gcp',
    name: 'Google Cloud',
    kind: 'Cloud and AI',
    about: "Google Cloud Platform: Google's own infrastructure, rented out, and the services built on it.",
    signature: 'One global VPC: a VM in Tokyo and one in Iowa talk on private addresses, with no VPN between them.',
    useFor: 'Developers and DevOps engineers on Google Cloud',
    levels: [
      { track: 'use', name: 'The basics', about: 'Projects, regions and access', items: ["gcp-projects-folders-and-organisations", "gcp-regions-and-zones", "gcp-cloud-iam", "gcp-vpc-networks"] },
      { track: 'use', name: 'Compute', about: 'Running your code', items: ["gcp-compute-engine", "gcp-gke", "gcp-cloud-run", "gcp-cloud-run-functions"] },
      { track: 'use', name: 'Storage and data', about: 'Files, disks and databases', items: ["gcp-cloud-storage", "gcp-persistent-disk", "gcp-cloud-sql", "gcp-spanner", "gcp-firestore-and-bigtable", "gcp-memorystore", 'clocks-ordering'] },
      { track: 'use', name: 'Networking and delivery', about: 'Getting requests to you', items: ["gcp-cloud-load-balancing", "gcp-cloud-dns", "gcp-cloud-cdn", 'load-balancer', 'anycast-gslb'] },
      { track: 'use', name: 'Data and operations', about: 'Events, analytics and watching it run', items: ["gcp-pub-sub", "gcp-bigquery", "gcp-cloud-monitoring-and-logging", 'pub-sub', 'batch-processing'] },
    ],
  },
  {
    id: 'azure',
    name: 'Microsoft Azure',
    kind: 'Cloud and AI',
    about: "Microsoft's cloud: its main services, and how they fit with the identity most companies already use.",
    signature: 'Every resource lives in a resource group; delete the group and everything in it goes with it.',
    useFor: 'Developers and DevOps engineers on Azure',
    levels: [
      { track: 'use', name: 'The basics', about: 'Subscriptions, groups and access', items: ["azure-subscriptions-and-resource-groups", "azure-regions-and-availability-zones", "azure-microsoft-entra-id-and-azure-rbac", "azure-virtual-network"] },
      { track: 'use', name: 'Compute', about: 'Running your code', items: ["azure-virtual-machines-and-scale-sets", "azure-app-service", "azure-azure-functions", "azure-aks", "azure-container-apps"] },
      { track: 'use', name: 'Storage and data', about: 'Files, disks and databases', items: ["azure-blob-storage", "azure-managed-disks", "azure-azure-sql-database", "azure-cosmos-db", "azure-azure-cache-for-redis", "azure-consistency-models"] },
      { track: 'use', name: 'Networking and delivery', about: 'Getting requests to you', items: ["azure-load-balancer-and-application-gateway", "azure-front-door", "azure-azure-dns", 'load-balancer', 'cdn'] },
      { track: 'use', name: 'Messaging and operations', about: 'Work handed on, and watching it run', items: ["azure-service-bus", "azure-event-hubs-and-event-grid", "azure-azure-monitor", "azure-bicep-and-arm-templates", 'message-queues', 'observability'] },
    ],
  },
  {
    id: 'ai',
    name: 'AI',
    kind: 'Cloud and AI',
    about: 'How machines learn from data, and how large language models read, write and use tools.',
    signature: 'A sentence becomes tokens, then numbers, and the model picks the next word one probability at a time.',
    levels: [
      { name: 'Learning from data', about: 'The idea under all of it', items: ['machine-learning', 'training-inference', 'neural-networks', 'embeddings'] },
      { name: 'Language models', about: 'How a model writes', items: ['tokens', 'transformers-attention', 'large-language-models', 'fine-tuning'] },
      { name: 'Building with AI', about: 'Models inside real products', items: ['prompting', 'retrieval-augmented-generation', 'agents-tool-use', 'evaluating-ai'] },
    ],
  },
  {
    id: 'ai-infra',
    name: 'AI infrastructure',
    kind: 'Cloud and AI',
    about: 'The machines and systems that train models and answer millions of people at once.',
    signature: 'A thousand GPUs train one model in step; one slow GPU and the whole cluster waits.',
    levels: [
      { name: 'The hardware', about: 'Why AI runs on GPUs', items: ['gpu-memory-bandwidth', 'gpu-cluster-networks', 'ai-power-cooling'] },
      { name: 'Training', about: 'Teaching a model on many machines', items: ['model-parallelism', 'training-checkpoints', 'tail-latency'] },
      { name: 'Serving', about: 'Answering many people at once', items: ['model-serving', 'continuous-batching', 'kv-cache', 'quantisation', 'load-balancer', 'rate-limiting', 'caching'] },
      { name: 'Around the model', about: 'The systems a model needs', items: ['vector-databases', 'embedding-pipelines', 'batch-processing', 'stream-processing', 'ai-cost-capacity'] },
    ],
  },
  ...TOOL_SUBJECTS,
]

/** Count lesson readiness separately from links to managed-service maps. */
export function subjectItemCounts(all: SubjectItem[]) {
  const ready = all.filter((item) => typeof item === 'string' && getLesson(item)).length
  const products = all.filter((item) => typeof item !== 'string' && item.product).length
  return { ready, products, coming: all.length - ready - products }
}

export function subjectCounts(s: Subject) {
  return subjectItemCounts(s.levels.flatMap((level) => level.items))
}
