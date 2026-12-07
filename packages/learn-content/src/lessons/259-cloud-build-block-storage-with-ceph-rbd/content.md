## Overview

A cloud gives each VM a disk that is really a Ceph RBD image: thousands of 4 MiB objects in a replicated pool called volumes, kept as 3 copies. Here the cluster has three racks, A, B and C, of four hosts each, and a CRUSH rule puts one copy of every placement group (PG) in each rack. You choose what fails (one host in rack A, all of rack A, or racks A and B), the pool's min_size and how full the cluster is. Watch which PGs stop serving I/O, whether Ceph rebuilds the lost copies, and when the full ratios get in the way. The racks, the 100 TB per host and the 100 GiB volume are this example's.

## How it works

- **A disk is thousands of objects:** RBD stripes an image over objects in the cluster; `rbd_default_order` 22 makes them 4 MiB, so a 100 GiB volume is 25600 objects. Each object hashes to a PG, and each PG lives on a set of OSDs, one disk daemon each. A large volume touches nearly every PG of the pool, so this example treats one stuck PG as stalling every volume.
- **One copy in each rack:** a CRUSH rule names a failure domain. `ceph osd crush rule create-replicated by-rack default rack` stores each replica in a different rack, and Ceph's docs call spreading replicas across racks typical for mid- to large-sized clusters. With exactly three racks and size 3, every PG has one copy in A, one in B and one in C. This example spreads them evenly, so one host holds a quarter of rack A's copies.
- **Fewer copies than min_size stop a PG:** a PG with fewer copies than the pool's size is undersized but still active. With fewer than min_size it is only peered: it "cannot serve client IO". The default min_size for size 3 is 2. One lost host or one lost rack leaves 2 copies, enough; two lost racks leave 1, and every PG stops. A VM waiting on such a PG sees its disk hang; the health check is PG_AVAILABILITY.
- **Lowering min_size trades safety for uptime:** with min_size 1 the same PGs serve I/O again from a single copy. Ceph's pool docs warn that size 2 or min_size 1 in production "risks data loss" and should be used only in emergencies and only for a while: a write acknowledged with one copy is lost if that disk fails too. min_size 3 goes the other way: one lost host stops a quarter of the PGs.
- **Ten minutes then the copies are rebuilt:** a down OSD is marked out after `mon_osd_down_out_interval`, 10 minutes, and its PGs are then rebuilt elsewhere. A lost host's copies can only go to the three other hosts of rack A, the one rack each of those PGs may use, so this example adds a third to their fill. A whole rack is not marked out at all, because `mon_osd_down_out_subtree_limit` is rack; with three racks there is no fourth one to take its copies anyway.
- **Full ratios stop recovery and then writes:** Ceph checks each OSD against three ratios: `nearfull` 0.85 raises OSD_NEARFULL, above `backfillfull` 0.90 backfills will not start, and above `full` 0.95 clients cannot write. At 60% raw used, rack A heals to 80%. At 75% it would need 100%, so recovery stops at backfill_toofull and those PGs stay degraded. This example fills every OSD evenly and ignores new writes during recovery; real clusters watch the fullest OSD.

## Try it

1. Press play at the defaults: one host in rack A fails, min_size 2, 60% raw used. **PGs inactive** reads 0% and **PGs undersized** 25%.
2. Set **What fails** to Racks A and B. Only one copy is left, below min_size 2. **PGs inactive** reads 100%.
3. Set **Pool min_size** to 1. **PGs inactive** reads 0% again, but **Copies left** is 1.
4. Set **What fails** to One host in rack A, min_size to 2 and **Raw used** to 75%. **Rack A fill if healed** reads 100%.

## Sources

- [Pools (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/operations/pools/): size 3 as the typical configuration; min_size, the minimum number of active replicas for I/O to proceed; no object receives I/O with fewer than min_size replicas; size 2 or min_size 1 in production risks data loss
- [Pool, PG and CRUSH Config Reference (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/configuration/pool-pg-config-ref/): osd_pool_default_size 3; osd_pool_default_min_size 0, meaning size - (size / 2)
- [Placement Group States (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/operations/pg-states/): active, undersized, degraded, peered (cannot serve client I/O below min_size), backfill_toofull
- [CRUSH Maps (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/operations/crush-map/): failure domain of rack stores each replica in a different rack; ceph osd crush rule create-replicated
- [Configuring Monitor/OSD Interaction (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/configuration/mon-osd-interaction/): mon_osd_down_out_interval 10 minutes; mon_osd_down_out_subtree_limit rack
- [Troubleshooting OSDs (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/troubleshooting/troubleshooting-osd/): full ratio 0.95, above which clients cannot write; backfillfull 0.90, above which backfills will not start; nearfull 0.85
- [Health checks (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rados/operations/health-checks/): PG_AVAILABILITY, PG_DEGRADED, PG_BACKFILL_FULL, OSD_FULL, OSD_<crush type>_DOWN
- [Config Settings, Ceph Block Device (Ceph Squid documentation)](https://docs.ceph.com/en/squid/rbd/rbd-config-ref/): rbd_default_order 22, the default object size as a power of two
- [Ceph: Infrastructure Storage (Enrico Bocchi, CERN IT, TechWeekStorage, 14 March 2024)](https://indico.cern.ch/event/1353101/contributions/5805538/attachments/2819394/5041308/Ceph,%20TechWeekStorage.pdf): CERN's RBD clusters for OpenStack Cinder and Glance, volume types and quotas
