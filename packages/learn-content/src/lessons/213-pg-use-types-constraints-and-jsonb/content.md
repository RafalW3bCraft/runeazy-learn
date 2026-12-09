## Overview

A table can refuse bad data no matter which program writes it: a type rejects values that do not parse, and constraints reject rows that break a rule. Here an import job inserts 8 orders, one INSERT each, into an `orders` table with a `props` column for a few loose attributes. 4 rows are good; 4 are bad in different ways. A dashboard then searches `props` through a GIN index. You choose the type of `props`, which constraints the table declares and the GIN operator class. The rows, the customers and the queries are this example's.

## How it works

- **A CHECK lets NULL through:** a check constraint is satisfied when its expression is true or NULL. `CHECK (amount > 0)` refuses -8.00, but for a NULL amount `NULL > 0` is NULL, so the row is stored. A required value needs `NOT NULL` as well, which PostgreSQL tests before the CHECK.
- **UNIQUE and FOREIGN KEY look at other rows:** a CHECK sees only the row being inserted. `UNIQUE (order_ref)` builds a B-tree index and refuses a second A-1002 when the index entry is added; `REFERENCES customers` checks in a trigger that customer 99 exists. By default two NULLs never collide in a UNIQUE column; `NULLS NOT DISTINCT` changes that.
- **jsonb keeps one value per key:** `json` stores the input text exactly: white space, key order and both pairs of a repeated key. `jsonb` stores a parsed binary form with keys sorted, no white space and only the last value of a repeated key. Order A-1002 sent `channel` twice; `->> 'channel'` returns app either way, but json stores 3 pairs and jsonb 2.
- **Only jsonb has containment:** `->` and `->>` work on both types, but containment `@>` and key existence `?` exist only for jsonb, and no GIN operator class accepts json. With a json column the index cannot be built and both dashboard queries fail with operator does not exist.
- **Two GIN operator classes:** the default class `jsonb_ops` makes an index key for every key and every value, so it serves `@>`, `?`, `?|`, `?&`, `@?` and `@@`. `jsonb_path_ops` makes one hash per value, mixing in the keys on its path: half the keys here, and more specific searches, but it cannot answer `?`.
- **Common keys belong in columns:** jsonb stores every key name in every row, and the planner keeps statistics per column, not per key inside a document. Keys that almost every row has, or that queries filter and join on, are better as typed columns with their own constraints; jsonb is for the attributes that really vary.

## Try it

1. Press play at the defaults: props jsonb, a CHECK only, jsonb_path_ops. The NULL amount passes the CHECK. **Bad rows accepted** reads 3 and **Rows stored** 7.
2. Set **Constraints declared** to All four. NOT NULL, UNIQUE and the foreign key refuse the other bad rows. **Bad rows accepted** reads 0 and **Rows rejected** 4.
3. Set **GIN operator class** to jsonb_ops. Now `?` can use the index too. **Queries the index serves** reads 2 of 2 and **GIN keys extracted** 16, twice jsonb_path_ops's 8.
4. Set **props column type** to json. The text is kept as sent, and the index and both queries fail. **Pairs stored for A-1002** reads 3 and **Queries that fail** 2.

## Sources

- [5.5. Constraints (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/ddl-constraints.html): a check constraint is satisfied if the expression is true or the null value; NOT NULL is equivalent to CHECK (column IS NOT NULL) but more efficient; UNIQUE creates a unique B-tree index and treats NULLs as distinct unless NULLS NOT DISTINCT; a foreign key allows only values present in the referenced table
- [8.14. JSON Types (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/datatype-json.html): json keeps an exact copy of the text, including white space, key order and duplicate keys, with the last value operative; jsonb keeps none of these and only the last value of a duplicate key; containment and existence; jsonb_ops and jsonb_path_ops and what each supports
- [9.17. JSON Functions and Operators (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/functions-json.html): -> and ->> for json and jsonb; @>, <@, ?, ?|, ?&, @? and @@ only for jsonb
- [execMain.c, jsonb_util.c and jsonb_gin.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/utils/adt/jsonb_gin.c): ExecConstraints tests NOT NULL before CHECK and treats a NULL CHECK result as a pass; uniqueifyJsonbObject keeps the last value of a repeated key; gin_extract_jsonb emits keys and values, gin_extract_jsonb_path one hash per value
- [When To Avoid JSONB In A PostgreSQL Schema (Heap engineering blog, 2016)](https://www.heap.io/blog/when-to-avoid-jsonb-in-a-postgresql-schema): Heap's experience with planner estimates and table size when common fields live in JSONB
