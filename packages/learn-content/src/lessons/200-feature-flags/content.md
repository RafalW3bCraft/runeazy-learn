## Overview

A feature flag separates deploying code from releasing it. The new code ships switched off, and a rule decides at run time who gets it: a percentage of users, an internal team, one region. Here checkout calls a new pricing service, v2, for a share of shoppers chosen by flagd, the OpenFeature flag daemon, while everyone else stays on v1. Moving the percentage or switching v2 off is a config change that takes seconds.

## How it works

- **A stable bucket per user:** flagd’s `fractional` rule, in its original form, hashed the flag key joined to the targeting key with MurmurHash3 and mapped it to a bucket from 0 to 99; buckets below the rollout percentage get `on`. The same user always lands in the same bucket, so their experience is consistent, and raising the percentage only adds users: everyone who had v2 at 25% still has it at 50%. At 25%, 24 of 100 shoppers get v2 here, at 50% 47: hashes spread evenly over many users, not exactly over 100.
- **The targeting key must be stable:** the OpenFeature evaluation context’s targeting key is what gets bucketed. Pass a user or account id. Pass a request id by mistake and each request gets a fresh bucket: about the same share sees v2 (25 here), but 35 of 100 shoppers flip between the two prices from one page load to the next.
- **A kill switch is config:** setting the flag’s `state` to `DISABLED` in flags.json makes flagd stop serving it, and the SDK returns the default value written in code. flagd reloads its source within seconds, so this is the fastest rollback there is, provided the code default is the old, safe behaviour: it is also what users get if flagd cannot be reached.
- **Flags are debt:** every flag doubles the paths through the code. When a rollout reaches 100% and stays healthy, delete the old branch from the code first, deploy, and only then remove the flag from the config; in the opposite order the old code falls back to its default. Give flags owners and expiry dates.

## Try it

1. Press play at the defaults: rollout to v2 at 25%, bucketed by user id. Each shopper is answered on or off by flagd and priced by v2 or v1, the same way on both visits. **Users on v2** reads 24 and **Users who flip** 0.
2. Set **Rollout to v2** to 50%. More baskets go to v2, and every shopper who had v2 before still has it. **Users on v2** reads 47.
3. Set **Rollout to v2** back to 25% and turn on **Bucket by request id**. The share on v2 stays near a quarter, but the same shopper is priced by v2 on one visit and v1 on the next. **Users who flip** reads 35.
4. Turn off **Bucket by request id** and turn on **Flag disabled**. Every basket goes to v1 within one cycle, with no deploy. **Users on v2** reads 0.

## Sources

- [flagd: fractional operation](https://flagd.dev/reference/custom-operations/fractional-operation/)
- [flagd: flag definitions](https://flagd.dev/reference/flag-definitions/)
- [OpenFeature specification: evaluation context and targeting key](https://openfeature.dev/specification/sections/evaluation-context/)
