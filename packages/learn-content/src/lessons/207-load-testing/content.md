## Overview

A load test sends a controlled amount of traffic at a system and measures what comes back. How the traffic is generated matters as much as how much: a test whose users wait for answers slows down with the server and quietly stops measuring the problem. Here Grafana k6 runs for 10 seconds against an orders API on Gunicorn with 4 sync workers, with a threshold of p(95) under 500 ms. You choose the executor, the number of VUs or the arrival rate, and how long the server takes per request.

## How it works

- **Closed and open models:** k6’s `constant-vus` executor runs a fixed number of virtual users, each starting its next iteration only after the last one finished: a closed model. `constant-arrival-rate` starts iterations at a fixed rate whatever the server does: an open model, which is how independent users on the internet behave.
- **A slow server slows a closed test:** four VUs against a 100 ms server send 400 requests in 10 s. Make the server 200 ms and the same test sends only 200, with p(95) of 200 ms: it passes. The requests that would have queued were never sent. This is coordinated omission.
- **Queueing past capacity:** four workers at 200 ms serve 20 requests a second. Open arrivals below that see 200 ms; above it the listen backlog grows every second, so latency depends on how long the test has run. At 50 a second, 96 requests wait and p(95) is 5.0 s.
- **Dropped iterations mean k6 ran out of VUs:** with `constant-arrival-rate` every request in flight holds a VU. Once all `maxVUs` (100 here) are waiting, k6 warns “Insufficient VUs” and skips iterations, counting them in `dropped_iterations`: 204 of 500 here. The target rate was not delivered.
- **Thresholds turn a test into a check:** `http_req_duration: ['p(95)<500']` makes k6 fail the run, exiting with code 99, when the 95th percentile is too slow, so a pipeline can stop a release. A threshold only judges the load you sent, which is why the executor matters.

## Try it

1. Press play at the defaults: constant-vus with 4 VUs for 10 s, server time 100 ms. Each VU sends its next request as its answer arrives, keeping the four workers busy with no queue. **Requests sent** reads 400 and **p95 latency** 100 ms.
2. Set **Server time** to 200 ms. The VUs wait twice as long for each answer and send half as many requests. **Requests sent** falls to 200 and **p95 latency** reads 200 ms: the threshold still passes.
3. Keep **Server time** at 200 ms and set **Executor** to constant-arrival-rate at 50 req/s. Requests pile up in the backlog and come back seconds late, and k6 runs out of VUs. **p95 latency** reads 5.0 s and **Dropped** 204.
4. Keep constant-arrival-rate and **Server time** 200 ms, and set **Arrival rate** to 20 req/s. Each request finds a worker just freed and nothing waits. **Queued** reads 0 and **p95 latency** 200 ms.

## Sources

- [Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/): closed-model iterations start only when the last one finishes, so response time influences throughput; the tapering off is known as coordinated omission; arrival-rate executors use the open model
- [Constant arrival rate](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/): iterations started at a fixed rate whatever the response times, while VUs are available; rate, timeUnit, preAllocatedVUs, maxVUs
- [Dropped iterations](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/dropped-iterations/): arrival-rate iterations drop when no VU is free, counted in dropped_iterations; causes are too few VUs or a system that cannot keep up
- [Thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/): pass/fail criteria such as p(95)<500 on http_req_duration; a failed threshold makes k6 exit with a non-zero code
- [k6/errext/exitcodes/codes.go (master)](https://github.com/grafana/k6/blob/master/errext/exitcodes/codes.go): ThresholdsHaveFailed is exit code 99
- [k6/internal/cmd/run.go (master)](https://github.com/grafana/k6/blob/master/internal/cmd/run.go): crossed thresholds end the run with "thresholds on metrics ... have been crossed" and that exit code
- [k6/lib/executor/constant_arrival_rate.go (master)](https://github.com/grafana/k6/blob/master/lib/executor/constant_arrival_rate.go): the "Insufficient VUs, reached %d active VUs and cannot initialize more" warning and a dropped_iterations sample per skipped iteration
- [k6/metrics/sink.go (master)](https://github.com/grafana/k6/blob/master/metrics/sink.go): trend percentiles are linearly interpolated at index pct x (count - 1) of the sorted values
- [Prometheus remote write](https://grafana.com/docs/k6/latest/results-output/real-time/prometheus-remote-write/): the experimental-prometheus-rw output; k6_ prefix, _total counters, trend stats such as k6_http_req_duration_p95
- [Settings - Gunicorn](https://gunicorn.org/reference/settings/#backlog): backlog default 2048 pending connections; sync is the default worker class
- [grafana/k6 README](https://github.com/grafana/k6): k6 is a load-testing tool from Grafana Labs, AGPL-3.0, Go with an embedded JavaScript engine
