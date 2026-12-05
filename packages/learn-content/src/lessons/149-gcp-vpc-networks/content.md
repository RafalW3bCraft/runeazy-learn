## Overview

A Google Cloud VPC network is a private network for your virtual machines. The network is global: one network holds subnets in many regions, and VMs in different regions talk over internal addresses. Which connections actually get through is decided by VPC firewall rules. Here a network called shop-net has a web VM, web-1, at 10.10.0.5 in us-central1 and a database VM, db-1, at 10.20.0.9 in europe-west1. Three connections are tried: HTTPS from a client on the internet, a query from web-1 to db-1, and SSH from a scanner on the internet, which nobody wants. You choose the network tag on web-1, whether a rule allows the database port, and the priority of a deny rule for SSH. The names and ranges are this example's; the public addresses are documentation ranges.

## How it works

- **A VPC network is global:** a VPC network, with its routes and firewall rules, is a global resource, and each subnet is regional. Google Cloud creates a subnet route for every subnet range, so web-1 in us-central1 reaches db-1 in europe-west1 on its internal address, 10.20.0.9, with no peering, VPN or external address. A route is only a path, though: firewall rules still decide.
- **Ingress is denied unless a rule allows it:** when no rule matches a connection, Google Cloud applies an implied action: deny for traffic entering a VM, allow for traffic leaving it. So a network with no rules lets every VM call out and nothing call in, not even another VM of the same network. Switch off the database rule and the query from web-1 is dropped at db-1.
- **The lowest priority number wins:** every rule has a priority from 0 to 65535, and 1000 unless you set one. Of the rules that match a connection, only the one with the lowest number is applied. deny-ssh at 1500 loses to allow-ssh at 1000, so the scanner gets in; at 900 it wins. At the same priority, a deny beats an allow.
- **Network tags choose the targets:** a rule applies to every VM in the network unless it names target tags. allow-https targets the tag web, and allow-db-from-web names web as its source tag. Rename the tag on web-1 to frontend and both rules stop matching, while allow-ssh, which targets all instances, still applies. A VM can carry up to 64 tags, and they can be edited while it runs.
- **Rules are stateful:** when a rule allows a connection, the replies are allowed automatically. No rule is needed for reply ports, and none can deny them. Google Cloud tracks each connection and treats it as active while at least one packet is sent every 10 minutes.
- **Rules are enforced at each VM:** rules are implemented on the VMs themselves, so they also control traffic between two VMs of the same network. The query from web-1 to db-1 is checked twice: as egress when it leaves web-1, which the implied allow passes, and as ingress when it arrives at db-1. A rule change affects new connections only.

## Try it

1. Press play at the defaults: the tag web, the database rule on and deny-ssh at priority 1500. All three connections get through, the scanner's SSH too. **Connections allowed** reads 3.
2. Set **Priority of deny-ssh** to 1000. A deny beats an allow of the same priority. **Connections allowed** reads 2 and **SSH from the internet** reads denied.
3. Switch off **Database allow rule**. The query is dropped at db-1 by the implied deny. **Connections allowed** reads 1.
4. Switch **Database allow rule** back on and set **Web VM network tag** to frontend. Neither allow rule finds web-1 any more. **Connections allowed** reads 0.

## Sources

- [VPC networks (Google Cloud VPC docs)](https://docs.cloud.google.com/vpc/docs/vpc): networks, with their routes and firewall rules, are global resources and subnets are regional; resources in a network communicate on internal addresses subject to firewall rules; rules are implemented on the VMs themselves; custom mode networks are recommended for production
- [Subnets (Google Cloud VPC docs)](https://docs.cloud.google.com/vpc/docs/subnets): each network consists of regional subnets with their own IP ranges; auto mode ranges come from 10.128.0.0/9
- [Routes (Google Cloud VPC docs)](https://docs.cloud.google.com/vpc/docs/routes): a subnet route is created for each subnet range and applies to the whole network; the system-generated default route sends 0.0.0.0/0 to the default internet gateway
- [VPC firewall rules (Cloud NGFW docs)](https://docs.cloud.google.com/firewall/docs/firewalls): direction, action, priority from 0 to 65535 with a default of 1000, targets and sources by network tag or service account, stateful connection tracking, pre-populated rules of the default network
- [Evaluation order for firewall policies and rules (Cloud NGFW docs)](https://docs.cloud.google.com/firewall/docs/firewall-policies-rule-eval-order): rules whose targets do not match are disregarded, the rest are evaluated from the highest priority down, a deny is enforced over an allow of the same priority, and the implied action denies ingress to a VM and allows egress
- [Add network tags (Google Cloud VPC docs)](https://docs.cloud.google.com/vpc/docs/add-remove-network-tags): up to 64 tags per VM, edited without stopping the VM; a delay of a few seconds, rarely minutes, for rules that use source tags
- [Use VPC firewall rules (Cloud NGFW docs)](https://docs.cloud.google.com/firewall/docs/using-firewalls): creating and listing rules with gcloud; 35.235.240.0/20 as the source range for SSH through Identity-Aware Proxy
- [VPC firewall rules logging overview (Cloud NGFW docs)](https://docs.cloud.google.com/firewall/docs/vpc-firewall-rules-logging-overview): logging records connections a rule allowed or denied and is not supported for the implied rules
- [gcloud compute firewall-rules create (Google Cloud SDK docs)](https://docs.cloud.google.com/sdk/gcloud/reference/compute/firewall-rules/create): the flags used in the commands shown here
