## Overview

Azure SQL Database keeps a database available through local failures by itself, but a whole region can go down. A failover group replicates databases from a logical server in one region to a server in another and gives the app listener endpoints whose names do not change. Here an orders app writes to a primary in East US with a secondary in West US, and East US goes down for 150 minutes, this example's outage. You choose the failover policy, the grace period and which name the app connects to.

## How it works

- **A failover group pairs two regions:** a failover group replicates some or all databases of a logical server to a server in a different region and fails them over as a unit. The secondary can't be in the same region as the primary.
- **Replication runs behind the primary:** geo-replication is asynchronous because of wide area network latency, so the secondary can be slightly behind. replication_lag_sec shows how many seconds of commits would be lost if the primary failed now; this example uses 2 seconds at 300 commits a second.
- **The listener follows the primary:** the read-write listener, fog-name.database.windows.net, is a DNS CNAME to the current primary with a 30-second TTL. After a failover it points to the new primary. A connection string with the primary server's own name keeps pointing to East US.
- **Customer managed means you decide:** with the customer-managed policy, which Microsoft recommends and the Azure CLI uses by default, nothing fails over until you act. Here the on-call team forces a failover 15 minutes in; the documented RTO is then typically less than 60 seconds.
- **Microsoft managed waits a grace period:** with the Microsoft-managed policy the Azure SQL service forces a failover of every such group in a region after a region-level outage, but only once the grace period has expired. It can't be set below 1 hour, and the actual time can vary significantly.
- **Forced failover can lose commits:** a forced failover promotes the secondary without waiting for it to catch up, so commits not yet replicated are lost; here 600 of them. If the region comes back before any failover, nothing is lost but the app waits the whole outage.

## Try it

1. Press play at the defaults: Microsoft managed, a 1 hour grace period, the app on the server name. **App downtime** reads 150 min although **Failover after** reads 60 min.
2. Set **Connection target** to Listener. **App downtime** reads 61.5 min.
3. Set **Grace period** to 3 h. **Possible data loss** reads 0 commits and **App downtime** 150 min.
4. Set **Failover policy** to Customer managed. **App downtime** reads 16.5 min and **Possible data loss** 600 commits.

## Sources

- [Failover groups overview & best practices - Azure SQL Database (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-sql/database/failover-group-sql-db?view=azuresql): failover policies (customer managed recommended; Microsoft managed for all groups in a region after a region-level outage and an expired grace period of at least one hour); read-write and read-only listeners as DNS CNAME records with a 30-second TTL; forced failover can lose data; failback is manual
- [Configure a failover group - Azure SQL Database (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-sql/database/failover-group-configure-sql-db?view=azuresql): creating a failover group with a Manual or Automatic policy and a grace period, set-primary to fail over, listener endpoints in the connection string, sp_wait_for_database_copy_sync for critical transactions
- [Active geo-replication - Azure SQL Database (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-sql/database/active-geo-replication-overview?view=azuresql): asynchronous replication of the transaction log; forced failover loses transactions not yet replicated; replication_lag_sec to monitor lag with respect to RPO
- [Business continuity in Azure SQL Database (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-sql/database/business-continuity-high-availability-disaster-recover-hadr-overview?view=azuresql): RTO typically less than 60 seconds and RPO of 0 or more for failover groups with a customer-managed policy; zone redundancy for zonal failures
- [az sql failover-group (Azure CLI reference, Microsoft Learn)](https://learn.microsoft.com/en-us/cli/azure/sql/failover-group?view=azure-cli-latest): --failover-policy Automatic or Manual, default Manual; --grace-period in hours, default 1; set-primary with --allow-data-loss
