## Overview

Most production incidents start with a change: new code, a new config, a new database schema. Health checks (see *Health checks and failover*) catch a server that is dead. They do not catch a server that is alive, passes its checks, and answers `500` to every customer who uses a discount code. Only the real traffic finds that bug.

A **safe deploy** accepts that some bugs will reach production and limits the damage. Give the new version a small share of the traffic first, compare it with the old version, and go back automatically when the evidence crosses the rollout’s failure threshold. The question to ask of any deploy is: if this version is broken, how many customers see it, and for how long?

In this lesson the shop's Node.js code runs as **v41** and **v42** behind the **NGINX** Ingress Controller, with **Argo Rollouts** as the deploy controller that moves the traffic and decides when to go back.

## How it works

- **Rolling deploy:** replace the servers a few at a time until all run the new version. A Kubernetes Deployment does this by default, with up to 25% extra and 25% unavailable at a time. It needs no spare machines, but going back is another rolling deploy at the same pace, and a bug that passes the health checks reaches every server. Each old server must drain: on `SIGTERM` it stops taking new requests and finishes the ones in flight.
- **Blue-green:** run two full environments. **Blue** serves customers while **green** gets the new version and is tested. The load balancer then moves all traffic to green in one step, and moves it back in one step if green is wrong, as long as blue is still running. The cost is twice the servers during the deploy, and the switch reaches every customer at once.
- **Canary:** send a small share of real traffic, often 1 to 10%, to the new version and keep the rest on the old one. Compare the two over the same minutes: error rate, latency (how long answers take), and the business numbers such as orders. Then raise the share in steps, for example 5, 25, 50 and 100%.
- **Automatic gate:** this simulator checks every 2 seconds over a 10-second window. With at least 3 canary replies it aborts if v42 exceeds the stable error rate by more than 10 percentage points. If all traffic goes to v42 it uses the exercise’s known-good 0% reference instead. A failed canary health check can abort immediately. Production policies need sample sizes, windows and thresholds appropriate to traffic and risk.
- **Rollback first:** when a new version misbehaves, go back to the last good one first and look for the cause afterwards. After the weight reaches zero, earlier requests can still finish on v42. Verify a fresh window with healthy v41 checkouts and no new traffic routed to v42. Changing weights does not undo writes or schema changes.
- **Feature flags:** a flag is a switch read by the code at run time. New code ships switched off, and is then turned on for staff, for 1% of customers, and for everyone. That separates **deploy** (the code is on the servers) from **release** (customers use it), and a flag turns off in seconds without a deploy.
- **Expand, migrate, contract:** during a deploy, and after a rollback, old and new code use the same database. So a schema change must work for both. Add the new column first (expand), copy the data and write to both (migrate), and drop the old column only when no running version reads it (contract). Renaming a column in one step breaks the version you would roll back to.

## Real world

Kubernetes does rolling deploys out of the box. Canary and blue-green deploys with automatic analysis come from tools on top of it, such as Argo Rollouts and Flagger, which read the numbers from Prometheus or a similar metrics store. Cloud services offer the same idea: AWS CodeDeploy can shift 10% of a Lambda function's traffic, wait five minutes, then shift the rest, and roll back if a chosen alarm fires.

Large companies stack several layers. A build goes to a staging copy, then to servers used only by their own staff (called **dogfooding**), then to a small canary, then to the rest in steps. Feature flags are usually a service of their own, such as LaunchDarkly or the open-source Unleash, so that a feature can be turned off while the code stays deployed. Big fleets also roll out one region or cell at a time, with a bake time at each stage, and treat config and content changes as deploys: CrowdStrike's July 2024 outage came from a content update sent to every machine at once.

The community ingress-nginx controller used here was retired in March 2026. New clusters usually split the traffic with Gateway API `HTTPRoute` weights, which Argo Rollouts (through a plugin) and Flagger both support.

## Try it

1. Press play and watch. Yellow **Request** packets go from **CUSTOMERS** through the **LOAD BALANCER**, nine in ten to **OLD VERSION V41** and one in ten to **NEW VERSION V42**, and green answers come back. Every 2 seconds the **DEPLOY CONTROLLER** sends a blue check to each version. **Share to v42** on the **LOAD BALANCER** says 10%, **Error rate** is 0% on both versions, and **Verdict** on the controller reads within error gate.
2. Turn on **v42 has a bug**. Half of the requests that reach **NEW VERSION V42** flash red there, and a red error goes back to the customers. Usually within 10 seconds **Verdict** on the **DEPLOY CONTROLLER** says v42 worse: rolled back, a pink packet goes to the **LOAD BALANCER**, and **Share to v42** drops to 0%. **Customers who saw an error** on **CUSTOMERS** stops at a handful, most often 2 to 4: a canary at 10% let only a handful of people meet the bug.
3. Keep the bug, turn off **Automatic rollback** and drag **Share sent to v42** to 100%. This is the bad version shipped to everyone with nobody watching. Every request now goes to v42 and half of them come back red: **Errors / s** on **CUSTOMERS** sits around 5 and **Customers who saw an error** passes 50 in 20 seconds and keeps climbing. **Verdict** says v42 worse: no rollback. The controller knows; nobody acts.
4. Keep the share at 100% and the bug, and turn **Automatic rollback** back on. This is a blue-green switch with an automatic switch back. For about 3 seconds everyone hits the bug, then **Rolled back after** on the **DEPLOY CONTROLLER** shows about 3.5 s and **Share to v41** on the **LOAD BALANCER** returns to 100%. **Customers who saw an error** stops near 18: fast, but several times as many people as the 10% canary hurt.
5. Turn the bug off, set **Share sent to v42** to 10%, click **NEW VERSION V42** and press **Simulate failure**. This is a version that crashes as soon as it starts. Its requests flash red and the load balancer answers them with a `502`. The controller's blue check to v42 gets no answer, so within 3 seconds **Verdict** says v42 down: rolled back, and **Customers who saw an error** stops at a handful at most, often 1 or 2. Press **Bring back online** when you have seen it.

## Sources

- [Argo Rollouts analysis and progressive delivery](https://argo-rollouts.readthedocs.io/en/stable/features/analysis/)
