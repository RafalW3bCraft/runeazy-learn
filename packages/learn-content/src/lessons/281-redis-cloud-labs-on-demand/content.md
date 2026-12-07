## Overview

A course gives each learner a throwaway Valkey to practise on. The platform can start one Valkey container per learner, or pack up to 16 learners into one shared server, one numbered database each. Packing saves memory, but FLUSHALL empties every database on the server, and an ordinary user may SELECT any of them. You choose the isolation, the class size and whether each learner gets an ACL user limited by a db= rule. The 8 MB per Valkey process and 4 MB of seed data per lab are this example's values; the behaviour comes from the Valkey docs and Testcontainers.

## How it works

- **A container per lab:** Testcontainers starts a `valkey/valkey` container for a test and waits for its log line `Ready to accept connections`. A lab made the same way gives a learner a server of their own: its own 16 databases, its own maxmemory, and a FLUSHALL that can only empty that learner's data. The cost is a whole process per learner: at this example's 8 MB per process plus 4 MB of seed data, 12 MB per lab, 288 MB for 24 labs.
- **Sixteen databases per server:** SELECT switches a connection between numbered databases, 0 to 15 by default. The count is the `databases` setting, which must be set at startup and cannot be changed at runtime. One lab per database fits 16 labs on a server, so the 17th learner needs a second server: 24 labs take 2 processes and 2 x 8 + 24 x 4 = 112 MB. Since Valkey 9.0, cluster mode has numbered databases too, set by `cluster-databases`, default 1.
- **FLUSHALL empties every database:** FLUSHDB deletes the keys of the selected database only. FLUSHALL deletes the keys of all databases, not just the selected one, and never fails for a user allowed to run it. A learner on a shared server who types FLUSHALL to start again empties the 15 other labs on that server too. This model has learner 7 run it once and counts the other labs that lose their data.
- **A db rule fences each learner:** Valkey 9.1 added database permissions to ACLs. `ACL SETUSER lab7 ... db=7` limits lab7 to database 7: SELECT 3 fails, and so does FLUSHALL, which needs access to all databases, each with a NOPERM error and an ACL LOG entry whose reason is database. FLUSHDB in database 7 still works. A user without a db= rule has alldbs. New connections start in database 0 even when the user may not use it, so the client must SELECT 7 first. Leaving out @admin keeps the learner from editing their own ACL.
- **Databases share one server:** numbered databases are a form of namespacing: they share one process, one maxmemory and one RDB or AOF file. Valkey's own blog post on them says they provide no resource isolation, so a busy learner is felt by every lab on the server, and a pooled client may keep a SELECTed database when a connection is reused. This model counts memory only; it does not model eviction or latency between labs.
- **Cleanup when the session ends:** learners and tests rarely clean up. Testcontainers labels each container with the test session's ID, and its Ryuk container removes everything with those labels 10 s after the session's last connection closes (`RYUK_RECONNECTION_TIMEOUT`), even if the test never called Terminate. A shared server has no such end: the platform must run SELECT and FLUSHDB for each finished lab before its database goes to the next learner.

## Try it

1. Press play at the defaults: 16 labs packed into one shared server, one database each, no db= rule. **Other labs wiped** reads 15 and **Memory for all labs** 72 MB.
2. Set **Labs in the class** to 24. A server holds only 16 databases. **Valkey processes** reads 2 and **Memory for all labs** 112 MB.
3. Switch on **db= rule per learner**. lab7 may use database 7 only. **FLUSHALL reply** reads NOPERM and **Other labs wiped** 0.
4. Set **Lab isolation** to Container per lab. Every learner has a server of their own. **Valkey processes** reads 24 and **Memory for all labs** 288 MB.

## Sources

- [SELECT (Valkey docs)](https://valkey.io/commands/select/): 16 logical databases by default, 0 to 15; the databases setting must be set at startup and cannot be changed at runtime; databases are a form of namespacing and share one RDB / AOF file; multiple databases in cluster mode since Valkey 9.0; access can be restricted with ACL database permissions
- [FLUSHALL](https://valkey.io/commands/flushall/) and [FLUSHDB (Valkey docs)](https://valkey.io/commands/flushdb/): FLUSHDB deletes all the keys of the selected database; FLUSHALL deletes the keys of all databases and needs ACL access to all databases (alldbs)
- [ACL: Database permissions (Valkey docs)](https://valkey.io/topics/acl/): db=, alldbs and resetdbs; SELECT, SWAPDB, MOVE and COPY are checked against the list; FLUSHALL needs alldbs; NOPERM and ACL LOG with reason database; new connections start in database 0; the admin and dangerous categories
- [Valkey 9.1 release notes (00-RELEASENOTES, 9.1 branch)](https://github.com/valkey-io/valkey/blob/9.1/00-RELEASENOTES): Database-level access control (#2309)
- [valkey.conf (Valkey 9.0 branch)](https://github.com/valkey-io/valkey/blob/9.0/valkey.conf): databases 16, ignored in cluster mode; cluster-databases 1; maxmemory is one limit for the server
- [Numbered Databases in Valkey 9.0 (Valkey blog)](https://valkey.io/blog/numbered-databases/): numbered databases are namespacing and provide no resource isolation; FLUSHDB in cluster mode flushes the connected node's part; pooled clients may keep a SELECTed database
- [Testcontainers for Go: Valkey](https://golang.testcontainers.org/modules/valkey/) and [Garbage Collector](https://golang.testcontainers.org/features/garbage_collector/): tcvalkey.Run, the wait for Ready to accept connections, Terminate with a 10 s StopTimeout, and Ryuk cleaning up even without Terminate
- [moby-ryuk README (Testcontainers on GitHub)](https://github.com/testcontainers/moby-ryuk): label filters per session; RYUK_RECONNECTION_TIMEOUT 10s after the last connection closes; RYUK_CONNECTION_TIMEOUT 60s
