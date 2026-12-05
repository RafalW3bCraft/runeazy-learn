## Overview

A heap row version carries metadata that helps PostgreSQL decide which transactions can see it. An UPDATE commonly produces a new version rather than overwriting one universal visible row. The tuple header and line pointer connect physical storage with concurrency rules.

## How it works

- **Mechanism:** xmin identifies the inserting transaction; xmax can represent deletion or update state and has additional meanings controlled by flags. A line pointer locates the tuple within its page. Visibility requires transaction status and snapshot membership, so comparing two transaction numbers alone is not the complete PostgreSQL algorithm.
- **Worked example:** The old tuple was inserted by transaction two and replaced by transaction eight. The new version has xmin eight. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example.
- **Operational decisions:** System columns can illustrate version metadata in a disposable database, but application identity should use declared keys rather than ctid. Updates can move tuples and maintenance can change physical locations. The simulation fixes two versions and one updater to isolate the visibility decision without pretending to model multixacts, wraparound or every header flag.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT ctid, xmin, xmax, id, qty FROM stock ORDER BY id;
```

## Try it

1. Press play at the defaults. With Snapshot transaction cutoff = 6, Updater transaction eight committed = On, the Visible version reading is 1.
2. Take a later snapshot after updater commit. With Snapshot transaction cutoff = 10, Updater transaction eight committed = On, the Visible version reading is 2.
3. Keep updater eight uncommitted in the later snapshot. With Snapshot transaction cutoff = 10, Updater transaction eight committed = Off, the Visible version reading is 1.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 65.6. Database Page Layout](https://www.postgresql.org/docs/17/storage-page-layout.html)
