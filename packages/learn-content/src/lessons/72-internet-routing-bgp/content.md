## Overview

BGP exchanges reachability between autonomous systems, networks run under a common routing policy. A prefix announcement tells neighboring networks that a block of addresses is reachable. BGP is the control plane; ordinary packets follow the installed forwarding table.

## How it works

- **Advertisements:** An UPDATE carries a prefix and attributes including AS_PATH and NEXT_HOP. Each AS adds its own number when advertising a route externally. Seeing its own AS in the path lets a network reject a loop. Private AS numbers in this diagram are illustrative.
- **Path selection:** BGP does not simply select the lowest latency route. Import policy and local preference can outweigh path length. This lab has a preferred primary and a backup, with all other attributes held constant; it is not a complete BGP decision process.
- **Withdrawal and convergence:** When a route disappears, neighbors must withdraw it and select alternatives. During propagation, some traffic can be lost. The lab uses one configurable convergence delay; real convergence varies with topology, timers, policies and failure detection.
- **Origin validation:** RPKI route origin validation checks whether a ROA authorizes the origin AS and prefix length. It does not validate the whole AS path. The lab models an invalid, more-specific advertisement attracting traffic unless validation rejects it.

## Try it

1. Press play at the defaults. Observe the healthy system before changing it.
2. Take the primary transit down. After convergence, packets use the backup transit.
3. Withdraw the service prefix. Both paths lose reachability even though the service can be healthy.
4. Allow an invalid origin without validation. Traffic is attracted by the unauthorized more-specific route.
5. Turn origin validation on. The invalid advertisement is rejected and the legitimate primary route wins.

## Model limits

Two eligible transit paths, primary preferred; a single global convergence timer; no full BGP finite-state machine. All addresses and AS numbers are examples. Origin validation rejects only the invalid route in this model.

## Sources

- [RFC 4271: BGP-4](https://www.rfc-editor.org/rfc/rfc4271.html)
