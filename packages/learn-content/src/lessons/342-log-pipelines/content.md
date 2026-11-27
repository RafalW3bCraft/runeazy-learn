## Overview

Applications should not ship their own logs. They write lines to stdout, and a pipeline takes it from there: on Kubernetes the kubelet stores each container's output in files under /var/log/pods, an OpenTelemetry Collector on each node tails those files, batches the lines and sends them to Grafana Loki, which keeps them in object storage for Grafana to search. Every stage runs at its own speed, so the pipeline needs buffers, and every buffer has a size. Here a one-minute burst sends 40 batches of 1,000 lines a second while Loki takes 20: the Collector's sending queue fills after 50 s, and 200 batches, 200,000 lines, are dropped.

## How it works

- **A collector sits between apps and storage:** The filelog receiver reads the pod log files and parses the container runtime's format, processors add Kubernetes metadata and group lines with the batch processor, and the otlphttp exporter sends each batch to Loki's OTLP endpoint. Because the app only writes to stdout, a slow or unavailable Loki never blocks a checkout request, and the Collector can retry, compress and route without changing the app.
- **A queue absorbs a burst of limited size:** The exporter puts batches in a sending queue, 1,000 requests by default, and its consumers (10 by default) send them on. When Loki is over a tenant's ingestion rate it answers 429, and retry_on_failure keeps retrying with backoff (5 s, growing to 30 s, giving up after 300 s by default). With 40 batches a second in and 20 out, the queue grows by 20 a second and is full after 50 s. A queue can only smooth a burst; if input stays above output, no queue is big enough.
- **When the queue is full, drop or push back:** A full queue refuses new data and the Collector logs that it is dropping it: here 200 of the 2,400 batches in the burst are lost. Pushing back instead moves the buffer upstream. The filelog receiver can retry rather than drop, so it stops reading and the unread lines wait in the pod log files; but the kubelet rotates those at 10 MiB and keeps 5 files, so a long stall still loses the oldest lines. Decide where loss is acceptable, and measure it: the Collector exports counters of failed and enqueue-failed log records.
- **Persist the queue across restarts:** The sending queue lives in memory unless you give it storage. A Collector restarted during a Loki outage loses everything it had queued. With the file_storage extension the queue is written to the node's disk and resent after a restart, and the filelog receiver can record its file offsets there too, so it neither re-reads nor skips lines.

## Try it

1. Press play at the defaults: 40 batches in per second and Loki taking 20. Batches flow from the pods to the Collector and on to Loki, some come back as 429 and some are refused at the Collector. **Queue** reads 1000 and **Dropped** reads 200.
2. Set **Loki takes per second** to 30 and keep **Batches in per second** at 40. **Queue** falls to 600 and **Dropped** to 0.
3. Set **Batches in per second** to 60 and **Loki takes per second** to 20. **Dropped** climbs to 1,400 and **429/s** reads 40.

## Sources

- [OpenTelemetry Collector documentation](https://opentelemetry.io/docs/collector/)
- [OpenTelemetry Collector: exporter helper (sending_queue, retry_on_failure)](https://github.com/open-telemetry/opentelemetry-collector/blob/main/exporter/exporterhelper/README.md)
- [OpenTelemetry Collector contrib: filelog receiver](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/receiver/filelogreceiver)
- [Grafana Loki: ingesting logs with OpenTelemetry](https://grafana.com/docs/loki/latest/send-data/otel/)
- [Grafana Loki configuration: limits_config (ingestion_rate_mb)](https://grafana.com/docs/loki/latest/configure/)
- [Kubernetes: logging architecture and log rotation](https://kubernetes.io/docs/concepts/cluster-administration/logging/)
