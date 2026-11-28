import type { Subject, SubjectItem } from './explore'

/**
 * How a cloud is built (2026-11-18): every part of a cloud, from the building to the bill, with the open-source software
 * for each. A map, not a course: open any part, in any order. Built topics are named by id; a product with its own Make it cloud
 * track is { product }; everything else is [name, what it teaches] and shows as coming.
 */
type Item = string | [string, string] | { product: string; name: string; about: string }
type Lv = [name: string, about: string, items: Item[]]

const items = (list: Item[]): SubjectItem[] => list.map((i) => (typeof i === 'string' ? i : Array.isArray(i) ? { name: i[0], about: i[1] } : i))

const LEVELS: Lv[] = [
  ['The big picture', 'What a cloud is made of', [
    'what-a-cloud-is',
    'cloud-build-regions-zones-and-cells',
    'control-data-plane',
    'cloud-build-what-customers-buy',
  ]],
  ['The building', 'Power, cooling and space', [
    'cloud-build-colocation-or-your-own-data-centre',
    'cloud-build-power-and-cooling',
    'racks-top-of-rack',
  ]],
  ['Servers and their software', 'From a bare machine to a ready host', [
    'cloud-build-bare-metal-provisioning',
    'cloud-build-a-host-operating-system',
    'cloud-build-firmware-and-hardware-failures',
  ]],
  ['Compute', 'Many customers on one machine', [
    'cloud-build-hypervisors-kvm-and-qemu',
    'microvms',
    'cloud-build-images-and-boot',
    'vm-placement',
  ]],
  ['Network', 'The physical network, and the private networks on top', [
    'cloud-build-leaf-spine-and-bgp',
    'cloud-build-overlays-vxlan-open-vswitch-and-ovn',
    'cloud-build-public-ips-and-nat',
    'load-balancer',
    'dns',
    'anycast-gslb',
  ]],
  ['Storage', 'Durable storage, with explicit failure assumptions', [
    'cloud-build-block-storage-with-ceph-rbd',
    'object-storage',
    'replication',
    'cloud-build-erasure-coding',
    'cloud-build-snapshots',
  ]],
  ['The control plane', 'One API for everything', [
    'cloud-build-the-cloud-api',
    'cloud-build-identity-and-access',
    'cloud-build-quotas-and-limits',
    'async-apis',
    'cloud-build-multi-tenancy-and-isolation',
  ]],
  ['Managed services', 'Software customers would rather not run', [
    { product: 'postgresql', name: 'PostgreSQL as a service', about: 'Provision, fail over, back up, bill' },
    { product: 'kubernetes', name: 'Kubernetes as a service', about: 'A control plane per customer' },
    { product: 'redis', name: 'Redis and Valkey as a service', about: 'Caches on demand' },
    { product: 'kafka', name: 'Kafka as a service', about: 'Streaming on demand' },
  ]],
  ['Running it', 'Keeping a cloud up', [
    'observability',
    'alerting-on-call',
    'incidents-postmortems',
    'cloud-build-upgrades-without-downtime',
    'chaos-engineering',
  ]],
  ['Running it as a business', 'Customers, money and growth', [
    'cloud-build-metering-and-billing',
    'cloud-build-labs-on-demand',
    'capacity-autoscaling',
    'multi-region',
    'disaster-recovery',
  ]],
]

export const BUILD_CLOUD: Subject = {
  id: 'build-a-cloud',
  name: 'How a cloud is built',
  kind: 'Cloud and AI',
  about: 'Every part of a cloud, from the building to the bill, with the open-source software for each. Open any part; there is no set order.',
  signature: 'One click on Create server becomes a VM on a real host, a private network and a disk, in seconds, and the bill starts counting.',
  cloudFor: 'Cloud builders, and anyone who wants to know how a cloud is built',
  levels: LEVELS.map(([name, about, list]) => ({ name, about, items: items(list), track: 'cloud' as const })),
}
