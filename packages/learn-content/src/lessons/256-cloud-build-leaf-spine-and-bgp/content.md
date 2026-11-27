## Overview

A leaf-spine fabric connects server-facing switches through several spine switches. Multiple paths provide capacity and resilience while routing protocols distribute reachability. Physical path availability and routing convergence are related but separate parts of recovery.

## How it works

- **Mechanism:** In a simple two-tier topology each leaf connects to every spine. Two leaves and two spines yield two paths between the leaves. BGP can distribute routes and equal-cost multipath can use several eligible next hops, subject to configuration, policy and convergence behavior.
- **Worked example:** Two leaf switches each connect to both spines, giving two independent two-hop paths between leaves. Losing one spine leaves one path. Losing both removes every modeled cross-leaf path; equal-cost routing still needs convergence and sufficient capacity in a real fabric.
- **Operational decisions:** Validate failure domains, link budgets, oversubscription and route policy before adding switches. A surviving path may have insufficient capacity for the original traffic. The experiment counts explicit two-hop paths and omits routing timers, packet loss during convergence and flow hashing.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
leaf-A -> spine-1 -> leaf-B
leaf-A -> spine-2 -> leaf-B
fail spine-1: one remaining path
fail both spines: no cross-leaf path
```

## Try it

1. Press play at the defaults. With Spine switches = 2, Failed spine switches = 0, the Available fabric paths reading is 2.
2. Fail one spine. With Spine switches = 2, Failed spine switches = 1, the Available fabric paths reading is 1.
3. Fail both spines in the two-spine fabric. With Spine switches = 2, Failed spine switches = 2, the Available fabric paths reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://www.rfc-editor.org/rfc/rfc7938)
