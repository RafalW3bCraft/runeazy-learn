## Overview

Azure Container Apps runs containers as replicas of a revision and scales them with KEDA, Kubernetes Event-driven Autoscaling. A queue worker does not need HTTP traffic to scale: a custom scale rule watches the queue it reads. Here an order worker reads an Azure Service Bus queue through an azure-servicebus scale rule. A burst of 3,000 orders lands on the empty queue just after a poll; in this example each replica handles 1 order a second and a new replica needs 20 seconds to pull its image and start. You choose the messages per replica (the rule's messageCount), the minimum replicas and the maximum replicas.

## How it works

- **A scale rule wraps a KEDA scaler:** a custom scale rule takes any ScaledObject-based KEDA scaler. For Service Bus the type is azure-servicebus, with queueName, namespace and messageCount as metadata, and the connection comes from a secret or a managed identity. Adding or changing a rule creates a new revision.
- **Desired replicas divide the queue:** KEDA reads the queue length and computes desired replicas as ceil(queue length / messageCount). 3,000 orders at 5 messages per replica asks for 600, but the revision never goes past its maximum replicas: 10 by default, 1,000 at most.
- **Scale out doubles at each poll:** KEDA polls the queue every 30 seconds. From zero it scales to 1; after that each step goes to the smallest of the maximum, the desired count, and the larger of 4 and twice the current count, so the steps run 1, 4, 8, 16, 32.
- **Scaling to zero costs a cold start:** the minimum replicas default is 0, and a revision at zero incurs no usage charges. The price is waiting: the burst is seen at the next poll, up to 30 seconds later, and the first replica must still pull its image and start, 20 seconds in this example.
- **Minimum replicas stay warm:** with a minimum of 1 or more, replicas keep running with no work. A replica held at the minimum that does no work can be billed at the reduced idle rate; above the minimum every replica pays the active rate.
- **Scale in waits five minutes:** once the queue is empty, KEDA waits the 300-second cool down period before scaling the app to 0, and other scale downs wait for the 300-second scale down stabilization window. Every replica in the burst keeps running, and billing, for those five minutes.

## Try it

1. Press play at the defaults: 5 messages per replica, minimum 0, maximum 10. **Peak replicas** reads 10, **Desired replicas** 600 and **First order waits** 50 s.
2. Set **Maximum replicas** to 30. **Peak replicas** reads 30, **Backlog drained in** 241 s and **Replica-seconds** 11850.
3. Set **Messages per replica** to 500. **Desired replicas** reads 6, **Backlog drained in** 630 s and **Replica-seconds** 3630.
4. Set messages per replica back to 5, maximum back to 10 and **Minimum replicas** to 1. **First order waits** reads 0 s, **Idle replicas kept** 1 and **Backlog drained in** 369 s.

## Sources

- [Set scaling rules in Azure Container Apps (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/container-apps/scale-app): replicas per revision 0 to 10 by default and 1,000 at most; custom rules from KEDA scalers such as azure-servicebus with messageCount; polling interval 30 seconds, cool down period 300 seconds, scale down stabilization window 300 seconds, scale up steps 1, 4, 8, 16, 32 and desiredReplicas = ceil(currentMetricValue / targetMetricValue); without ingress, a scale rule or a minimum of 1, an app at zero has no way of starting back up
- [Billing in Azure Container Apps (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/container-apps/billing): a revision scaled to zero incurs no resource consumption charges; replicas at the minimum count that do no work can be billed at the idle rate; above the minimum all replicas pay the active rate
- [Reducing cold-start time on Azure Container Apps (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/container-apps/cold-start): after scaling to zero the next request triggers a cold start of pulling the image, provisioning resources and starting the code
- [Azure Service Bus scaler (KEDA documentation)](https://keda.sh/docs/2.18/scalers/azure-service-bus/): messageCount is the number of active messages in the queue to scale on, 5 by default
