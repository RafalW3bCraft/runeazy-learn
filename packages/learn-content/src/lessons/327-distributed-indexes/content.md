## Overview

A sharded database splits a table by one key, so a query on any other column has to find its rows some other way. Vitess, the MySQL sharding system that started at YouTube, shows both answers. The `customer` table is sharded by `customer_id` and every shard's MySQL has a local index on `email`. Looking a customer up by email without the sharding key makes VTGate ask all 8 shards; a lookup vindex, a global index from email to keyspace_id, cuts that to one lookup and one shard.

## How it works

- **A local index lives on every shard:** each shard's MySQL keeps `KEY idx_email (email)` for its own rows only. `SELECT * FROM customer WHERE email = 'ana@shop.io'` has no customer_id, so VTGate cannot tell which shard holds the row and sends the query to all 8; each answers quickly from its local index, 7 of them with nothing. `vexplain plan` shows the route as `Scatter`.
- **A global index is partitioned by the indexed column:** a `consistent_lookup_unique` vindex on email is backed by a lookup table with one row per email holding the customer's keyspace_id. VTGate reads that row first, then routes the query to the one shard that owns the keyspace_id: customer 4217 hashes to `551de109551cfcdb`, key range 40-60 at 8 shards. Shards queried drop from 8 to 1.
- **Writes pay for the global index:** every insert now writes two rows, the lookup row and the customer row, usually on different MySQL servers. Vitess avoids a distributed transaction by ordering the work: lookup rows are created first in a separate transaction and removed last, so the lookup may hold an orphan row but never misses a real one, and an insert that meets an orphan checks the owner table before reusing it.
- **A scatter grows with the shard count:** without the lookup, every email lookup is one query per shard. At 2,000 lookups a second and 8 shards that is 16,000 MySQL queries a second, 14,000 of them empty, and each answer waits for the slowest shard. Doubling the shards for capacity doubles this load instead of halving it.

## Try it

1. Press play at the defaults: 8 shards, **Lookup vindex** off. Every lookup by email goes from VTGate to every shard, the home shard returns the row and the others return nothing. **Shards queried** reads 8.
2. Set **Shard count** to 16 and keep **Lookup vindex** off. **Shards queried** reads 16 and **Empty answers** reads 15.
3. Set **Lookup vindex** to On and **Shard count** to 8. **Shards queried** reads 1, **Lookups** reads 1 and **Writes per insert** reads 2.

## Sources

- [Vindexes (Vitess docs v24.0)](https://vitess.io/docs/reference/features/vindexes/): shards cover keyspace_id ranges; hash is a DES null-key hash; lookup vindexes are MySQL tables from column value to keyspace_id; owned and consistent lookups use pre, normal and post sessions instead of 2PC; queries with no usable vindex go to all shards
- [Unique Lookup Vindexes (Vitess docs v24.0)](https://vitess.io/docs/user-guides/vschema-guide/unique-lookup/): consistent_lookup_unique yields at most one keyspace_id; the lookup table can live in any keyspace, in the example an unsharded one
- [Achieving data consistency with the consistent lookup Vindex, Harshit Gangal and Deepthi Sigireddi, PlanetScale (2024-04-29)](https://planetscale.com/blog/vitess-consistent-lookup-vindex): lookup rows inserted before and deleted after the owner row; orphans possible but query results stay consistent; an insert meeting an orphan checks the owner table and repoints it
- [VTGate (Vitess docs v24.0)](https://vitess.io/docs/concepts/vtgate/): VTGate routes queries to the right vttablets; applications connect to it as if it were a MySQL server
- [Shard (Vitess docs v24.0)](https://vitess.io/docs/concepts/shard/): shards named by hex key ranges such as -80 and 80-; resharding splits or merges them
- [Analyzing a SQL statement using VEXPLAIN (Vitess docs v24.0)](https://vitess.io/docs/user-guides/sql/vexplain/): vexplain PLAN output with a Route of Variant Scatter
- [Cloud Native Computing Foundation Announces Vitess Graduation (2019-11-05)](https://www.cncf.io/announcements/2019/11/05/cloud-native-computing-foundation-announces-vitess-graduation/): created at YouTube in 2010; CNCF graduated project
- [Vitess source: go/vt/vtgate/vindexes/hash.go (main, read 2026-12-04)](https://github.com/vitessio/vitess/blob/main/go/vt/vtgate/vindexes/hash.go): DES with an 8-byte zero key over the big-endian id; recomputed for 4217 as 551de109551cfcdb
