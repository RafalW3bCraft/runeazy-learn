## Overview

Expiration defines when a key should stop being returned, while memory reclamation decides when its storage is removed. These can happen at different moments. A key being physically present does not give a client permission to read an expired value.

## How it works

- **Logical expiry and reclamation:** Lazy expiry checks the accessed key and can remove it during a read path. Active expiry inspects expiration metadata under a work budget to reclaim keys that may never be read again. The example fixes time and visit order, rather than reproducing the engine sampling, timing and replica-specific behavior.
- **Worked example:** At logical time six, keys a and b expired at two and four while c expires at ten. Without a visit, two expired entries remain allocated. Reading a deletes it lazily; an active pass through all three removes both expired entries. Access must enforce logical expiry even before reclamation.
- **Operational decisions:** Separate expires, evictions and memory pressure in metrics. Large groups of similarly timed expirations can increase maintenance and refill work, so stagger application TTLs where appropriate. Validate TTL semantics and clock assumptions on the target deployment, and never use a delayed physical deletion as an authentication grace period.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
logical time=6
a expires=2, b expires=4, c expires=10
GET a: nil and lazy removal
active visits [a,b,c]: remove expired a and b
c remains live
```

## Try it

1. Press play at the defaults. With Read expired key a = Off, Keys inspected by active cleanup = 0, the Expired entries retained reading is 2.
2. Read expired key a without an active scan. With Read expired key a = On, Keys inspected by active cleanup = 0, the Expired entries retained reading is 1.
3. Visit all three keys in active cleanup. With Read expired key a = Off, Keys inspected by active cleanup = 3, the Expired entries retained reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/expire.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/expire.c)
