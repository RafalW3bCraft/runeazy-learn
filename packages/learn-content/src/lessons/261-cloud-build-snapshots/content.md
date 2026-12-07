## Overview

A cloud lets customers snapshot a volume while their VM keeps running, and the snapshot has to be quick whatever the volume's size. Ceph RBD, the block storage under many clouds, does it with copy-on-write: a new snapshot copies nothing, and the storage keeps the old version of a block only when that block is first overwritten. Here one 200 GiB volume holds a database that rewrites 4 GiB of its 20 GiB of hot data every hour; those three numbers are this example's. You choose how often the scheduler takes a snapshot, how many days of snapshots it keeps, and whether it freezes the guest's file system first.

## How it works

- **A new snapshot holds nothing yet:** `rbd snap create volumes/db@snap` records a read-only point in time of the image. No data is copied when it is taken: the snapshot shares every object with the live image until one of them changes. OpenZFS describes its snapshots the same way: they initially consume no additional space, and consume more as the live data changes.
- **The first write after a snapshot copies:** RBD stripes an image over RADOS objects, 4 MB each by default. When an OSD serves a write to an object and a snapshot has been taken since that object was last cloned, it first clones the object for the snapshot, then applies the write. Later writes to the same object before the next snapshot copy nothing. So a snapshot ends up holding the data rewritten after it: here 4 GiB an hour, but never more than the 20 GiB of hot data. This example counts GiB of changed data, not whole 4 MB objects.
- **Frequent snapshots copy hot data again:** every snapshot starts a new round of first writes. Over one day, hourly snapshots hold 24 x 4 = 96 GiB, while four snapshots 6 hours apart hold 4 x 20 = 80 GiB, because 6 hours rewrites the whole hot data once and the rest of the writes copy nothing. One daily snapshot holds 20 GiB. In return, rolling back loses at most 1 hour of writes instead of 6 or 24.
- **Retention multiplies the space held:** the space held is the number of snapshots kept times what each holds. Hourly snapshots kept for 7 days are 168 snapshots and 672 GiB, more than three times the 200 GiB volume. Removing the oldest with `rbd snap rm` frees only what no other snapshot still needs, and Ceph frees it later, in the background work it calls snaptrim. The snapshots sit in the same cluster as the volume, so they are no copy somewhere else.
- **A live snapshot is only crash consistent:** RBD knows nothing about the file system inside the image. A snapshot of a running VM holds what a sudden power cut would leave: data still in the guest's memory is missing and a file system update may be half written. Ceph's documentation calls such snapshots merely crash-consistent and warns that they could need an fsck pass before they are mounted again.
- **Freeze the file system before the snapshot:** the QEMU guest agent's `guest-fsfreeze-freeze` syncs and freezes every freezable local file system in the guest: dirty data, metadata and the journal are written out, and new writes block. Take the snapshot, then send `guest-fsfreeze-thaw`; with libvirt that is `virsh domfsfreeze` and `virsh domfsthaw`. A clone of that snapshot mounts clean. The application's own files are another matter: a database must survive a crash by itself, or a script in qemu-ga's fsfreeze hook must flush it first.

## Try it

1. Press play at the defaults: a snapshot every 6 hours, kept for 1 day, no freeze. **Space held by snapshots** reads 80 GiB and **Snapshots kept** 4.
2. Set **Schedule** to every hour. **Snapshots kept** reads 24 and **Space held by snapshots** rises to 96 GiB, while **Rollback loss, worst case** drops to 1 h.
3. Set **Retention** to 7 days. **Snapshots kept** reads 168 and **Space held by snapshots** 672 GiB, more than three times the volume.
4. Turn on **Freeze guest file system**. **Consistent restore points** goes from 0 to 168 and **First mount after restore** reads clean mount.

## Sources

- [Snapshots (Ceph documentation, Squid)](https://docs.ceph.com/en/squid/rbd/rbd-snapshot/): rbd snap create, rm, rollback, protect and clone; snapshots are merely crash-consistent unless coordinated with the guest, could need an fsck pass, fsfreeze and qemu-guest-agent; deleting a snapshot frees capacity asynchronously (snaptrim)
- [Snaps (Ceph documentation, OSD internals)](https://docs.ceph.com/en/squid/dev/osd_internals/snaps/): before a write, the OSD creates a clone when a snapshot was taken since the object's last clone; a clone is removed when all its snapshots are removed; trimming runs asynchronously
- [rbd: manage rados block device (RBD) images (Ceph documentation, Squid)](https://docs.ceph.com/en/squid/man/8/rbd/): default object size 4 MB; snap limit set; du; export-diff
- [QEMU Guest Agent Protocol Reference](https://www.qemu.org/docs/master/interop/qemu-ga-ref.html): guest-fsfreeze-freeze syncs and freezes all freezable local guest file systems; guest-fsfreeze-thaw; on Windows, VSS limits the frozen state to 10 seconds
- [QEMU Guest Agent](https://www.qemu.org/docs/master/interop/qemu-ga.html): the -F, --fsfreeze-hook option and its script, called with freeze and thaw
- [fsfreeze(8), Linux manual page](https://man7.org/linux/man-pages/man8/fsfreeze.8.html): new writes block; dirty data, metadata and log information are written to disk
- [libvirt: virsh](https://www.libvirt.org/manpages/virsh.html): domfsfreeze and domfsthaw, for native snapshot features of storage libvirt does not drive
- [zfsconcepts.7 (OpenZFS documentation)](https://openzfs.github.io/openzfs-docs/man/master/7/zfsconcepts.7.html): snapshots initially consume no additional space and grow as the active data changes
- [QEMU/KVM Virtual Machines (Proxmox VE documentation)](https://pve.proxmox.com/pve-docs/chapter-qm.html): Filesystem Freeze and Thaw; freeze-fs defaults to on; the SQL Server VSS caveat
- [How to Create Snapshots of Volumes (DigitalOcean)](https://docs.digitalocean.com/products/volumes/how-to/create-snapshot/): volume snapshots are instant and crash-consistent; trim makes them smaller
