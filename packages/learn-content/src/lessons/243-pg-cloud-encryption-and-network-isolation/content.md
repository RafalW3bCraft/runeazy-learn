## Overview

A managed database needs distinct controls for data in transit, stored data and network reachability. TLS, encrypted volumes and private endpoints cover different boundaries. Enabling all three still leaves authentication, authorization, key access and operational tooling to verify.

## How it works

- **Mechanism:** TLS protects transport when certificate verification and client settings are correct. Storage encryption protects backing media under its key-management assumptions. Network policy restricts who can attempt a connection. The experiment counts independent enabled controls as a checklist; it does not compute a security score or prove cryptographic correctness.
- **Worked example:** The checklist tracks three independent operator controls: transport encryption, backing-storage encryption and restricted network reachability. The count reports configured checks, not a security score or a cryptographic test. Authentication and permissions need separate verification.
- **Operational decisions:** Verify server identity from clients, require the intended connection policy, and rotate certificates and keys through rehearsed workflows. Scope customer access, backup access and operator access separately. A private network path does not by itself authenticate a caller, and encrypted storage does not prevent an authorized SQL session from reading data.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Authentication and permissions need separate verification. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
-- A client connection example with server identity verification:
-- psql 'host=db.example dbname=app sslmode=verify-full sslrootcert=/path/to/ca.crt'
SHOW ssl;
```

## Try it

1. Press play at the defaults. With Require encrypted transport = On, Use encrypted backing storage = On, Restrict network reachability = On, the Enabled controls reading is 3.
2. Disable encrypted transport in the checklist. With Require encrypted transport = Off, Use encrypted backing storage = On, Restrict network reachability = On, the Enabled controls reading is 2.
3. Disable all three illustrated controls. With Require encrypted transport = Off, Use encrypted backing storage = Off, Restrict network reachability = Off, the Enabled controls reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Authentication and permissions need separate verification. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 18.9. Secure TCP/IP Connections with SSL](https://www.postgresql.org/docs/17/ssl-tcp.html)
