## Overview

An app server keeps nothing between requests, and its memory is wiped every time it restarts. Anything that must last (customers, orders, products) goes into a **database**: a separate program that keeps data safe on disk and lets every server read and change the same data.

Databases come in kinds. A **relational** (SQL) database such as **PostgreSQL** keeps rows in tables. The other kinds are grouped under the name **NoSQL**: a **document** database such as **MongoDB** stores whole JSON-like documents, and a **key-value** store such as **Redis** stores one value per key.

No kind is the best one. Each is good at one shape of question and poor at another. So choose by the questions the app must ask of its data and the guarantees it needs, not by fashion. Here one shop uses all three.

## How it works

- **Tables and schema:** a relational database keeps data in tables. Every row of a table has the same columns, and the schema fixes their names and types in advance, so a row that does not fit is refused.
- **Keys and joins:** every row has a key. Another table refers to it by that key (an order holds `customer_id = 7`), and a **join** combines the two tables in one query. Nothing is stored twice.
- **Transactions:** several changes grouped so that all of them happen or none do. Taking an item out of stock and saving the order must not come apart, even when two customers buy at the same moment or the server crashes halfway.
- **Documents:** a document database stores one record as a whole document, with lists and objects inside it and no fixed shape (MongoDB can enforce one with schema validation), so the common read needs no join. The cost: the same data is copied into many documents, and a change across several documents is not all-or-nothing unless you ask for a transaction. Sometimes a copy is what you want: an order should keep the address it was shipped to.
- **Key-value:** `SET` a value under a key, `GET` it back by that key. It is very fast and very simple, and it finds a value only by its key: any other way in is an extra key the app keeps itself, or an add-on index such as Redis Search (built into Redis 8). Redis holds its data in memory and can save it to disk (RDB snapshots, an AOF log), but it is rarely the system of record.
- **Other kinds:** wide-column stores such as Cassandra spread very large tables over many machines and suit heavy writes that are read back by a known key. Search engines, graph databases and time-series databases are each built for one more shape of question.
- **Indexes:** an index is a sorted lookup structure the database keeps beside a table, like the index at the back of a book. Without one, a query has to read every row to find the few it wants. Every index also slows each write a little, so index the columns queries filter and join on, not every column.

## Real world

Most products start with one relational database, usually PostgreSQL or MySQL, and it carries them a long way. Other stores are added when a specific job calls for one: Redis for sessions and caching, a document store for records that are read whole and differ in shape, a search engine for text search. Every extra store is one more thing to run, to back up and to keep in step with the rest.

The line between the kinds is less sharp than the names suggest. PostgreSQL can store JSON documents in a `jsonb` column, and MongoDB supports transactions across several documents. When one database machine is no longer enough, the next steps are to copy it and to split it: the topics Database Replication and Sharding.

## Try it

1. Press play and watch each kind of request go to the store that fits it. Product pages go to **MONGODB**, carts to **REDIS**, and pink orders and the **SHOP OWNER**'s reports to **POSTGRESQL**. Every request needs one query, so **Queries per request** stays at 1. The times shown are a simple model, not measurements.
2. Set **Product pages read from** to **PostgreSQL**. The catalogue is now three tables, so each product page sends three queries to **POSTGRESQL**, for the product, its options and its reviews: one yellow, two orange. **Product page** shows 3 queries · 6 ms, and **Queries per request** and **Database time per request** both climb. Set it back to **MongoDB**.
3. Set **Sales report runs on** to **MongoDB** and **Requests that are reports** to 30%. With no join, each report now fetches the orders from **MONGODB**, then sends five orange lookups, one per order, to find its customer. **Sales report** shows 6 queries · 13 ms and **Queries per request** climbs to about 2.5, and jumps around as reports come and go. With 1,000 orders in the report it would be 1,001 queries. Set **Sales report runs on** back to **PostgreSQL** and **Requests that are reports** back to 10%.
4. Click **POSTGRESQL** and press **Simulate failure**. Orders and reports flash red at the database, **Failed / s** climbs and **Sales report** says it fails. Product pages and carts still work, because they live in other stores: the shop can be browsed, but nothing can be bought. Press **Bring back online**.
5. Now fail **REDIS** instead. Cart requests flash red and are counted in **Failed / s**, while product pages, orders and reports carry on. Three stores are three things that can break, but they break one at a time.

## Sources

- [Building and scaling Notion's data lake (July 1, 2024)](https://www.notion.com/blog/building-and-scaling-notions-data-lake): 20 billion block rows at the start of 2021, more than 200 billion by 2024, doubling every 6 to 12 months; data lake built in 2022 with Debezium, one Kafka topic per Postgres table, Apache Hudi, S3 and Spark; lag of minutes, up to two hours; 90% of upserts are updates
- [The data model behind Notion's flexibility (May 18, 2021)](https://www.notion.com/blog/data-model-behind-notion): block attributes (UUID v4 id, type, properties, content, parent), loadPageChunk, /saveTransactions, transactions committed or rejected as a group, MessageStore over a long-lived WebSocket, syncRecordValues, RecordCache and TransactionQueue
- [Herding elephants: Lessons learned from sharding Postgres at Notion (October 6, 2021)](https://www.notion.com/blog/sharding-postgres-at-notion): one Postgres database served Notion for five years; 480 logical shards
- [Redis 8.0 (redis.io)](https://redis.io/docs/latest/develop/whats-new/8-0/): Redis Search and the former modules built into Redis Open Source 8
- [Redis persistence (redis.io)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/): RDB snapshots and the AOF log
- [redis/src/dict.c at 8.4.0](https://github.com/redis/redis/blob/8.4.0/src/dict.c) and [redis.conf at 8.4.0](https://github.com/redis/redis/blob/8.4.0/redis.conf): incremental rehash (n*10 empty buckets), grow at 1 key per bucket or 4 while a child runs, activerehashing yes by default, 1 ms every 100 ms
- [PostgreSQL 19: 19.4. Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html): work_mem default 4MB, hash_mem_multiplier default 2.0
- [PostgreSQL 19: 8.14. JSON Types](https://www.postgresql.org/docs/current/datatype-json.html): json and jsonb types
- [MongoDB Limits and Thresholds](https://www.mongodb.com/docs/manual/reference/limits/): 16 mebibyte BSON document limit and its reason, GridFS
- [MongoDB Transactions](https://www.mongodb.com/docs/manual/core/transactions/): single-document operations are atomic; multi-document ACID transactions
- [MongoDB Schema Validation](https://www.mongodb.com/docs/manual/core/schema-validation/): flexible schema by default, optional validation rules
