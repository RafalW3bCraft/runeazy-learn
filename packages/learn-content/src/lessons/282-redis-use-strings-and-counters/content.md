## Overview

Strings store byte sequences and also support commands that interpret suitable contents as integers. A counter should use an atomic increment rather than a client-side read followed by a write. Expiry, numeric validity and concurrent updates are part of the key contract.

## How it works

- **Atomic increments:** INCR performs the read, integer conversion and increment as one server command. A GET followed later by SET creates an interleaving window in which two clients can compute the same next value. A successful SET only confirms that store, not that the entire read-modify-write sequence was isolated.
- **Worked example:** Two clients increment a zero counter. Two serialized INCR commands produce two. Two overlapping GET-and-SET pairs can both read zero and store one, losing one update even though both stores succeed.
- **Operational decisions:** Name counter keys by the entity and interval they measure. Plan expiry deliberately: replacing a value with SET does not generally preserve an earlier TTL unless an appropriate option is used. Validate range and error handling, and use a transaction or script when creating the counter and assigning its initial expiry must follow one coordinated rule.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
INCR page:42:views
GET page:42:views
SET greeting "hello" EX 30
TTL greeting
```

## Try it

1. Press play at the defaults. With Use atomic INCR commands = On, Overlap client read/write pairs = On, the Final counter reading is 2.
2. Replace INCR with overlapping read/write pairs. With Use atomic INCR commands = Off, Overlap client read/write pairs = On, the Final counter reading is 1.
3. Serialize the read/write pairs. With Use atomic INCR commands = Off, Overlap client read/write pairs = Off, the Final counter reading is 2.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: INCR](https://valkey.io/commands/incr/)
