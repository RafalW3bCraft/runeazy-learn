## Overview

Valkey does not keep its keys sorted by last use. When memory is over `maxmemory`, it scores a few random keys, keeps the best candidates in a pool of 16 and evicts the top one. This lesson runs the test from the Valkey docs: 1000 keys fill memory, key 1 read longest ago and key 1000 most recently, then a burst writes 500 new keys and each needs one eviction. True LRU would evict keys 1 to 500. You choose `maxmemory-policy`, `maxmemory-samples` and `lfu-decay-time`, and see how close Valkey gets. The key counts and the read after the burst are this example's.

## How it works

- **Sampling instead of sorting:** each key carries one 24-bit field and nothing else for eviction: no list, no sorted index. Before a command that adds data, Valkey checks memory; over `maxmemory` it takes `maxmemory-samples` keys, 5 by default, from a random spot in the hash table and scores them: idle seconds for LRU, 255 minus the counter for LFU. The highest score is the best victim. Here samples are drawn evenly from all keys, a simplification.
- **The pool remembers good candidates:** the scored keys go into a pool of `EVPOOL_SIZE` 16 entries, sorted by score. A key enters only if the pool has room or it beats the worst entry, and the pool is kept between evictions, so a good candidate found once is not thrown away. Valkey evicts the best entry that still exists; an entry for a deleted key is a ghost and skipped. At 5 samples 86% of the 500 evictions are keys true LRU would pick, and the app's reads after the burst hit 93% of the time.
- **More samples cost more CPU:** valkey.conf: 5 is good enough, 10 approximates true LRU very closely but costs more CPU, 3 is faster but not very accurate, 64 is the maximum. Here 10 samples reach 94% for twice the keys looked at, 64 reach 99% for 12.8 times. With 1 sample the pool never holds more than the one key it is about to evict: 39%, exactly what allkeys-random gives, and 113 keys of the burst itself are evicted. `maxmemory-eviction-tenacity 10` limits the time one round may spend evicting.
- **The LRU clock counts seconds:** under an LRU policy the field holds the last access time in seconds, 24 bits, so it wraps after 194 days: a key untouched that long looks recent. Keys read within the same second tie. `OBJECT IDLETIME` shows the seconds; under an LFU policy it returns an error because idle time is not tracked.
- **The LFU counter grows logarithmically:** under an LFU policy the field holds 16 bits of minutes and an 8-bit counter, at most 255. A new key starts at 5. Each access adds one with probability 1 / ((counter - 5) x `lfu-log-factor` + 1), so at the default factor 10 about 100 hits give 10, 1000 give 18 and one million reach 255. `OBJECT FREQ` shows the counter. Here every old key was read once, counter 6, so frequency alone cannot rank them.
- **Decay decides who looks new:** when a key is sampled or read, its counter loses one for every `lfu-decay-time` minutes since it was last checked; the default is 1, and 0 never decays. At 1, the 659 old keys idle more than 5 minutes have decayed to 0 and tie, so LFU matches true LRU on 75%. At 0, every old key keeps 6 and each new key's 5 is the lowest score: the burst evicts 295 of its own keys.

## Try it

1. Press play at the defaults: allkeys-lru with maxmemory-samples 5. **Evicted as true LRU would** reads 86% and **Hit rate after the burst** 93%.
2. Set **maxmemory-samples** to 1. The pool holds one key at a time. **Evicted as true LRU would** reads 39% and **New keys evicted** 113.
3. Set **maxmemory-samples** to 10. **Evicted as true LRU would** reads 94%, and **Sampling work vs default** 2x.
4. Set **maxmemory-policy** to allkeys-lfu, **maxmemory-samples** to 5 and **lfu-decay-time** to 0. **New keys evicted** reads 295.

## Sources

- [Key eviction (Valkey docs)](https://valkey.io/topics/lru-cache/): the eviction policies; memory is checked when a command adds data; the approximated LRU algorithm samples keys and manages a pool of candidates; maxmemory-samples 5; the test that adds 50% more keys; 10 samples very close to true LRU; the Morris counter, decay and the lfu-log-factor table
- [src/evict.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/evict.c): EVPOOL_SIZE 16; evictionPoolPopulate samples maxmemory_samples entries and inserts them sorted by score; performEvictions takes the best existing entry and skips ghosts; random policies do not use the pool; evictionTimeLimitUs from maxmemory-eviction-tenacity
- [src/lrulfu.c (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/src/lrulfu.c): the 24-bit field; LRU seconds wrapping after 194 days; LFU 16 bits of minutes and an 8-bit counter; LFU_INIT_VAL 5; LFULogIncr; LFUDecay subtracts one per lfu-decay-time minutes
- [valkey.conf (Valkey 9.2.2 on GitHub)](https://github.com/valkey-io/valkey/blob/9.2.2/valkey.conf) and [src/config.c](https://github.com/valkey-io/valkey/blob/9.2.2/src/config.c): maxmemory-policy noeviction by default; maxmemory-samples 5, range 1 to 64; maxmemory-eviction-tenacity 10; lfu-log-factor 10; lfu-decay-time 1, 0 for never
- [OBJECT FREQ (Valkey docs)](https://valkey.io/commands/object-freq/) and [INFO (Valkey docs)](https://valkey.io/commands/info/): the logarithmic counter, only under an LFU policy; evicted_keys, keyspace_hits and keyspace_misses
- [Random notes on improving the Redis LRU algorithm (antirez, 2016)](https://antirez.com/news/109): how Redis came to sample 3 and then 5 keys, the pool of 16 added in Redis 3.0, and the LFU counter that Valkey inherited
