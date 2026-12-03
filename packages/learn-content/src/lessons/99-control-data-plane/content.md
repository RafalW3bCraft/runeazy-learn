## Overview

Every cloud service splits into two parts. The **control plane** creates, changes and deletes things: launching an EC2 instance, creating an S3 bucket. The **data plane** does the service's real job: the running instance, reads and writes to a disk, answers to DNS queries. Control planes are more complex and fail more often, so AWS designs data planes to keep working without them, a property it calls **static stability**. This lesson runs a service across three Availability Zones and asks what still works when the control plane is down.

## How it works

- **Two planes:** control planes provide the APIs to create, read, update, delete and list resources, and orchestrate many steps; data planes provide the service's primary function. AWS separates most of its services this way, and keeps data planes deliberately simpler.
- **Static stability:** the data plane keeps a local copy of what it needs and continues on it when the control plane is impaired. An EC2 host has everything it needs to route its instances' packets, so existing traffic keeps flowing; it just does not see new instances or rules.
- **Overprovisioning:** to survive losing a zone without launching anything, run spare capacity all the time. With three zones AWS overprovisions by 50%, so each zone runs at 66% of the load it was tested for.
- **Recovery that needs the control plane:** planning to launch replacements after a failure makes recovery depend on the control plane, plus everything a new server needs, at the moment the system is already impaired.
- **Fleet size mismatch:** data-plane fleets are often 100 times larger than their control planes. If they all call it at once, as after an outage, they can overwhelm it; spreading calls out, or letting the small fleet set the pace, avoids that.
- **Data plane first:** the data plane usually matters more to customers, runs at orders of magnitude more volume, and has fewer moving parts. AWS's EC2 data plane targets higher availability than its control plane.

## Try it

1. Press play at the defaults: control plane up, statically stable servers, 150% capacity, all zones healthy. **Requests served** reads 100% and **Spare capacity** 50%.
2. Set **Zone C** to impaired. **Requests served** stays 100%, **Capacity for demand 100** reads 100 and **Spare capacity** 0%.
3. Set **Capacity plan** to 100%, launch when needed. **Requests served** stays 100%: the control plane launches replacements.
4. Set **Control plane** to down. **Requests served** falls to 67% and **Can launch servers** reads no.
5. Set **Servers' configuration** to ask the control plane each time. **Requests served** reads 0%.
6. Set **Reconnect after outage** to all at once. **Reconnect load** reads 500%: the returning control plane is flooded.

## Model limits

Demand is a fixed 100 units and capacity divides evenly across zones; real load moves between zones and takes time to shift. Replacements launch instantly when the control plane is up, though real launches take minutes and need other systems too. A data plane that asks the control plane for every request fails completely when it is down; real systems often cache for a while. The control plane's capacity of 2,000 requests a second is an assumption, and the fleet of 10,000 servers follows AWS's 100-to-1 example.

## Sources

- [AWS Fault Isolation Boundaries: Control planes and data planes](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/control-planes-and-data-planes.html): terms from routers; control planes provide CRUDL APIs and complex workflows (EC2 launch steps); data planes provide the primary function (running instance, EBS reads and writes, S3 get and put, Route 53 answers); data planes simpler and more reliable
- [AWS Builders' Library: Static stability using Availability Zones](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/): static stability defined; scaling up after an impairment is less effective; overprovision so no new instances are needed; EC2 control plane tasks; EC2 data plane statically stable, hosts have local routing information; data plane higher availability target, orders of magnitude more volume; three zones overprovisioned by 50%, each at 66% of tested load
- [AWS Builders' Library: Avoiding overload in distributed systems by putting the smaller service in control](https://aws.amazon.com/builders-library/avoiding-overload-in-distributed-systems-by-putting-the-smaller-service-in-control/): data-plane fleets often 100 times the control plane or more; correlated calls after an outage or from retries can overload it; configuration via S3, static stability with the last known configuration; Hyperplane; control plane pushing at its own pace
