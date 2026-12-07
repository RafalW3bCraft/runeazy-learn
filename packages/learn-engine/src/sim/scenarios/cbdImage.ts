import type { Params } from '../../types'
import type { ConfigFile, SimContext, Stat } from '../types'
import { COLORS, p } from '../types'

// ── Booting many VMs from one image: the compute host's image cache and copy-on-write overlays ──
//
// OpenStack Nova 2025.1 docs (admin/image-caching): to boot an instance the compute manager and virt driver
// 1. download the base image from Glance, 2. copy or COW the base image into a new root disk, 3. boot from it. Step 1
// is skipped when the base image is already in the compute node's cache, so the second and later boots of an image on
// a node avoid the download; unused base images older than 24 hours are removed by a periodic scan. The image cache
// is not counted in the disk nova-compute reports, so many cached images can overcommit the disk. Pre-caching
// (since Ussuri, `nova aggregate-cache-images`) fills the caches of a host aggregate before the first boot.
// Nova configuration reference (2025.1): [DEFAULT] use_cow_images = True ("QEMU/KVM allow the use of qcow2 as backing
// files"), force_raw_images = True (base files converted to raw), [libvirt] images_type = default (follow
// use_cow_images), [image_cache] subdirectory_name = _base, manager_interval = 2400, remove_unused_base_images = True,
// remove_unused_original_minimum_age_seconds = 86400; a base image is unused when no instance on the hypervisor was
// created from it or is linked to it.
// Nova source (openstack/nova master, nova/virt/libvirt/imagebackend.py): Image.cache() fetches the base under a
// file lock named after it (utils.synchronized(filename, external=True)) and skips the download if the file exists;
// Qcow2.create_image() runs `qemu-img create -f qcow2` with backing_file=<base>; Flat.create_image() (use_cow_images
// False) copies the whole base into the instance directory with copy_image (cp), under the same lock.
// nova/virt/libvirt/imagecache.py: the base file name is the SHA-1 of the image id.
// QEMU docs: `qemu-img create -b BACKING_FILE` records only the differences from the backing file, which is never
// modified unless you commit; qcow2 spec: a read of an unallocated cluster reads the backing file.
//
// The story: one compute host is asked to boot N VMs at once from the same image.
// Simplifications, all this example's: the image is 2 GiB and stays 2 GiB as a raw base file; Glance delivers it
// to the host in 4 s; a full copy runs at 1 GiB/s, so 2 s a VM, and the copies run one after another because they
// share the base file's lock; creating an overlay takes no measurable time; every guest takes 8 s from start to
// ready and the guests boot in parallel; each overlay holds 0.1 GiB of blocks the guest writes while booting; sparse
// files, resizing the base to the flavor's disk size, the deep image inspection and the cache manager's removal of
// unused images are described, not modelled.

export type CbimageDisk = 'cow' | 'copy'
export interface CbimageSetup { disk: CbimageDisk; cached: boolean; burst: number }

/** This example's: image size in GiB, the same in Glance and as the raw base file. */
export const CBIMAGE_GIB = 2
/** This example's: seconds for Glance to deliver the image to the host. */
export const CBIMAGE_DOWNLOAD_S = 4
/** This example's: local copy speed, GiB a second. */
export const CBIMAGE_COPY_GIBS = 1
/** This example's: seconds from starting a guest to the guest being ready. */
export const CBIMAGE_GUEST_S = 8
/** This example's: GiB each guest writes into its own disk while it boots. */
export const CBIMAGE_OVERLAY_GIB = 0.1

