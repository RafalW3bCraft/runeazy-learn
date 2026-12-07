## Overview

A provider that runs a control plane per customer cluster also runs an etcd per customer: every Pod, Secret and ConfigMap of that cluster is a key in it. Gardener, which SAP's BTP Kubernetes environment uses to manage its clusters, gives each shoot cluster its own etcd-main with 3 members when the control plane is highly available. Here a customer job writes a burst of objects into such a cluster and deletes them again. You choose the size of the burst, etcd's space quota, and whether the operator defragments and disarms the alarm. The 1 GiB of live data and the burst sizes are this example's.

## How it works

- **Every customer cluster has its own etcd:** Gardener runs each shoot's control plane as pods in a namespace of a seed cluster, with two etcds of its own: etcd-main for the cluster's objects and etcd-events for Events, so frequent Events do not flood etcd-main or its backups. With a highly available control plane etcd-main has 3 members, one per zone or node; a write needs 2 of them, so it survives one failure. One customer's data never shares a database with another's, and neither does its quota.
- **The quota counts the whole file:** etcd's default space quota is 2 GiB; `--quota-backend-bytes` raises it, and 8 GiB is the suggested maximum (etcd warns at startup above it). Gardener sets 8Gi for its shoots. In etcd's source, a write is accepted only while the database's allocated size plus the write stays below the quota, and the allocated size includes free pages. Here the file grows by exactly what is written, a simplification: 1 GiB plus a 5 GiB burst is a 6 GiB file, 75% of 8 GiB.
- **A full etcd refuses every write:** when a member's database would pass the quota, etcd raises the NOSPACE alarm for the whole cluster. From then on it accepts only reads and deletes; every write gets `mvcc: database space exceeded`. For the customer that means no new Pods, no updated Deployments, no renewed leases. Three members do not help: they all hold the same data, so they fill together.
- **Compaction frees space only inside the file:** etcd keeps every revision of a key until it is compacted. kube-apiserver sends a compaction request every 5 minutes (`--etcd-compaction-interval`, default 5m0s). Compaction makes the space of old and deleted revisions free for etcd to reuse, but it is not given back to the file system: the file keeps its size. After the job deletes its 5 GiB, 1 GiB is in use and 5 GiB is free inside a 6 GiB file. Below the quota, new writes reuse those pages. But once a file has reached the quota, its size alone keeps refusing writes, and compaction clears no alarm.
- **Defragment one member at a time:** `etcdctl defrag` rebuilds a member's file at the size in use. It runs on one member and is not replicated, and while it runs that member serves no reads or writes. Gardener's backup-restore sidecar defragments the followers one at a time, then the leader, and only when every member is healthy: 2 of 3 keep serving, a quorum. After the defrag, `etcdctl alarm disarm` clears NOSPACE. This example does not model how long a defrag takes.
- **Alert before the alarm:** Gardener alerts when a database passes 80% of its quota for 15 minutes (DbSizeLimitApproaching, a warning) and 95% for 5 minutes (DbSizeLimitCrossed, critical). It defragments every day at a random time inside the shoot's maintenance window; the sidecar skips the run when the database is 3 GiB or smaller and holds 1 GiB or less of free space. A nightly defrag shrinks a file, but it does not disarm an alarm already raised.

## Try it

1. Press play at the defaults: a 5 GiB burst, a quota of 8 GiB, no defrag. **DB size** reads 6 GiB while **In use** reads 1 GiB.
2. Set **quota-backend-bytes** to 2 GiB, etcd's own default. **Burst refused** reads 4 GiB, and **API writes now** stays refused: NOSPACE.
3. Turn on **Defrag and disarm**. **DB size** reads 1 GiB and **API writes now** reads accepted.
4. Set the quota back to 8 GiB and **Burst of objects** to 8 GiB. **Burst refused** reads 1 GiB and **Quota alert at peak** DbSizeLimitCrossed.

## Sources

- [Maintenance (etcd v3.6 docs)](https://etcd.io/docs/v3.6/op-guide/maintenance/): history compaction, auto compaction, defragmentation per member and its blocking, the space quota, the cluster-wide NOSPACE alarm that accepts only reads and deletes, and the compact, defrag, alarm disarm recovery
- [System limits (etcd v3.6 docs)](https://etcd.io/docs/v3.6/dev-guide/limit/): the 2 GiB default storage size limit, --quota-backend-bytes, 8 GiB suggested maximum
- [FAQ (etcd v3.6 docs)](https://etcd.io/docs/v3.6/faq/): quorum (n/2)+1 and failure tolerance; "mvcc: database space exceeded" and how to recover
- [server/storage/quota.go (etcd release-3.6 on GitHub)](https://github.com/etcd-io/etcd/blob/release-3.6/server/storage/quota.go): DefaultQuotaBytes 2 GiB, MaxQuotaBytes 8 GiB, Available() compares the backend Size() plus the request cost with the quota
- [Operating etcd clusters for Kubernetes (Kubernetes docs)](https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/): odd member counts, five members recommended for production, defragmentation as infrequently as possible but before the quota
- [kube-apiserver (Kubernetes docs)](https://kubernetes.io/docs/reference/command-line-tools-reference/kube-apiserver/): --etcd-compaction-interval, default 5m0s
- [etcd (Gardener docs)](https://gardener.cloud/docs/gardener/concepts/etcd/): etcd-main and etcd-events per shoot in the seed, etcd-druid, the backup-restore sidecar and maintenance inside the shoot's maintenance window
- [Control Plane (Gardener docs, high availability)](https://gardener.cloud/docs/guides/high-availability/control-plane/): failure tolerance node or zone, a multi-node etcd of 3 members
- [pkg/component/etcd/etcd/etcd.go (gardener/gardener on GitHub)](https://github.com/gardener/gardener/blob/master/pkg/component/etcd/etcd/etcd.go): Quota 8Gi, DbSizeLimitApproaching above 0.8 for 15m, DbSizeLimitCrossed above 0.95 for 5m
- [pkg/gardenlet/operation/botanist/etcd.go (gardener/gardener on GitHub)](https://github.com/gardener/gardener/blob/master/pkg/gardenlet/operation/botanist/etcd.go): 3 replicas for an HA control plane, else 1; a daily defragmentation schedule inside the maintenance window
- [pkg/etcdutil/etcdutil.go (gardener/etcd-backup-restore on GitHub)](https://github.com/gardener/etcd-backup-restore/blob/master/pkg/etcdutil/etcdutil.go): followers defragmented one at a time, then the leader; the 3 GiB and free space thresholds for skipping a scheduled run
- [Adopters (Gardener)](https://gardener.cloud/adopter/): SAP BTP, Kubernetes environment uses Gardener to deploy and manage Kubernetes clusters at scale
