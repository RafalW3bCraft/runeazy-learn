## Overview

Running a database means taking backups, applying patches, watching for failures and failing over when the server dies. A **managed database** service such as Amazon RDS does that work for you, and the deployment you pick decides how much protection you get. This lesson compares three RDS deployments, Single-AZ, Multi-AZ with one standby, and a Multi-AZ cluster with two readable standbys, through three bad days: a lost Availability Zone, a maintenance update, and a table dropped by mistake.

## How it works

- **Managed operations:** RDS takes automated backups, applies operating system and engine updates in a maintenance window you choose, detects failures and fails over. You still design the schema, tune queries and decide the deployment.
- **Multi-AZ standby:** a Multi-AZ instance keeps a synchronous standby in another zone. If the primary or its zone fails, RDS points the endpoint's DNS name at the standby; failover typically takes 60 to 120 seconds, with no committed writes lost.
- **Readable standbys:** a Multi-AZ DB cluster has a writer and two readable standbys using semisynchronous replication. It typically fails over in under 35 seconds with zero data loss, and the standbys also serve reads.
- **Point-in-time restore:** automated backups upload transaction logs to S3 every five minutes, so you can restore to any second in the retention period, but the newest few minutes may not be in the backup yet. Restoring creates a new instance and takes time.
- **Maintenance windows:** updates run in a 30-minute weekly window. With Multi-AZ, RDS patches the standby, promotes it, then patches the old primary, so the outage is one failover rather than the whole update.
- **Replication is not a backup:** a standby copies every change, including mistakes. A dropped table is dropped on every standby at once; only a backup taken before it can bring it back.

## Try it

1. Press play at the defaults: Single-AZ and nothing happening. **Copies of the data** reads 1 and **Downtime** none.
2. Set **What happens** to the primary's zone fails. **Downtime** reads 30 min and **Writes lost** up to 5 min: the database is restored from backup.
3. Set **Deployment** to Multi-AZ, one standby. **Downtime** falls to 2 min, **Writes lost** reads none and **Standby helps** yes.
4. Set **Deployment** to Multi-AZ cluster, two readable standbys. **Downtime** reads 35 s and **Readable standbys** 2.
5. Set **What happens** to OS update in the maintenance window. **Downtime** stays 35 s: the standby is patched first.
6. Set **What happens** to a table is dropped by mistake. **Downtime** reads 30 min, **Writes lost** up to 5 min and **Standby helps** no.

## Model limits

Failover times use the top of AWS's typical ranges: 120 seconds for one standby and 35 for a cluster; real failovers vary with load and large transactions, and DNS caches can add more. The 30-minute restore and 10-minute Single-AZ maintenance outage are assumptions. Up to five minutes of writes lost is the worst case for a restore; a dropped table also loses any writes made after the restore point. Cost, which roughly doubles or triples with each standby, is not modelled.

## Sources

- [Amazon RDS User Guide: Failing over a Multi-AZ DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.Failover.html): failover typically 60-120 seconds; large transactions or lengthy recovery increase it; DNS record changed to the standby; JVM DNS TTL of no more than 60 seconds; failover reasons include OS patching and storage failure
- [Amazon RDS User Guide: Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html): synchronous standby in a different zone; the standby cannot serve reads
- [Amazon RDS User Guide: Multi-AZ DB cluster deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/multi-az-db-clusters-concepts.html): writer and two readable reader instances; semisynchronous replication; readers are failover targets
- [Amazon RDS: Multi-AZ features](https://aws.amazon.com/rds/features/multi-az/): two readable standbys fail over typically in under 35 seconds with zero data loss
- [Amazon RDS User Guide: Restoring a DB instance to a specified time](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html): transaction logs uploaded to S3 every five minutes; restore to any point within the retention period; latest restorable time
- [Amazon RDS User Guide: Maintaining a DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_UpgradeDBInstance.Maintenance.html): 30-minute maintenance window; Multi-AZ applies OS updates to the standby, promotes it, then updates the old primary
