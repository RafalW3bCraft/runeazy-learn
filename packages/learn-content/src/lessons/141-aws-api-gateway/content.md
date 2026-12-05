## Overview

Amazon API Gateway is the front door for REST, HTTP and WebSocket APIs: it accepts each request, checks it and passes it to a backend. To protect that backend and the account, it throttles requests with token buckets at several levels, and answers 429 Too Many Requests when a request finds no token. Here one REST API serves GET /orders to two clients, each with its own API key: a mobile app at 3,000 requests a second and a partner whose rate you set. You choose the partner's rate, a usage plan throttle for the partner's key and a method throttle. The clients' rates and the throttle values on offer are this example's; the account limit is the AWS default.

## How it works

- **Throttling is a token bucket:** each limit has a rate, the tokens added to its bucket every second, and a burst, the capacity of the bucket. A request takes one token. Demand above the rate drains the bucket: 15,000 requests a second against the account's 10,000 empty its 5,000 tokens in 1 second, and from then on 5,000 a second get 429 Too Many Requests.
- **The account limit covers every API:** by default an account gets 10,000 requests a second with a bucket of 5,000 in each Region, shared by all its REST, HTTP and WebSocket APIs. In 13 Regions, Europe (Milan) and Africa (Cape Town) among them, the defaults are 2,500 and 1,250. AWS can raise the rate on request; the burst is set by AWS.
- **A shared bucket does not know clients:** the account bucket counts requests, not callers. When the partner jumps to 12,000 a second, the two clients ask for 15,000. In this model every request has the same chance of a token, so the app loses 1,000 of its 3,000 a second though it did nothing new.
- **A method throttle protects the backend:** a throttle on GET /orders for the stage caps what reaches the backend and leaves account rate for other APIs. But it is also one bucket for every caller: at 6,000 a second the app loses 1,800 a second, more than before.
- **A usage plan throttles each API key:** a usage plan identifies clients by API key, sent in the X-API-Key header, and gives each key its own bucket. With 2,000 a second on the partner's plan, 10,000 of the partner's 12,000 a second get 429 and the app loses nothing. HTTP APIs have no API keys or per-client throttling.
- **Limits apply in a fixed order:** API Gateway applies usage plan limits first, then method limits set on the stage, then the account limit, then a Regional limit AWS sets for everyone. In this model a request refused by one limit takes no token from the next. AWS calls all of them targets applied on a best-effort basis, not guaranteed ceilings, and advises against relying on them to control costs or block access; the simulation treats each limit as exact.

## Try it

1. Press play at the defaults: the partner at 3,000 requests a second, no usage plan throttle, no method throttle. **App 429 per second** reads 0 and **Reaching the backend** 6000/s.
2. Set **Partner requests** to 12,000. **App 429 per second** reads 1000, **Partner 429 per second** 4000 and **Burst absorbed for** 1 s.
3. Switch on **Method throttle**. **Reaching the backend** falls to 6000/s, but **App 429 per second** rises to 1800.
4. Set **Partner usage plan** to 2,000 a second. **App 429 per second** reads 0 and **Partner 429 per second** 10000.

## Sources

- [Throttle requests to your REST APIs for better throughput in API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html): the token bucket algorithm, rate and burst, 429 Too Many Requests, the four kinds of throttling settings and the order in which they are applied, best-effort targets
- [Amazon API Gateway quotas (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html): 10,000 requests per second with a bucket of 5,000 per account per Region across HTTP, REST and WebSocket APIs; 2,500 and 1,250 in 13 listed Regions; the burst is set by the service team
- [Usage plans and API keys for REST APIs in API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-usage-plans.html): usage plans, API keys, throttling and quota limits per API key, not hard limits, keys are not for authentication
- [Set up usage plans for REST APIs in API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-create-usage-plans.html): creating a usage plan with a rate and burst, adding a stage and an API key, method-level throttling in a plan
- [Choose an API key source in API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-key-source.html): the X-API-Key header, throttling by the matching plan, 403 Forbidden for a key that matches no plan
- [Set up a stage for a REST API in API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/set-up-stages.html): stage-level and method-level throttling targets; the rate is the tokens added per second and the burst is the bucket capacity
- [Gateway response types for API Gateway (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/supported-gateway-response-types.html): THROTTLED and QUOTA_EXCEEDED both answer 429
- [Choose between REST APIs and HTTP APIs (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html): REST APIs have API keys and per-client throttling; HTTP APIs do not
- [Amazon API Gateway dimensions and metrics (Amazon API Gateway docs)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-metrics-and-dimensions.html): the 4XXError and Count metrics; the Average of 4XXError is the error rate
