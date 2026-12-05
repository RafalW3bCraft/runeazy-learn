## Overview

A shared session store lets several application servers resolve the same session identifier. It reduces dependence on one application process, but it does not supply the application authentication policy automatically. Session expiry and credential validation must both be correct.

## How it works

- **Expiry and authentication:** An authenticated, unpredictable identifier resolves to stored session state with an expiry. After the key expires, every application server must treat that lookup as missing rather than reconstructing an authenticated session from a stale local assumption. Sliding expiration is an explicit policy, not an unavoidable effect of GET.
- **Worked example:** The trusted session identifier points to a key expiring at time thirty. A lookup at time ten can use it, while a lookup at forty cannot. An identifier failing authentication is rejected even when the stored key is still live.
- **Operational decisions:** Use secure cookie settings, rotate identifiers when privilege changes, and define logout and revocation behavior. Keep secrets and sensitive session data scoped appropriately. Decide how cache eviction, restart and failover affect users: a cache used for authentication state needs stronger operational planning than a disposable derived-value cache.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
SET session:opaque-id "user=7;role=learner" EX 30
GET session:opaque-id
DEL session:opaque-id
# The application validates the identifier and cookie policy separately.
```

## Try it

1. Press play at the defaults. With Lookup time = 10 s, Identifier passes authentication checks = On, the Usable sessions reading is 1.
2. Read after the thirty-second expiry. With Lookup time = 40 s, Identifier passes authentication checks = On, the Usable sessions reading is 0.
3. Use an unauthenticated identifier before expiry. With Lookup time = 10 s, Identifier passes authentication checks = Off, the Usable sessions reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: SET](https://valkey.io/commands/set/)
