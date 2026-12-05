## Overview

Cloud Run runs a container as a service and adds or removes instances of it as traffic changes. An instance does not serve one request at a time: it processes many at once, up to its maximum concurrent requests per instance, 80 by default and 1,000 at most. Here a food-delivery app's menu API answers requests of half a second each. You choose the concurrency, the maximum number of instances and the request rate, and read how many instances the autoscaler wants, how many requests are answered with 429, and how many idle instances are kept. Minimum instances is fixed at 2. The rates, the duration and that minimum are this example's.

## How it works

- **One instance serves many requests:** a Cloud Run instance processes requests side by side, up to the maximum concurrent requests per instance: 80 by default (80 times the vCPUs when deployed with gcloud or Terraform) and 1,000 at most. 600 requests a second of half a second each are 300 in flight, and 7 instances hold them. Requests sharing an instance are not isolated from each other, so the code must be safe to run in parallel.
- **The autoscaler aims for 60 percent:** for request concurrency the autoscaler computes instances = average concurrent requests / maximum concurrency / target, rounded up, and the target is 60% by default. 300 / 80 / 0.6 = 6.25, so 7 instances run with about 54% of their slots busy. The spare slots absorb a burst while new instances start.
- **A concurrency of 1 multiplies instances:** Google's advice for code that cannot process parallel requests is a concurrency of 1. Each instance then takes one request at a time, the way AWS Lambda provisions a separate execution environment for every concurrent request. The same 300 requests in flight now ask for 300 / 1 / 0.6 = 500 instances, and Google warns that many instances then have to start to absorb a spike.
- **Maximum instances caps the service:** every revision has a maximum instances limit, 100 by default. It bounds cost and protects a backing service such as a database that accepts a limited number of connections; Google suggests starting at 3. Three instances at concurrency 80 are 240 slots, enough for 480 requests a second here. Cloud Run may exceed the limit for a short time during a traffic surge.
- **Requests over the cap wait then fail:** when every slot is busy and no instance may be added, requests pend for up to 3.5 times the average startup time or 10 seconds, whichever is greater. A request that gets a slot in that time is served; the others fail with HTTP 429. At 600 requests a second against 240 slots, 120 a second fail. This model counts the steady overflow and does not time the queue.
- **Minimum instances stay warm:** with no requests a service scales to zero by default, and the next request waits for an instance to start. Minimum instances keeps that many running even when idle: with a minimum of 2 and no traffic, 2 idle instances are kept. They remove the cold start and they are billed, at a lower rate while idle under request-based billing.

## Try it

1. Press play at the defaults: concurrency 80, at most 100 instances, 600 requests a second. **429 errors per second** reads 0 and **Instances running** 7.
2. Set **Concurrency** to 1. The autoscaler wants 500 instances and may run 100. **429 errors per second** reads 400 and **Instances wanted** 500.
3. Set **Concurrency** back to 80 and **Maximum instances** to 3. Three instances hold 240 requests. **429 errors per second** reads 120 and **Slots busy** 100%.
4. Set **Maximum instances** to 10 and drag **Requests** to 0. No request arrives, yet **Instances running** reads 2 and **Idle instances kept** 2.

## Sources

- [Maximum concurrent requests for services (Cloud Run docs)](https://docs.cloud.google.com/run/docs/about-concurrency): maximum concurrent requests per instance, up to 1,000; default 80 (80 times the vCPUs with gcloud or Terraform); set 1 when code cannot process parallel requests, at a cost in scaling; no isolation between concurrent requests
- [About instance autoscaling in Cloud Run services (Google Cloud docs)](https://docs.cloud.google.com/run/docs/about-instance-autoscaling): instances = ceil(average concurrent requests / maximum concurrency / concurrency target), target 60% by default; at the maximum instances limit requests pend for up to 3.5 times the average startup time or 10 seconds, then fail with 429; the limit can be exceeded briefly; idle instances are kept up to 15 minutes
- [Set maximum instances for services (Cloud Run docs)](https://docs.cloud.google.com/run/docs/configuring/max-instances): 100 instances for each revision by default; used to control cost or limit connections to a backing service; Google suggests starting with 3
- [Set minimum instances for services (Cloud Run docs)](https://docs.cloud.google.com/run/docs/configuring/min-instances): minimum instances are kept running even when not processing requests and incur billing, at a lower rate while idle under request-based billing; 0 by default
- [Set maximum concurrent requests per instance (Cloud Run docs)](https://docs.cloud.google.com/run/docs/configuring/concurrency): gcloud run services update SERVICE --concurrency; containerConcurrency in YAML; the value default reverts to 80
- [Troubleshoot Cloud Run issues (Google Cloud docs)](https://docs.cloud.google.com/run/docs/troubleshooting): HTTP 429, the request was aborted because there was no available instance
- [What is Cloud Run (Google Cloud docs)](https://docs.cloud.google.com/run/docs/overview/what-is-cloud-run): services, request-based autoscaling, scale to zero and minimum instances
- [Understanding Lambda Event Function scaling (AWS Lambda docs)](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html): for each concurrent request, Lambda provisions a separate instance of the execution environment
