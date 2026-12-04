## Overview

A backup is useful only if it can restore the required data within an acceptable time. PostgreSQL offers logical exports and physical backup with WAL replay. These solve different recovery tasks and must not be treated as interchangeable files.

## How it works

- **Mechanism:** Physical recovery starts from a consistent base backup and replays the required continuous WAL history to the chosen stopping condition. A logical dump recreates SQL objects and data through logical restore, rather than serving as a physical replay base. Missing WAL within the required interval prevents reaching a later target.
- **Worked example:** The physical base backup represents record four and the requested target is record ten. Recovery needs the complete intervening WAL prefix. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base.
- **Operational decisions:** Record backup identity, timeline, archive coverage and retention as one recovery chain. Restore into an isolated environment, verify data and permissions, and measure recovery time. Test a target before an accidental deletion, not merely a successful backup command. Encrypt and restrict the archive because it can contain sensitive database changes.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
-- Inspect backup manifests and recovery targets in a disposable restore environment.
SHOW archive_mode;
SHOW archive_command;
SELECT * FROM pg_stat_archiver;
```

## Try it

1. Press play at the defaults. With Contiguous WAL through record = 12, Requested recovery record = 10, Use a physical base backup = On, the Recovery target reached reading is 1.
2. Lose the WAL suffix after record eight. With Contiguous WAL through record = 8, Requested recovery record = 10, Use a physical base backup = On, the Recovery target reached reading is 0.
3. Use a logical dump instead of a physical base backup. With Contiguous WAL through record = 12, Requested recovery record = 10, Use a physical base backup = Off, the Recovery target reached reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [25.3. Continuous Archiving and Point-in-Time Recovery (PITR) (PostgreSQL 17 docs)](https://www.postgresql.org/docs/17/continuous-archiving.html): recovery needs a continuous sequence of archived WAL back to the start of the base backup; pg_dump and pg_dumpall dumps are logical and cannot be used for WAL replay
- [25.3. Continuous Archiving and Point-in-Time Recovery (PITR) (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/continuous-archiving.html): the same rules in the current release; replay can stop at a recovery target (time, restore point or transaction); each archive recovery starts a new timeline; archive_mode, archive_command and pg_stat_archiver; archived WAL contains effectively everything in the database, so protect the archive
