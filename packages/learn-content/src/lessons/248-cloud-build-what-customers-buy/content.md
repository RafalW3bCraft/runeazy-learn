## Overview

A cloud sells access to capabilities with an operating boundary. Compute, network and storage are foundations, while managed platforms and applications take over additional work. Customers need to understand both the resource they purchase and the responsibilities that stay with them.

## How it works

- **Mechanism:** IaaS exposes infrastructure resources, PaaS supplies an application platform and SaaS delivers an application capability. Moving the boundary changes who operates selected layers, not whether customer data and access decisions still matter. The six-task example is an illustrative allocation rather than a provider contract.
- **Worked example:** Six operating tasks are assigned between customer and provider. The illustrative IaaS boundary leaves six with the customer, PaaS leaves three, and SaaS leaves one. Real contracts define additional responsibilities in every model.
- **Operational decisions:** Describe APIs, durability semantics, limits, support and responsibility alongside the product name. A managed database and a raw VM can both run SQL software but offer different operational promises. Match customer expectations to explicit service objectives and test the operations the customer will actually depend on.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
product: managed-platform
capabilities: [runtime, network, storage]
customer: [user-access, application-code, runtime-settings]
provider: [host-OS, guest-patching, infrastructure-capacity]
```

## Try it

1. Press play at the defaults. With Illustrative service model = IaaS, the Customer tasks reading is 6.
2. Choose the platform-service boundary. With Illustrative service model = PaaS, the Customer tasks reading is 3.
3. Choose the software-service boundary. With Illustrative service model = SaaS, the Customer tasks reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [NIST SP 800-145: The NIST Definition of Cloud Computing](https://csrc.nist.gov/pubs/sp/800/145/final)
