## Overview

A Bloom filter answers "could this key be here?" from a small bit array in memory. A "no" is always right, so the expensive lookup is skipped; a "maybe" can be wrong and must be checked. Cassandra, RocksDB and HBase keep one per file on disk so that reads for keys a file does not hold never touch the disk.

## How it works

- **Writing and reading:** Writing a key hashes it with k hash functions and sets those k bits to 1; the key itself is not stored. Reading hashes the key the same way and checks the same k bits. A stored key always finds its own bits set, so a Bloom filter never says "no" to a key that is there.
- **False positives:** Keys share bits. A key that was never written can find all k of its bits already set by other keys, and the filter says "maybe" when the answer is no. The read then goes to disk and finds nothing: a wasted read, never a wrong answer.
- **Sizing the filter:** The false-positive rate depends on bits per stored key and k. About 10 bits per key with k = 7 gives roughly 1 false positive in 100; each further 5 bits per key cuts that about tenfold. Too few bits and the array fills with ones: with 2 bits per key, 25 of 32 absent keys pass in this example. Cassandra sets the rate per table with `bloom_filter_fp_chance`; RocksDB with bits per key.
- **What no and maybe mean:** One zero bit proves the key was never written, so the disk read is skipped. All ones means maybe, so check. Bits cannot be cleared on delete, because other keys share them; storage engines write a tombstone and build fresh filters when files are compacted. Counting Bloom filters support deletes at 3 to 4 times the memory; cuckoo filters support deletes and, at low false-positive rates, can use less space than a Bloom filter.

## Try it

1. Press play at the defaults: 16 bits, k = 3, 8 keys stored. Most reads for absent keys end as wasted reads at the data file: **False positives** reads 25 and **Bits set** 14 / 16.
2. Set **Filter bits** to 64. Most absent keys now get "no: skip disk" straight from the filter. **False positives** drops to 0; **Bits set** is 19 / 64.
3. Keep 64 bits and set **Keys stored** to 16. **Bits set** climbs to 35 / 64 and **False positives** rises to 4.

## Sources

- [Bloom Filters | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html): a filter per SSTable, stored in RAM off-heap and persisted as the SSTable's Filter component; bloom_filter_fp_chance per table (default 0.01, 0.1 with LeveledCompactionStrategy), more accuracy costs more RAM, a higher value is fine for rarely read tables; existing SSTables change only when compacted or rewritten
- [tablestats | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/nodetool/tablestats.html): bloom_filter_false_positives, bloom_filter_false_ratio and bloom_filter_space_used per table
- [RocksDB Bloom Filter](https://github.com/facebook/rocksdb/wiki/RocksDB-Bloom-Filter): every new SST file contains a filter; bits_per_key, with 4.9, 9.9 and 15.5 bits per key giving 10%, 1% and 0.1% false positives
- [Apache HBase Reference Guide: Bloom Filters](https://hbase.apache.org/book.html): Bloom filters stored in each HFile's metadata limit a Get to the StoreFiles likely to hold the row
- [Bloom filter - Wikipedia](https://en.wikipedia.org/wiki/Bloom_filter): fewer than 10 bits per element for 1% false positives, about 4.8 more bits per element for each tenfold cut, optimal k = (m/n) ln 2, false-positive approximation (1 - e^(-kn/m))^k; counting filters support delete with 3 to 4 times the space; Bloom's 1970 CACM paper "Space/Time Trade-offs in Hash Coding with Allowable Errors"
- [Cuckoo Filter: Practically Better Than Bloom (CoNEXT 2014)](https://www.cs.cmu.edu/~dga/papers/cuckoo-conext2014.pdf): cuckoo filters support deletion, and for moderately low false-positive rates use less space than space-optimized Bloom filters
