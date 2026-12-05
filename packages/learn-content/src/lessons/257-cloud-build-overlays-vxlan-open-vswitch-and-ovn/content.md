## Overview

An overlay creates logical tenant networks on shared physical links. VXLAN encapsulates frames using a network identifier, while Open vSwitch and OVN provide switching and logical-network control capabilities. Private address reuse requires correct tenant context throughout forwarding.

## How it works

- **Mechanism:** The underlay carries outer packets between hosts; the overlay interprets inner traffic within its logical network. VNIs distinguish otherwise overlapping address spaces. The policy example compares trusted source and destination tenant identifiers and injects a bypass to make a cross-tenant isolation failure visible.
- **Worked example:** The inner destination address is the same, but VNI 101 and VNI 102 identify different tenant networks. A policy-respecting cross-tenant packet is rejected. Bypassing the check injects an isolation fault; using the same VNI legitimately permits the modeled delivery.
- **Operational decisions:** Verify logical ports, tunnel endpoints, access policy and MTU across the full path. Encapsulation adds overhead, while a shared physical fabric remains a dependency. A VNI is a forwarding identifier rather than encryption or a complete authorization boundary; control-plane correctness and host access still matter.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
tenant-A: VNI 101, inner subnet 10.0.0.0/24
tenant-B: VNI 102, inner subnet 10.0.0.0/24
underlay: host-to-host transport
policy: forward only within authorized logical network
```

## Try it

1. Press play at the defaults. With Source and destination share a VNI = Off, Inject a bypass of tenant policy = Off, the Delivered packets reading is 0.
2. Bypass the tenant-VNI check. With Source and destination share a VNI = Off, Inject a bypass of tenant policy = On, the Delivered packets reading is 1.
3. Restore policy and use the same tenant VNI. With Source and destination share a VNI = On, Inject a bypass of tenant policy = Off, the Delivered packets reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [ovn-architecture(7): OVN architecture manual page](https://www.ovn.org/support/dist-docs/ovn-architecture.7.html)
