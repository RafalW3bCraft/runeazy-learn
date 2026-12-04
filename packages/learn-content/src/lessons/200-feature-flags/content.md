## Overview

A feature flag separates deploying code from releasing it. The new code ships switched off, and a rule decides at run time who gets it: a percentage of users, an internal team, one region. Here checkout calls a new pricing service, v2, for a share of shoppers chosen by flagd, the OpenFeature flag daemon, while everyone else stays on v1. Moving the percentage or switching v2 off is a config change, not a deploy.

## How it works

- **A stable bucket per user:** flagd’s `fractional` rule, in its original form (before v0.15), hashed the flag key joined to the targeting key with MurmurHash3 and mapped it to a bucket from 0 to 99; buckets below the rollout percentage get `on`. The same user always lands in the same bucket, so their experience is consistent, and raising the percentage only adds users: everyone who had v2 at 25% still has it at 50%. At 25%, 24 of 100 shoppers get v2 here, at 50% 47: hashes spread evenly over many users, not exactly over 100.
- **The targeting key must be stable:** the OpenFeature evaluation context’s targeting key is what gets bucketed. Pass a user or account id. Pass a request id by mistake and each request gets a fresh bucket: about the same share sees v2 (25 here), but 35 of 100 shoppers flip between the two prices from one page load to the next.
- **A kill switch is config:** setting the flag’s `state` to `DISABLED` in flags.json makes flagd answer with reason `DISABLED` and no value, so the SDK returns the default value written in code. flagd reloads its source when it changes (a mounted ConfigMap can take about a minute to update), so this is far faster than a redeploy, provided the code default is the old, safe behaviour: it is also what users get if flagd cannot be reached.
- **Flags are debt:** every flag doubles the paths through the code. When a rollout reaches 100% and stays healthy, delete the old branch from the code first, deploy, and only then remove the flag from the config; in the opposite order the old code falls back to its default. Give flags owners and expiry dates.

## Try it

1. Press play at the defaults: rollout to v2 at 25%, bucketed by user id. Each shopper is answered on or off by flagd and priced by v2 or v1, the same way on both visits. **Users on v2** reads 24 and **Users who flip** 0.
2. Set **Rollout to v2** to 50%. More baskets go to v2, and every shopper who had v2 before still has it. **Users on v2** reads 47.
3. Set **Rollout to v2** back to 25% and turn on **Bucket by request id**. The share on v2 stays near a quarter, but the same shopper is priced by v2 on one visit and v1 on the next. **Users who flip** reads 35.
4. Turn off **Bucket by request id** and turn on **Flag disabled**. Every basket goes to v1 within one cycle, with no deploy. **Users on v2** reads 0.

## Sources

- [Fractional Operation (flagd documentation)](https://flagd.dev/reference/custom-operations/fractional-operation/): murmur3 hashing of a bucketing value, by default flag key and targeting key; relative weights; hashing changed in v0.18.0; older versions used percentage weights summing to 100
- [flagd core/pkg/evaluator/fractional.go at flagd/v0.14.5, v0.15.0 and v0.18.0 (GitHub)](https://github.com/open-feature/flagd/blob/flagd/v0.14.5/core/pkg/evaluator/fractional.go): up to v0.14 the flag key and targeting key were concatenated, hashed with MurmurHash3 32-bit, read as signed and scaled to 0-100; v0.15.0 maps the unsigned hash onto the total weight; v0.18.0 hashes a CBOR encoding
- [flagd releases (GitHub)](https://github.com/open-feature/flagd/releases): v0.15.0 on 1 April 2026, v0.16.0 on 1 June 2026 (disabled flags resolve with reason DISABLED), v0.18.0 on 15 October 2026
- [Definition Overview (flagd documentation)](https://flagd.dev/reference/flag-definitions/): a DISABLED flag returns a successful evaluation with reason DISABLED and the SDK surfaces the caller's default; JsonLogic targeting
- [Syncs (flagd documentation)](https://flagd.dev/concepts/syncs/): file, HTTP, gRPC, Kubernetes and object-store sources; the file source is watched for updates
- [ConfigMaps (Kubernetes documentation)](https://kubernetes.io/docs/concepts/configuration/configmap/) and [Kubelet Configuration (v1beta1)](https://kubernetes.io/docs/reference/config-api/kubelet-config.v1beta1/): a mounted ConfigMap updates after up to the kubelet sync period (default 1m) plus cache delay
- [OpenFeature (CNCF project page)](https://www.cncf.io/projects/openfeature/): accepted to CNCF on 17 June 2022, Incubating since 21 November 2023
- [Evaluation Context (OpenFeature specification)](https://openfeature.dev/specification/sections/evaluation-context/): the targeting key identifies the subject; providers may require it for fractional evaluation
- [Flag Evaluation API (OpenFeature specification)](https://openfeature.dev/specification/sections/flag-evaluation/): evaluation must not throw and returns the default value on abnormal execution, with an error code
- [OpenFeature Go SDK](https://github.com/open-feature/go-sdk) and [flagd Go provider](https://github.com/open-feature/go-sdk-contrib/tree/main/providers/flagd): `NewEvaluationContext(targetingKey, attributes)`, `BooleanValue(ctx, flag, default, evalCtx)`, `flagd.NewProvider()` returns a provider and an error
