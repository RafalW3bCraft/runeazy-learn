## Overview

Azure Service Bus is a message broker with queues and publish-subscribe topics. A sender that loses the acknowledgment of a send cannot tell whether the message arrived, so it sends again, and the queue can end up with two copies. Duplicate detection lets the queue drop the second copy, as long as it carries the same MessageId and arrives within the detection window. Here a checkout service sends orders to an orders queue, a network fault leaves 300 sends in doubt, and a payment worker charges a card for every order message it receives. You choose how duplicate detection and the MessageId are set up, the window, and how long the checkout takes to resend.

## How it works

- **A lost acknowledgment leaves doubt:** a send can be committed into the queue while its acknowledgment never reaches the client. The client is left in doubt, and a client that resends without duplicate detection puts the same order in the queue twice.
- **Detection drops a repeated MessageId:** with duplicate detection on, Service Bus logs the MessageId of every message sent during the window. A new message with a logged MessageId is reported as accepted, so the send succeeds, but it is dropped at once. Nothing but the MessageId is compared.
- **The MessageId must come from the business:** the MessageId is set by the application. Tying it to the business process, such as the order number, means a restarted sender rebuilds the same MessageId. A new GUID on every send never matches, so detection drops nothing.
- **The window decides how late a resend may be:** the window defaults to 10 minutes, with a minimum of 20 seconds and a maximum of 7 days. A resend that arrives after its original has left the window is stored as a new message. In this example a resend 13 minutes after the fault began lets 180 of the 300 orders through a 10-minute window.
- **A longer window costs throughput:** every recorded MessageId must be matched against each new message, so a longer window costs the queue throughput. Microsoft advises keeping it as small as possible on busy entities. At this example's 20 sends a second a 10-minute window holds 12,000 MessageIds.
- **Receivers still check for repeats:** duplicate detection covers the sender's side. On the receiving side a peek-locked message whose lock expires is delivered again, so receivers should check the MessageId and ignore work they have already done.

## Try it

1. Press play at the defaults: MessageId = order ID, window 10 min, resend after 8 min. **Charged twice** reads 0 and **Duplicates dropped** 300.
2. Set **Resend after** to 13 min. **Charged twice** reads 180 and **Duplicates dropped** 120.
3. Set **Detection window** to 20 min. **Charged twice** reads 0 and **IDs in history** 24000.
4. Set **Duplicate detection** to On, new GUID per send. **Charged twice** reads 300.

## Sources

- [Azure Service Bus duplicate message detection (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/duplicate-detection): a lost acknowledgment leaves the sender in doubt; a message with a MessageId logged in the window is reported as accepted and dropped; only the MessageId counts (with PartitionKey when partitioning is on); the window defaults to 10 minutes, 20 seconds to 7 days; a larger window costs throughput; not in the basic tier
- [Enable duplicate message detection (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/enable-duplicate-detection): enabled only when a queue or topic is created; the window can be changed later; az servicebus queue create --enable-duplicate-detection and --duplicate-detection-history-time-window
- [Message transfers, locks, and settlement (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/message-transfers-locks-settlement): peek-lock, a lock duration of 1 minute by default and 5 minutes at most, redelivery after the lock expires, and checking the message-id to spot repeated deliveries
- [Service Bus dead-letter queues (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-dead-letter-queues): the maximum delivery count, 10 by default, and the move to the dead-letter queue with the reason MaxDeliveryCountExceeded
- [Introduction to Azure Service Bus messaging (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-messaging-overview): queues, topics, sessions, transactions, dead-lettering and duplicate detection; AMQP 1.0 as the main protocol
- [azure.servicebus.ServiceBusMessage class (Azure SDK for Python)](https://learn.microsoft.com/en-us/python/api/azure-servicebus/azure.servicebus.servicebusmessage?view=azure-python): the message_id, session_id and partition_key arguments of a message
