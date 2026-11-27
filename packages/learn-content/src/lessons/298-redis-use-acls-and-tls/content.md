## Overview

TLS protects the connection under its certificate-validation assumptions, while ACLs authorize commands and key access for authenticated users. These controls answer different questions. A successful encrypted connection does not automatically make its user a writer.

## How it works

- **Transport and command permissions:** The listener accepts the intended transport and authentication establishes a user; ACL rules then restrict the requested operation. The example has a read-only user, a write permission switch and a TLS-only endpoint policy. It evaluates those decisions without performing cryptographic verification or representing the complete ACL language.
- **Worked example:** A read-only user can issue GET through the configured TLS endpoint, but cannot issue SET. A connection using the wrong transport is also rejected. Listener policy and ACL authorization are separate decisions, and this example does not perform cryptography or validate a real certificate.
- **Operational decisions:** Test both permitted and forbidden commands with the actual client identity, including access to administrative commands and other tenant keys. Require appropriate server identity verification, rotate credentials and protect replica and management paths. Avoid copying a broad allcommands example into a narrowly scoped application role.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
ACL WHOAMI
ACL GETUSER app-reader
# A role policy can permit GET and intended key patterns while denying SET.
# Connect with TLS and verify the server certificate separately.
```

## Try it

1. Press play at the defaults. With Client uses the TLS-only endpoint correctly = On, Request SET instead of GET = Off, User ACL permits writes = Off, the Allowed commands reading is 1.
2. Request a write without writer permission. With Client uses the TLS-only endpoint correctly = On, Request SET instead of GET = On, User ACL permits writes = Off, the Allowed commands reading is 0.
3. Use the wrong transport for the TLS-only endpoint. With Client uses the TLS-only endpoint correctly = Off, Request SET instead of GET = Off, User ACL permits writes = Off, the Allowed commands reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://valkey.io/topics/acl/)
