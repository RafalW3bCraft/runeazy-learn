## Overview

AWS IAM controls which principals can perform actions on resources. Roles provide temporary credentials and policies describe allowed or denied access.

## How it works

- **Request and resource flow:** Start with a required set of configuration or access checks. Associate each check with an owner and verify its deployed state. The model subtracts verified checks from the required total and clamps the result at zero, making incomplete configuration visible before the workload is used.
- **Worked calculation:** The example uses required checks = 10 and verified checks = 7. The displayed unverified checks is 3.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** An explicit deny can override an allow. Limit actions, resource scope and trust relationships, and avoid long-lived application access keys. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses required checks = 10 and verified checks = 7. The displayed unverified checks is 3.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

An explicit deny can override an allow. Limit actions, resource scope and trust relationships, and avoid long-lived application access keys.

## Try it

1. Press play at the defaults and inspect the displayed result. With Required checks = 10, Verified checks = 7, the Unverified checks reading is 3.
2. Double required checks. The model reports 13.00 for unverified checks.
3. Restore required checks and double verified checks. The model reports 0.00 for unverified checks.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is IAM? (AWS docs)](https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html)
