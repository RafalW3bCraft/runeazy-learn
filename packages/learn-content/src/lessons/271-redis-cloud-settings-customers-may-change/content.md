## Overview

A managed cache exposes selected settings while preserving the controls needed to operate the service. Customers may need eviction or workload-related options, but arbitrary filesystem and process configuration can conflict with backups, security and platform automation.

## How it works

- **Mechanism:** Validate each requested setting against an explicit service allowlist and permitted value range before applying it. The example permits maxmemory-policy and reserves dir for the operator. This is an example platform policy rather than a claim that Valkey inherently forbids customers from using the CONFIG command.
- **Worked example:** The platform permits maxmemory-policy but reserves the persistence directory for its operator. The guarded safe change is accepted and the reserved change rejected. Bypassing the allowlist exposes the reserved configuration surface; this is a platform-policy example, not the complete Valkey CONFIG command.
- **Operational decisions:** Separate runtime changes from restart-required changes and report when a setting actually takes effect. Keep desired configuration versioned so restarts reproduce it. Apply suitable ACL restrictions and validate interactions with persistence and memory policy; blocking one dangerous command name is not a complete configuration-security design.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
customer-config-allowlist: [maxmemory-policy]
operator-reserved: [dir, persistence-paths, service-credentials]
apply: validate-name -> validate-value -> persist-intent -> reconcile
```

## Try it

1. Press play at the defaults. With Request a reserved directory setting = Off, Enforce the service setting allowlist = On, the Accepted changes reading is 1.
2. Request the reserved directory setting. With Request a reserved directory setting = On, Enforce the service setting allowlist = On, the Accepted changes reading is 0.
3. Bypass the allowlist for that reserved setting. With Request a reserved directory setting = On, Enforce the service setting allowlist = Off, the Accepted changes reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://valkey.io/topics/acl/)
