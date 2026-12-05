## Overview

AWS Lambda runs a function's code in execution environments, as many at once as requests need: its concurrency. Every function in an account and Region draws on one shared limit, 1,000 concurrent executions by default, and requests beyond it are throttled. Here one account runs two functions: checkout, 400 requests a second of half a second each, and an image job that resizes uploads, 2 seconds each, at a rate you set. You choose the image job's rate, how much concurrency to reserve for checkout, and whether to cap the image job. The rates and durations are this example's.

## How it works

- **Concurrency is rate times duration:** AWS gives the formula: concurrency = average requests per second x average duration in seconds. Checkout needs 400 x 0.5 = 200; the image job at 300 requests a second of 2 seconds needs 600.
- **Functions share one account pool:** by default an account has 1,000 concurrent executions per Region, shared by all its functions on demand. 200 + 600 = 800 fits, and nothing is throttled.
- **A spike in one function throttles another:** at 900 image requests a second the image job needs 1,800 on its own, and the two functions together want 2,000. In this model every request has the same chance of being throttled once the pool is full, so checkout gets half its 200 and drops 200 requests a second.
- **Reserved concurrency guarantees a share:** reserved concurrency sets aside part of the pool for one function, which no other function can use. Reserving 200 for checkout keeps it whole; the image job shares the remaining 800.
- **Reserved concurrency is also a ceiling:** reserved concurrency is both a floor and a ceiling: a function cannot scale past it. Reserving 400 for the image job caps it there, and reserving only 100 for checkout would throttle it at 100 even with the account idle. At least 100 must always stay unreserved.
- **Scaling has a speed limit too:** each function can also add at most 1,000 execution environments every 10 seconds, so a sudden burst can be throttled for a few seconds even before the account limit.

## Try it

1. Press play at the defaults: the image job at 300 requests a second, nothing reserved. **Checkout throttled** reads 0 and **Concurrency in use** 800.
2. Set **Image job requests** to 900. The two functions want 2,000 of the 1,000. **Checkout throttled** reads 200 and **Image job throttled** 450.
3. Set **Checkout reserved** to 200. Checkout keeps its share; the image job gets the rest. **Checkout throttled** reads 0 and **Image job throttled** 500.
4. Set **Checkout reserved** back to None and switch on **Cap the image job**. The job can no longer take the whole pool. **Checkout throttled** reads 0 and **Image job throttled** 700.

## Sources

- [Understanding Lambda function scaling (AWS Lambda docs)](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html): concurrency = (average requests per second) x (average request duration in seconds); a default limit of 1,000 concurrent executions across all functions in a Region, shared as a pool; functions are throttled when it runs out; reserved concurrency acts as both a lower and an upper bound
- [Lambda scaling behavior (AWS Lambda docs)](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html): in each Region, each function can add at most 1,000 execution environments every 10 seconds
- [Configuring reserved concurrency (AWS Lambda docs)](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html): reserved concurrency sets the maximum and minimum concurrency of a function, which no other function can use; it can also limit a function to protect downstream resources; you can reserve up to the unreserved concurrency minus 100
- [Lambda quotas (AWS Lambda docs)](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html): concurrent executions per Region, 1,000 by default, can be increased
- [What is AWS Lambda? (AWS docs)](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html): functions, triggers and execution environments
