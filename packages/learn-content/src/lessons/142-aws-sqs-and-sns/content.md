## Overview

Amazon SNS pushes each message published to a topic to every subscriber. Amazon SQS stores messages in a queue until a consumer polls for them, processes them and deletes them. Together they fan one event out to several consumers that each work at their own pace. Here an order is published to a topic with two subscribed queues. You set the invoice queue's visibility timeout, how long its workers take to process a message, and whether the worker crashes.

## How it works

- **A topic pushes and a queue is polled:** SNS sends a published message to every subscription of the topic. Each subscribed SQS queue gets its own copy and keeps it until its own consumers receive and delete it, so trouble in one queue does not touch the other.
- **Receiving hides a message for a while:** ReceiveMessage does not remove a message. It stays in the queue, hidden from other consumers for the visibility timeout: 30 seconds by default, from 0 seconds to 12 hours. The consumer calls DeleteMessage with its receipt handle when the work is done.
- **Slow processing means a second delivery:** a message that is not deleted before the timeout expires becomes visible again, and another worker receives it. With a 30 second timeout and 45 seconds of work, this model delivers each order 2 times and makes 2 invoices. The model assumes a worker is always polling and that the first worker's late delete removes the message; AWS warns that a delete with an old receipt handle might not, so a real queue can redeliver more often.
- **Standard queues deliver at least once:** even with a good timeout, a standard queue can on rare occasions deliver a message more than once, and its ordering is best effort, so AWS asks you to make consumers idempotent. FIFO queues add strict order within a message group and exactly-once processing, at a limited rate.
- **A redrive policy sets failures aside:** a redrive policy names a dead-letter queue and a maxReceiveCount, 5 in this example. When a message's receive count exceeds it, SQS moves the message to the dead-letter queue, where it waits to be inspected and no longer circulates.
- **A long timeout delays every retry:** a crashed worker tells SQS nothing, so its message returns only when the timeout expires. At 60 seconds, 5 receives take 300 seconds to reach the dead-letter queue; at 120 seconds, 600. A heartbeat that extends the timeout with ChangeMessageVisibility lets the timeout stay short.

## Try it

1. Press play at the defaults: visibility timeout 30 s, processing time 45 s. **Receives per message** reads 2 and **Invoices per order** 2.
2. Set **Visibility timeout** to 60 s. **Receives per message** reads 1 and **Invoices per order** 1.
3. Switch on **Worker crashes**. **Invoices per order** reads 0 and **Dead-lettered after** 300 s.
4. Set **Visibility timeout** to 120 s. **Dead-lettered after** reads 600 s.

## Sources

- [Amazon SQS visibility timeout (Amazon SQS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html): a received message stays in the queue but is hidden; default 30 seconds; not deleted in time, it becomes visible again; a timeout set too high delays retries; ChangeMessageVisibility and the 12 hour limit; about 120,000 in-flight messages on a standard queue
- [Processing messages in a timely manner in Amazon SQS (Amazon SQS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/best-practices-processing-messages-timely-manner.html): a timeout shorter than the processing time causes a duplicate receive; a long one delays the next attempt; the heartbeat pattern
- [Using dead-letter queues in Amazon SQS (Amazon SQS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html): the redrive policy and maxReceiveCount; same account and Region; retention of the dead-letter queue
- [SetQueueAttributes (Amazon SQS API Reference)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/APIReference/API_SetQueueAttributes.html): VisibilityTimeout 0 to 43,200 seconds, default 30; MessageRetentionPeriod 60 seconds to 14 days, default 4 days; maxReceiveCount default 10, the message moves when its receive count exceeds it
- [DeleteMessage (Amazon SQS API Reference)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/APIReference/API_DeleteMessage.html): delete with the receipt handle of the most recent receive; an old handle succeeds as a request but might not delete the message
- [Amazon SQS queue types (Amazon SQS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html): standard queues, at-least-once delivery and best-effort ordering; FIFO queues, exactly-once processing and 300 API calls a second per action
- [Amazon SQS short and long polling (Amazon SQS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html): long polling waits up to 20 seconds
- [What is Amazon SNS? (Amazon SNS docs)](https://docs.aws.amazon.com/sns/latest/dg/welcome.html): topics, subscribers and the fanout scenario
- [Fanout Amazon SNS notifications to Amazon SQS queues for asynchronous processing (Amazon SNS docs)](https://docs.aws.amazon.com/sns/latest/dg/sns-sqs-as-subscriber.html): SNS pushes, SQS is polled; the JSON document a subscribed queue receives
- [Subscribing an Amazon SQS queue to an Amazon SNS topic (Amazon SNS docs)](https://docs.aws.amazon.com/sns/latest/dg/subscribe-sqs-queue-to-sns-topic.html): the queue policy that lets the topic send messages
