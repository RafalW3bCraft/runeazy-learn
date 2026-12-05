## Overview

Key names, expiration and iteration belong to the application data model. A cursor scan can inspect a large keyspace incrementally, but it is not a stable snapshot. Keys can appear more than once and a returned key can disappear before its value is read.

## How it works

- **Cursor iteration:** Continue SCAN with the returned cursor until it returns zero. COUNT is a work hint rather than an exact page-size guarantee, and an empty intermediate page does not establish completion. Deduplicate or make processing repeatable when duplicates matter, and handle nil values after expiration or concurrent deletion.
- **Worked example:** Three fixed cursor pages return a,b then b,c then no keys with cursor zero. The repeated b is processed twice without deduplication. If c expires before GET, only two live unique entries remain; SCAN is not a frozen snapshot of values.
- **Operational decisions:** Use scoped key naming and bounded iteration instead of a production-wide blocking KEYS call. Avoid treating a scan as a transactionally complete export during arbitrary concurrent mutation. Test the behavior at TTL boundaries and remember that a missing key and a key with no expiry have different TTL return values.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
SCAN 0 MATCH tenant:7:* COUNT 100
# Repeat with the returned cursor; stop only at cursor 0.
GET tenant:7:session
TTL tenant:7:session
```

## Try it

1. Press play at the defaults. With Deduplicate the returned keys = On, Key c is expired when read = Off, the Processed live entries reading is 3.
2. Process cursor pages without deduplication. With Deduplicate the returned keys = Off, Key c is expired when read = Off, the Processed live entries reading is 4.
3. Deduplicate while c expires before its value read. With Deduplicate the returned keys = On, Key c is expired when read = On, the Processed live entries reading is 2.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: SCAN](https://valkey.io/commands/scan/)
