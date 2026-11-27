## Overview

Erasure coding adds parity fragments so data can survive missing fragments with less overhead than some replication schemes. The protection depends on a code, placement and failure pattern. Reconstruction can cost network and compute work that simple copy-count comparisons omit.

## How it works

- **Mechanism:** For the ideal MDS example, k data fragments and m parity fragments allow reconstruction from any k surviving fragments. The model uses k equal to four and counts available fragments without implementing encoding mathematics. A four-plus-two stripe has six fragments and tolerates two losses under that assumption.
- **Worked example:** An ideal four-data-plus-two-parity MDS stripe is reconstructable from any four of its six fragments. Two losses leave four and three losses leave only three. Adding a third parity fragment raises both tolerance and storage overhead; this example counts fragments without implementing an encoder.
- **Operational decisions:** Place fragments across the intended failure domains and budget for recovery I/O. Consider small writes, degraded reads, repair speed and pool support before choosing a profile. Fewer storage bytes do not imply identical latency or the same operational risk as full replicas.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
k=4 data fragments
m=2 parity fragments
encoded-fragments=6
minimum-for-ideal-MDS-reconstruction=4
three losses leave 3: reconstruction unavailable
```

## Try it

1. Press play at the defaults. With Parity fragments = 2, Lost fragments = 2, the Recoverable stripes reading is 1.
2. Lose three fragments from a four-plus-two stripe. With Parity fragments = 2, Lost fragments = 3, the Recoverable stripes reading is 0.
3. Use three parity fragments with three losses. With Parity fragments = 3, Lost fragments = 3, the Recoverable stripes reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://docs.ceph.com/en/latest/rados/operations/erasure-code/)
