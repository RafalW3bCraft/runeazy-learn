## Overview

Cluster-aware clients route keys according to the slot ownership map and react to ownership changes. A cluster can scale data across nodes, but it preserves constraints on multi-key commands. Two keys living somewhere in the same cluster need not be usable in one same-slot operation.

## How it works

- **Slot routing:** Each key maps to one of 16384 slots using the documented CRC16 function, with a nonempty brace tag overriding the hashed bytes. MOVED reports slot ownership and ASK supports a temporary migration redirect. The example tests same-slot eligibility and reports a stale map separately from key hashing.
- **Worked example:** The example hashes two keys using CRC16 XMODEM modulo 16384. A shared nonempty hash tag places both in the same slot. foo and bar belong to different slots. A stale owner map can require MOVED handling without changing that same-slot requirement.
- **Operational decisions:** Use a client that implements cluster routing, refresh and redirect behavior. Design related key tags carefully to avoid creating a hot slot, and test multi-key commands during resharding. Slot count is distinct from node count and does not prove balanced request traffic.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
CLUSTER KEYSLOT "{user:7}:name"
CLUSTER KEYSLOT "{user:7}:cart"
CLUSTER KEYSLOT foo
CLUSTER KEYSLOT bar
# A multi-key operation must satisfy its documented slot rules.
```

## Try it

1. Press play at the defaults. With Give both keys the same hash tag = On, Client owner map is stale = Off, the Multi-key slot match reading is 1.
2. Use foo and bar without a shared tag. With Give both keys the same hash tag = Off, Client owner map is stale = Off, the Multi-key slot match reading is 0.
3. Use the common tag with a stale owner map. With Give both keys the same hash tag = On, Client owner map is stale = On, the Multi-key slot match reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Cluster specification](https://valkey.io/topics/cluster-spec/)
