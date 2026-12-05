## Overview

A cloud can expose public addresses directly or translate traffic through a gateway. NAT maps private flows to externally reachable identities and keeps enough state to route replies. Translation state, ports and return paths become finite shared resources.

## How it works

- **Mechanism:** Port address translation distinguishes several internal flows using public transport ports. A reverse mapping sends a reply to the original private endpoint. The example allocates unique public ports to three clients and leaves excess flows untranslated when its bounded port budget is exhausted.
- **Worked example:** Three clients use the same private source port on different addresses. The gateway assigns distinct public ports and records reverse mappings. A two-port budget leaves one flow untranslated; one port leaves two. Real mappings also include protocol and destination-dependent state.
- **Operational decisions:** Monitor port pressure, mapping lifetimes and gateway capacity alongside bandwidth. Ensure return traffic reaches the relevant state or a coordinated replacement. NAT is not a complete access-control policy, and inbound exposure requires explicit routing or mappings appropriate to the service.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
10.0.0.1:5000 -> public:10000
10.0.0.2:5000 -> public:10001
reply public:10000 -> 10.0.0.1:5000
third client waits when only two translation ports are available
```

## Try it

1. Press play at the defaults. With Available public translation ports = 2, the Untranslated flows reading is 1.
2. Provide three public translation ports. With Available public translation ports = 3, the Untranslated flows reading is 0.
3. Limit the gateway to one translation port. With Available public translation ports = 1, the Untranslated flows reading is 2.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [RFC 3022: Traditional IP Network Address Translator (Traditional NAT)](https://www.rfc-editor.org/rfc/rfc3022)
