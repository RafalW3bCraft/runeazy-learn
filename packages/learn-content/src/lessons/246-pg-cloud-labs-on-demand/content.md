## Overview

A course gives each of its 30 learners a PostgreSQL database of their own, loaded with the same 20 GB of course data, to change and break as they like. How the platform makes those labs decides how long each learner waits and how much storage each lab takes; how it ends them decides whether labs pile up after class. You choose the copy method, the size of the seed data and the lab expiry. The class size, the 90-minute class, the 50 MB each learner writes and the copy speeds are this example's values; the behaviour of each method comes from the PostgreSQL 19 and Neon documentation.

## How it works

- **A restore rewrites every row:** pg_restore loads a pg_dump into an empty database: it reloads every row, then builds every index and constraint. `--jobs` runs those steps in parallel sessions, but the work still grows with the data. At this example's 20 s per GB, a 20 GB seed takes 400 s per lab, and each lab holds its own 20.05 GB.
- **A template copies every block:** `CREATE DATABASE lab_17 TEMPLATE course` copies an existing database on the same server. The default WAL_LOG strategy copies it block by block and writes each block to WAL; FILE_COPY copies whole directories but forces a checkpoint before and after. No other session may be connected to the template when the copy starts. At 4 s per GB here: 80 s, and still a full 20.05 GB copy.
- **A branch shares pages:** in Neon a branch is a copy-on-write clone: it points at the parent's history at one moment and records only its own writes as a delta. Creating it copies no pages and puts no load on the parent, and it starts with no storage of its own. Here a lab is ready in about 1 s and holds just the learner's 50 MB.
- **Idle computes scale to zero:** each Neon branch gets its own compute, and a compute with no activity for 5 minutes is suspended; the next connection wakes it in a few hundred milliseconds. Session state such as temporary tables and prepared statements is lost. Labs on one ordinary lab server keep that server running whether anyone uses them or not.
- **Expiry removes forgotten labs:** learners close the tab; they rarely delete their lab. Neon's `expires_at` deletes a branch and its computes when the time passes, at most 30 days ahead, and the deletion is permanent. For databases on your own server the same job is a sweeper running `DROP DATABASE ... WITH (FORCE)`. Without either, all 30 labs are still there two days later.
- **An expiry shorter than the class:** expiry here counts from creation, as Neon's does. A 1-hour expiry on a 90-minute class deletes every lab 30 minutes before the end, with the learners' work. Set it longer than the longest session, here 1 day, or extend it while the lab is in use.

## Try it

1. Press play at the defaults: pg_restore of a 20 GB dump and no expiry. Each lab is a full copy. **Time to a ready lab** reads 400 s and **Storage per lab** 20.05 GB.
2. Set **Copy method** to CREATE DATABASE TEMPLATE. The block copy is quicker but still a full copy. **Time to a ready lab** reads 80 s; **Storage per lab** stays 20.05 GB.
3. Set **Copy method** to Copy-on-write branch. Nothing is copied. **Time to a ready lab** reads 1 s, **Storage per lab** 0.05 GB and **Labs left after 2 days** 30.
4. Set **Lab expiry** to 1 hour. Every lab is deleted at 10:00, mid-class. **Labs deleted mid-class** reads 30; at 1 day it reads 0.

## Sources

- [CREATE DATABASE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-createdatabase.html): STRATEGY WAL_LOG, the default, copies block by block and writes each block to WAL; FILE_COPY forces a checkpoint before and after; CREATE DATABASE fails if any other session is connected to the template when it starts
- [22.3. Template Databases (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/manage-ag-templatedbs.html): CREATE DATABASE works by copying an existing database; it is not yet a general-purpose COPY DATABASE facility; datistemplate and datallowconn
- [19.4. Resource Consumption: file_copy_method (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/runtime-config-resource.html): COPY (default) or CLONE, which lets the kernel share disk blocks on some file systems, for CREATE DATABASE ... STRATEGY=FILE_COPY
- [pg_restore (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/app-pgrestore.html): --jobs runs loading data, creating indexes and creating constraints concurrently
- [DROP DATABASE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-dropdatabase.html): fails if anyone else is connected unless FORCE is given; FORCE terminates the other connections
- [Neon docs: Branching](https://neon.com/docs/introduction/branching): a branch is a copy-on-write clone; writes are saved as a delta; creating a branch does not load the parent
- [Neon docs: Branch expiration](https://neon.com/docs/guides/branch-expiration): expires_at, at most 30 days ahead; a background process deletes the branch and its computes; deletion is permanent; parent branches cannot expire
- [Neon docs: Scale to Zero](https://neon.com/docs/introduction/scale-to-zero) and [Compute lifecycle](https://neon.com/docs/introduction/compute-lifecycle): suspended after 5 minutes of inactivity; reactivated in a few hundred milliseconds; session state is lost
- [Neon docs: Plans, Storage](https://neon.com/docs/introduction/plans): a child branch initially consumes no storage; its storage is the smaller of its changes and its logical data size
