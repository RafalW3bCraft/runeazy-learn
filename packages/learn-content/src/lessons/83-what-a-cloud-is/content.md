## Overview

Before clouds, running a service meant buying servers, waiting weeks for them, and sizing them for the busiest moment you expected. A cloud turns that around: you ask an API for servers, get them in minutes, give them back when you are done, and pay for the hours you used. This lesson runs a service planned for 1,000 requests a second through an ordinary day and through a launch that beats every forecast, and compares owned servers with cloud servers that follow the demand.

## How it works

- **On-demand self-service:** NIST defines cloud computing by five characteristics. The first is that you provision servers and storage yourself, as needed, without a person at the provider handling each request.
- **Resource pooling:** the provider's machines serve many customers, assigned and reassigned as demand moves. You choose a region, not a rack, and the pool is far larger than any one customer.
- **Rapid elasticity:** capacity can be added and released, often automatically, so it appears unlimited. Scaled each hour, the cloud runs 25 servers at the afternoon peak and only a few overnight.
- **Measured service:** the cloud meters what you use and bills for it. EC2 bills Linux instances per second, with a 60-second minimum. Owned servers cost the same whether busy or idle.
- **Sizing in advance:** owned capacity must be bought for the peak you expect. Sized for a 2,000 request-a-second peak, 20 servers sit half idle on average, and a launch at 5 times the plan turns most requests away.
- **The unexpected:** Niantic planned Pokemon GO's launch with a worst case of 5 times its target traffic; it reached 50 times. Capacity that follows demand is what makes such a surprise survivable.

## Try it

1. Press play at the defaults: owned servers sized for the planned peak, a daily peak twice the average, demand as planned. **Servers at peak** reads 20, **Server-hours a day** 480 and **Average utilisation** 50%.
2. Set **Capacity** to Cloud, scaled each hour. **Servers at peak** reads 25, **Server-hours a day** falls to 311 and **Average utilisation** rises to 77%.
3. Set **Launch demand** to 5x the plan. **Peak demand** reads 10,000 req/s, **Servers at peak** 125 and **Requests served** stays 100%.
4. Set **Capacity** to Own servers, sized for planned peak. **Requests served** falls to 32.2%.
5. Set **Capacity** to Own servers, sized for 5x peak. **Requests served** is 100% again, using 2,400 server-hours a day at 50% utilisation.
6. Set **Launch demand** to 50x the plan. **Requests served** falls to 17.2%.

## Model limits

Demand follows a smooth daily curve and the cloud adds servers once an hour, at once and without limit; real scaling takes minutes, has quotas, and lags sudden spikes. Each server handles exactly 100 requests a second, and cloud servers are kept 80% busy, both assumptions. Server-hours stand in for cost: cloud and owned server-hours are not priced the same, and owned servers also cost space, power and staff.

## Sources

- [NIST SP 800-145: The NIST Definition of Cloud Computing](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-145.pdf): 2 (definition; five essential characteristics: on-demand self-service, broad network access, resource pooling, rapid elasticity, measured service; pay-per-use footnote)
- [Google Cloud Blog: Bringing Pokemon GO to life on Google Cloud](https://cloud.google.com/blog/products/containers-kubernetes/bringing-pokemon-go-to-life-on-google-cloud): target of 1x player traffic, worst case about 5x, actual 50x the target, ten times the worst case; Google CRE provisioned extra capacity; GKE upgrade to add more than a thousand nodes before the Japan launch
- [AWS: Announcing Amazon EC2 per second billing (2017)](https://aws.amazon.com/about-aws/whats-new/2017/10/announcing-amazon-ec2-per-second-billing/): Linux instances billed in one-second increments with a 60-second minimum
