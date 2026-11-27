## Overview

Every deploy, scale-in and node drain stops processes that are serving traffic. A graceful shutdown stops taking new work, finishes the work already accepted and then exits, so users never see the restart. In Kubernetes that depends on three things lining up: when the pod gets SIGTERM, when the proxies in front of it stop sending it traffic, and how long it has before SIGKILL. Here one pod of an orders API, written in Go, is deleted behind Envoy.

## How it works

- **Two clocks at once:** `kubectl delete pod` (or a rollout) marks the pod Terminating. In parallel the EndpointSlice is updated and the kubelet starts the shutdown, and the change reaches proxies such as Envoy a little later. Until it does, they keep sending new requests to the old pod. At the defaults, endpoint updates take 2 s and SIGTERM comes at once, so the 2 requests that arrive in that gap are refused, and the 8-second export is still running when the 5-second grace period ends: 3 failed requests.
- **Stop accepting, then drain:** the process must handle SIGTERM. Go’s `http.Server.Shutdown` closes the listeners, closes idle connections and waits for active requests to finish, until its context is done. Give that context a deadline a little shorter than the grace period so the process exits on its own terms.
- **Cover the propagation gap:** a `preStop` hook runs before SIGTERM, so a short sleep keeps the pod serving normally while the endpoint change spreads. Kubernetes has a built-in `sleep` action for this (stable since 1.34); older clusters use `exec` with `sleep`. With a 3-second sleep both late requests are served: 1 failed request, the export.
- **The grace period is the hard limit:** `terminationGracePeriodSeconds` (30 by default) counts from the start of termination, preStop included. When it runs out the kubelet sends SIGKILL and anything still running is cut off; Envoy reports it as a 503 with the UC flag. Size it to the slowest request you want to finish plus the preStop sleep: with 10 s nothing fails (0).

## Try it

1. Press play at the defaults: grace 5 s, no preStop sleep, endpoints take 2 s to update. SIGTERM goes out at once, two requests reach the closed listener and get 503, and SIGKILL cuts off the export at 5 s. **Failed requests** reads 3.
2. Set **preStop sleep** to 3 s. The old pod keeps serving for 3 s, the two late requests are answered, and SIGTERM arrives after Envoy has moved traffic. **Failed requests** reads 1.
3. Keep preStop at 3 s and set **Grace period** to 10 s. Every request finishes, the process exits on its own at 8 s and no SIGKILL is sent. **Failed requests** reads 0.

## Sources

- [Kubernetes: Pod lifecycle, termination of Pods](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination)
- [Kubernetes: Container lifecycle hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/)
- [Go: net/http Server.Shutdown](https://pkg.go.dev/net/http#Server.Shutdown)
- [Envoy: access log response flags](https://www.envoyproxy.io/docs/envoy/latest/configuration/observability/access_log/usage#response-flags)
