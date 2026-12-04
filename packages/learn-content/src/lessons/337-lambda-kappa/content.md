## Overview

Lambda and Kappa are two answers to one question: how do you keep a derived view, such as revenue per shop, correct when the code that computes it changes or has a bug? Lambda, named by Nathan Marz, computes the view twice, once in batch over all data and once in a stream over recent data. Kappa, named by Jay Kreps in 2014, keeps the input in a log and recomputes by replaying it through a new version of the one streaming job. Here an orders service writes about 500 orders a second to Kafka, Flink job v1 maintains revenue_v1 in PostgreSQL, and a new Flink job v2 replays 7 days of orders to build revenue_v2 before the dashboard switches.

## How it works

- **Lambda runs the logic twice:** A batch layer, typically Spark or Hadoop over the master dataset in S3 or HDFS, recomputes the full view every few hours. A speed layer, a stream job, covers the hours since the last batch run, and a serving layer merges the two at query time. Recomputing from raw data fixes bugs and code changes, but as Kreps points out, you now keep the same logic correct in two systems with different programming models, which he found really hard to keep in sync.
- **Kappa replays the log instead:** Keep the input in Kafka for as long as you may need to reprocess. To change the logic, start a second instance of the job reading from the earliest offset and writing to a new table, revenue_v2. When it has caught up, point readers at the new table, then stop the old job and drop the old table. There is one codebase, and the old output stays live until you switch.
- **Replay must outrun live traffic:** The new job starts 168 hours of traffic behind and orders keep arriving while it works. Replaying at 8x live speed it gains 7 hours every hour, so it catches up after 168 / 7 = 24 hours. At 2x the same replay takes 168 hours; at 1x it never catches up. Give the replay job more parallelism than the live one, up to the topic's partition count.
- **Retention decides what you can rebuild:** A replay can only see what the topic still holds. Kafka's default retention.ms is 7 days; Kreps suggests keeping as much as you may need to reprocess, such as 30 days, and calls long retention natural and economical. Tiered storage, production-ready since Kafka 3.9, moves old segments to object storage so long retention does not fill broker disks. Anything older than retention needs a batch path or a snapshot.

## Try it

1. Press play at the defaults: 7 history days, replay speed 8. Orders flow into Kafka, job v1 keeps revenue_v1 current, job v2 replays from the earliest offset into revenue_v2, and the dashboard keeps reading v1. **Backlog h** reads 168 and **Catch-up h** reads 24.
2. Set **Replay speed** to 2 and keep **History days** at 7. **Catch-up h** rises to 168.
3. Set **History days** to 30 and **Replay speed** to 8. **Backlog h** climbs to 720 and **Catch-up h** to 103.

## Sources

- [Questioning the Lambda Architecture, Jay Kreps, O'Reilly Radar (July 2, 2014)](https://www.oreilly.com/radar/questioning-the-lambda-architecture/): Nathan Marz's Lambda Architecture; keeping code in two systems in sync is hard; retain the log in Kafka (30 days of retention to reprocess 30 days); a second job instance from the start into a new table, switch, then stop the old job and delete its table; temporarily 2x output storage; "Kappa Architecture"; Kreps building real-time infrastructure at LinkedIn
- [Kafka | Apache Flink (v2.3.0)](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/): KafkaSource builder with setGroupId and setStartingOffsets(OffsetsInitializer.earliest()), the default when no initializer is set
- [Topic Configs | Apache Kafka (4.4)](https://kafka.apache.org/44/configuration/topic-configs/): retention.ms 7 days by default, remote.storage.enable, local.retention.ms
- [Apache Kafka 3.9.0 Release Announcement (November 6, 2024)](https://kafka.apache.org/blog/2024/11/06/apache-kafka-3.9.0-release-announcement/): tiered storage is production-ready in Kafka 3.9
