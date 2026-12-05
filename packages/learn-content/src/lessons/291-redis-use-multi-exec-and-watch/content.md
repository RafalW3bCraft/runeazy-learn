## Overview

MULTI queues commands for execution together, EXEC runs the queued sequence, and WATCH detects relevant changes before execution. This can protect an application read-modify-write operation. It differs from SQL transactions with automatic rollback of every earlier command after a runtime error.

## How it works

- **Optimistic version checks:** Read a watched key, compute a result and attempt EXEC. A change to the watched state can abort EXEC so the client retries from the read. Without that check, a queued stale SET can overwrite another client update. Some errors are detected while queuing and others during execution, so inspect every response.
- **Worked example:** A reads value zero and prepares to store one. If B changes the watched key before EXEC, the watched transaction aborts. Without WATCH the stale store can execute and lose B update; no abort is not the same as a correct application-level result.
- **Operational decisions:** Retry the complete logical operation with a bounded policy, not just the last EXEC. Keep the watched interval short and understand expiration and connection-scoped watch state. Use the real engine and version to verify edge cases, and avoid promising rollback behavior that the command transaction mechanism does not provide.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
WATCH balance:7
GET balance:7
MULTI
SET balance:7 101
EXEC
# If EXEC aborts, re-read and recompute before retrying.
```

## Try it

1. Press play at the defaults. With Watch the read version = On, B modifies the key before EXEC = On, the Aborted EXEC operations reading is 1.
2. Remove WATCH during the competing write. With Watch the read version = Off, B modifies the key before EXEC = On, the Aborted EXEC operations reading is 0.
3. Keep WATCH without the competing modification. With Watch the read version = On, B modifies the key before EXEC = Off, the Aborted EXEC operations reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Transactions](https://valkey.io/topics/transactions/)
