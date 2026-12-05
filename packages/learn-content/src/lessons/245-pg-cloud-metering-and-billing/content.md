## Overview

A managed database business must turn resource observations into auditable usage. Storage, CPU time, I/O and backups have different units and pricing rules. Keep the measurement record separate from the commercial rate policy so customers can understand and dispute a charge.

## How it works

- **Mechanism:** Integrate allocated storage over time to obtain GiB-hours. Each interval contributes its quantity multiplied by its duration; changes require separate intervals. The experiment holds one allocation constant per hour, so the accumulated result can be checked directly without inventing a cloud-provider price.
- **Worked example:** Ten allocated GiB observed for four hours produces forty GiB-hours. CPU time, I/O and backup storage require separate meters and rate policies. The example accumulates one unit without inventing a currency price or combining incompatible units.
- **Operational decisions:** Attach tenant, resource, interval and deduplication identity to usage records. Handle late samples, retries, allocation changes and the distinction between allocated and actually used space. Reconcile the invoice to immutable usage evidence and versioned rates; a monitoring counter alone is not a complete billing ledger.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The example accumulates one unit without inventing a currency price or combining incompatible units. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "resource": "db-42", "tenant": "A", "intervalHours": 4, "allocatedGiB": 10, "quantity": 40, "unit": "GiB-hour" }
```

## Try it

1. Press play at the defaults. With Allocated storage GiB = 10, Measured hours = 4, the Storage GiB-hours reading is 40.
2. Measure only two hours. With Allocated storage GiB = 10, Measured hours = 2, the Storage GiB-hours reading is 20.
3. Allocate twenty GiB for four hours. With Allocated storage GiB = 20, Measured hours = 4, the Storage GiB-hours reading is 80.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The example accumulates one unit without inventing a currency price or combining incompatible units. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 27.2. The Cumulative Statistics System](https://www.postgresql.org/docs/17/monitoring-stats.html)
