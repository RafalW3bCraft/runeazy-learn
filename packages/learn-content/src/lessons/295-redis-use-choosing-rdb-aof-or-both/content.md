## Overview

A Valkey server keeps its data in memory. Persistence decides what is still on disk when the machine loses power, and how long the restart takes. Valkey offers RDB snapshots, the append only file (AOF), both, or neither, and by default runs RDB snapshots only. Here an application writes to one Valkey server at a steady rate and then the power fails. You choose the persistence mode, the AOF's `appendfsync` policy and the write rate, and see the acknowledged writes lost, the restart time, the fsyncs and the forks. The 1000 writes a second, the 30 s RDB load, the replay speed of 200000 commands a second and the one hour since the last AOF rewrite are this example's values.

## How it works

- **Snapshots follow the save points:** with `save 3600 1 300 100 60 10000`, the default in valkey.conf, the server forks a child that writes dump.rdb after 3600 s if at least 1 key changed, after 300 s if at least 100 changed, or after 60 s if at least 10000 changed. serverCron checks every save point and logs "10000 changes in 60 seconds. Saving...". At 1000 writes a second the 60 s point fires first: 60 snapshots, 60 forks, an hour. At 50 a second, 10000 changes take 200 s, so a snapshot comes every 200 s. The model ignores how long the snapshot itself takes.
- **A crash loses the writes since the snapshot:** a snapshot is a point-in-time copy. The docs warn that RDB alone means being prepared to lose the latest minutes of data if the server stops without a clean shutdown. In the worst case, power fails just before the next snapshot: 60 s at 1000 writes a second is 60000 acknowledged writes. A clean SHUTDOWN does save a final snapshot when save points exist; a power cut or `kill -9` does not. RDB in exchange gives a compact file to copy for backups and the fastest restart.
- **Everysec loses about one second:** with `appendonly yes`, every write command is appended to the AOF. With `appendfsync everysec`, the default policy, a background thread calls fsync once a second, so a power cut loses about 1 s: 1000 writes here. The source lets a write wait up to 2 s while a slow fsync is still running, so on a busy disk the loss can be close to 2 s; this model counts 1 s.
- **Always syncs before the reply:** with `appendfsync always`, Valkey writes and fsyncs the AOF before it sends the replies, so no acknowledged write is lost. The docs call it very slow in practice. Commands from many clients in one pass of the event loop share one write and one fsync (group commit). This model counts the worst case, one fsync per write: 1000 fsyncs a second.
- **No leaves the flush to the kernel:** with `appendfsync no`, Valkey writes to the kernel and never asks for an fsync. The docs say Linux normally flushes about every 30 seconds, so a power cut can lose 30 s, 30000 writes here. If only the Valkey process dies and the operating system keeps running, the data in the page cache still reaches the disk; valkey.conf says the AOF then loses at most a single write.
- **The AOF wins at restart:** with both on, Valkey loads the AOF at restart, because it is the more complete history, and does not read dump.rdb. With `aof-use-rdb-preamble yes`, the default, the AOF base file is in RDB format, so a restart loads it like a snapshot and then replays the commands written since the last rewrite: here 3.6 million commands, 48 s against 30 s for RDB alone. Turning on AOF by editing valkey.conf and restarting starts the server empty; switch with `CONFIG SET appendonly yes` on the live server.

## Try it

1. Press play at the defaults: RDB snapshots only, 1000 writes a second, then a power cut. **Writes lost on power loss** reads 60000.
2. Set **Persistence** to AOF only. The AOF is synced every second, so **Writes lost on power loss** reads 1000 and **Restart time** 48 s.
3. Set **appendfsync** to always. **Writes lost on power loss** reads 0, and **AOF fsyncs a second** rises to 1000.
4. Set **Persistence** to RDB and AOF and **appendfsync** to no. The AOF is loaded, so **Writes lost on power loss** reads 30000.

## Sources

- [Persistence (Valkey documentation)](https://valkey.io/topics/persistence/): RDB and AOF advantages and disadvantages; save points; appendfsync always, everysec and no; Linux flushing about every 30 seconds; the AOF used at restart when both are enabled; switching to AOF with CONFIG SET; backing up RDB and AOF files
- [valkey.conf (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/valkey.conf): the default save points 3600 1, 300 100, 60 10000; stop-writes-on-bgsave-error yes; appendonly no; appendfsync everysec; aof-use-rdb-preamble yes; the warning about changing appendonly in the file and restarting
- [src/server.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/server.c): serverCron's save point check; loadDataFromDisk loads the AOF when appendonly is on, otherwise dump.rdb; the final RDB snapshot on shutdown
- [src/aof.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/aof.c): flushAppendOnlyFile postpones an everysec write up to 2000 ms while a background fsync runs; the empty base file created at start when no AOF exists
- [A survival guide for SREs to working with Redis at GitLab (GitLab runbooks)](https://runbooks.gitlab.com/redis/redis-survival-guide-for-sres/): GitLab.com's Redis instances and the persistence each one uses
- [Redis RDB Snapshots (GitLab runbooks)](https://runbooks.gitlab.com/redis/redis-rdb-snapshots/): snapshots taken on secondaries by the gitlab-redis-backup cookbook rather than with save
