## Overview

Azure Event Hubs takes in streams of events, keeps them in partitions for a retention period, and lets consumers pull them at their own pace. Event Grid does the opposite job for discrete events: it pushes each one to subscribers and retries when they fail. Here device telemetry, 4,000 events of 1 KB a second, flows into an event hub in a standard tier namespace, and processor instances read it; one reading in 200 is an alert that goes out through Event Grid. You choose the throughput units, the partition count and the number of processor instances.

## How it works

- **A throughput unit caps ingress:** in the standard tier one throughput unit (TU) allows ingress of 1 MB or 1,000 events a second, whichever comes first, and egress of 2 MB or 4,096 events a second. Ingress beyond the namespace's TUs is throttled with an EventHubsException whose reason is ServiceBusy.
- **Auto inflate scales up only:** auto inflate starts at the TUs you choose and raises them automatically, up to a maximum you set, as traffic grows. It never lowers them again when traffic drops.
- **Partitions cap parallel readers:** the partition count is fixed when a standard tier event hub is created. In a consumer group only one processor owns a partition at a time, so processors beyond the partition count are given none and sit idle.
- **Processors balance and checkpoint:** event processor clients share the partitions evenly through a checkpoint store such as Blob Storage, and record a checkpoint, the offset of the last processed event, per partition. A processor that takes over a partition resumes from that checkpoint.
- **Unread events expire:** events stay in the event hub only for the retention period, 1 hour by default in the standard tier and at most 7 days. Processors that fall behind for long enough find their oldest unread events gone.
- **Event Grid pushes and retries:** Event Grid pushes each event to its subscribers at least once. If a delivery fails it retries on an exponential schedule, by default up to 30 attempts or 1,440 minutes, then drops the event or dead-letters it to Blob Storage.

## Try it

1. Press play at the defaults: 2 TUs, 8 partitions, 4 processor instances. **Throttled ingress** reads 2000/s.
2. Set **Throughput units** to 2 TUs, auto inflate to 10. **Throughput units** reads 4 and **Falling behind** 1600/s.
3. Set **Processor instances** to 8. **Falling behind** reads 0/s and **Unread events expire** reads never.
4. Set **Partitions** to 4. **Idle processors** reads 4 and **Falling behind** 1600/s again.

## Sources

- [Scaling with Event Hubs (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-scalability): per TU, ingress up to 1 MB or 1,000 events a second and egress up to 2 MB or 4,096 events a second; ingress beyond the TUs throttled with ServiceBusy; up to 40 TUs shared by the namespace; partition count fixed at creation outside premium and dedicated; partitions are the ceiling for consumer parallelism and extra processors sit idle
- [Azure Event Hubs quotas and limits (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-quotas): standard tier limits: 40 TUs, 32 partitions per event hub, 20 consumer groups per event hub, 7 days maximum retention, 5 non-epoch receivers per consumer group
- [Auto inflate in Azure Event Hubs (standard tier) (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-auto-inflate): auto inflate, standard tier only, scales TUs up to the maximum you set and does not scale them down
- [Event Hubs features and terminology (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-features): consumer groups, offsets and checkpointing; retention defaults to 1 hour and events become unavailable when it expires
- [Partition load balancing for event processing (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-hubs/event-processor-balance-partition-load): event processor clients balance partition ownership through a checkpoint store and resume from the last checkpoint
- [Event Grid message delivery and retry (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/event-grid/delivery-and-retry): Event Grid push delivery, the retry schedule, 30 attempts and 1,440 minutes by default, and dead-lettering
