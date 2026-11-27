## Overview

A managed cache should control network reachability, transport protection and command authorization independently. TLS protects connections, ACLs restrict authenticated users, and private networking limits exposure. Backing-storage encryption addresses another boundary when persistence is enabled.

## How it works

- **Mechanism:** The stage counts three configured controls: encrypted transport, encrypted backing storage and restricted network reachability. It is a checklist rather than a security score. ACL command and key permissions still need separate validation with the actual customer role; a private endpoint does not authorize every caller on that network.
- **Worked example:** The checklist tracks three independent operator controls: transport encryption, backing-storage encryption and restricted network reachability. The count reports configured checks, not a security score or a cryptographic test. Authentication and permissions need separate verification.
- **Operational decisions:** Require appropriate client certificate verification and test ACL rules for both permitted and rejected commands. Rotate credentials and certificates through a rehearsed workflow, including replica and management connections. Protect backups and support tools as well as the client endpoint, and avoid placing plaintext secrets in shared logs.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
client: verify server TLS identity
network: authorized private paths only
ACL: minimum command and key permissions
persistence: encrypted storage under managed keys
operator-access: separately authenticated and audited
```

## Try it

1. Press play at the defaults. With Require encrypted transport = On, Use encrypted backing storage = On, Restrict network reachability = On, the Enabled controls reading is 3.
2. Disable encrypted transport in the checklist. With Require encrypted transport = Off, Use encrypted backing storage = On, Restrict network reachability = On, the Enabled controls reading is 2.
3. Disable all three illustrated controls. With Require encrypted transport = Off, Use encrypted backing storage = Off, Restrict network reachability = Off, the Enabled controls reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://valkey.io/topics/tls/)
