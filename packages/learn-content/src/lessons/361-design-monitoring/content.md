## Overview

A monitoring system answers two questions all day: what is every part of the system doing right now, and does anyone need to be woken up. Prometheus is the open-source standard for the first: it discovers targets, pulls their metrics every few seconds, stores each label combination as a time series and answers PromQL. Grafana draws the answers; alert rules in Prometheus fire into Alertmanager, which groups them and pages the person on call once.

## How it works

- **Pull every target on a schedule:** Prometheus watches the Kubernetes API for pods and scrapes each one’s /metrics endpoint every 15 seconds (the global default is 1 minute; 15 s is a common setting). Because Prometheus pulls, a pod that stops answering is visible at once: its synthetic up series reads 0.
- **A series per label combination:** Every distinct set of labels is its own series. 12 instances each exposing http_requests_total for 8 routes make 96 series, and Prometheus adds 5 of its own per target, such as up and scrape_duration_seconds: 12 x (8 + 5) = 156 active series, 624 samples a minute. A label with unbounded values, such as a user ID, multiplies that by the number of users.
- **Ask with PromQL:** Queries aggregate away the labels a question does not need. `sum by (route) (rate(http_requests_total[5m]))` reads all 96 request counters and returns 8 series, one line per route, which is what the Grafana panel draws.
- **Alert on rules, page in groups:** Alert rules are PromQL with a duration. `up == 0` for 1 minute makes TargetDown fire for the dead pod. Prometheus sends firing alerts to Alertmanager, which groups them by labels, waits 30 seconds for more of the same group, sends one page and repeats it every 4 hours while it still fires.

## Try it

1. Press play at the defaults: 12 instances, 8 route labels. Prometheus lists the pods, scrapes each one and gets 8 series back from every pod but the last, which times out; one TargetDown alert becomes one page. **Active series** reads 156 and **Targets up** reads 11.
2. Set **Instances** to 20 and keep **Route labels** at 8. **Active series** rises to 260, but **Panel series** stays at 8: the dashboard still draws one line per route.
3. Set **Route labels** to 12 and keep **Instances** at 20. **Active series** reads 340 and **Panel series** reads 12.

## Sources

- [Prometheus: configuration (scrape_interval, kubernetes_sd_configs)](https://prometheus.io/docs/prometheus/latest/configuration/configuration/)
- [Prometheus: jobs and instances (the automatic series per scrape)](https://prometheus.io/docs/concepts/jobs_instances/)
- [Prometheus: metric and label naming (cardinality)](https://prometheus.io/docs/practices/naming/)
- [Alertmanager: configuration (group_wait, group_interval, repeat_interval)](https://prometheus.io/docs/alerting/latest/configuration/)
- [Overview | Prometheus](https://prometheus.io/docs/introduction/overview/): built at SoundCloud, in use since 2012, joined the CNCF in 2016, pull model over HTTP
- [Cloud Native Computing Foundation announces Prometheus graduation (August 9, 2018)](https://www.cncf.io/announcements/2018/08/09/prometheus-graduates/): second CNCF project to graduate, after Kubernetes
- [Query functions | Prometheus](https://prometheus.io/docs/prometheus/latest/querying/functions/): rate() is a per-second rate that adjusts for counter resets
- [Alerting rules | Prometheus](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/): the for clause keeps an alert pending before it fires; alerts go to Alertmanager
