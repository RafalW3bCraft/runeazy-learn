## Overview

Most PostgreSQL schema changes take a table lock, and the danger is rarely the change itself: it is the lock queue. ALTER TABLE needs ACCESS EXCLUSIVE; if any transaction is using the table, it waits, and every query that arrives after it queues behind it. Here an orders API sends 10 queries a second, a report transaction reads the table for 30 s, and at 5 s a deploy job runs a migration. You choose the migration, how long the report runs and the lock_timeout. The 20 s index build is this example's value.

## How it works

- **The lock queue:** a waiting ACCESS EXCLUSIVE request blocks every later request that conflicts with it, even plain SELECTs. Behind a 30 s report, ALTER TABLE stalls 250 queries for up to 25 s.
- **lock_timeout and retries:** with `SET lock_timeout = '2s'` the ALTER gives up after 2 s (`canceling statement due to lock timeout`), the queue drains, and the deploy retries. 5 attempts, no query waits more than 2 s.
- **CREATE INDEX CONCURRENTLY:** a plain CREATE INDEX holds SHARE and blocks writes for the whole build, 100 stalled UPDATEs here. CONCURRENTLY blocks neither reads nor writes but scans twice, waits for older transactions and finishes at 45 s.
- **Expand and contract:** add the new form, write both, backfill in batches, validate constraints added `NOT VALID`, switch reads, then drop the old form in a later deploy.

## Try it

1. Press play at the defaults: ALTER TABLE ADD COLUMN at 5 s, a 30 s report transaction, no lock_timeout. From 5 s every SELECT and UPDATE comes back as waiting until the report commits at 30 s. **Stalled queries** reads 250 and **Worst wait** 25 s.
2. Set **lock_timeout** to 2. The ALTER fails with lock timeout every few seconds and the API recovers in between. **Worst wait** reads 2 s and **Attempts** 5.
3. Set **lock_timeout** to 0 and **Report transaction** to 0. With nothing holding the table, the ALTER gets its lock at 5 s and finishes in milliseconds. **Stalled queries** reads 0.
4. Set **Report transaction** to 30 and **Migration** to CREATE INDEX. SELECTs keep flowing but every UPDATE waits from 5 s to 25 s. **Stalled queries** reads 100.
5. Set **Migration** to CREATE INDEX CONCURRENTLY. No query waits at all, but the index is only ready at 45 s. **Stalled queries** reads 0 and **Done at** 45 s.

## Sources

- [PostgreSQL: Explicit Locking (table-level lock modes)](https://www.postgresql.org/docs/current/explicit-locking.html)
- [PostgreSQL: lock_timeout](https://www.postgresql.org/docs/current/runtime-config-client.html)
- [PostgreSQL: CREATE INDEX, Building Indexes Concurrently](https://www.postgresql.org/docs/current/sql-createindex.html)
- [PostgreSQL: ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html)
- [PostgreSQL: log_lock_waits](https://www.postgresql.org/docs/current/runtime-config-logging.html)