export function cbimageParams(params: Params): CbimageSetup {
  return {
    disk: String(p(params, 'disk', 'cow')) === 'copy' ? 'copy' : 'cow',
    cached: Boolean(p(params, 'cached', false)),
    burst: Math.max(1, Number(p(params, 'burst', 10))),
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function cbimageOutcome(s: CbimageSetup) {
  const n = s.burst
  const download = s.cached ? 0 : CBIMAGE_DOWNLOAD_S
  const copyEach = s.disk === 'copy' ? CBIMAGE_GIB / CBIMAGE_COPY_GIBS : 0
  // the copies wait on the same lock, so the n-th copy finishes n copies after the download
  const firstReady = download + copyEach + CBIMAGE_GUEST_S
  const lastReady = download + copyEach * n + CBIMAGE_GUEST_S
  // one download per host, whatever the burst: the others wait on the lock and then find the file
  const pulled = s.cached ? 0 : CBIMAGE_GIB
  const perVm = s.disk === 'copy' ? CBIMAGE_GIB : CBIMAGE_OVERLAY_GIB
  const diskUsed = r1(CBIMAGE_GIB + n * perVm)
  const copied = s.disk === 'copy' ? CBIMAGE_GIB * n : 0
  const needBase = s.disk === 'cow' ? n : 0
  return { ...s, download, copyEach, firstReady, lastReady, pulled, perVm, diskUsed, copied, needBase }
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export function cbimageCycle(round: number, ctx: SimContext) {
  const s = cbimageParams(ctx.params)
  const o = cbimageOutcome(s)
  const i = round % 5
  if (i === 0) {
    ctx.emit({ hops: ['api', 'compute'], color: COLORS.request, tag: `boot ${plural(s.burst, 'VM')}` })
    ctx.log('compute', `${plural(s.burst, 'instance')} from one image scheduled to this host`, 'info')
  } else if (i === 1) {
    if (s.cached) {
      ctx.emit({ hops: ['compute', 'base'], color: COLORS.request, tag: '_base hit', back: true, backColor: COLORS.hit, backTag: 'base file present' })
      ctx.log('base', 'base file already in _base: no download', 'ok')
    } else {
      ctx.emit({ hops: ['compute', 'glance'], color: COLORS.request, tag: 'GET image data' })
      ctx.emit({ hops: ['glance', 'base'], color: COLORS.miss, tag: `${CBIMAGE_GIB} GiB, once`, delay: 0.4 })
      ctx.log('base', `cache miss: one download under the base file lock, ${CBIMAGE_DOWNLOAD_S} s; the other ${s.burst - 1} wait and reuse it`, 'warn')
    }
  } else if (i === 2) {
    if (s.disk === 'cow') {
      ctx.emit({ hops: ['base', 'vms'], color: COLORS.sync, tag: `${plural(s.burst, 'overlay')}, backing file` })
      ctx.log('vms', `qemu-img create -f qcow2 -o backing_file=_base/... x ${s.burst}: no bytes copied`, 'ok')
    } else {
      ctx.emit({ hops: ['base', 'vms'], color: COLORS.miss, tag: `copy ${CBIMAGE_GIB} GiB x ${s.burst}` })
      ctx.log('vms', `full copy of the base for each VM, one at a time: ${o.copyEach * s.burst} s, ${o.copied} GiB written`, s.burst > 5 ? 'warn' : 'info')
    }
  } else if (i === 3) {
    ctx.emit({ hops: ['compute', 'vms'], color: COLORS.request, tag: 'start guests', back: true, backColor: COLORS.hit, backTag: `last ready at ${o.lastReady} s` })
    ctx.log('vms', `first VM ready at ${o.firstReady} s, last at ${o.lastReady} s`, o.lastReady > 20 ? 'warn' : 'ok')
    if (s.disk === 'cow') ctx.log('base', `${plural(o.needBase, 'disk')} read unchanged blocks from this base file`, 'info')
  }
  return i === 4 ? 2 : 1.6
}

export function cbimageStats(ctx: SimContext): Stat[] {
  const s = cbimageParams(ctx.params)
  const o = cbimageOutcome(s)
  return [
    { node: 'vms', label: 'Last VM ready', value: `${o.lastReady} s`, num: o.lastReady, tone: o.lastReady > 20 ? 'bad' : o.lastReady > CBIMAGE_GUEST_S ? 'neutral' : 'good' },
    { node: 'vms', label: 'First VM ready', value: `${o.firstReady} s`, num: o.firstReady },
    { node: 'base', label: 'VMs needing the base file', value: String(o.needBase), num: o.needBase },
    { node: 'glance', label: 'Pulled from Glance', value: `${o.pulled} GiB`, num: o.pulled, tone: o.pulled ? 'neutral' : 'good' },
    { node: 'base', label: 'Disk used on host', value: `${o.diskUsed} GiB`, num: o.diskUsed, tone: o.diskUsed > 20 ? 'bad' : 'good' },
    { node: 'compute', label: 'Bytes copied for disks', value: `${o.copied} GiB`, num: o.copied },
    { node: 'api', label: 'VMs requested', value: String(s.burst), num: s.burst },
  ]
}

export function cbimageConfig(ctx: SimContext): ConfigFile[] {
  const s = cbimageParams(ctx.params)
  const o = cbimageOutcome(s)
  return [{
    node: 'compute',
    path: 'nova.conf (compute host)',
    text: [
      '[DEFAULT]',
      `use_cow_images = ${s.disk === 'cow' ? 'True' : 'False'}`,
      'force_raw_images = True',
      '[libvirt]',
      'images_type = default',
      '[image_cache]',
      'subdirectory_name = _base',
      'manager_interval = 2400',
      'remove_unused_base_images = True',
      'remove_unused_original_minimum_age_seconds = 86400',
    ].join('\n'),
  }, {
    node: 'vms',
    path: 'this example',
    text: [
      `${plural(s.burst, 'VM')} from one ${CBIMAGE_GIB} GiB image on one host`,
      s.cached ? 'base already in _base: no download' : `base not cached: one download, ${CBIMAGE_DOWNLOAD_S} s`,
      s.disk === 'cow'
        ? `each disk a qcow2 overlay on the base, ${CBIMAGE_OVERLAY_GIB} GiB written at boot`
        : `each disk a full copy at ${CBIMAGE_COPY_GIBS} GiB/s, one at a time: ${o.copyEach} s each`,
      `guest boot ${CBIMAGE_GUEST_S} s: last VM ready at ${o.lastReady} s`,
      `disk used: ${o.diskUsed} GiB`,
    ].join('\n'),
  }]
}
