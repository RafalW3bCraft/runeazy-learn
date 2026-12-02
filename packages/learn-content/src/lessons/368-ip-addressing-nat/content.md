## Overview

Every packet carries a source and a destination address. This lesson follows packets from app servers in a private subnet, 10.0.1.0/24, to a database next to them and to a payment API on the internet. On the way you meet the three things that decide whether a packet gets through: the **prefix** that says which addresses are local, the **NAT gateway** that lets a private subnet share public IPv4 addresses, and the **port pool** that a busy gateway can run out of. Then you switch to IPv6, where nothing is translated. The connection rates are illustrative; the per-address limit is the one AWS documents for its NAT gateway.

## How it works

- **Addresses and prefixes:** an IPv4 address is 32 bits, written as four bytes. A prefix such as 10.0.1.0/24 says the first 24 bits name the network. A host sends a packet straight to any address that shares those bits, and everything else to its default route, the gateway. The most specific matching route wins.
- **Private addresses and NAT:** 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16 are private: any network may use them, so the internet cannot route to them (RFC 1918). A NAT that also translates ports (NAPT, RFC 3022) rewrites each outgoing connection's private address and port to a public address and a free port, and remembers the pair so the reply can be translated back. Traditional NAT is outbound only: a packet from outside that matches no mapping has nowhere to go.
- **Running out of ports:** a connection to one destination (address, port and protocol) needs its own public port. AWS documents 55,000 simultaneous connections per public address to each unique destination. By Little's law the ports in use are the rate of new connections times how long each holds its port, so 600 a second held for 120 s need 72,000. Past the pool, new connections fail. More public addresses, or connections reused for longer, fix it.
- **Mappings expire:** a mapping lives only while traffic keeps it alive. RFC 4787 says a UDP mapping must last at least two minutes and recommends five; RFC 5382 asks at least 2 hours 4 minutes for an idle established TCP connection. Real gateways can be shorter: AWS's NAT gateway times out a connection idle for 350 seconds. Keepalives must be more frequent than the shortest idle limit on the path.
- **IPv6: an address for everything:** an IPv6 address is 128 bits, and a subnet is normally a /64, leaving 64 bits for the interface (RFC 4291). Every server gets a global address, so nothing is translated and there is no shared port pool. Reachable is not the same as open: a gateway's firewall still drops traffic nobody inside asked for (RFC 6092). Dual-stack clients try IPv6 first and start IPv4 about 250 ms later if it has not answered (RFC 8305).

## Try it

1. Press play at the defaults: IPv4 behind NAT, 300 new connections a second, each port held 120 s, one public address. **New connections failing** reads 0% and **Ports in use** reads 36,000 of 55,000.
2. Set **New connections** to 600. **Ports in use** reads 55,000 of 55,000 and **New connections failing** reads 24%.
3. Set **Public addresses** to 2. **New connections failing** reads 0% and **Ports in use** reads 72,000 of 110,000.
4. Set **Public addresses** back to 1 and **Port held for** to 30 s. **Ports in use** reads 18,000 of 55,000 and **New connections failing** reads 0%.
5. Set **Port held for** back to 120 s and **Address family** to IPv6, no NAT. **Ports in use** reads no shared pool and **Source the API sees** reads each server.

## Model limits

This is a teaching model. Every connection here goes to one destination, so each needs a public port of its own; a gateway that reuses a port for different destinations can carry more connections in total. The model is in steady state: a port is held for a fixed time, and a connection that finds no free port fails at once rather than waiting. The 55,000 figure is AWS's documented limit for its NAT gateway (November 2026); other NATs differ. Addresses are from the documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32).

## Sources

- [RFC 1918: Address Allocation for Private Internets](https://www.rfc-editor.org/rfc/rfc1918.html): 3 Private Address Space
- [RFC 3022: Traditional IP Network Address Translator](https://www.rfc-editor.org/rfc/rfc3022.html): 2 Overview of traditional NAT (sessions are outbound); 2.2 Overview of NAPT
- [RFC 4787: NAT Behavioral Requirements for Unicast UDP](https://www.rfc-editor.org/rfc/rfc4787.html): 4.1 REQ-1 (endpoint-independent mapping); 4.3 REQ-5 (UDP mapping timer at least two minutes; five or more recommended)
- [RFC 5382: NAT Behavioral Requirements for TCP](https://www.rfc-editor.org/rfc/rfc5382.html): 5 REQ-5 (established idle timeout at least 2 hours 4 minutes)
- [RFC 4291: IP Version 6 Addressing Architecture](https://www.rfc-editor.org/rfc/rfc4291.html): 2.5.1 Interface Identifiers (64 bits)
- [RFC 6092: Simple Security in IPv6 Residential CPE](https://www.rfc-editor.org/rfc/rfc6092.html): 2.3 Transport Layer Protocols (not forwarded unless solicited)
- [RFC 8305: Happy Eyeballs Version 2](https://www.rfc-editor.org/rfc/rfc8305.html): 2 Overview; 5 Connection Attempts (250 ms)
- [AWS: NAT gateway basics](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-basics.html) (55,000 per address per unique destination; up to 8 addresses); [NAT gateway metrics](https://docs.aws.amazon.com/vpc/latest/userguide/metrics-dimensions-nat-gateway.html) (ErrorPortAllocation); [Troubleshoot NAT gateways](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-troubleshooting.html) (350 seconds idle)
