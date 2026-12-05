## Overview

Patroni coordinates PostgreSQL leadership using an external distributed configuration store and replication state. High availability needs one authorized writer, safe promotion rules and routing that follows the leader. Merely starting a second writable database does not provide a safe failover.

## How it works

- **Mechanism:** A leader lease grants temporary authority. After it expires, an eligible replacement needs DCS authority to promote, while the former leader must stop serving writes or be fenced. The fault switch deliberately models an old node ignoring fencing to expose split brain; that is an injected failure of the safety boundary.
- **Worked example:** The example is evaluated after the old lease expires. A replacement can promote only with DCS authority. An old primary deliberately ignoring fencing can remain writable alongside that replacement, showing a split-brain fault rather than normal Patroni operation.
- **Operational decisions:** Choose replication mode, maximum acceptable data loss and failover eligibility together. Async replication can lose acknowledged writes not present on the promoted standby. Test DCS outages, stale endpoints, watchdog behavior and rejoining a former primary. The model evaluates authority after lease expiry and does not implement Patroni timing or DCS consensus.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. An old primary deliberately ignoring fencing can remain writable alongside that replacement, showing a split-brain fault rather than normal Patroni operation. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
# Review these policies in a tested Patroni deployment:
# synchronous_mode, maximum_lag_on_failover, ttl, loop_wait, retry_timeout
# Endpoint routing must follow the authorized leader.
```

## Try it

1. Press play at the defaults. With DCS majority is available = On, Old primary remains alive = Off, Old primary obeys lease fencing = On, the Writable primaries reading is 1.
2. Lose DCS majority after the old primary is gone. With DCS majority is available = Off, Old primary remains alive = Off, Old primary obeys lease fencing = On, the Writable primaries reading is 0.
3. Restore authority but inject an unfenced old primary. With DCS majority is available = On, Old primary remains alive = On, Old primary obeys lease fencing = Off, the Writable primaries reading is 2.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. An old primary deliberately ignoring fencing can remain writable alongside that replacement, showing a split-brain fault rather than normal Patroni operation. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [Patroni docs: Replication modes](https://patroni.readthedocs.io/en/latest/replication_modes.html)
