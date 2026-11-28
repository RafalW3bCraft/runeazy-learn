import { SUBJECTS, type Subject, type SubjectItem } from './explore'
import { HOSTING, SHELF, SHELF_LAYERS, type Hosting } from './shelf'
import { TOOL_SUBJECTS } from './tools'

/**
 * PROTOTYPE (2026-11-18), "Software": every product once, from a chip to a cloud, each taught three ways:
 * Use it (for developers), Inside it (for engineers) and Make it cloud (for whoever runs it as a hosted service).
 * It joins Learn's tool subjects and the Open Source Shelf into one list, so nothing appears twice.
 */

export const LAYERS: [string, string][] = [...SHELF_LAYERS, ['runtime', 'Language runtimes'], ['ai', 'AI'], ['providers', 'Cloud providers']]

/** Which layer each tool subject sits in. */
const LAYER_OF: Record<string, string> = {
  linux: 'os', git: 'vcs', postgresql: 'db', kubernetes: 'orch', containers: 'ctr', redis: 'kv', kafka: 'msg', nginx: 'net', terraform: 'iac',
  ansible: 'iac', argocd: 'cicd', prometheus: 'obs', opentelemetry: 'obs', envoy: 'net', etcd: 'db', opensearch: 'search', identity: 'sec',
  sqlite: 'db', rocksdb: 'db', cassandra: 'db', mysql: 'db', analytics: 'db', ceph: 'obj', virtualisation: 'os', ebpf: 'net', runtimes: 'runtime',
  dataproc: 'jobs', temporal: 'jobs', openstack: 'cloud', android: 'os', pytorch: 'ai', vllm: 'ai', llamacpp: 'ai', ray: 'ai', vectorsearch: 'ai',
  aws: 'providers', gcp: 'providers', azure: 'providers',
}

type Lv = [name: string, about: string, items: [string, string][]]

/** Make it cloud: running the software as a hosted service for many customers. Written for four so far. */
const MAKE_CLOUD: Record<string, { for: string; levels: Lv[] }> = {
  postgresql: {
    for: 'Platform and cloud engineers building a managed database',
    levels: [
      ['Provision', 'A database in one API call', [['Provisioning on demand', 'An API that creates a server, a disk and a user'], ['Multi-tenancy', 'One server per customer, or many databases per server'], ['Connection pooling at the edge', 'PgBouncer in front of every database']]],
      ['Keep it alive', 'Nobody notices a failure', [['High availability with Patroni', 'A leader, replicas and automatic failover'], ['Backups and point-in-time restore', 'Base backups plus WAL archive'], ['Upgrades without downtime', 'Minor patches and major versions']]],
      ['Run it as a business', 'Many customers, one platform', [['Monitoring every database', 'The metrics each customer sees'], ['Metering and billing', 'Paying for storage, CPU and I/O'], ['Labs on demand', 'A fresh database for each learner, gone in an hour']]],
    ],
  },
  kubernetes: {
    for: 'Platform and cloud engineers building managed Kubernetes',
    levels: [
      ['Clusters on demand', 'A cluster in one API call', [['A control plane per customer', 'API server and etcd, run for them'], ['Node pools', 'Groups of machines, added and removed'], ['Cluster API', 'Clusters described as Kubernetes objects']]],
      ['Keep it alive', 'Upgrades and failures', [['Upgrading a cluster in place', 'Control plane first, then nodes'], ['Backing up etcd', 'The cluster in one file'], ['Spreading over zones', 'Surviving a lost building']]],
      ['Run it as a business', 'Many customers, one platform', [['Isolation between customers', 'Namespaces are not enough'], ['Metering and billing', 'Paying for nodes and control planes'], ['Lab clusters with k3s', 'A cluster for each learner, gone in an hour']]],
    ],
  },
  redis: {
    for: 'Platform and cloud engineers building a managed cache',
    levels: [
      ['Provision', 'A cache in one API call', [['Provisioning Valkey on demand', 'Memory, version and network'], ['Multi-tenancy', 'One process per customer, and why']]],
      ['Keep it alive', 'Failover and growth', [['Failover with Sentinel or cluster mode', 'Promoting a replica'], ['Resharding live', 'Moving hash slots without downtime']]],
      ['Run it as a business', 'Many customers, one platform', [['Metering memory and requests', 'What the customer pays for'], ['Labs on demand', 'A cache for each learner']]],
    ],
  },
  kafka: {
    for: 'Platform and cloud engineers building managed streaming',
    levels: [
      ['Provision', 'A cluster in one API call', [['Provisioning brokers', 'Brokers, disks and the controller'], ['Topics as a service', 'Quotas per customer']]],
      ['Keep it alive', 'Brokers come and go', [['Rebalancing partitions', 'Moving data when brokers change'], ['Tiered storage', 'Old segments in object storage']]],
      ['Run it as a business', 'Many customers, one platform', [['Metering throughput and storage', 'What the customer pays for'], ['Labs on demand', 'A topic for each learner']]],
    ],
  },
}

