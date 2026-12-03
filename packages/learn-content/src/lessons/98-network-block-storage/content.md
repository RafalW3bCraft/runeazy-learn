## Overview

A cloud VM's disk is usually not in the VM's server at all. It is a **network block device**: the VM sees an ordinary disk, but every read and write travels to storage servers that keep two copies of the data. That design lets a volume outlive its server and move between VMs, but it makes each I/O a network round trip. This lesson models an Amazon EBS gp3 volume and asks what limits its speed, and what happens when a storage server fails.

## How it works

- **Remote disk:** each I/O goes over the network to storage servers and back before it is complete. AWS describes gp3 latency as single-digit milliseconds; the model assumes 1 ms per I/O.
- **IOPS and throughput limits:** a volume is provisioned with a ceiling on operations per second and on MiB per second. gp3 starts at 3,000 IOPS and 125 MiB/s and can be raised to 80,000 IOPS and 2,000 MiB/s. Large I/Os hit the throughput ceiling first: at 256 KiB, 125 MiB/s allows only 500 IOPS.
- **Queue depth:** with one I/O in flight and 1 ms each, at most 1,000 complete per second, whatever the volume allows. Keeping more in flight raises IOPS until the ceiling: AWS recommends a queue depth of one for every 1,000 provisioned IOPS. Beyond that, extra I/Os only wait in line.
- **Latency:** IOPS = queue depth / latency, so lower latency gives more IOPS at the same depth. AWS's io2a volumes average under 500 microseconds for 16 KiB I/Os; at 0.5 ms one I/O in flight gives 2,000 IOPS.
- **Replication:** EBS keeps each volume on a primary and a replica storage server, and writes flow down a chain from the instance to the primary to the replica. gp3 is designed for 99.8 to 99.9% durability, at most two volume failures per 1,000 a year.
- **Configuration store:** when the primary fails, a configuration store must name a new primary atomically before I/O resumes. In April 2011 that store shared a database with EBS's API traffic; it browned out and 13% of EBS volumes in one Availability Zone became unavailable.

## Try it

1. Press play at the defaults: gp3 at 3,000 IOPS, 1 ms per I/O, 16 KiB I/Os, queue depth 1. **IOPS** reads 1,000, **Limited by** latency and **Queue depth to fill** 3.
2. Set **Queue depth** to 4. **IOPS** reads 3,000, **Limited by** IOPS limit, and **I/O latency** 1.33 ms.
3. Set **Queue depth** to 32. **IOPS** stays 3,000 and **I/O latency** rises to 10.67 ms: the extra I/Os only queue.
4. Set **I/O size** to 256 KiB. **IOPS** falls to 500 and **Throughput** reads 125 MiB/s: **Limited by** throughput limit.
5. Set **Primary server** to failed. **IOPS** stays 500, but **Copies of new writes** reads 1: the replica took over.
6. Set **Configuration store** to overloaded. **IOPS** reads 0: no new primary can be named, so every I/O waits.

## Model limits

Latency per I/O is fixed at 1 ms or 0.5 ms; real latency varies with load, I/O size and the volume type, and AWS gives only single-digit milliseconds for gp3. Every I/O is the same size and kept at a fixed queue depth. Failover is instant once the configuration store answers, and re-mirroring to a new replica is not modelled; the volumes shown are gp3 settings, not every volume type.

## Sources

- [Amazon EBS User Guide: General Purpose SSD volumes](https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html): gp3 single-digit millisecond latency; 99.8 to 99.9% durability, AFR no higher than 0.2%; baseline 3,000 IOPS and 125 MiB/s; up to 80,000 IOPS and 2,000 MiB/s; io2a average latency under 500 microseconds for 16 KiB I/O
- [Amazon EBS User Guide: Amazon EBS I/O characteristics and monitoring](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-io-characteristics.html): I/O size capped at 256 KiB for SSD volumes; sequential I/Os merged and large ones split; queue length and latency; average queue depth of one per 1,000 provisioned IOPS; large I/Os reach the throughput limit before the IOPS limit
- [Brooker et al., Millions of Tiny Databases (Physalia), NSDI 2020](https://www.usenix.org/conference/nsdi20/presentation/brooker): 1 (EBS chain replication from client to primary to replica; configuration master needed on failure, latency critical because volume I/O is blocked until complete); 1.1 (21 April 2011: 13% of EBS volumes in one AZ unavailable; replication configuration shared a database with API traffic; control-plane brownout); 1.2 (each key needed only by the instance, primary and replica)
