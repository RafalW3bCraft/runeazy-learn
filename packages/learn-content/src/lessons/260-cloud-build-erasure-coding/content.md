## Overview

Three full copies of every byte survive two lost disks but use three times the space. **Erasure coding** gets similar protection for less: split the data into **k** fragments, compute **m** coding fragments from them, and any k of the k + m rebuild the data. A Ceph 4+2 pool stores 1.5 bytes per byte and survives two lost hosts; Backblaze stores each file as 17 data and 3 parity shards across 20 Storage Pods, 17.6% extra, and survives three. The catch: the fragments must sit in different failure domains, and rebuilding costs reads from k other places.

## How it works

- **Data and coding fragments:** Ceph divides an object into K data chunks and computes M coding chunks. M is how many fragments, and so how many OSDs, can be lost without losing data.
- **Any k rebuild it:** with a maximum-distance-separable code such as Reed-Solomon, any k of the k + m fragments are enough. Backblaze rebuilds a file from any 17 of its 20 shards.
- **Storage overhead:** raw space is (k + m) / k: 1.5 for 4+2 and 6+3, about 1.18 for 17+3, against 3.0 for three replicas. Ceph's default profile is k=2, m=2, which needs 2 TB of raw space for 1 TB of data.
- **Failure domains:** the guarantee holds only if no two fragments share a host or rack. Ceph says most erasure-coded pools need at least k + m CRUSH failure domains and suggests k + m + 1. Put two fragments on each host and losing one host costs two.
- **Backblaze 17+3:** a Vault is 20 Storage Pods of 60 drives. Drives in the same position across the 20 pods form a tome; each file is stored in one tome, one shard per pod, so data stays available while 17 of the 20 pods are.
- **Writes and recovery:** by default Ceph erasure-coded pools accept only full-object writes; partial overwrites, which RBD and CephFS need, must be turned on with allow_ec_overwrites. Ceph recommends min_size of k + 1 or more, and from Octopus a pool can recover with k shards. A profile cannot be changed after the pool is created.

## Try it

1. Press play at the defaults: Ceph 4+2, two hosts lost, one fragment per host. **Data readable** reads Yes, with 4 **Fragments left**.
2. Set **Hosts lost** to 3. **Data readable** reads No: 3 fragments left, 4 needed.
3. Set **Profile** to Ceph 6+3. **Data readable** reads Yes, with 6 left and **Extra storage** still 50%.
4. Set **Profile** to Backblaze 17+3. **Data readable** reads Yes, with **Extra storage** 18%.
5. Set **Profile** to Ceph 4+2, **Hosts lost** to 2 and **Placement** to Two per host. **Data readable** reads No: two hosts held four fragments.
6. Set **Profile** to 3 replicas and **Placement** to One fragment per host. **Data readable** reads Yes, with **Extra storage** 200%.

## Model limits

The model counts fragments; it does not encode bytes. It treats every lost host as losing all its fragments at once and ignores repair: a real pool starts rebuilding lost fragments, which reads k fragments over the network for each one, and a second failure during that window matters. Read and write latency, small-write cost and CPU are not modelled.

## Sources

- [Ceph documentation, Erasure code](https://docs.ceph.com/en/latest/rados/operations/erasure-code/): K data chunks and M coding chunks; M is how many OSDs can be lost without losing data; default profile k=2, m=2, crush-failure-domain=host, needing 2 TB to store 1 TB; overhead (k + m) / k, 1.5 for 4+2 against 3.0 for size=3 replication; choose 4+2 or 6+3 if unsure; at least k + m CRUSH failure domains, k + m + 1 suggested; full-object writes only unless allow_ec_overwrites is set, needed for RBD and CephFS; min_size k + 1 recommended; from Octopus, recovery with at least k shards; profile fixed once a pool is created. Development-version page, no date shown
- [Backblaze, Backblaze Vaults: Zettabyte-Scale Cloud Storage Architecture (Brian Beach, March 2015, updated)](https://www.backblaze.com/blog/vault-cloud-storage-architecture/): 20 Storage Pods per Vault, 60 drives each; a tome is the drives in the same position across the 20 pods; each file stored as 17 data and 3 parity shards in one tome; data available while 17 of 20 pods are; overhead 17.6%; writes continue with one pod down, still with two parity shards
- [Backblaze, Backblaze Releases the Reed-Solomon Java Library for Free (Brian Beach)](https://www.backblaze.com/blog/reed-solomon/): a file broken into 17 pieces plus 3 parity pieces; rebuilt from any 17 of the 20; recovery by inverting the coding matrix for the surviving rows
