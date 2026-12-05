## Overview

A maxmemory policy decides what happens when memory-growing work needs space. Some policies choose among all keys, some only among expiring keys, and noeviction rejects relevant writes. Choosing a policy changes the service contract experienced by callers.

## How it works

- **Victim eligibility:** Victim eligibility comes before victim ranking. A volatile policy cannot reclaim a key without the required expiration metadata, even if another resident looks expendable to the application. The example admits one new entry only if its selected policy has an eligible victim; its allkeys example uses exact example recency rather than the server sampling algorithm.
- **Worked example:** A two-entry cache contains a and b when c needs space. The allkeys example can evict an old resident. volatile-ttl has no candidate when neither key expires, but can remove b once it has an expiry. noeviction rejects a memory-growing write instead of selecting a victim.
- **Operational decisions:** Align eviction with whether stored values are rebuildable, monitor eviction and write-error rates, and reserve process headroom beyond the memory setting. Do not use an eviction policy as a substitute for durability planning. Expiration selects time-based validity, while eviction responds to resource pressure.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
CONFIG GET maxmemory
CONFIG GET maxmemory-policy
# Policy examples: allkeys-lru, volatile-ttl, noeviction.
# Configuration changes require the intended operator permissions.
```

## Try it

1. Press play at the defaults. With Memory policy = allkeys-lru, Resident b has an expiry = Off, the Admitted new values reading is 1.
2. Use volatile-ttl without expiring residents. With Memory policy = volatile-ttl, Resident b has an expiry = Off, the Admitted new values reading is 0.
3. Give b an expiry with volatile-ttl. With Memory policy = volatile-ttl, Resident b has an expiry = On, the Admitted new values reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Key eviction](https://valkey.io/topics/lru-cache/)
