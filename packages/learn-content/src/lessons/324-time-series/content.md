## Overview

A time-series database stores measurements that arrive in time order and answers questions about time windows: the last 5 minutes of request counts, the same hour yesterday. The Prometheus TSDB is a widely used open-source example. It names each series by a metric name plus labels, appends one sample per series on every scrape, keeps recent samples in memory in the head block and writes older ones to disk in two-hour blocks. A query's cost is the number of series it selects times the samples in its window.

## How it works

- **A series is a name plus labels:** `http_requests_total{job="checkout", pod="checkout-1"}` is one series; another pod is another series. The index maps every label pair to the series that carry it, so a selector such as `{job="checkout"}` becomes a list of series ids before a single sample is read. A selector that matches nothing returns no series at all.
- **Samples arrive in time order:** Each scrape adds one sample, a timestamp and a value, to the end of each series. Prometheus never updates a sample in place. New samples go into the open chunk of their series in the head block, which holds up to 120, and into the write-ahead log for crash recovery. Compressed, a sample costs about 1 to 2 bytes on disk.
- **A query reads series times window:** At the default scrape_interval of 1 minute, `rate(http_requests_total{job="checkout"}[5m])` reads 5 samples from each of 10 series: 10 x 5 = 50 samples. Twice the series or twice the window doubles the work, and a panel that selects thousands of series over days can hit the query.max-samples limit of 50,000,000.
- **Old data lives in time blocks:** Every 2 hours the oldest head data is written to disk as an immutable block with its own index; at one sample a minute, a block holds 120 samples per series, 1,200 for these 10. A query for yesterday reads only the blocks that overlap its window. Background compaction merges blocks, and retention, 15 days by default, deletes whole blocks rather than single samples.

## Try it

1. Press play at the defaults: 10 selected series, a 5 minute window. Each scrape appends one sample per series, the panel query reads the window from the head block, yesterday comes from a block on disk and the misspelt job finds no series. **Samples scanned** reads 50.
2. Set **Selected series** to 20 and keep **Window minutes** at 5. **Samples scanned** reads 100, **Chunks read** reads 20 and **Lines** reads 20.
3. Set **Window minutes** to 10 and **Selected series** to 10. **Samples scanned** reads 100, the same as 20 series over 5 minutes, while **Chunks read** stays at 10.

## Sources

- [Prometheus: storage (blocks, WAL, retention, bytes per sample)](https://prometheus.io/docs/prometheus/latest/storage/)
- [Prometheus: data model (metric names, labels, series)](https://prometheus.io/docs/concepts/data_model/)
- [Prometheus: querying basics (range vector selectors)](https://prometheus.io/docs/prometheus/latest/querying/basics/)
- [Ganesh Vernekar: Prometheus TSDB, the head block](https://ganeshvernekar.com/blog/prometheus-tsdb-the-head-block/)
