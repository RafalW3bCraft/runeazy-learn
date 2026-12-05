## Overview

A B-tree index organizes ordered keys into pages connected through a hierarchy. A lookup follows separator ranges from the root toward a leaf. This avoids visiting every leaf for a selective key search, while still requiring heap visibility checks in many plans.

## How it works

- **Mechanism:** Internal pages direct a search to a child range and leaf pages contain indexed entries. Page splits keep the structure searchable as it grows. The teaching tree has at most four children per internal page and a configurable number of keys per leaf, so its visited-page count comes from an actual bounded tree traversal.
- **Worked example:** Sorted keys are grouped into leaves and each internal page has at most four children. A lookup for the middle key visits one page per level. Thirty-two keys with four per leaf need three levels in this bounded tree.
- **Operational decisions:** Index column order, selectivity and ordering requirements influence whether a tree is useful to a query. Extra indexes increase write and maintenance cost. Real PostgreSQL B-trees have sibling links, concurrent split handling, deduplication and page layout rules absent from this small static example; tree height is not a measured query runtime.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Thirty-two keys with four per leaf need three levels in this bounded tree. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
CREATE INDEX stock_qty_idx ON stock(qty);
EXPLAIN SELECT * FROM stock WHERE qty = 5;
```

## Try it

1. Press play at the defaults. With Indexed keys = 32, Keys per leaf page = 4, the Index pages visited reading is 3.
2. Fit sixteen keys in each leaf. With Indexed keys = 32, Keys per leaf page = 16, the Index pages visited reading is 2.
3. Index 128 keys with four keys per leaf. With Indexed keys = 128, Keys per leaf page = 4, the Index pages visited reading is 4.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Thirty-two keys with four per leaf need three levels in this bounded tree. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 64.1. B-Tree Indexes](https://www.postgresql.org/docs/17/btree.html)
