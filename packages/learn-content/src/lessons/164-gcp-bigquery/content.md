## Overview

BigQuery is a managed analytics warehouse that executes SQL over supported data. Partitioning, clustering and selecting required columns can reduce the data a query needs to examine.

## How it works

- **Request and resource flow:** A query selects tables and columns, applies eligible partition pruning and schedules execution work. The example starts with a total data volume and subtracts the volume eliminated by pruning. The remaining volume estimates scanned data under the assumption that every unpruned byte must be examined.
- **Worked calculation:** The example uses total data gib = 40 and pruned data gib = 8. The displayed scanned gib is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Here total bytes minus pruned bytes estimates bytes scanned. The model covers data volume, while actual billing and latency also depend on pricing mode and execution resources. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses total data gib = 40 and pruned data gib = 8. The displayed scanned gib is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Here total bytes minus pruned bytes estimates bytes scanned. The model covers data volume, while actual billing and latency also depend on pricing mode and execution resources.

## Try it

1. Press play at the defaults and inspect the displayed result. With Total data GiB = 40, Pruned data GiB = 8, the Scanned GiB reading is 32.
2. Double total data gib. The model reports 72.00 for scanned gib.
3. Restore total data gib and double pruned data gib. The model reports 24.00 for scanned gib.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [BigQuery overview (Google Cloud docs)](https://cloud.google.com/bigquery/docs/introduction)
