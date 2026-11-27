## Overview

A Bloom filter answers "could this key be here?" from a small bit array in memory. A "no" is always right, so the expensive lookup is skipped; a "maybe" can be wrong and must be checked. Cassandra, RocksDB and HBase keep one per file on disk so that reads for keys a file does not hold never touch the disk.

## How it works

- **Writing and reading:** Writing a key hashes it with k hash functions and sets those k bits to 1; the key itself is not stored. Reading hashes the key the same way and checks the same k bits. A stored key always finds its own bits set, so a Bloom filter never says "no" to a key that is there.
- **False positives:** Keys share bits. A key that was never written can find all k of its bits already set by other keys, and the filter says "maybe" when the answer is no. The read then goes to disk and finds nothing: a wasted read, never a wrong answer.
- **Sizing the filter:** The false-positive rate depends on bits per stored key and k. About 10 bits per key with k = 7 gives roughly 1 false positive in 100; each further 5 bits per key cuts that about tenfold. Too few bits and the array fills with ones: with 2 bits per key, 25 of 32 absent keys pass in this example. Cassandra sets the rate per table with `bloom_filter_fp_chance`; RocksDB with bits per key.
- **What no and maybe mean:** One zero bit proves the key was never written, so the disk read is skipped. All ones means maybe, so check. Bits cannot be cleared on delete, because other keys share them; storage engines write a tombstone and build fresh filters when files are compacted. Counting Bloom filters and cuckoo filters support deletes at the cost of more memory.

## Try it

1. Press play at the defaults: 16 bits, k = 3, 8 keys stored. Most reads for absent keys end as wasted reads at the data file: **False positives** reads 25 and **Bits set** 14 / 16.
2. Set **Filter bits** to 64. Most absent keys now get "no: skip disk" straight from the filter. **False positives** drops to 0; **Bits set** is 19 / 64.
3. Keep 64 bits and set **Keys stored** to 16. **Bits set** climbs to 35 / 64 and **False positives** rises to 4.

## Sources

- [Apache Cassandra: Bloom filters](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html)
- [RocksDB wiki: RocksDB Bloom filter](https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter)
- [Bloom, 1970: Space/time trade-offs in hash coding with allowable errors](https://dl.acm.org/doi/10.1145/362686.362692)
