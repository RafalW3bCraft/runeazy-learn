## Overview

Cloud Logging receives every log entry a project writes and passes it through the Log Router, where sinks decide whether the entry is stored in a log bucket, sent to another destination, or dropped. Cloud Monitoring then alerts on what the logs show. Here a checkout service on GKE writes 20 GiB of log entries a day: 15 GiB of DEBUG, 4 GiB of INFO and WARNING, and 1 GiB of ERROR, this example's volumes. You choose an exclusion filter for the _Default sink, how long the _Default bucket keeps entries, and whether a second sink archives to Cloud Storage. The charge shown assumes a steady 30-day month at the list prices read in December 2026, and leaves out Cloud Storage and metric charges.

## How it works

- **Every entry passes the Log Router:** each project has a Log Router. Every sink in the project checks each entry on its own, and routes it when the entry matches the sink's inclusion filter and none of its exclusion filters. Several sinks can route the same entry.
- **Two buckets come built in:** the _Required bucket keeps Admin Activity, System Event and Access Transparency audit logs for 400 days. You cannot change that period, delete the bucket or edit its sink, and it is not charged. The _Default bucket keeps everything else for 30 days unless you set between 1 and 3650 days.
- **Exclusion filters drop entries before storage:** an exclusion filter on the _Default sink, such as severity=DEBUG, stops matching entries from being stored; a sink can have up to 50. Here it cuts 20 GiB a day to 5. Excluded entries cannot be searched in Logs Explorer, and the filter runs after the Logging API has received them, so it saves no write quota.
- **Sinks decide independently:** an archive sink with its own filter routes all 20 GiB a day to Cloud Storage even while the _Default sink excludes 15 of them. Cloud Storage receives the entries in hourly batches, and a sink never routes entries that arrived before it was created.
- **Alerts see different entries:** a user-defined log-based metric counts included and excluded entries, so a metric-based alerting policy on it still fires. A log-based alerting policy, like the system-defined metrics, only sees entries that a sink routed to a log bucket: exclude every container entry and that alert stays silent.
- **Storage and retention are charged apart:** Logging charges $0.50 per GiB stored in log buckets after the first 50 GiB per project each month, and $0.01 per GiB per month for entries kept past 30 days; routing is free. Here 20 GiB a day costs 275 USD a month, and 5 GiB a day kept 90 days costs 53.

## Try it

1. Press play at the defaults: no exclusion filter, 30 days, no archive sink. **Logging charge** reads 275 USD/month and **Stored per day** 20 GiB.
2. Set **Exclusion filter** to DEBUG only. **Stored per day** reads 5 GiB and **Logging charge** 50 USD/month; both alerts still fire.
3. Set **Exclusion filter** to All container logs. **Errors searchable** reads 0 days and **Log-based alert** silent, while **Metric alert** still fires.
4. Set it back to DEBUG only, set **_Default retention** to 90 days and switch on **Archive sink**. **Archived per day** reads 20 GiB, **Errors searchable** 90 days and **Logging charge** 53 USD/month.

## Sources

- [Route log entries (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/routing/overview): each project has a Log Router; every sink evaluates an entry independently, so several sinks can route it; a sink routes an entry that matches its inclusion filter and no exclusion filter; exclusion filters apply after the Logging API receives entries; the _Required and _Default sinks; destinations; sinks cannot route retroactively; which entries log-based metrics count
- [Store log entries (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/store-log-entries): the _Required bucket keeps a fixed set of audit logs for 400 days and cannot be changed; the _Default bucket keeps other entries for 30 days unless custom retention is configured
- [Quotas and limits (Cloud Logging docs)](https://docs.cloud.google.com/logging/quotas): retention of _Default and user-defined buckets in a project is configurable between 1 day and 3650 days; 50 exclusion filters per sink; 200 sinks per project
- [Configure log buckets (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/buckets): gcloud logging buckets update with --retention-days; a 7-day grace period after shortening retention; extending retention is not retroactive
- [Log-based metrics overview (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/logs-based-metrics): system-defined metrics are calculated from included logs only, user-defined metrics from included and excluded logs; bucket-scoped metrics count entries stored in that bucket
- [Monitor your logs (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/alerting/monitoring-logs): log-based alerting policies scan an entry when a sink routes it to a log bucket, and cannot monitor entries that are not stored in log buckets; 20 alerts a day per policy
- [Route logs to supported destinations (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/export/configure_export_v2): creating sinks with gcloud logging sinks create, inclusion and exclusion filters, the sink's writer identity
- [View logs routed to Cloud Storage (Cloud Logging docs)](https://docs.cloud.google.com/logging/docs/export/storage): entries are saved to Cloud Storage in hourly batches and typically appear within 2 to 3 hours
- [Google Cloud Observability pricing (Google Cloud)](https://cloud.google.com/products/observability/pricing): Logging storage $0.50 per GiB after the first 50 GiB per project per month; retention $0.01 per GiB per month past 30 days; no charge for routing or for the _Required bucket
- [Alerting overview (Cloud Monitoring docs)](https://docs.cloud.google.com/monitoring/alerts): alerting policies, alerts and notification channels; metric-based and log-based alerting policies
