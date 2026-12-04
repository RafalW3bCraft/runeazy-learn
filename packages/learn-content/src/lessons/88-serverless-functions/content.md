## Overview

AWS Lambda runs a function in execution environments that it creates on demand, reuses between requests and removes when idle. Each environment handles one request at a time, so a function's concurrency is simply how many environments are busy. A new environment cold-starts: it runs the function's init code before the first request. Here a checkout API invokes a `quote` function that reads prices from PostgreSQL. A burst arrives from zero; you choose the rate, how long each request takes, the function's reserved concurrency and how many environments are provisioned in advance. The 600 ms init and the handler durations are this example's values.

## How it works

- **One request per environment:** a standard (not Managed Instances) execution environment processes one request at a time. A request that finds every environment busy needs a new one, so in the first second of a 20-a-second burst Lambda creates 20 environments.
- **Cold starts:** a new environment starts the runtime and runs the code outside the handler, logged as `Init Duration`, before the request runs; on-demand init is limited to 10 seconds. Later requests reuse the environment warm. All 20 environments of the default burst cold-start.
- **Concurrency is rate times duration:** AWS gives concurrency as requests per second times the average duration in seconds: 20 x 0.4 = 8 environments busy once the burst settles. During the burst, init time adds to each new environment's busy time, so far more are created.
- **Reserved concurrency and throttling:** reserved concurrency guarantees a function that many environments and caps it there. Beyond it, a synchronous Invoke fails with 429 `TooManyRequestsException`: 10 requests in the first second at a cap of 10. Asynchronous invokes are queued and retried by Lambda.
- **Provisioned concurrency:** environments initialised before traffic arrives, billed while they wait. Ten provisioned environments remove every cold start from the default burst and leave 10 environments in all.
- **Downstream connections:** every environment opens its own database connection in its init, so PostgreSQL sees one connection per environment: 20 after the default burst. Reserved concurrency caps that number; Amazon RDS Proxy pools it.

## Try it

1. Press play at the defaults: 20 requests per second, 400 ms each, reserved concurrency 20, nothing provisioned. The first second is a run of cold starts; after that every request is warm. **Cold starts** reads 20 and **Environments** 20, while **Busy at 5 s** reads 8.
2. Set **Provisioned concurrency** to 10. Every request is warm from the start. **Cold starts** reads 0 and **Environments** 10.
3. Set **Provisioned concurrency** to 0 and **Reserved concurrency** to 10. Once ten environments exist, requests are refused with 429 until the first one frees. **Throttled** reads 10 and **DB connections** 10.
4. Set **Reserved concurrency** to 20 and **Requests per second** to 40. Twice the rate needs twice the environments, and 20 is not enough for the burst. **Rate x time** reads 16 and **Throttled** 20.
5. Keep 40 requests per second and set **Reserved concurrency** to 40. Nothing is throttled, but the burst creates far more environments than the load needs later. **Environments** reads 40 and **Busy at 5 s** 16.

## Sources

- [AWS Lambda: Understanding Lambda function scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)
- [AWS Lambda: execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)
- [AWS Lambda: configuring reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html)
- [AWS Lambda: configuring provisioned concurrency](https://docs.aws.amazon.com/lambda/latest/dg/provisioned-concurrency.html)
- [AWS Lambda API: Invoke errors](https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html)
- [Invoking a Lambda function asynchronously](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async.html): asynchronous events are queued before Lambda sends them to the function
- [Retry behavior (AWS SDKs and Tools Reference Guide)](https://docs.aws.amazon.com/sdkref/latest/guide/feature-retry-behavior.html): SDKs retry TooManyRequestsException as a throttling error, 3 attempts by default
- [PostgreSQL documentation: Connections and Authentication](https://www.postgresql.org/docs/current/runtime-config-connection.html): max_connections is typically 100 by default
- [Firecracker: Lightweight Virtualization for Serverless Applications (NSDI 2020)](https://www.usenix.org/conference/nsdi20/presentation/agache): Firecracker microVMs run AWS Lambda
