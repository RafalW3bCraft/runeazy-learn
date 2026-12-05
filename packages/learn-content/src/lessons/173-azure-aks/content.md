## Overview

Azure Kubernetes Service provides a managed Kubernetes environment with node pools and workload networking. Kubernetes schedules pods using resource requests and constraints.

## How it works

- **Request and resource flow:** The scheduler receives a task or pod with a memory request and searches for capacity. The example treats available memory as one pool and admits whole tasks that fit. Divide the pool by per-task memory and round down to see how many tasks the simplified pool can host.
- **Worked calculation:** The example uses available memory gib = 40 and memory per task gib = 8. The displayed vm slots is 5.00. The arithmetic rule is floor(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Cluster and workload upgrades require compatible images and disruption settings. Reserve capacity for system pods and observe pending pods when the cluster cannot satisfy requests. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses available memory gib = 40 and memory per task gib = 8. The displayed vm slots is 5.00. The arithmetic rule is floor(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Cluster and workload upgrades require compatible images and disruption settings. Reserve capacity for system pods and observe pending pods when the cluster cannot satisfy requests.

## Try it

1. Press play at the defaults and inspect the displayed result. With Available memory GiB = 40, Memory per task GiB = 8, the VM slots reading is 5.
2. Double available memory gib. The model reports 10.00 for vm slots.
3. Restore available memory gib and double memory per task gib. The model reports 2.00 for vm slots.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Kubernetes Service (AKS)? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/aks/what-is-aks)
