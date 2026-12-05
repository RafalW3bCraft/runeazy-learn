## Overview

Azure resources belong to subscriptions and resource groups, with management groups available above subscriptions. These scopes support policy, access control and operational organization.

## How it works

- **Request and resource flow:** Start with a required set of configuration or access checks. Associate each check with an owner and verify its deployed state. The model subtracts verified checks from the required total and clamps the result at zero, making incomplete configuration visible before the workload is used.
- **Worked calculation:** The example uses required checks = 10 and verified checks = 7. The displayed unverified checks is 3.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The exercise counts required governance controls and verified coverage. Group resources by lifecycle and review locks and deletion behavior before removing a group. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses required checks = 10 and verified checks = 7. The displayed unverified checks is 3.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The exercise counts required governance controls and verified coverage. Group resources by lifecycle and review locks and deletion behavior before removing a group.

## Try it

1. Press play at the defaults and inspect the displayed result. With Required checks = 10, Verified checks = 7, the Unverified checks reading is 3.
2. Double required checks. The model reports 13.00 for unverified checks.
3. Restore required checks and double verified checks. The model reports 0.00 for unverified checks.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Resource Manager? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview)
