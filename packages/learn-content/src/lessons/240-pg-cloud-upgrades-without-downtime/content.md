## Overview

A provider has to move every customer from one PostgreSQL major version to the next, because a new major version can change the internal storage format and the server will not start on the old data directory. Here a shop's 500 GB database moves from PostgreSQL 17 to 19 while it takes 50 orders a second. You choose how: pg_upgrade copying the files, pg_upgrade hard-linking them, or a PostgreSQL 19 subscriber fed by logical replication and a switchover through PgBouncer. The copy speeds, the fixed 120 s for pg_upgrade's own work and the shop's numbers are this example's.

## How it works

- **The upgrade reuses data files:** major releases change the layout of the system catalogs much more often than the format of the data files. pg_upgrade builds new catalogs from a schema dump of the old cluster and then reuses the old user data files, so it needs no dump and reload of the rows. Both servers are stopped while it runs, so writes stop.
- **Copy mode grows with the data:** the default copy mode copies every data file into the new cluster and leaves the old one unmodified, so rollback is a restart of PostgreSQL 17. The outage grows with the data: 120 s plus 500 GB at 400 MB/s is 1,370 s here, and 2,000 GB would be 5,120 s. It also needs room for a second copy.
- **Link mode gives up the old cluster:** link mode makes hard links instead of copies, so the outage stays at 120 s whatever the size. The old and new clusters then share files: once PostgreSQL 19 has started and written to them, the old cluster is unsafe to start, and rollback means a backup or a standby left on the old version. Clone mode keeps the old cluster safe, on file systems that support reflinks.
- **Logical replication copies while serving:** logical replication works between major versions. A PostgreSQL 19 subscriber gets the schema from pg_dump --schema-only, then copies every table while PostgreSQL 17 keeps serving, then streams each change. It does not carry DDL or large objects. The copy is slow, 83 minutes at this example's 100 MB/s, but writes do not stop for it.
- **Sequences stay behind:** on a PostgreSQL 17 publisher, sequence data is not replicated: the rows arrive with their ids, but orders_id_seq on the subscriber still shows its start value. After the switchover nextval returns 1, and every INSERT fails with a duplicate key until setval moves the sequence past 48,000,000. ALTER SUBSCRIPTION ... REFRESH SEQUENCES needs a PostgreSQL 19 publisher.
- **The switchover is a pause:** at the switchover PgBouncer's PAUSE lets running transactions finish and holds new ones; the subscriber catches up, the sequences are set, PgBouncer is pointed at PostgreSQL 19 and RESUME releases the queue. The documentation calls this only several seconds of downtime; here 6 s. PostgreSQL 17 is left untouched, but it misses every write made after the switch.

## Try it

1. Press play at the defaults: pg_upgrade in copy mode on 500 GB. **Write downtime** reads 1370 s, **Data copied** 500 GB and **Rollback to 17** Intact: restart 17.
2. Set **Method** to pg_upgrade --link. **Write downtime** drops to 120 s, and **Rollback to 17** reads Unsafe once 19 starts.
3. Set **Method** to Logical replication. **Write downtime** is 5 s, but **Next orders.id** reads 1 and **Failed INSERTs a minute** 3,000.
4. Switch on **Copy sequence values**. **Failed INSERTs a minute** reads 0 and **Write downtime** 6 s, but **Total job time** is 83 min.

## Sources

- [pg_upgrade (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/pgupgrade.html): new system tables and reused user data files; copy is the default; link mode is much faster, but the old cluster cannot be accessed once the new one starts; clone and swap modes; --check on a live server; reverting to the old cluster after each mode; most optimizer statistics transferred, vacuumdb --missing-stats-only for the rest
- [18.6. Upgrading a PostgreSQL Cluster (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/upgrading.html): major releases can change the storage format; pg_dumpall, pg_upgrade "in minutes, particularly with --link mode", and logical replication between major versions with only several seconds of downtime
- [29.9. Restrictions, logical replication (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/logical-replication-restrictions.html): DDL and large objects are not replicated; incremental sequence changes are not; before a switchover sequences must be updated; REFRESH SEQUENCES requires a PostgreSQL 19 publisher
- [29.7. Restrictions, logical replication (PostgreSQL 17 docs)](https://www.postgresql.org/docs/17/logical-replication-restrictions.html): sequence data is not replicated, and the sequence still shows the start value on the subscriber
- [29.7. Replicating Sequences (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/logical-replication-sequences.html): FOR ALL SEQUENCES, copy_data, REFRESH SEQUENCES and the publisher version requirement
- [pg_dump (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/app-pgdump.html): --schema-only dumps object definitions without data, so without sequence values or large objects
- [PgBouncer: command-line usage](https://www.pgbouncer.org/usage.html): PAUSE waits for server connections to be released and holds new client connections until RESUME
- [src/bin/pg_upgrade (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/bin/pg_upgrade/relfilenumber.c): the messages Copying user relation files, Linking user relation files and the ".old" suffix added to pg_control
- [GitLab: How we upgraded PostgreSQL at GitLab.com (2020)](https://about.gitlab.com/blog/2020/09/11/gitlab-pg-upgrade/): 6 TB, pg_upgrade link mode on the leader, rsync for replicas, four 9.6 nodes kept for rollback, two hours of downtime
