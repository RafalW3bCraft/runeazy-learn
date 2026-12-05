## Overview

Azure Monitor alert rules watch a signal from your resources and, when a condition is met, fire an alert that runs an action group: an email, an SMS, a webhook. Here a web app on App Service returns HTTP 5xx errors for 30 minutes before it is fixed, and one alert rule watches it with a 15-minute lookback. You choose the signal (the Http5xx platform metric with a metric alert, or AppServiceHTTPLogs rows in Log Analytics with a log search alert), how often the rule checks, and whether it resolves automatically. Watch when the first alert fires, how many notifications reach the on-call engineer, and when the alert resolves.

## How it works

- **Alert rules check on a schedule:** a rule runs every Check every period (the evaluation frequency) and looks back over the Lookback period (the window size) each time. A metric alert in the template sample can check every 1, 5, 10, 15 or 30 minutes or every hour; a log search alert anywhere from every minute to once a day. In the worst case new data lands just after a check and waits a whole period.
- **Metrics arrive within a minute:** Azure platform metrics are available in the metrics database in under a minute, so a metric alert on Http5xx sees the outage almost at once. This model rounds that delay up to 1 minute: with 1-minute checks the first alert fires 2 minutes in.
- **Logs arrive minutes later:** resource logs usually reach a Log Analytics workspace 3 to 10 minutes after they happen, end to end (5 in this example). A log search alert retries until the data arrives, then fires: 6 minutes at best here. Microsoft suggests metric alerts if fired alerts lag more than 4 minutes.
- **The lookback holds the alert:** each check looks back over its whole window, so errors from the last minutes of the outage keep meeting the condition for 15 minutes after the fix. Only then can the alert start counting quiet checks towards resolving.
- **Stateful alerts fire once:** with Automatically resolve on, an alert is stateful: it fires once, stays fired, and sends a resolved notification when it clears. A metric alert resolves after three consecutive checks that don't meet the condition; a log search alert after 10 minutes at a 1-minute frequency, or three frequency periods at 5 to 15 minutes.
- **Stateless alerts keep firing:** with it off, an alert is stateless and fires each time the condition is met. A stateless log search alert notifies at every check that sees errors; a stateless metric alert notifies every 1 to 6 minutes under a 5-minute frequency, otherwise every one to two frequencies. No resolved notification follows.

## Try it

1. Press play at the defaults: a metric alert, Check every 1 minute, Automatically resolve on. **First alert after** reads 2 min, **Notifications sent** 2 and **Resolved after fix** 18 min.
2. Set **Signal** to Resource logs (log search alert). **First alert after** reads 6 min and **Resolved after fix** 29 min.
3. Turn **Automatically resolve** off. **Notifications sent** reads 44 and **Resolved notification** no.
4. Set **Check every** to 10 minutes. **Notifications sent** reads 4, but **First alert after** is now 15 min.

## Sources

- [Overview of Azure Monitor alerts (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-overview): stateful and stateless alerts; when stateful metric and log search alerts are resolved; notification spacing for stateless metric alerts
- [Create Azure Monitor metric alert rules (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-create-metric-alert-rule): aggregation type, Check every and Lookback period; Automatically resolve makes the alert stateful
- [Create Azure Monitor log search alert rules (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-create-log-alert-rule): frequency from one minute to one day, aggregation granularity, resolve time ranges, mute actions
- [Log data ingestion time in Azure Monitor (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/logs/data-ingestion-time): platform metrics in under a minute; resource logs usually 3 to 10 minutes end to end
- [Troubleshoot log alerts in Azure Monitor (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/alerts/alerts-troubleshoot-log): logs are more latent than metrics; consider metric alerts with more than a 4-minute delay; evaluations retry until data arrives
- [Azure Monitor service limits (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/fundamentals/service-limits): notification rate limits per alert rule, email address and phone number
