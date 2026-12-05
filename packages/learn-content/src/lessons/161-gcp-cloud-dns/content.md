## Overview

Cloud DNS hosts DNS zones on Google's name servers. A public zone is visible to the internet; a private zone answers only the VPC networks you authorise. When a VM looks up a name, Cloud DNS checks a fixed list of places in order and stops at the first that matches. That is why one name can have different answers in different networks, and why a private zone can hide a public record. Here a team owns example.com and three names are looked up. You choose the private zone attached to the network vpc-a, whether a forwarding zone sends corp.example.com to an on-premises name server, and where the query comes from.

The model keeps to A records and these three names. Neither network has an outbound server policy or a response policy, none of the names is a Compute Engine internal DNS name, the on-premises server always answers, and caching is ignored. The names and addresses are this example's.

## How it works

- **Public and private zones:** a public zone is served by Cloud DNS's public name servers to anyone. A private zone holds records that only the VPC networks on its list can query, through each VM's metadata server at 169.254.169.254. A network that is not on the list never sees the zone.
- **A fixed resolution order:** for a VM, Cloud DNS looks in turn at the network's outbound server policy, its response policy rules, the managed private zones authorised for the network, Compute Engine internal DNS, and last public DNS. The first place that matches gives the answer.
- **Longest suffix wins:** among the zones a network may query, Cloud DNS uses the one whose name matches the most of the name asked for. For db.corp.example.com, a zone named corp.example.com beats a zone named example.com.
- **A private zone hides the public one:** once a private zone is chosen, only its records count. If it has no record for the name, the answer is NXDOMAIN, even when a public zone has one. A private zone example.com that holds only api makes www.example.com vanish inside vpc-a.
- **Forwarding zones ask another server:** a forwarding zone is a private zone with forwarding targets in place of records. Queries for its names go to those name servers, on-premises over Cloud VPN or Cloud Interconnect, by default from the range 35.199.192.0/19. If no target responds, the answer is SERVFAIL.
- **Split horizon by network:** a private zone may overlap a public zone, so one name can return an internal address inside an authorised network and a public address everywhere else. Here api.example.com is 10.128.0.20 from vpc-a and 203.0.113.20 from vpc-b or the internet.

## Try it

1. Press play at the defaults: private zone example.com, no forwarding zone, a VM in vpc-a. **Names resolved** reads 1 of 3 and **www.example.com** reads NXDOMAIN, private zone.
2. Switch on **Forward corp.example.com**. **db.corp.example.com** reads on-prem: 192.168.10.5 and **Names resolved** 2 of 3.
3. Set **Private zone for vpc-a** to api.example.com. **www.example.com** reads public: 203.0.113.10 and **Names resolved** 3 of 3.
4. Set **Query from** to Internet client. **api.example.com** reads public: 203.0.113.20 and **Names resolved** 2 of 3.

## Sources

- [Name resolution order (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/vpc-name-res-order): the VPC name resolution order for a VM: outbound server policy, response policy rules, managed private zones by longest-suffix matching (a private zone returns its record or NXDOMAIN, a forwarding zone forwards or returns SERVFAIL, a peering zone restarts in the target network), Compute Engine internal DNS, then public DNS
- [DNS zones overview (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/zones/zones-overview): forwarding zones and their targets, the 35.199.192.0/19 source range, the 60 second cache, overlapping zones, NXDOMAIN from a private zone even when a public zone has the record, the split horizon example, peering zones
- [Key terms (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/key-terms): public zone, private zone and its authorised networks, the metadata server 169.254.169.254, forwarding zone, peering zone, response policy
- [Cloud DNS overview (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/overview): public and private zones, inbound and outbound forwarding, what an outbound server policy stops resolving, anycast name servers, negative caching of up to 15 minutes in many resolvers
- [Best practices for Cloud DNS (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/best-practices): prefer a forwarding zone to an alternative name server for on-premises names; allow and route 35.199.192.0/19 on-premises; use DNS peering when several VPC networks need the same on-premises servers
- [Troubleshoot Cloud DNS (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/troubleshooting): checking a private zone's networks and suffix, dig against 169.254.169.254, SERVFAIL when forwarding targets do not answer within 4 seconds
- [Quotas and limits (Cloud DNS docs)](https://docs.cloud.google.com/dns/quotas): 10,000 managed zones per VPC network, one response policy per network with up to 10,000 rules, 50 forwarding targets per forwarding zone
- [Overview of internal DNS (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/internal-dns): internal DNS names of the form INSTANCE_NAME.ZONE.c.PROJECT_ID.internal, resolvable in the same VPC network and project
- [Create, modify, and delete zones (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/zones) and [Create a forwarding zone (Cloud DNS docs)](https://docs.cloud.google.com/dns/docs/zones/forwarding-zones): the gcloud dns managed-zones create flags for private and forwarding zones
