import { describe, expect, it } from 'vitest'
import { BUILD_CLOUD } from '../src/lib/buildCloud'
import { subjectCounts, subjectItemCounts } from '../src/lib/explore'
import { SOFTWARE } from '../src/lib/software'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults, presentScene } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { CLOUD_BUILD_TOPICS, type CloudBuildTopic } from '@runeazy/learn-engine/sim/scenarios/cloudBuildingTopics'
import { cloudBuildingReading, natMappings, snapshotBlocks, tenantRun } from '@runeazy/learn-engine/sim/scenarios/cloudBuilding'
import { cbapiOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdApi'
import { cblabsOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdLabs'
import { cbmeterOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdMeter'
import { cbupgradeOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdUpgrade'
import { cbiamOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdIam'
import { cbsnapOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdSnap'
import { cbcephOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdCeph'
import { cbnatOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdNat'
import { cboverlayOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdOverlay'
import { cbimageOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdImage'
import { cbhyperOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdHyper'
import { cbfirmOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdFirmware'
import { cbhostosOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdHostOs'
import { cbmetalOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdMetal'
import { cbpowerOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdPower'
import { cbcoloOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdColo'
import { cbbuyOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdBuy'
import { cbregionOutcome } from '@runeazy/learn-engine/sim/scenarios/cbdRegions'

const topic = (family: string) => Object.entries(CLOUD_BUILD_TOPICS).find(([, value]) => value === family)![0] as CloudBuildTopic

describe('cloud construction', () => {
  it('opens every shared map topic and preserves the managed-product destinations', () => {
    expect(subjectCounts(BUILD_CLOUD)).toEqual({ ready: 40, products: 4, coming: 0 })
    expect(subjectItemCounts([{ name: 'Unwritten', about: 'A future topic' }])).toEqual({ ready: 0, products: 0, coming: 1 })
    for (const level of BUILD_CLOUD.levels) for (const item of level.items) {
      if (typeof item === 'string') expect(getLesson(item), item).toBeDefined()
      else {
        expect('product' in item && item.product).toBeTruthy()
        if ('product' in item) expect(SOFTWARE.find((product) => product.id === item.product)).toBeDefined()
      }
    }
  })
  it('tracks retained block identity across live writes and snapshot deletion', () => {
    for (let writes = 0; writes <= 4; writes++) {
      const blocks = snapshotBlocks(writes, false)
      expect(blocks.retained).toHaveLength(4 + writes)
      expect(blocks.snapshot).toEqual(['base-0', 'base-1', 'base-2', 'base-3'])
      expect(snapshotBlocks(writes, true).retained).toHaveLength(4)
      expect(new Set(blocks.live).size).toBe(4)
    }
  })
  it('allocates unique public translation ports and reverses replies to the correct owner', () => {
    for (const ports of [1, 2, 3]) {
      const nat = natMappings(ports)
      expect(nat.mappings.length + nat.waiting.length).toBe(3)
      expect(new Set(nat.mappings.map((entry) => entry.publicPort)).size).toBe(ports)
      for (const entry of nat.mappings) expect(nat.reply(entry.publicPort)).toBe(entry.source)
      expect(nat.reply(9999)).toBeUndefined()
    }
  })
  it('refuses startup without verified image bytes and keeps provisioning failures non-ready', () => {
    for (const valid of [true, false]) for (const cached of [true, false]) for (const network of [true, false]) {
      expect(cloudBuildingReading(topic('images'), { valid, cached, network }).value).toBe(Number(valid && (cached || network)))
    }
    expect(cloudBuildingReading(topic('baremetal'), { failed: 'install', retry: false }).value).toBe(0)
    expect(cloudBuildingReading(topic('baremetal'), { failed: 'install', retry: true }).value).toBe(1)
  })
  it('distinguishes failure scopes, forwarding policy and finite fabric paths', () => {
    expect(['cell', 'zone', 'region'].map((scope) => cloudBuildingReading(topic('domains'), { scope }).value)).toEqual([2, 4, 12])
    expect(cloudBuildingReading(topic('overlay'), { same: false, bypass: false }).value).toBe(0)
    expect(cloudBuildingReading(topic('overlay'), { same: false, bypass: true }).value).toBe(1)
    expect(cloudBuildingReading(topic('fabric'), { spines: 2, failed: 2 }).value).toBe(0)
    expect(cloudBuildingReading(topic('fabric'), { spines: 4, failed: 1 }).value).toBe(3)
  })
  it('draws one path per configured spine and sends packets only through surviving spines', () => {
    const scene = getLesson(topic('fabric'))!.scene
    const run = (spines: number, failed: number) => {
      const params = { spines, failed }
      const engine = new SimEngine(scene, 7)
      for (let tick = 0; tick < 40; tick++) engine.step(.05, { params, failed: [], mission: null })
      return {
        edges: presentScene(scene, params).edges,
        cut: engine.drain().cut,
        tags: new Set(engine.frame().tags.map(({ text }) => text)),
      }
    }
    expect(run(2, 1)).toEqual({
      edges: [['client', 'a'], ['a', 'result'], ['client', 'b'], ['b', 'result']],
      cut: [['client', 'a'], ['a', 'result']],
      tags: new Set(['via Spine 2']),
    })
    expect(run(2, 2).tags.size).toBe(0)
    expect(run(4, 1).tags).toEqual(new Set(['via Spine 2', 'via Spine 3', 'via Spine 4']))
  })
  it('requires k surviving fragments and the configured replica minimum', () => {
    for (let parity = 1; parity <= 4; parity++) for (let lost = 0; lost <= 5; lost++) {
      expect(cloudBuildingReading(topic('erasure'), { parity, lost }).value).toBe(Number(4 + parity - lost >= 4))
    }
    for (let failed = 0; failed <= 2; failed++) for (let minimum = 1; minimum <= 3; minimum++) {
      expect(cloudBuildingReading(topic('rbd'), { failed, minimum }).value).toBe(Number(3 - failed >= minimum))
    }
  })
  it('shares host CPU per thread, per cgroup weight, by cap or by pinning (tools/rollout/tenant_cpu.py)', () => {
    expect(tenantRun('none', 8, 150)).toMatchObject({ capA: 0.44, overloaded: true, served: 89, timeouts: 61 })
    expect(tenantRun('none', 2, 150)).toMatchObject({ latency: 20, timeouts: 0 })
    expect(tenantRun('weight', 8, 150)).toMatchObject({ latency: 20, usedB: 3.25, idle: 0 })
    expect(tenantRun('max', 8, 150)).toMatchObject({ usedB: 2, idle: 1.25, throttled: true })
    expect(tenantRun('cpuset', 8, 150)).toMatchObject({ usedB: 3, idle: 0.25 })
    expect(tenantRun('cpuset', 8, 250).timeouts).toBe(50)
  })
  it('carries a zone failure through regional calls, contains it in siloed zones and drains it at the edge (Slack cells, Builders\' Library)', () => {
    const base = { routing: 'regional', services: 3, drain: false } as const
    expect(cbregionOutcome(base)).toMatchObject({ touching: 70, places: 3, crossZone: 1.3, share: 33, shareC: 33, loadVsNormal: 100 })
    // (2/3)^N of requests avoid the bad zone through N regional services
    expect([1, 2, 3, 4].map((services) => cbregionOutcome({ ...base, services }).touching)).toEqual([33, 56, 70, 80])
    // siloed: only the requests the edge sends into zone C touch it, at any depth
    for (const services of [1, 2, 3, 4]) expect(cbregionOutcome({ ...base, routing: 'silo', services })).toMatchObject({ touching: 33, places: 1, crossZone: 0 })
    // one weight at the edge drains a siloed zone; the other two take half each
    expect(cbregionOutcome({ ...base, routing: 'silo', drain: true })).toMatchObject({ touching: 0, share: 50, shareC: 0, loadVsNormal: 150 })
    // regional calls still land in the drained zone after the first hop
    expect(cbregionOutcome({ ...base, drain: true })).toMatchObject({ touching: 56, places: 3 })
    expect(cbregionOutcome({ ...base, services: 4, drain: true }).touching).toBe(70)
    expect(cbregionOutcome({ ...base, services: 1, drain: true }).touching).toBe(0)
  })
  it('packs flavors by VCPU and MEMORY_MB capacity, (total - reserved) x allocation_ratio, and strands what runs out last (Nova 2025.2, Placement, Wikimedia Cloud VPS)', () => {
    const base = { flavor: 'c2r4', ratio: 3, memory: 256 }
    expect(cbbuyOutcome(base)).toMatchObject({ vcpuCap: 192, memCap: 261632, byCpu: 96, byMem: 63, placed: 63, limit: 'MEMORY_MB', vcpuLeft: 66, memLeftGib: 3.5, hostsForOrder: 4 })
    // no CPU overcommit: CPU runs out first and half the memory is stranded
    expect(cbbuyOutcome({ ...base, ratio: 1 })).toMatchObject({ placed: 32, limit: 'VCPU', vcpuLeft: 0, memLeftGib: 127.5, hostsForOrder: 7 })
    // a host matched to 2 GiB per vCPU at ratio 3; the 512 MB reserve costs one VM
    expect(cbbuyOutcome({ ...base, memory: 384 })).toMatchObject({ placed: 95, byCpu: 96, vcpuLeft: 2, memLeftGib: 3.5, hostsForOrder: 3, matchGib: 384 })
    // a mismatched shape strands memory; a higher ratio fills it at more vCPUs per host CPU
    expect(cbbuyOutcome({ ...base, memory: 384, flavor: 'c16r16' })).toMatchObject({ placed: 12, limit: 'VCPU', memLeftGib: 191.5, hostsForOrder: 17 })
    expect(cbbuyOutcome({ ...base, memory: 384, flavor: 'c16r16', ratio: 6 })).toMatchObject({ placed: 23, perHostCpu: 5.75 })
    expect(cbbuyOutcome({ ...base, flavor: 'c8r36' })).toMatchObject({ placed: 7, vcpuLeft: 136 })
  })
  it('orders capacity against lead time: months to full, months out of capacity and the latest safe order point (37signals)', () => {
    const base = { source: 'racks', growth: 3, order: 80 } as const
    expect(cbcoloOutcome(base)).toMatchObject({ lead: 0.5, toFull: 7.5, short: 0, ok: true, atDelivery: 81, latestSafe: 98, headroom: 20 })
    // a new building 24 months away, ordered at the same 80%: full for 24 - 7.5 months
    expect(cbcoloOutcome({ ...base, source: 'build' })).toMatchObject({ short: 16.5, ok: false, atDelivery: 163, latestSafe: 49 })
    // ordering below the latest safe point covers the lead time; the headroom sits idle afterwards
    expect(cbcoloOutcome({ ...base, source: 'build', order: 45 })).toMatchObject({ toFull: 27, short: 0, atDelivery: 91, idleAfter: 54 })
    // faster growth shrinks the same headroom
    expect(cbcoloOutcome({ ...base, source: 'build', order: 45, growth: 6 })).toMatchObject({ toFull: 13.7, short: 10.3, latestSafe: 24 })
    expect(cbcoloOutcome({ source: 'cage', growth: 6, order: 90 })).toMatchObject({ toFull: 1.8, short: 1.2, latestSafe: 83 })
    expect(cbcoloOutcome({ source: 'cage', growth: 3, order: 80 })).toMatchObject({ short: 0, latestSafe: 91 })
  })
  it('lets one circuit of an A and B pair carry the whole rack, or trips it (Equinix redundant circuit pairs)', () => {
    expect(cbpowerOutcome({ servers: 8, circuit: 'c208', bFails: false })).toMatchObject({ draw: 4, loadA: 2, loadB: 2, survives: true, spare: 0.99, running: 8, overhead: 1.68 })
    expect(cbpowerOutcome({ servers: 8, circuit: 'c208', bFails: true })).toMatchObject({ loadA: 4, loadB: 0, running: 8 })
    expect(cbpowerOutcome({ servers: 16, circuit: 'c208', bFails: false })).toMatchObject({ loadA: 4, survives: false, spare: -3.01, running: 16 })
    expect(cbpowerOutcome({ servers: 16, circuit: 'c208', bFails: true })).toMatchObject({ tripped: 'A', loadA: 0, running: 0, heat: 0 })
    expect(cbpowerOutcome({ servers: 16, circuit: 'c230', bFails: true }).running).toBe(0)
    expect(cbpowerOutcome({ servers: 12, circuit: 'c230', bFails: true })).toMatchObject({ loadA: 6, running: 12 })
    expect(cbpowerOutcome({ servers: 16, circuit: 'c400', bFails: true })).toMatchObject({ loadA: 8, running: 16, spare: 3.09 })
    expect(cbpowerOutcome({ servers: 20, circuit: 'c208', bFails: false })).toMatchObject({ tripped: 'both', running: 0 })
  })
  it('cleans a returned bare-metal node by its disks and clean step, and rejects cleaning over max_concurrent_clean (Ironic 2025.2)', () => {
    const run = (step: 'full' | 'express' | 'metadata', disks: 'hdd' | 'nvme', released = 40) => cbmetalOutcome({ step, disks, released })
    expect(run('full', 'hdd')).toMatchObject({ nodeMin: 2411, readable: false, cleaning: 40, rejected: 0, batchMin: 2411 })
    expect(run('express', 'hdd')).toMatchObject({ nodeMin: 11, readable: true, method: 'partition tables only' })
    expect(run('full', 'nvme')).toMatchObject({ nodeMin: 12, readable: false, method: 'NVMe secure erase' })
    expect(run('express', 'nvme')).toMatchObject({ nodeMin: 11, readable: false })
    expect(run('metadata', 'nvme').readable).toBe(true)
    expect(run('full', 'nvme', 120)).toMatchObject({ cleaning: 50, rejected: 70, waves: 3, batchMin: 36 })
    expect(run('full', 'hdd', 120).batchMin).toBe(7233)
    expect(run('full', 'hdd', 50)).toMatchObject({ rejected: 0, waves: 1 })
  })
  it('boots a new /usr once, keeps it only when update-engine marks it, and loops until the release is paused (Flatcar docs)', () => {
    const base = { image: 'good', success: 'engine', pause: false } as const
    expect(cbhostosOutcome(base)).toMatchObject({ reboots: 1, rollbacks: 0, installs: 1, onNew: true, containers: true, markedAt: 7 })
    // a release that breaks containerd is still marked by update-engine: no rollback, containers down
    expect(cbhostosOutcome({ ...base, image: 'brokenrt' })).toMatchObject({ marked: true, rollbacks: 0, onNew: true, containers: false })
    // requiring containerd stops the mark: GRUB falls back, and the old release reinstalls it every 15 minutes
    expect(cbhostosOutcome({ ...base, image: 'brokenrt', success: 'containerd' })).toMatchObject({ marked: false, reboots: 16, rollbacks: 8, installs: 8, containers: true, loopMinutes: 15 })
    expect(cbhostosOutcome({ ...base, image: 'brokenrt', success: 'containerd', pause: true })).toMatchObject({ reboots: 2, rollbacks: 1, installs: 1, onNew: false })
    // a release that does not boot falls back with either check
    for (const success of ['engine', 'containerd'] as const) expect(cbhostosOutcome({ ...base, image: 'noboot', success })).toMatchObject({ markedAt: null, reboots: 16, usrB: 'prio 2, tries 0, successful 0' })
  })
  it('finds silent CPU defects at maintenance drains and in production, each missing what only the other sees (Meta, Detecting silent data corruptions in the wild)', () => {
    const base = { fleetscanner: true, ripple: false, cadence: 180 }
    expect(cbfirmOutcome(base)).toMatchObject({ defective: 100, fast: 0, slow: 93, missed: 7, machineDays: 10925, testHours: 33796 })
    // Ripple catches the 70 percent both see and the 7 percent only it sees within 15 days
    expect(cbfirmOutcome({ ...base, ripple: true })).toMatchObject({ fast: 77, slow: 23, missed: 0, machineDays: 3225 })
    // without Fleetscanner the 23 percent only its long tests find are never caught, and no drained hours are spent
    expect(cbfirmOutcome({ ...base, ripple: true, fleetscanner: false })).toMatchObject({ fast: 77, missed: 23, machineDays: 9550, testHours: 0 })
    // a shorter cadence halves the wait for the next drain but multiplies the test hours
    expect(cbfirmOutcome({ ...base, ripple: true, cadence: 60 })).toMatchObject({ machineDays: 1845, testHours: 101389 })
    expect(cbfirmOutcome({ ...base, ripple: true, cadence: 90 }).machineDays).toBe(2190)
    expect(cbfirmOutcome({ fleetscanner: false, ripple: false, cadence: 180 })).toMatchObject({ caught: 0, missed: 100, machineDays: 36500 })
  })
  it('balloons guests toward the 80% target, swaps then OOM-kills fixed VMs, and reports steal past 16 runnable vCPUs (Proxmox VE 9.3.1, pve-manager AutoBalloon.pm)', () => {
    const base = { guests: 5, busy: 40, balloon: 'auto4' as const }
    expect(cbhyperOutcome(base)).toMatchObject({ ramUsed: 44, perGuest: 8, steal: 0, swap: 0, killed: 0 })
    // ten VMs share 80% of 64 GiB less the host's 4 GiB; each balloon moves 100 MiB every 10 s
    expect(cbhyperOutcome({ ...base, guests: 10 })).toMatchObject({ ramUsed: 51.2, perGuest: 4.72, ballooned: 32.8, settle: 340, swap: 0 })
    // the minimum is a floor: twelve VMs push the host past its target
    expect(cbhyperOutcome({ ...base, guests: 12 })).toMatchObject({ ramUsed: 52, perGuest: 4 })
    // fixed memory: 84 GiB wanted, 8 GiB swap, then two 8 GiB QEMU processes killed
    expect(cbhyperOutcome({ ...base, guests: 10, balloon: 'fixed' })).toMatchObject({ swap: 8, killed: 2, running: 8, ballooned: 0, settle: 0 })
    expect(cbhyperOutcome({ ...base, guests: 8, balloon: 'fixed' })).toMatchObject({ swap: 4, killed: 0 })
    // a 2 GiB minimum keeps the host at 80% but squeezes guests under their 3.5 GiB working set
    expect(cbhyperOutcome({ ...base, guests: 16 })).toMatchObject({ swap: 4, guestSwap: 0 })
    expect(cbhyperOutcome({ ...base, guests: 16, balloon: 'auto2' })).toMatchObject({ ramUsed: 51.2, perGuest: 2.95, guestSwap: 0.5, swap: 0 })
    // steal: 40 runnable vCPUs on 16 threads; 16 on 16 fits exactly
    expect(cbhyperOutcome({ ...base, guests: 10, busy: 100 })).toMatchObject({ steal: 60, ratio: 2.5 })
    expect(cbhyperOutcome({ ...base, guests: 4, busy: 100 }).steal).toBe(0)
  })
  it('boots a burst from one cached base: one download per host, overlays copy nothing, full copies queue on the base lock (Nova image cache, imagebackend.py)', () => {
    const base = { disk: 'cow', cached: false, burst: 10 } as const
    expect(cbimageOutcome(base)).toMatchObject({ firstReady: 12, lastReady: 12, pulled: 2, diskUsed: 3, needBase: 10, copied: 0 })
    // one download under the base file's lock serves the whole burst on this host
    expect(cbimageOutcome({ ...base, burst: 20 })).toMatchObject({ lastReady: 12, pulled: 2, diskUsed: 4 })
    expect(cbimageOutcome({ ...base, cached: true })).toMatchObject({ lastReady: 8, pulled: 0 })
    // full copies run one after another, 2 s and 2 GiB each, and no longer read the base
    expect(cbimageOutcome({ ...base, cached: true, disk: 'copy' })).toMatchObject({ firstReady: 10, lastReady: 28, diskUsed: 22, copied: 20, needBase: 0 })
    expect(cbimageOutcome({ ...base, cached: true, disk: 'copy', burst: 20 })).toMatchObject({ lastReady: 48, diskUsed: 42 })
    expect(cbimageOutcome({ disk: 'copy', cached: false, burst: 5 }).lastReady).toBe(22)
  })
  it('caps OVN network and port keys in VXLAN mode and restores them with vxlan_mode=false (cbdOverlay)', () => {
    const base = { encap: 'geneve', networks: 6000, vxlanOff: false }
    expect(cboverlayOutcome(base)).toMatchObject({ vxlanMode: false, keyed: 6000, noKey: 0, crossing: 6000, maxPorts: 32767, inportAcls: true })
    // one chassis with a vxlan encap puts the whole cluster in VXLAN mode: 4095 network keys, 2047 port keys
    expect(cboverlayOutcome({ ...base, encap: 'vtep' })).toMatchObject({ vxlanMode: true, maxKeys: 4095, keyed: 4095, noKey: 1905, maxPorts: 2047, inportAcls: false })
    // vxlan_mode=false when VXLAN is only for the VTEP switch: full ranges again
    expect(cboverlayOutcome({ ...base, encap: 'vtep', vxlanOff: true })).toMatchObject({ vxlanMode: false, noKey: 0, crossing: 6000 })
    // VXLAN between hypervisors: keys above 4095 do not fit the 12 bits the receiver reads
    expect(cboverlayOutcome({ ...base, encap: 'vxlan', vxlanOff: true })).toMatchObject({ keyed: 6000, crossing: 4095 })
    expect(cboverlayOutcome({ ...base, encap: 'vxlan', networks: 4000 })).toMatchObject({ vxlanMode: true, noKey: 0, crossing: 4000 })
  })
  it('sets SNAT ports aside per VM on a load balancer and shares them on demand on a NAT gateway (Azure Load Balancer, NAT Gateway docs)', () => {
    const base = { method: 'default', vms: 50, ips: 1 } as const
    expect(cbnatOutcome(base)).toMatchObject({ perVm: 1024, failed: 476, reservedIdle: 47726, inUse: 3474, pool: 64000 })
    // default allocation: the table halves past 50 VMs and never gives more than 1024 per VM
    expect(cbnatOutcome({ ...base, vms: 60 })).toMatchObject({ perVm: 512, failed: 988 })
    expect(cbnatOutcome({ ...base, ips: 2 })).toMatchObject({ perVm: 1024, failed: 476, pool: 128000, capped: true })
    expect(cbnatOutcome({ ...base, vms: 120, ips: 2 })).toMatchObject({ perVm: 512 })
    // outbound rule: frontend IPs x 64000 / VMs, in multiples of 8
    expect(cbnatOutcome({ ...base, method: 'rule', ips: 2 })).toMatchObject({ perVm: 2560, failed: 0 })
    expect(cbnatOutcome({ ...base, method: 'rule' })).toMatchObject({ perVm: 1280, failed: 220, reserved: 64000 })
    expect(cbnatOutcome({ ...base, method: 'rule', vms: 60 }).perVm).toBe(1064)
    // NAT gateway: one on-demand pool of 64512 per IP, nothing reserved
    expect(cbnatOutcome({ ...base, method: 'natgw' })).toMatchObject({ perVm: null, failed: 0, reservedIdle: 0, inUse: 3950, pool: 64512 })
    expect(cbnatOutcome({ ...base, method: 'natgw', vms: 200 })).toMatchObject({ failed: 0, inUse: 11450 })
  })
  it('stops PGs below min_size, rebuilds a lost host inside its rack and stops backfill above backfillfull (Ceph Squid docs)', () => {
    const base = { fail: 'host' as const, minSize: 2, fill: 60 }
    // one host of rack A: a quarter of the PGs lose one copy, still at min_size; rack A heals to 80%
    expect(cbcephOutcome(base)).toMatchObject({ inactive: 0, undersized: 25, copiesLeft: 2, healedFill: 80, recopyTB: 60, recovery: 'completes: active+clean' })
    // two racks: one copy left, below min_size 2, every PG peered; min_size 1 serves from one copy
    expect(cbcephOutcome({ ...base, fail: 'racks' })).toMatchObject({ inactive: 100, copiesLeft: 1, io: 'hangs', recopyTB: 0 })
    expect(cbcephOutcome({ ...base, fail: 'racks', minSize: 1 })).toMatchObject({ inactive: 0, io: 'runs on one copy' })
    // a whole rack is not marked out (mon_osd_down_out_subtree_limit rack); min_size 3 stops every PG
    expect(cbcephOutcome({ ...base, fail: 'rack', minSize: 3 })).toMatchObject({ inactive: 100, markedOut: false, recovery: 'waits for the rack' })
    expect(cbcephOutcome({ ...base, minSize: 3 })).toMatchObject({ inactive: 25 })
    // full ratios: backfill stops above 0.90, writes stop at 0.95
    expect(cbcephOutcome({ ...base, fill: 75 })).toMatchObject({ healedFill: 100, toofull: true, recovery: 'stops: backfill_toofull' })
    expect(cbcephOutcome({ ...base, fill: 65 }).checks).toContain('OSD_NEARFULL')
    expect(cbcephOutcome({ ...base, fail: 'none', fill: 95 })).toMatchObject({ full: true, io: 'writes blocked: full' })
  })
  it('holds one copy of the hot data per snapshot kept, and counts only frozen snapshots as consistent (cbdSnap)', () => {
    const at = (every: number, days: number, freeze = false) => cbsnapOutcome({ every, days, freeze })
    expect(at(6, 1)).toMatchObject({ kept: 4, perSnap: 20, held: 80, windowH: 24, rollbackLossH: 6, consistent: 0, mount: 'may need fsck' })
    expect(at(1, 1)).toMatchObject({ kept: 24, perSnap: 4, held: 96, rollbackLossH: 1 })
    expect(at(1, 7)).toMatchObject({ kept: 168, held: 672 })
    expect(at(1, 7).held).toBeGreaterThan(3 * 200)
    expect(at(24, 7)).toMatchObject({ kept: 7, perSnap: 20, held: 140, windowH: 168 })
    expect(at(1, 7, true)).toMatchObject({ consistent: 168, mount: 'clean mount' })
    for (const every of [1, 6, 24]) for (let days = 1; days <= 7; days++) {
      const o = at(every, days)
      expect(o.held).toBe(o.kept * Math.min(4 * every, 20))
      expect(o.kept * every).toBe(days * 24)
    }
  })
  it('keeps Fernet keys long enough for the token lifetime and bounds a stolen key (Keystone Fernet FAQ, fernet_utils.py)', () => {
    const base = { life: '1h', rotate: 6, keys: 3 } as const
    expect(cbiamOutcome(base)).toMatchObject({ failingPct: 0, cover: 6, needed: 3, stolenKey: 18, stolenToken: 1 })
    // 24 h tokens outlive their key with 3 keys; the FAQ example (24 h, every 6 h) needs max_active_keys=6
    expect(cbiamOutcome({ ...base, life: '24h' })).toMatchObject({ failingPct: 100, needed: 6, stolenToken: 24 })
    expect(cbiamOutcome({ ...base, life: '24h', keys: 6 })).toMatchObject({ failingPct: 0, cover: 24, stolenKey: 36 })
    expect(cbiamOutcome({ ...base, life: '24h', rotate: 8, keys: 5 })).toMatchObject({ failingPct: 0, needed: 5 })
    // service tokens: allow_expired_window (48 h) is added to the lifetime
    expect(cbiamOutcome({ ...base, life: 'svc', keys: 6 })).toMatchObject({ failingPct: 100, needed: 11, stolenToken: 1 })
    expect(cbiamOutcome({ ...base, life: 'svc', keys: 10 })).toMatchObject({ failingPct: 17, cover: 48 })
    expect(cbiamOutcome({ ...base, life: 'svc', rotate: 24, keys: 5 })).toMatchObject({ failingPct: 0, stolenKey: 120 })
  })
  it('drains a host by live migration: pre-copy converges only below the link rate, auto-converge throttles, post-copy splits the VM (Nova, QEMU 10.1)', () => {
    const base = { dirty: 256, bandwidth: 1024, mode: 'precopy' } as const
    // 8192 MiB in 8 s, then 2048 and 512 MiB; 512 MiB fit in the 500 ms downtime target
    expect(cbupgradeOutcome(base)).toMatchObject({ completed: true, seconds: 10.5, downtimeMs: 500, passes: 3, patched: true })
    expect(cbupgradeOutcome({ ...base, dirty: 512 })).toMatchObject({ seconds: 15.5, passes: 5 })
    // a guest that writes faster than the link never converges: aborted at 800 s per GiB
    expect(cbupgradeOutcome({ ...base, dirty: 1536 })).toMatchObject({ aborted: true, seconds: 6400, passes: 800, downtimeMs: null, patched: false })
    expect(cbupgradeOutcome({ ...base, bandwidth: 128 })).toMatchObject({ aborted: true, patched: false })
    // auto-converge: 20% after two busy checks, then +10 per pair, here up to 70%
    expect(cbupgradeOutcome({ ...base, dirty: 1536, mode: 'autoconverge' })).toMatchObject({ completed: true, throttle: 70, seconds: 82.5, downtimeMs: 266, passes: 15, guestDirty: 461 })
    expect(cbupgradeOutcome({ ...base, mode: 'autoconverge' })).toMatchObject({ throttle: 0, seconds: 10.5 })
    // post-copy: one pass, then the VM runs on host-2 while the rest is pulled
    expect(cbupgradeOutcome({ ...base, dirty: 1536, mode: 'postcopy' })).toMatchObject({ postcopy: true, seconds: 16, splitSeconds: 8, downtimeMs: 0, patched: true })
    expect(cbupgradeOutcome({ ...base, bandwidth: 128, mode: 'postcopy' })).toMatchObject({ seconds: 128, splitSeconds: 64 })
  })
  it('bills VM time per second with a 60 s minimum, drops resent event ids and leaves out usage after the grace period (EC2 pricing, CloudEvents, Stripe meters)', () => {
    const base = { granularity: 'sec60' as const, dedup: true, grace: 3 }
    expect(cbmeterOutcome(base)).toMatchObject({ used: 160, invoiced: 165, rounding: 5, dropped: 50, lateLeftOut: 0, diff: 5 })
    expect(cbmeterOutcome({ ...base, granularity: 'hour' })).toMatchObject({ invoiced: 1100, rounding: 940 })
    expect(cbmeterOutcome({ ...base, granularity: 'sec' })).toMatchObject({ invoiced: 160, rounding: 0, diff: 0 })
    expect(cbmeterOutcome({ ...base, dedup: false })).toMatchObject({ invoiced: 173.25, dropped: 0, counted: 8.25 })
    expect(cbmeterOutcome({ ...base, grace: 1 })).toMatchObject({ invoiced: 150, lateLeftOut: 10, lateHours: 15, diff: -10 })
    expect(cbmeterOutcome({ ...base, grace: 2 }).lateLeftOut).toBe(0)
    expect(cbmeterOutcome({ ...base, dedup: false, grace: 1 })).toMatchObject({ invoiced: 158.25, diff: -1.75 })
    expect(cbmeterOutcome({ granularity: 'sec', dedup: false, grace: 3 }).invoiced).toBe(168)
  })
  it('makes learners wait for a node unless placeholders or culled seats cover the arrivals (Zero to JupyterHub, mybinder.org)', () => {
    const run = (placeholders: number, learners: number, cull: '10' | '60' | 'off') => cblabsOutcome({ placeholders, learners, cull })
    expect(run(0, 60, '60')).toMatchObject({ held: 40, freeAtStart: 10, waited: 24, longest: 120, added: 1, firstAsk: 50 })
    expect(run(0, 60, 'off')).toMatchObject({ held: 40, waited: 24, worst: null })
    expect(run(0, 60, '10')).toMatchObject({ culled: 40, held: 0, freeAtStart: 50, waited: 10, longest: 120, worst: 20 })
    expect(run(10, 60, '10')).toMatchObject({ waited: 10, longest: 70, evicted: 10, firstAsk: 200 })
    expect(run(25, 60, '10')).toMatchObject({ waited: 0, longest: 0, evicted: 24, added: 1 })
    expect(run(25, 120, '10')).toMatchObject({ waited: 23, longest: 58, evicted: 25, rule: 48 })
    expect(run(50, 120, '10').waited).toBe(0)
    expect(run(10, 90, '10').waited).toBe(26)
    expect(run(25, 60, '60')).toMatchObject({ nodesBefore: 2, waited: 0, added: 0 })
    for (const cull of ['10', '60', 'off'] as const) for (let learners = 20; learners <= 120; learners += 10) {
      let last = Infinity
      for (let placeholders = 0; placeholders <= 50; placeholders += 5) {
        const o = run(placeholders, learners, cull)
        expect(o.waited).toBeLessThanOrEqual(last)
        expect(o.waited).toBeLessThanOrEqual(learners)
        last = o.waited
      }
    }
  })
  it('launches a second instance for a retry without the first ClientToken and throttles DescribeInstances by its bucket (EC2 idempotency and throttling docs)', () => {
    const base = { token: false, describe: 'all', poll: 1 }
    // a retry as a new call gets a new token: one extra instance per job; the same token returns the first instance
    expect(cbapiOutcome(base)).toMatchObject({ duplicates: 20, launched: 40, runCalls: 40, matched: 0 })
    expect(cbapiOutcome({ ...base, token: true })).toMatchObject({ duplicates: 0, launched: 20, runCalls: 40, matched: 20 })
    // unfiltered DescribeInstances: bucket 50, refill 10/s; 20 calls a second empty it in 5 s, then 10 a second are refused
    expect(cbapiOutcome(base)).toMatchObject({ rate: 20, throttled: 10, emptyAfter: 5, seen: 32 })
    // one InstanceId: bucket 500, refill 500/s
    expect(cbapiOutcome({ ...base, describe: 'id' })).toMatchObject({ throttled: 0, emptyAfter: null })
    // polling at the refill rate refuses nothing; the waiter's 15 s sees running late
    expect(cbapiOutcome({ ...base, poll: 2 })).toMatchObject({ rate: 10, throttled: 0, seen: 32 })
    expect(cbapiOutcome({ ...base, poll: 15 })).toMatchObject({ rate: 1.3, throttled: 0, seen: 45, pollsPerJob: 3 })
    expect(cbapiOutcome({ ...base, describe: 'id', poll: 15 }).duplicates).toBe(20)
  })
  it('fulfills all three setups for every new shared cloud lesson through the engine', () => {
    for (const id of Object.keys(CLOUD_BUILD_TOPICS) as CloudBuildTopic[]) {
      const lesson = getLesson(id)!
      expect(lesson.walkthroughs).toHaveLength(3)
      expect(lesson.quiz).toHaveLength(3)
      for (const [index, experiment] of lesson.experiments!.entries()) {
        const setup = lesson.tries![index]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in setup ? setup.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${id} experiment ${index}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
})
