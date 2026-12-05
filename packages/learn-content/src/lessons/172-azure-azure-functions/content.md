## Overview

Azure Functions runs your code when a trigger fires, on a hosting plan you choose when you create the function app. The plan decides how the app scales, whether it can scale to zero and how long one execution may run: the functionTimeout in host.json has a default and a maximum per plan. HTTP adds a limit of its own. Here a user exports a report that takes several minutes to make. You choose the plan, the length of the job and where the work runs.

## How it works

- **The hosting plan sets the timeout:** without a functionTimeout in host.json, an execution may run 5 minutes on the Consumption plan, a legacy plan, and 30 minutes on Flex Consumption, Premium and Dedicated. Consumption allows at most 10 minutes; the others can be set to unbounded with -1, though a fixed upper bound is recommended.
- **A timeout restarts the worker:** when an execution passes functionTimeout, a timeout error occurs and the language worker process restarts. The work that execution was doing is lost, so long jobs should be split up or kept well inside the limit.
- **HTTP has 230 seconds to answer:** whatever functionTimeout says, an HTTP triggered function has at most 230 seconds to respond, because of the default idle timeout of Azure Load Balancer. In this example a job of 8 minutes leaves the browser with no response after 230 seconds.
- **Queue the work and answer at once:** Microsoft suggests passing the HTTP payload to a queue processed by a queue trigger function, so the HTTP function returns an immediate response and the work runs outside the request. The Durable Functions async pattern is the other suggestion.
- **Failed queue messages retry five times:** a queue trigger function that fails is retried up to five times for a message, counting the first try, and the message then goes to a queue named after the original with -poison added. A job that always times out runs five times for nothing.
- **Warm instances avoid cold starts:** the Consumption plan can scale to zero, so a request after an idle spell waits for a cold start. Flex Consumption can keep always ready instances, 0 by default, and every Premium plan keeps at least one instance running.

## Try it

1. Press play at the defaults: Consumption plan, an 8-minute job, the HTTP function doing the work. **Caller wait** reads 230 s, **Timed-out runs** 1 and **Reports received** 0 of 1.
2. Set **Design** to Queue, default timeout. **Retries** reads 4, **Poison messages** 1 and **Minutes of compute** 25 min.
3. Set **Design** to Queue, timeout raised. **Function timeout** reads 10 min, **Executions** 1 and **Reports received** 1 of 1.
4. Set **Job length** to 20 and **Hosting plan** to Flex Consumption. **Function timeout** reads 60 min, **Timed-out runs** 0 and **Minutes of compute** 20 min.

## Sources

- [Azure Functions hosting options (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale): functionTimeout default and maximum per plan (Consumption 5 and 10 minutes; Flex Consumption, Premium and Dedicated 30 minutes and unbounded); a timeout restarts the language worker process; 230 seconds for an HTTP triggered function to respond, from the Azure Load Balancer idle timeout; cold start behaviour per plan; Consumption is a legacy plan
- [host.json reference for Azure Functions 2.x and later (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-functions/functions-host-json): functionTimeout is a timespan for all executions; -1 means unbounded, but a fixed upper bound is recommended
- [Improve the performance and reliability of Azure Functions (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-functions/performance-reliability): avoid long running functions; pass an HTTP payload to a queue processed by a queue trigger function to defer the work and return an immediate response
- [Azure Queue storage trigger for Azure Functions (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-storage-queue-trigger): a failing queue trigger function is retried up to five times including the first try, then a message goes to the -poison queue; the default visibilityTimeout is zero
- [Event-driven scaling in Azure Functions (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling): cold starts after scaling to zero; always ready instances on Flex Consumption; at least one instance always running on Premium
