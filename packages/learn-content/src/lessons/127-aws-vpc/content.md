## Overview

An Amazon VPC is a private network in AWS. Its subnets have route tables that decide where each packet goes, and two kinds of firewall filter traffic: network ACLs at the edge of each subnet and security groups on each instance. Here a web instance at 10.0.1.25, in the 10.0.1.0/24 subnet of a VPC using 10.0.0.0/16, has three connections to make: answer an HTTPS request from a client on the internet, download a package from a mirror on the internet, and query a database at 10.0.2.40 in another subnet. You choose the subnet's default route, whether the instance has a public IPv4 address, and whether the network ACL allows ephemeral ports. The addresses are documentation ranges.

## How it works

- **The longest matching route wins:** a route table sends each packet by the most specific route that matches its destination. 10.0.2.40 matches both 10.0.0.0/16, the local route every VPC route table has, and 0.0.0.0/0; the /16 is longer, so database traffic stays inside the VPC whatever the default route is.
- **A public subnet routes to an internet gateway:** a subnet whose route table sends 0.0.0.0/0 to an internet gateway is a public subnet; one without such a route is private. Without any default route, only the local route is left and nothing outside the VPC can be reached.
- **The internet needs a public address:** an internet gateway connects an instance to the internet only if it has a public IPv4 address, or an IPv6 address. Without one, the instance in a public subnet can neither be reached nor reach out.
- **A NAT gateway only lets connections out:** in a private subnet, a route to a NAT gateway lets the instance open connections to the internet, such as the download, but the instance can't receive unsolicited inbound connections, so the HTTPS request from outside never arrives.
- **Network ACLs are stateless:** network ACLs are checked as traffic enters and leaves the subnet and keep no state, so each reply needs a rule of its own. Replies go to the client's ephemeral port, which can be anywhere from 1024 to 65535 depending on the client; with no rule for those ports every reply is dropped and all three connections fail.
- **Security groups remember connections:** security groups are stateful: if a request is allowed in or out, its reply is allowed back automatically. The instance's group only needs an inbound rule for HTTPS on 443.

## Try it

1. Press play at the defaults: a route to the internet gateway, a public address and an ACL allowing ephemeral ports. **Flows completed** reads 3.
2. Switch off **Public IPv4 address**. The internet gateway has no address to translate. **Flows completed** reads 1: only the database query still works.
3. Set **Default route** to the NAT gateway. The download works again through the NAT gateway; the inbound request still cannot reach the instance. **Flows completed** reads 2.
4. Set **Default route** back to the internet gateway, switch **Public IPv4 address** on and **ACL allows ephemeral ports** off. Every request leaves, but no reply gets back. **Flows completed** reads 0.

## Sources

- [How route priority works (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/route-tables-priority.html): traffic goes by the most specific matching route, the longest prefix match
- [Configure route tables and subnets (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html): a public subnet has a direct route to an internet gateway; a private subnet needs a NAT device to reach the internet; every route table has a local route for the VPC
- [Enable internet access using an internet gateway (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html): resources in public subnets connect to, and can be reached from, the internet if they have a public IPv4 or an IPv6 address
- [NAT gateways (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html): instances in private subnets connect out through a public NAT gateway but can't receive unsolicited inbound connections; charged for each hour it is available and each gigabyte it processes ([pricing for NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html))
- [Control subnet traffic with network ACLs and custom network ACLs (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html): ACLs are evaluated as traffic enters and leaves a subnet, are stateless, evaluate rules from the lowest number with the first match applied, and deny unmatched traffic with the * rule; ephemeral port ranges by client, and 1024-65535 to cover them (https://docs.aws.amazon.com/vpc/latest/userguide/custom-network-acl.html)
- [Security groups (Amazon VPC docs)](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html): security groups are stateful; responses to allowed traffic are allowed regardless of rules
