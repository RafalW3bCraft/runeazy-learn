## Overview

A distributed lock implemented with an expiring key is a lease with a time boundary. Ownership can change while a former holder pauses. The release operation must recognize its owner, and the protected resource may need a separate defense against stale work.

## How it works

- **Ownership and release:** Acquire with an operation-specific token and an expiry, then release only when the stored token still matches. A stale unconditional delete can remove a lease acquired by a successor after expiry. A token comparison prevents that release error, but does not by itself stop an expired holder from later writing to another system.
- **Worked example:** A lease expires and B obtains the key with token-B. A stale release comparing token-A cannot delete B lease; an unconditional DEL can. The owner token protects release, while fencing or resource-side validation is still needed against stale work after lease expiry.
- **Operational decisions:** Define clock, failure and pause assumptions before choosing a locking design. Use fencing tokens or resource-side version checks where stale writers can damage state. A single-instance lease, replicated failover and multi-node algorithms have different guarantees; do not present SET NX PX as a general linearizable lock across every failure.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
SET resource:lease token-A NX PX 30000
# Release atomically: compare GET with token-A, then DEL only on match.
# The downstream resource must also reject stale ownership when needed.
```

## Try it

1. Press play at the defaults. With Compare owner token before release = On, B acquired after A expired = On, the Successor leases retained reading is 1.
2. Let stale A release with unconditional DEL. With Compare owner token before release = Off, B acquired after A expired = On, the Successor leases retained reading is 0.
3. Use safe release when no successor acquired. With Compare owner token before release = On, B acquired after A expired = Off, the Successor leases retained reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: SET](https://valkey.io/commands/set/)
