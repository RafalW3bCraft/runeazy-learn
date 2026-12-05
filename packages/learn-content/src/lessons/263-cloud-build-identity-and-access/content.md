## Overview

A cloud needs to establish who is calling and what that identity may do within an account or project. An identity provider can issue credentials and claims, but each resource API must still enforce authorization. Login success alone does not grant server-creation rights.

## How it works

- **Mechanism:** Validate the intended credential and trusted identity context, then evaluate permissions for the requested action and project. The lesson uses a static writer-role rule plus an explicit deny. Keycloak supplies identity and access capabilities, but the example does not validate tokens or implement every policy supported by a production IAM system.
- **Worked example:** A trusted identity requests a write. The small policy grants it only when the project writer role is present and an explicit deny is absent. Identity verification and authorization are distinct steps; this example is a static policy check, not a token verifier or a full IAM implementation.
- **Operational decisions:** Check issuer, audience, expiry and appropriate signature verification in the real credential path. Apply least privilege to customers and operators, rotate credentials and audit policy changes. Project scope must come from trusted authorization context rather than an arbitrary caller-supplied tenant field.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
subject: authenticated-user-42
project: tenant-A
action: create-server
example-allow: project-writer AND NOT explicit-deny
credential-validation: required before policy evaluation
```

## Try it

1. Press play at the defaults. With Subject has project writer role = Off, Explicit policy denies this write = Off, the Authorized writes reading is 0.
2. Grant the illustrated project writer role. With Subject has project writer role = On, Explicit policy denies this write = Off, the Authorized writes reading is 1.
3. Apply an explicit deny to that writer. With Subject has project writer role = On, Explicit policy denies this write = On, the Authorized writes reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Keycloak docs: Planning for securing applications and services](https://www.keycloak.org/securing-apps/overview)
