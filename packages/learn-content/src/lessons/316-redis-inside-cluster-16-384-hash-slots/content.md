## Overview

Cluster partitioning assigns keys to a fixed slot space and assigns slots to nodes. The slot function must be consistent across clients and servers. A node owning many slots is distinct from those slots receiving equal traffic.

## How it works

- **Hash tags and CRC16:** The documented function uses CRC16 XMODEM modulo 16384, using the contents of the first brace pair if nonempty. The implementation in this lesson hashes actual UTF-8 bytes and follows the tag selection rule. It computes slots rather than claiming to implement the full cluster routing or migration protocol.
- **Worked example:** The documented slot function computes CRC16 XMODEM over key bytes, or the contents of the first brace pair if nonempty, then reduces modulo 16384. foo maps to 12182 and bar to 5061. The key {foo}:bar hashes foo, so it shares slot 12182 despite its different full key bytes.
- **Operational decisions:** Use CLUSTER KEYSLOT to compare application assumptions with a real server. Avoid accidental hot tags that concentrate related traffic too heavily. Empty or unmatched braces follow specific fallback rules; do not substitute a generic language hash function or divide by the number of current nodes.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
CLUSTER KEYSLOT foo
# 12182
CLUSTER KEYSLOT bar
# 5061
CLUSTER KEYSLOT "{foo}:bar"
# 12182
```

## Try it

1. Press play at the defaults. With Key to hash = foo, the Key hash slot reading is 12182.
2. Hash bar instead of foo. With Key to hash = bar, the Key hash slot reading is 5061.
3. Hash a key with foo as a nonempty tag. With Key to hash = {foo}:bar, the Key hash slot reading is 12182.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Cluster specification](https://valkey.io/topics/cluster-spec/)