const toItems = (list: [string, string][]): SubjectItem[] => list.map(([name, about]) => ({ name, about }))

/**
 * Every product's table of contents (the content's content/toc/<id>.json, 2026-11-18): its modules and their topics in
 * each place, written for that place's reader. Where a product has one, it replaces the first drafts in tools.ts and
 * MAKE_CLOUD.
 */
type TocItem = string | { name: string; about: string }
type TocPlace = { for: string; modules: { name: string; about: string; items: TocItem[] }[] }
export type Toc = { id: string; use: TocPlace; inside?: TocPlace; cloud?: TocPlace }
const TOC_FILES = import.meta.glob<Toc>('@runeazy/learn-content/content/toc/*.json', { eager: true, import: 'default' })
export const TOCS: Record<string, Toc> = Object.fromEntries(Object.values(TOC_FILES).map((t) => [t.id, t]))

/** A product's page from its table of contents: the three places as tracks. */
function fromToc(page: Subject, toc: Toc): Subject {
  const levels = (['use', 'inside', 'cloud'] as const).flatMap((track) =>
    (toc[track]?.modules ?? []).map((m) => ({ name: m.name, about: m.about, items: m.items as SubjectItem[], track })),
  )
  return { ...page, useFor: toc.use.for, insideFor: toc.inside?.for, cloudFor: toc.cloud?.for, levels }
}

export interface Software {
  id: string
  name: string
  layer: string
  about: string
  licence?: string
  host?: Hosting
  /** Other open-source projects folded into this one (xv6 and systemd into Linux). */
  includes: string[]
  /** The three-track page: built from the tool subject where there is one, else a coming page. */
  page: Subject
}

const CLOUDS = ['aws', 'gcp', 'azure']

/** Shelf projects taught inside a tool's page, by name: folded into that tool so nothing is listed twice. */
const FOLD: Record<string, string> = {
  NGINX: 'nginx', SQLite: 'sqlite', Prometheus: 'prometheus', OpenTelemetry: 'opentelemetry', 'Argo CD': 'argocd', Keycloak: 'identity',
  OpenBao: 'identity', Temporal: 'temporal', OpenStack: 'openstack', 'Apache Cassandra': 'cassandra', RocksDB: 'rocksdb', MySQL: 'mysql',
  MariaDB: 'mysql', ClickHouse: 'analytics', DuckDB: 'analytics', Ceph: 'ceph', 'QEMU + KVM': 'virtualisation', Firecracker: 'virtualisation',
  Cilium: 'ebpf', Envoy: 'envoy', Istio: 'envoy', etcd: 'etcd', 'Apache Lucene': 'opensearch', OpenSearch: 'opensearch', Elasticsearch: 'opensearch',
}
const homeOf = (p: { name: string; subject?: string }) => FOLD[p.name] ?? p.subject

function build(): Software[] {
  const tools = [...TOOL_SUBJECTS, ...SUBJECTS.filter((s) => CLOUDS.includes(s.id))]
  const out: Software[] = tools.map((t) => {
    const shelf = SHELF.filter((p) => homeOf(p) === t.id)
    const own = shelf.find((p) => p.host === 'yes') ?? shelf[0]
    const cloud = MAKE_CLOUD[t.id]
    return {
      id: t.id,
      name: t.name,
      layer: LAYER_OF[t.id] ?? 'os',
      about: t.about,
      licence: own?.licence,
      host: CLOUDS.includes(t.id) ? undefined : own?.host,
      includes: shelf.map((p) => p.name).filter((n) => n !== t.name),
      page: {
        ...t,
        cloudFor: cloud?.for,
        levels: [...t.levels, ...(cloud?.levels ?? []).map(([name, about, items]) => ({ name, about, items: toItems(items), track: 'cloud' as const }))],
      },
    }
  })
  // Projects on the shelf that no tool subject teaches yet: one entry each, every track still to write.
  for (const p of SHELF.filter((p) => !homeOf(p) || !tools.some((t) => t.id === homeOf(p)))) {
    out.push({
      id: p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      name: p.name,
      layer: p.layer,
      about: p.what,
      licence: p.licence,
      host: p.host,
      includes: [],
      page: {
        id: p.name,
        name: p.name,
        kind: 'Deeper internals',
        about: p.what,
        signature: p.scene,
        useFor: 'Developers',
        insideFor: 'Engineers who want to know how it works',
        levels: [
          { name: 'Use it', about: 'Coming', items: [{ name: `Getting started with ${p.name}`, about: p.what }], track: 'use' },
          { name: 'Inside it', about: 'Coming', items: [{ name: 'The scene that makes it click', about: p.scene }], track: 'inside' },
        ],
      },
    })
  }
  return out
}

export const SOFTWARE: Software[] = build().map((sw) => (TOCS[sw.id] ? { ...sw, page: fromToc(sw.page, TOCS[sw.id]) } : sw))

/** A software page by id. Every page is public: a topic not written yet shows as coming, with a link to help write it. */
export function softwarePage(id: string | undefined): Software | undefined {
  return SOFTWARE.find((software) => software.id === id)
}

export { HOSTING }
