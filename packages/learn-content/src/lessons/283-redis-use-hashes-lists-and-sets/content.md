## Overview

Choose a collection according to the behavior required by the application. Hashes model named fields, lists preserve positions and duplicates, and sets represent unique members. They are distinct contracts rather than interchangeable containers with different command names.

## How it works

- **Duplicate semantics:** Writing an existing hash field replaces its associated value. Pushing a repeated list value creates another list position, while adding an existing set member does not create a duplicate member. The example feeds the same a, b, a sequence into each structure so the duplicate behavior is visible.
- **Worked example:** The input sequence is a, b, a. A list keeps all three positions, a set has two unique members, and a hash has two field names because writing a again replaces its field value.
- **Operational decisions:** Match read and update patterns to a structure before optimizing storage. Lists can support simple queues but a pop alone is not an acknowledgment protocol. Sets do not preserve insertion order, and a large hash is still a large value that can make some operations expensive. Keep collection sizes and whole-value operations observable.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
HSET user:7 name Ada role learner
RPUSH jobs a b a
SADD active-users a b a
HLEN user:7
LLEN jobs
SCARD active-users
```

## Try it

1. Press play at the defaults. With Collection structure = List, the Stored entries reading is 3.
2. Store the inputs as set members. With Collection structure = Set, the Stored entries reading is 2.
3. Store them as hash field names. With Collection structure = Hash fields, the Stored entries reading is 2.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Data types](https://valkey.io/topics/data-types/)
