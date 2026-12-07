## Overview

A cloud boots most VMs from a small set of images, often many at once. Here OpenStack Nova on one compute host is asked to start a burst of VMs from the same image, held in the Glance image service. You choose how each VM's root disk is made (a qcow2 overlay on a shared base file, or a full copy), whether the base image is already cached on the host, and how many VMs start at once. The 2 GiB image, the 4 s download, the 1 GiB/s copy speed and the 8 s guest boot are this example's values.

## How it works

- **Booting starts with the base image:** Nova's own description of a boot has three steps: download the base image from Glance, copy or copy-on-write (COW) it into a new root disk for the instance, and boot from that disk. The download alone can mean many gigabytes of network traffic and minutes of waiting. In this example Glance delivers the 2 GiB image in 4 s and a guest takes 8 s to come up.
- **Each host caches the base image:** the libvirt driver keeps downloaded images in `_base` under the instances path, named by the SHA-1 of the image id. If the file is already there the download is skipped, which is what makes the second and later boots of an image on a host fast. Every 2400 s (`manager_interval`) a scan removes base files that no instance on the host uses and that are older than 86400 s, 24 hours. Pre-caching, since the Ussuri release, fills the caches of a host aggregate before the first boot.
- **One download serves a whole burst:** the fetch runs under a file lock named after the base file, and skips the download if the file already exists. Ten or twenty VMs starting together on one host therefore pull the image once: 2 GiB here. Each host has its own cache, though, so a burst spread over 50 hosts with cold caches makes 50 downloads.
- **An overlay records only the differences:** with `use_cow_images = True`, the default, Nova runs `qemu-img create -f qcow2` with the cached file as the backing file. The new disk records only the differences: reads of blocks the guest has not written go to the base. No image bytes are copied, so ten VMs are ready 4 + 8 = 12 s after the request with a cold cache, 8 s with a warm one, and the host disk holds the 2 GiB base plus 0.1 GiB a VM of this example's boot writes. `force_raw_images = True`, also the default, converts the base to raw first.
- **A full copy costs time and disk:** with `use_cow_images = False` the Flat backend copies the whole base into each instance's directory, holding the same lock, so the copies run one after another. At 1 GiB/s each 2 GiB copy takes 2 s: the tenth VM is ready at 2 x 10 + 8 = 28 s even with a warm cache, and the host disk holds 22 GiB. In exchange, a copied disk does not read the base at all.
- **Overlays depend on their base file:** QEMU never modifies a backing file unless you commit into it, and every overlay reads its unchanged blocks from that file. Replacing the base changes what every guest on it sees, and a disk whose backing file has gone cannot be used until a matching one is put back. Nova therefore only removes base files that no instance on the host was created from or is linked to. Delete nothing in `_base` by hand. The cache is also not counted in the disk nova-compute reports, so many cached images can fill a disk the scheduler thinks is free.

## Try it

1. Press play at the defaults: ten VMs, qcow2 overlays, base image not cached. **Last VM ready** reads 12 s and **Pulled from Glance** 2 GiB.
2. Turn on **Base image cached on host**. The download is skipped. **Last VM ready** reads 8 s and **Pulled from Glance** 0 GiB.
3. Set **Root disk** to a full copy. Each VM waits for its own 2 s copy. **Last VM ready** reads 28 s and **Disk used on host** 22 GiB.
4. Set **VMs booted at once** to 20. Twenty copies queue on one lock. **Last VM ready** reads 48 s and **Disk used on host** 42 GiB.

## Sources

- [Image Caching (OpenStack Nova 2025.1 docs)](https://docs.openstack.org/nova/2025.1/admin/image-caching.html): the three boot steps (download from Glance, copy or COW, boot); the download is skipped when the base image is cached on the compute node; unused images older than 24 hours are removed; the cache is not counted in reported disk; image pre-caching since Ussuri
- [Configuration Options (OpenStack Nova 2025.1 docs)](https://docs.openstack.org/nova/2025.1/configuration/config.html): use_cow_images = True; force_raw_images = True; [libvirt] images_type = default; [image_cache] subdirectory_name = _base, manager_interval = 2400, remove_unused_base_images = True, remove_unused_original_minimum_age_seconds = 86400, precache_concurrency = 1
- [Host aggregates: Image Caching (OpenStack Nova 2025.1 docs)](https://docs.openstack.org/nova/2025.1/admin/aggregates.html): nova aggregate-cache-images; pre-caching is asynchronous and best effort
- [nova/virt/libvirt/imagebackend.py (OpenStack Nova on GitHub)](https://github.com/openstack/nova/blob/master/nova/virt/libvirt/imagebackend.py): Image.cache fetches the base under a lock named after it and skips an existing file; Qcow2.create_image creates a qcow2 disk with backing_file set to the base; Flat.create_image copies the base under the same lock
- [qemu-img (QEMU docs)](https://www.qemu.org/docs/master/tools/qemu-img.html): create with a backing file records only the differences; the backing file is never modified unless you commit; rebase and its unsafe mode
- [Fly.io: Docker without Docker](https://fly.io/blog/docker-without-docker/): Fly.io's per-server containerd cache on an LVM2 thin pool, with a copy-on-write snapshot per VM
