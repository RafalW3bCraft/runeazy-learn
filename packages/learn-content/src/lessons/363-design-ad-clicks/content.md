## Overview

An ad click aggregator turns a firehose of taps into numbers people are billed on: clicks per ad per minute, shown on the advertiser's dashboard and charged against their budget. Every tap must count once, even though networks resend events and the processing job will crash and replay. Uber published how it does this for Uber Eats ads: Kafka for the event log, Apache Flink to deduplicate and aggregate with exactly-once output, and Apache Pinot for real-time queries.

## How it works

- **Duplicates are normal:** The app sends each tap with an event ID it generated. If the request times out after the event was written, the app resends it, and Kafka now holds two records with the same ID. Here 10 taps on ad-42 in the 10:01 minute and 4 resends make 14 events in the topic.
- **Deduplicate by event ID:** The Flink job keys events by their ID and keeps the IDs it has seen in keyed state, with a time to live longer than any resend. A repeated ID is dropped, so the 4 resends never reach a count. Turn it off and the minute reports 14 clicks and the advertiser pays for 4 taps that did not happen.
- **Count in one-minute windows:** Clicks are counted per ad in one-minute tumbling windows. When the 10:01 window closes, one aggregate comes out: ad-42, 10:01, 10 clicks. Late events older than the allowed lateness are counted separately rather than silently changing a closed minute.
- **Commit with the checkpoint:** A crash makes Flink rewind to its last checkpoint and replay. Uber runs the job with Kafka transactions: output is written uncommitted and committed with each checkpoint (every 2 minutes in their write-up), and readers use `isolation.level=read_committed`, so a replay never shows twice. Each aggregate also carries a record UUID; Pinot upserts on it and the budget service uses it as an idempotency key.

## Try it

1. Press play at the defaults: 4 resent clicks, deduplication on. All 10 clicks and 4 resends go through ingest into Kafka; Flink drops the 4 repeated IDs and sends one total to Pinot and the budget. **Reported clicks** reads 10 and **Duplicates dropped** reads 4.
2. Set **Deduplication** to Off and keep **Resent clicks** at 4. The resends reach the count. **Reported clicks** reads 14 and **Charged** reads 7.
3. Set **Resent clicks** to 8 and keep **Deduplication** Off. **Events in Kafka** reads 18 and **Reported clicks** reads 18.

## Sources

- [Uber Engineering: Real-Time Exactly-Once Ad Event Processing with Apache Flink, Kafka, and Pinot (2021)](https://www.uber.com/blog/real-time-exactly-once-ad-event-processing/)
- [Apache Flink: Kafka connector, exactly-once delivery](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/)
- [Apache Flink: windows](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/operators/windows/)
- [Apache Pinot: upsert](https://docs.pinot.apache.org/manage-data/data-import/upsert-and-dedup/upsert)
- [Checkpointing, Apache Flink 2.3](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/checkpointing/): checkpointing is off by default with no default interval; checkpoint timeout defaults to 10 min
