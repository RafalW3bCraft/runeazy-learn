## Overview

An availability zone is a failure domain: a group of data centres whose power, cooling and networking are separate from the other zones of its region. AWS calls the property Availability Zone Independence, and states that generators and cooling equipment are not shared across zones. Running in three zones only contains a failure, though, if the service keeps that independence too: nothing in zone B or C may depend on something in zone A. This lesson runs one service in three zones of a region, with one outbound dependency, a NAT gateway, and fails zone A in two ways: outright, which health checks see, and gray, which they do not. It is a teaching model: the demand (600 requests a second), an instance's capacity (100 a second) and the gray failure rate (half of what touches the zone) are made up; the routing arithmetic is exact.

## How it works

- **A zone is a failure domain:** spread across three zones, the service loses a third of its instances when one zone goes down. Health checks to that zone go unanswered and the load balancer stops sending there. With 9 instances for a load that needs 6, the 6 left carry everything: the static stability of the regions lesson.
- **Hidden cross-zone dependencies:** a zone failure spreads to the zones that depend on it. AWS creates a NAT gateway in one zone, and its documentation warns that if several zones share one and its zone goes down, resources in the other zones lose internet access. The advice is a NAT gateway in each zone, with each zone routed to its own. A dependency counts wherever a request goes: databases, caches, queues, endpoints.
- **Gray failure:** a zone can be impaired without being down: a network device dropping some packets, a disk running slow. Huang and colleagues call this gray failure and name its key trait differential observability: the system's failure detector sees nothing wrong while applications suffer. A health check that calls the instance, but not the path a real request takes, passes while requests fail.
- **Zonal shift:** when monitoring shows a zone is impaired, an operator, or an automated rule, can tell the load balancer to stop sending traffic there. AWS's zonal shift does this for Application and Network Load Balancers, for between a minute and three days. It moves traffic only; anything still routed through the zone is still affected.
- **Capacity to shift into:** a shift takes a zone's instances out of service, so the zones left must carry the whole load. AWS's documentation says to prescale for it. With 6 instances for a 600-request load, shifting away from zone A leaves 4, and a third of requests are turned away.

## Try it

1. Press play at the defaults: zone A healthy, no zonal shift, one NAT gateway in each zone, 9 instances. **Requests failed** reads 0% and **Load per instance** 67%.
2. Set **Zone A** to Down. Its health checks fail and its 3 instances leave service: **Instances in service** reads 6 of 9, **Load per instance** 100%, and **Requests failed** stays at 0%.
3. Set **Zone A** to Gray: half of what touches it fails. **Zone A health check** reads passing, and **Requests failed** reads 25%: a third of requests go to zone A and three quarters of those fail.
4. Set **Zonal shift** to On: away from zone A. **Requests failed** reads 0% again with **Instances in service** at 6 of 9.
5. Set **Zonal shift** to Off, **Zone A** to Down and **NAT gateways** to One, in zone A. **Requests failed** reads 100%: zones B and C have healthy instances but no way out.
6. Set **Zone A** to Gray and **Zonal shift** to On. **Requests failed** reads 50%: the shift moved the requests, but every outbound call still goes through zone A.
7. Set **NAT gateways** back to One in each zone and **Instances** to 6. **Requests failed** reads 33.3% and **Turned away** 33.3%: 4 instances are left for a load that needs 6.

## Model limits

One region, three zones, one dependency. The load balancer is assumed to survive a zone failure, and health checks are exact: all of a dead zone's instances fail them and none of a gray zone's do. A gray zone fails each touch independently with probability one half, so a request that touches it twice fails three times in four. Real gray failures are slow, partial and changing; finding them takes monitoring of real requests per zone.

## Sources

- [AWS Fault Isolation Boundaries: Availability Zones](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/availability-zones.html): Availability Zones (Availability Zone Independence; generators and cooling not shared across zones)
- [AWS: NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html): each NAT gateway is created in a specific Availability Zone; create a NAT gateway in each zone, routed to resources in the same zone; resources in other zones lose internet access if the shared gateway's zone is down
- [AWS: Zonal shift in ARC](https://docs.aws.amazon.com/r53recovery/latest/dg/arc-zonal-shift.html): what zonal shift does; durations from one minute to three days; prescale and have enough capacity in the other zones; Supported resources (Application and Network Load Balancers)
- [Huang et al., Gray Failure: The Achilles' Heel of Cloud-Scale Systems (HotOS 2017)](https://www.microsoft.com/en-us/research/publication/gray-failure-achilles-heel-cloud-scale-systems/): abstract; 2.2 Under the radar of failure detectors; 3 differential observability
- [AWS: Summary of the Amazon EC2 and Amazon EBS Service Event in the Tokyo (AP-NORTHEAST-1) Region (August 2019)](https://aws.amazon.com/message/56489/): summary of the event; update of August 28, 2019
- [Mike Furr, Static stability using Availability Zones (Amazon Builders' Library, 2019)](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/): Static stability; Active-active on Availability Zones
