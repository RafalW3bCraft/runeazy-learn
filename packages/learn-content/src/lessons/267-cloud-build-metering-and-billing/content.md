## Overview

A cloud provider has to turn what its customers run into an invoice. Here one customer's month is metered in VM time: 900 short CI VMs of 40 s each and 100 build VMs of 1.5 h each, 160 VM-hours in all. Each VM sends one usage event when it stops; a meter adds the events up for the month, and an invoice is drawn from the total when the month closes. You choose how VM time is rounded, whether the meter drops repeated event ids, and how long the invoice waits for late usage. The workload, the 5% of events sent twice and the 10 events held back by a collector restart are this example's numbers.

## How it works

- **A meter turns usage into events:** a meter does not watch VMs; it adds up events. Each event names the customer, a value (here the seconds a VM ran) and a timestamp, and carries an id. Stripe's meters work the same way: an event name, a payload with the customer and a value, and a sum, count or last value over the billing period. With raw ingestion every event is added, so whatever arrives twice is counted twice.
- **Per second billing has a minimum:** Amazon EC2 bills instance time in one-second increments with a minimum of 60 seconds, and provisioned EBS volumes the same way. Before October 2017 Linux instances were billed per hour, so a 40 s VM paid for a full hour. In this month the 60 s minimum adds 5 VM-hours to the 160 used; billing every started hour adds 940.
- **Senders retry so events repeat:** the collector sends an event and waits for a reply. If the reply is lost, it cannot tell whether the event arrived, so it sends it again. That is at-least-once delivery. CloudEvents expects this: an event re-sent after a network error may keep its id, and a consumer may treat the same source and id as a duplicate. Here 50 of the 1000 events are sent twice.
- **The meter drops a repeated id:** the meter keeps the ids it has counted and ignores a second copy. Stripe enforces a meter event identifier as unique within a rolling period of at least 24 hours, aimed at accidental retries, and generates one if you send none; send your own, the same on every resend. Without the check this month gains 8.25 VM-hours that nobody used. This model keeps every id for the whole month.
- **A period closes after a grace period:** a month ends at midnight, but its last events are still on the way. Stripe keeps a usage invoice as a draft for a finalisation grace period, 1 hour by default and at most 72 hours, and usage reported in that time for the past period is still added. A longer grace period catches more late usage but sends the invoice later; Stripe warns against one as long as the service period.
- **Late usage misses the invoice:** Stripe accepts an event stamped up to 35 days in the past, but accepting is not billing. Usage that arrives after the invoice is final shows in meter summaries and is added neither to that invoice nor to the next one, and a cancelled event on a final invoice does not correct it. Here a collector restart delivers 10 build VM events 1.5 h late: with a 1 h grace period, 15 VM-hours go unbilled.

## Try it

1. Press play at the defaults: per second with a 60 s minimum, duplicates dropped, a 3 h grace period. **VM-hours invoiced** reads 165.
2. Set **Billing granularity** to per started hour. Every 40 s CI VM now pays for an hour. **VM-hours invoiced** reads 1100.
3. Set granularity back and turn off **Drop repeated event ids**. The 50 resent events count twice. **VM-hours invoiced** reads 173.25.
4. Turn the id check back on and set **Invoice grace period** to 1 h. **Late events left out** reads 10 and **VM-hours invoiced** 150.

## Sources

- [Amazon EC2 Pricing](https://aws.amazon.com/ec2/pricing/): per-second billing, one-second increments with a minimum of 60 seconds, also for provisioned EBS volumes
- [Announcing Amazon EC2 per second billing (AWS What's New, October 2017)](https://aws.amazon.com/about-aws/whats-new/2017/10/announcing-amazon-ec2-per-second-billing/): Linux instances moved from per-hour to per-second billing with a 60 second minimum
- [CloudEvents 1.0.2 specification](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md): the id attribute; source + id unique for each distinct event; a re-sent duplicate may keep its id
- [Create a billing meter event (Stripe API reference)](https://docs.stripe.com/api/billing/meter-event/create): identifier unique within a rolling period of at least 24 hours; timestamp within the past 35 calendar days or up to 5 minutes ahead
- [Record usage for billing with the API (Stripe)](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api): identifiers against duplicate reports; the 35-day window decides acceptance, not invoicing; 1000 meter event calls a second
- [Configure an invoice finalisation grace period (Stripe)](https://docs.stripe.com/billing/subscriptions/usage-based/configure-grace-period): 1 hour by default, up to 72 hours; usage after it is added neither to the final nor to the next invoice
- [Create and configure a meter (Stripe)](https://docs.stripe.com/billing/subscriptions/usage-based/meters/configure): raw and pre-aggregated ingestion; sum, count and last; meter event adjustments within 24 hours
