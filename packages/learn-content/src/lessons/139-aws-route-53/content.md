## Overview

Amazon Route 53 is a DNS service that can also check the health of your endpoints and change its answers when one fails. With failover routing two records share a name: Route 53 answers with the primary while its health check passes and with the secondary when it does not. How long users keep reaching a dead endpoint depends on how often the health checkers probe, how many failures in a row they need, and how long resolvers cache the old answer. Here www.example.com has a primary web server and a standby. The primary dies, and you choose those three settings.

## How it works

- **A failover pair gives one answer:** two failover records have the same name and type, one primary and one secondary. Route 53 returns the primary while it is healthy and the secondary when the primary is unhealthy; if both are unhealthy it returns the primary. A record without a health check always counts as healthy.
- **Health checkers probe on an interval:** Route 53 health checkers in locations around the world each send the endpoint a request every 30 seconds by default, or every 10 seconds with fast checks, which cost extra. The interval cannot be changed after the health check is created. For HTTP a checker must connect within 4 seconds and get a 2xx or 3xx status within 2 seconds more. Route 53 treats the endpoint as healthy while more than 18% of checkers report it healthy.
- **The failure threshold sets detection:** the failure threshold is the number of checks in a row an endpoint must fail, or pass, to change status: 3 by default, from 1 to 10. This model counts detection as interval times threshold, 30 x 3 = 90 seconds at the defaults. It leaves out check timeouts, the 18% vote and the time the new status takes to reach the DNS servers.
- **The TTL keeps users on the old answer:** Route 53 does not run a health check when a query arrives; it answers from the current status, and resolvers cache that answer for the record's TTL. After the answer changes, a resolver that has just cached the primary keeps sending users there for up to one TTL: 90 + 3,600 = 3,690 seconds with this example's TTL of 3,600 seconds, assuming resolvers honour the TTL.
- **A short TTL costs more queries:** AWS recommends a TTL of 60 seconds or less for a record with a health check. Resolvers then ask more often, which raises query volume and the bill: this example's 2,000 busy resolvers send 2,000 queries an hour at a TTL of 3,600 seconds and 120,000 at 60.
- **Alias records take the target TTL:** an alias record points at an AWS resource such as a load balancer. You cannot set its TTL: Route 53 uses the resource's own, 60 seconds for load balancers. Evaluate Target Health takes the place of a health check you create, and Route 53 does not charge for alias queries to AWS resources.

## Try it

1. Press play at the defaults: checks every 30 seconds, threshold 3, TTL 3,600 seconds. **Users moved within** reads 3690 s and **Detected after** 90 s.
2. Set **Record TTL** to 60 s. **Users moved within** reads 150 s, and **Queries per hour** rises from 2000 to 120000.
3. Set **Request interval** to Fast (10 s). **Detected after** reads 30 s and **Users moved within** 90 s.
4. Set **Failure threshold** to 1. **Detected after** reads 10 s and **Users moved within** 70 s.

## Sources

- [How Amazon Route 53 determines whether a health check is healthy (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html): checkers in locations around the world, every 10 or 30 seconds; HTTP checks must connect within 4 seconds and get a 2xx or 3xx status within 2 seconds; healthy while more than 18% of checkers report healthy
- [Values that you specify when you create or update health checks (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/health-checks-creating-values.html): request interval and failure threshold; the interval cannot be changed after creation; fast checks cost extra; an endpoint gets a request about every 2 seconds at the 30 second interval
- [How Amazon Route 53 checks the health of your resources (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/welcome-health-checks.html): Route 53 counts consecutive failed requests and resets the count to 0 when the endpoint responds again before the threshold
- [HealthCheckConfig (Amazon Route 53 API Reference)](https://docs.aws.amazon.com/Route53/latest/APIReference/API_HealthCheckConfig.html): RequestInterval defaults to 30 seconds, valid 10 to 30; FailureThreshold defaults to 3, valid 1 to 10
- [How Amazon Route 53 chooses records when health checking is configured (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/health-checks-how-route-53-chooses-records.html): primary while healthy, secondary when the primary is unhealthy, primary when both are unhealthy; records without a health check are always healthy; health is not checked when a query arrives
- [Values specific for failover records (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-values-failover.html): TTL is how long recursive resolvers cache the record; with a health check, specify a TTL of 60 seconds or less
- [Best practices for Amazon Route 53 DNS (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/best-practices-dns.html): shorter TTLs make resolvers notice changes sooner and increase query volume and cost; 60 or 120 seconds is common for health-checked records
- [Choosing between alias and non-alias records (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resource-record-sets-choosing-alias-non-alias.html): you cannot set the TTL of an alias to an AWS resource; Route 53 does not charge for alias queries to AWS resources
- [ResourceRecordSet (Amazon Route 53 API Reference)](https://docs.aws.amazon.com/Route53/latest/APIReference/API_ResourceRecordSet.html): Failover PRIMARY or SECONDARY, SetIdentifier, HealthCheckId; 60 seconds is the TTL for load balancers
- [Amazon Route 53 FAQs (AWS)](https://aws.amazon.com/route53/faqs/): default threshold of three observations, changeable from 1 to 10; failover reverses after the same number of passed checks; fast checks send three times the requests
