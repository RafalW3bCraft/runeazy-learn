## Overview

When one service calls another, the answer can be late, or never come. A **timeout** is the longest the caller will wait for it. A **retry** sends the same call again after a failure. **Backoff** means waiting longer before each new try.

In this lesson the shop's **checkout service** calls a **payment service** for every order. Checkout is the caller. The payment service is its **dependency**: a service it cannot do its job without.

All three tools cut both ways. Without a timeout, one slow dependency ties up every worker of its caller, and the caller goes down too. With careless retries, every caller sends its call three times, the struggling service gets three times the traffic, and a slowdown becomes an outage.

## How it works

- **Timeout:** every call to another service gets one. Without it, a worker (a thread and a connection) waits for as long as the other side stays silent. Once every worker is waiting, the caller answers nobody.
- **Choosing the timeout:** measure how long the dependency really takes, and set the timeout a little above its slow answers: for example its 99th percentile, the time that 99 calls in 100 stay under. Too short, and calls that were about to succeed are thrown away. Too long, and workers stay tied up. A round number such as 30 seconds is a guess.
- **Retry:** many failures are brief: a restart, a dropped connection, one bad machine among several. A second try often works. Retry what can be different next time: a timeout, a connection reset, `502`, `503` or `504`. Do not retry `400` or `404`: the same request gets the same answer. A `429` or a `503` with `Retry-After` says when to come back: wait at least that long. Whether a call is safe to send twice is the topic Idempotency.
- **Retry storm:** every retry is one more call. If the dependency is slow because it is busy, three tries per order mean three times the traffic at the worst moment. Retries at several layers multiply each other: three tries at each of two layers is nine calls.
- **Backoff and jitter:** wait before trying again, and double the wait each time: 1 s, 2 s, 4 s. That is **exponential backoff**. Add **jitter**, a random part, so that calls which failed together do not all come back in the same instant.
- **Retry limit:** backoff spreads retries out. It does not make them fewer. So cap them: two or three tries per call, or a **retry budget** for the whole service, such as "retries may add at most 10% to our calls".
- **Deadline:** give the whole operation one deadline. Subtract elapsed time, backoff and the time needed to return a response before starting another attempt. Pass the remaining budget downstream. Cancellation requires cooperation from the service. A timed-out payment can still have taken effect.

## Real world

Defaults are rarely right. Python's `requests` library waits forever unless you pass `timeout`. NGINX waits up to 60 seconds between two reads from a server behind it (`proxy_read_timeout`). Envoy gives a whole request 15 seconds, retries included, and when retries are switched on it waits a random, growing time between them by itself. Read the defaults of every client and proxy on the path, then set your own.

The client libraries of large platforms retry for you: the AWS SDKs make up to three attempts, with backoff, jitter and a budget for retries. A **circuit breaker** goes one step further and stops calling a dependency that keeps failing: that is the topic Circuit breakers and bulkheads. Taking a broken server out of rotation is the topic Health checks and failover.

## Try it

1. Press play and watch. Pink **Order** packets go from **CUSTOMERS** through the **API GATEWAY** to the **CHECKOUT SERVICE**, which calls the **PAYMENT SERVICE** and gets a green answer in about 0.2 s. Yellow **View cart** packets are answered by the checkout service alone. Every 6 seconds the payment service has a brief glitch and refuses calls for about a second: red packets come back, orange **Retry** packets follow a moment later, and those succeed. **Orders completed / s** stays near 3 and **Orders failed / s** at 0.
2. Turn off **Back off with jitter**. A refused call is now sent again at once. The retries arrive while the glitch is still on and are refused too, so after every glitch **Orders failed / s** on the **CHECKOUT SERVICE** jumps to about 0.7 and **Calls arriving / s** on the **PAYMENT SERVICE** to about 5. With backoff, the three tries were spread over two or three seconds, so the last one arrived when the glitch was over. Turn it back on.
3. Drag **Timeout** to 10 s, then click **PAYMENT SERVICE** and press **Simulate failure**. It now answers nothing at all, and each order keeps a worker for 10 seconds per try. **Workers waiting** on the **CHECKOUT SERVICE** climbs by 3 a second to 30 of 30. From then on **Turned away / s** shows 5: every request, cart views too, although a cart view never needed the payment service. Drag **Timeout** back to 1 s: within about 10 seconds **Turned away / s** is back at 0 and yellow cart views are answered again. Orders still fail, but each one gives its worker back after a few seconds. Press **Bring back online**.
4. Drag **Payment answer time** to 1.4 s and **Retries** to 5. Answers now take 0.7 to 2.1 s, mostly longer than the 1 s timeout, so most tries are given up and sent again: up to 6 calls for one order. On the **PAYMENT SERVICE**, **Calls arriving / s** climbs past **Can serve / s** (7.1), **Waiting in line** grows, and **Answered too late / s** reaches about 7: nearly all its work is for callers that have stopped waiting. After about 20 seconds **Orders completed / s** is at or near 0, **Workers waiting** on the **CHECKOUT SERVICE** has reached 30 of 30 and cart views are turned away as well. The payment service was only slow. The retries took it down, and the checkout service with it.
5. Drag **Retries** down to 2 and **Timeout** up to 2.2 s. The timeout is now just above the slowest answer (2.1 s), so a call is only given up when something is really wrong, and one order sends at most 3 calls. After 10 to 30 seconds **Calls arriving / s** falls to about 3.5, well under **Can serve / s**, the line empties and **Orders completed / s** returns to about 3. It takes a while because the line is still full of calls nobody waits for, and new calls wait behind them and time out too. The payment service is as slow as before. What changed is how its caller treats it.

## Sources

- [gRPC deadlines, propagation and cancellation](https://grpc.io/docs/guides/deadlines/)
