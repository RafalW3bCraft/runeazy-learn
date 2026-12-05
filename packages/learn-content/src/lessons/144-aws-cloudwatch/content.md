## Overview

Amazon CloudWatch stores a metric as data points, and a metric alarm watches them. The alarm does not react to raw samples: it makes one data point per period, looks at the most recent few, and changes state when enough of them breach the threshold. Here the CloudWatch agent on one Linux server publishes its memory use every 60 seconds, and an alarm watches the Average against 80%. Three incidents are replayed against the alarm you configure: a 1-minute spike from 40% to 95%, a leak that holds 95%, and a frozen host that stops reporting. You choose the Period, the Datapoints to Alarm out of 3 Evaluation Periods, and how missing data is treated. This model counts whole periods from the start of each incident and uses an evaluation range of 5 data points for both periods; a real alarm slides its window every minute, and AWS says the exact range depends on the period.

## How it works

- **A data point per period:** Period is the length of time used to create each data point, with a statistic such as Average. The 1-minute spike is a breaching data point of 95% at a period of 1 minute, but only (95 + 4 x 40) / 5 = 51% at 5 minutes.
- **M out of N data points:** Evaluation Periods (N) is how many of the most recent data points the alarm evaluates. Datapoints to Alarm (M) is how many of them must breach for the ALARM state. They do not have to be consecutive.
- **One spike should not page:** with 1 out of 3, a single breaching data point puts the alarm in ALARM, and it stays there for 3 periods until that point leaves the window. With 2 out of 3 the same spike changes nothing.
- **Detection takes M periods:** a lasting fault needs M breaching data points, about M x Period: 2 minutes for 2 out of 3 at 1 minute, 10 minutes at 5 minutes. An alarm with a period of a minute or more is evaluated every minute.
- **Missing data has four treatments:** a data point that never arrives is missing. TreatMissingData is missing (the default: INSUFFICIENT_DATA once every data point in the range is missing), notBreaching (counts as good), breaching (counts as bad) or ignore (the state stays as it was).
- **The alarm looks back before it fills:** CloudWatch retrieves more data points than N, the evaluation range: 5 in the user guide's examples with N = 3. While at least 3 real ones remain it evaluates those, and it fills gaps only when fewer are left. With breaching and 2 out of 3, a frozen host alarms after 4 missing data points.

## Try it

1. Press play at the defaults: Period 1 minute, 1 out of 3, missing data treated as missing. **Fault alarm after** reads 1 min, but **False alarms** reads 1 and **Silent host** INSUFFICIENT_DATA.
2. Set **Datapoints to Alarm** to 2. **False alarms** reads 0 and **Fault alarm after** 2 min.
3. Set **Treat missing data** to breaching. **Silent host** reads ALARM after 4 min and **Incidents notified** 2 of 2.
4. Set **Period** to 5 minutes. **Fault alarm after** reads 10 min, **Spike data point** 51% and **Silent host** ALARM after 20 min.

## Sources

- [Alarm evaluation (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation.html): Period, Evaluation Periods and Datapoints to Alarm; M out of N alarms whose breaching data points need not be consecutive; the three alarm states; evaluation every minute for periods of a minute or more
- [Configuring how CloudWatch alarms treat missing data (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarms-and-missing-data.html): the four treatments and the default of missing; the evaluation range; the example tables this lesson's evaluation follows
- [Using Amazon CloudWatch alarms (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Alarms.html): what a metric alarm is; actions run only when the state changes; alarm history is kept for 30 days; limits on Period multiplied by Evaluation Periods
- [Alarm actions (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-actions.html): actions for the transition into each of the three states, such as notifying an Amazon SNS topic
- [PutMetricAlarm (Amazon CloudWatch API Reference)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/API_PutMetricAlarm.html): the alarm's parameters; TreatMissingData defaults to missing; a new alarm starts in INSUFFICIENT_DATA
- [Metrics concepts (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch_concepts.html): data points, periods, statistics and standard one-minute resolution
- [Manually create or edit the CloudWatch agent configuration file (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch-Agent-Configuration-File-Details.html): metrics_collection_interval defaults to 60 seconds; the default namespace is CWAgent
- [Metrics collected by the CloudWatch agent (Amazon CloudWatch docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/metrics-collected-by-CloudWatch-agent.html): mem_used_percent, the percentage of memory in use
- [put-metric-alarm (AWS CLI Command Reference)](https://docs.aws.amazon.com/cli/latest/reference/cloudwatch/put-metric-alarm.html): the command and options used to create the alarm in the inside view
