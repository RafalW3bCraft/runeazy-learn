## Overview

A key with a TTL stops being readable the moment its time passes, but its memory is freed only when Valkey deletes it. That happens in two ways: lazily, when a command touches the key, and actively, in a background cycle that scans the keys with a TTL. Here a Valkey 9.2.2 primary holds 10000000 keys with a TTL in db 0 and a replica follows it. You choose how many keys expire each second, `active-expire-effort`, and whether clients read random keys. The 0.5 µs cost of checking one key, the 100 bytes an expired key holds, the 200000 reads a second and the steady state are this example's.

## How it works

- **A read deletes an expired key:** every lookup first checks the key's expire time. On a primary an expired key is deleted right there, the command sees no key, and the deletion is sent to replicas and the AOF as `DEL`, or `UNLINK` with `lazyfree-lazy-expire yes`, the default since Valkey 8.0. A key that nobody reads again is never deleted this way: with 200000 random reads a second here, 2.5% of the keys with a TTL stay expired in memory.
- **The slow cycle scans keys with a TTL:** the active expire cycle runs from the server cron `hz` times a second, 10 by default, so a slow cycle starts every 100 ms. It walks the table of keys with a TTL with a scan cursor, so the next cycle goes on where the last stopped, and checks 20 keys per loop at effort 1, deleting each one that has expired. Older Redis documentation describes random sampling; the Valkey 9.2.2 source scans in order.
- **It repeats while over 10 percent expired:** after each loop the cycle looks at the share of the keys it checked that were expired. Over 10% at effort 1, it loops again; at or under, it stops. So at a steady state about 10% of the keys with a TTL are expired and still in memory, here 1000000 keys and 100 MB, whatever the expiry rate, as long as the CPU budget is enough. INFO shows a running estimate as `expired_stale_perc`.
- **A time budget caps the cycle:** a slow cycle may use 25% of its 100 ms, 25 ms, and checks the clock every 16 loops; when it runs out, it counts `expired_time_cap_reached_count`. Then fast cycles of up to 1000 µs run between event loop iterations, at most one start every 2000 µs. With 500000 keys expiring a second the budget runs out every time, the share climbs to 40% and 4000000 expired keys hold 400 MB, at 62.5% of the CPU in this example.
- **Effort trades CPU for memory:** `active-expire-effort`, 1 to 10 and 1 by default, raises the keys per loop by 5, the slow cycle's share by 2 points and the fast cycle by 250 µs per step, and lowers the accepted stale share by 1 point. At 10 the cycle repeats until only 1% is expired: 100000 keys instead of 1000000, but 10 times the keys checked, 25% of the CPU here, and slow cycles up to 25 ms long.
- **Replicas wait for the primary:** replicas do not run the active cycle and do not delete expired keys on access: they wait for the primary's `DEL`, so the primary alone decides. A replica still answers as if the key were gone, which older Redis did not: Grab's read replicas once served expired keys. A replica holds the same expired keys in memory as its primary until those deletions arrive.

## Try it

1. Press play at the defaults: 5000 keys expire a second, effort 1, no reads. **Expired keys in memory** reads 1000000.
2. Set **active-expire-effort** to 10. The cycle repeats until 1% is expired. **Expired keys in memory** reads 100000.
3. Set the effort back to 1 and turn on **Random reads**. Reads find most expired keys first. **Expired keys in memory** reads 249750.
4. Turn reads off and set **Expiring keys** to a flood, 500000 a second. **Expired keys in memory** reads 4000000.

## Sources

- [src/expire.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/expire.c): activeExpireCycle and activeExpireCycleJob; ACTIVE_EXPIRE_CYCLE_KEYS_PER_LOOP 20, ACTIVE_EXPIRE_CYCLE_FAST_DURATION 1000, ACTIVE_EXPIRE_CYCLE_SLOW_TIME_PERC 25, ACTIVE_EXPIRE_CYCLE_ACCEPTABLE_STALE 10 and the effort formulas; the kvstoreScan cursor over db->expires; the repeat rule; the time check every 16 loops; expired_time_cap_reached_count; the fast cycle start rule; the 5% running stale estimate
- [src/db.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/db.c): expireIfNeeded deletes expired keys on a primary and reports them as expired on a replica; deleteExpiredKeyAndPropagate uses lazyfree-lazy-expire and counts expired_keys
- [src/server.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/server.c): databasesCron runs the slow cycle on a primary, beforeSleep the fast cycle; INFO fields expired_stale_perc, expired_time_cap_reached_count and expire_cycle_cpu_milliseconds
- [valkey.conf (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/valkey.conf) and [src/config.c](https://github.com/valkey-io/valkey/blob/9.2.2/src/config.c): active-expire-effort 1, from 1 to 10; hz 10, from 1 to 500; lazy freeing on by default since Valkey 8.0
- [EXPIRE (Valkey docs)](https://valkey.io/commands/expire/): how Valkey reclaims expired keys, on access and with the slow and fast cycles; the effort formulas; how expires are handled in the replication link and AOF file
- [INFO (Valkey docs)](https://valkey.io/commands/info/): expired_keys, expired_stale_perc, expired_time_cap_reached_count, expire_cycle_cpu_milliseconds and the keyspace line
- [A Key Expired in Redis, You Won't Believe What Happened Next (Grab Engineering, 2017)](https://engineering.grab.com/a-key-expired-in-redis-you-wont-believe-what-happened-next): Grab's Unicorn API cache on Redis 2.x read replicas serving expired keys
