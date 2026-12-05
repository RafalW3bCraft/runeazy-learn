## Overview

A database platform needs both fleet visibility and tenant-level evidence. An aggregate healthy chart can hide one customer having repeated failures. Metrics must retain useful labels without exposing another tenant data or producing unbounded label cardinality.

## How it works

- **Mechanism:** Compute error rate from errors and requests over the same time window and population. Summing numerator and denominator gives the correct combined rate, while averaging arbitrary percentages can mislead. This example contrasts one tenant error rate with a combined population containing another healthy tenant.
- **Worked example:** Tenant A has four observed requests with two failures; tenant B has four successes. A error rate is fifty percent, while combining the tenants yields twenty-five percent. Counts, observation window and tenant labels must describe the same samples.
- **Operational decisions:** Keep per-database latency, connection pressure, replication progress, storage and backup freshness alongside fleet trends. Route alerts to actionable owners and show customers their own samples. Control labels and access, record missing telemetry explicitly, and avoid interpreting a quiet exporter as proof the database is healthy.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Counts, observation window and tenant labels must describe the same samples. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "tenant": "A", "window": "same-observation-window", "requests": 4, "errors": 2, "errorRate": 0.5 }
```

## Try it

1. Press play at the defaults. With Failures among tenant A four requests = 2, Aggregate with healthy tenant B = Off, the Observed error percent reading is 50.
2. Combine both tenants in one aggregate. With Failures among tenant A four requests = 2, Aggregate with healthy tenant B = On, the Observed error percent reading is 25.
3. Inspect A alone with one failed request. With Failures among tenant A four requests = 1, Aggregate with healthy tenant B = Off, the Observed error percent reading is 25.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Counts, observation window and tenant labels must describe the same samples. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 27.2. The Cumulative Statistics System](https://www.postgresql.org/docs/17/monitoring-stats.html)
