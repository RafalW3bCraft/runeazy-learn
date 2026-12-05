## Overview

A cloud API expresses desired resources and exposes the progress of operations that may outlive a request. Creating a server touches compute, storage, network and identity systems. A timeout cannot tell a client whether those side effects already happened.

## How it works

- **Mechanism:** Use stable operation identity and an explicit lifecycle so retries can discover or resume the same work. Persist the requested state before publishing progress and distinguish accepted, ready and failed outcomes. The example retries a partially failed create and counts leaked duplicate hosts when identity or compensation is absent.
- **Worked example:** The first create attempt allocates a host and disk but fails before user setup. A second attempt succeeds. Reusing resource identities by request key or compensating the failed allocation avoids leaving the first extra server behind.
- **Operational decisions:** Define authentication, authorization, quotas, validation and idempotency behavior as part of the API contract. Expose actionable errors and correlate every phase to the operation. Reconciliation and compensation require ownership checks so cleanup cannot remove resources belonging to another request.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
POST /servers
request-id: create-42
response: accepted operation-42
GET /operations/operation-42
state: allocating -> configuring -> ready or failed
```

## Try it

1. Press play at the defaults. With Reuse a stable request key = Off, Remove the failed attempt resources = Off, the Extra servers reading is 1.
2. Reuse the create request key on retry. With Reuse a stable request key = On, Remove the failed attempt resources = Off, the Extra servers reading is 0.
3. Compensate failed resources before retry. With Reuse a stable request key = Off, Remove the failed attempt resources = On, the Extra servers reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Compute API Guide](https://docs.openstack.org/api-guide/compute/)
