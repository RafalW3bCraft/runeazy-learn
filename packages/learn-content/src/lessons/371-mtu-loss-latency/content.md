## Overview

Two problems make a network path feel broken while every link is up. The first is size: each link carries packets only up to its **MTU**, and a tunnel in the middle shrinks it, so a large packet can vanish while small ones pass. The second is rate: TCP slows down whenever it loses a packet, and how much it slows depends on the loss rate and the round trip time. This lesson downloads a 10 MB file across a path with an optional VXLAN tunnel, then adds loss and distance. It is a teaching model: the MTU arithmetic is exact, and the throughput is the standard estimate, not a measurement.

## How it works

- **Packet size and the MTU:** a link's MTU is the largest IP packet it carries; Ethernet's is 1,500 bytes. A TCP segment over IPv4 has 40 bytes of headers, so its payload (the MSS) is at most 1,460. VXLAN wraps each packet in an outer IPv4 header (20), UDP (8), the VXLAN header (8) and the inner Ethernet header (14): 50 bytes, leaving 1,450 for the original packet. TCP sets Don't Fragment, so a router drops a packet that does not fit rather than splitting it.
- **Path MTU discovery:** the router that drops a too-big packet with Don't Fragment set sends ICMP Destination Unreachable, code 4, "fragmentation needed and DF set", with the next link's MTU; the sender lowers its estimate and resends smaller (RFC 1191). IPv6 routers never fragment: they send ICMPv6 Packet Too Big (RFC 8200, RFC 8201), and every IPv6 link carries at least 1,280 bytes.
- **Black holes and how to avoid them:** if a firewall drops those ICMP messages, the sender never learns. Small packets, such as the handshake and the request, pass; full-size data never arrives, and the connection hangs (RFC 2923). Two fixes avoid depending on ICMP: a router can clamp the MSS in every SYN to fit the path, and Packetization Layer PMTU Discovery probes for the size that works without relying on ICMP (RFC 8899).
- **Loss caps throughput:** standard TCP halves its window on each loss, so its average window settles at roughly 1.2 / sqrt(p) segments for a loss rate p (RFC 3649). It sends about one window per round trip, so throughput is about window x MSS / RTT. 0.1% loss gives about 38 segments; a hundred times less loss gives ten times the throughput.
- **Latency multiplies it:** the same window per round trip means throughput falls in proportion to the RTT: a path four times as long is four times as slow at the same loss. RFC 6349 writes the window limit as throughput = window x 8 / RTT, and to fill a link a sender needs a window of at least the bandwidth-delay product.

## Try it

1. Press play at the defaults: no tunnel, ICMP allowed, no fix, 50 ms, no loss. **Download** reads 0.9 s and **Throughput** reads 100 Mb/s.
2. Set **Tunnel** to VXLAN (MTU 1450). **Download** reads 0.95 s and **Packet size sent** reads 1450 bytes.
3. Set **ICMP from routers** to Blocked. **Download** reads hangs and **Too big, dropped** reads every data packet.
4. Set **Fix** to Clamp the MSS. **Download** reads 0.9 s and **Too big, dropped** reads none.
5. Set **Tunnel** to None (MTU 1500), **Fix** to None, **ICMP from routers** to Allowed and **Packet loss** to 0.1%. **Throughput** reads 8.9 Mb/s and **Average window** reads 37.9 segments.
6. Set **Round trip time** to 200 ms. **Throughput** reads 2.2 Mb/s and **Download** reads 36.5 s.

## Model limits

This is a teaching model. The download is the handshake, the request, any PMTUD round trip, then 10 MB at a steady rate; slow start, timeouts and the receiver's window are left out, and the 100 Mb/s link is the only other cap. The loss estimate is RFC 3649's description of standard TCP; newer congestion control such as CUBIC or BBR responds to loss differently. The 50-byte VXLAN overhead is the sum of the headers RFC 7348 describes for an IPv4 underlay, without a VLAN tag. With ICMP blocked the model hangs for ever; real stacks may eventually recover by probing smaller sizes.

## Sources

- [RFC 1191: Path MTU Discovery](https://www.rfc-editor.org/rfc/rfc1191.html): 2 Protocol overview (DF set; "fragmentation needed and DF set"); 4 Router specification (Next-Hop MTU)
- [RFC 2923: TCP Problems with Path MTU Discovery](https://www.rfc-editor.org/rfc/rfc2923.html): 2.1 Black Hole Detection
- [RFC 8200: IPv6](https://www.rfc-editor.org/rfc/rfc8200.html): 4.5 Fragment Header (only source nodes fragment); 5 Packet Size Issues (1280); [RFC 8201](https://www.rfc-editor.org/rfc/rfc8201.html): 1 Introduction (Packet Too Big)
- [RFC 8899: Packetization Layer Path MTU Discovery](https://www.rfc-editor.org/rfc/rfc8899.html): 1.2 (does not rely on PTB messages)
- [RFC 7348: VXLAN](https://www.rfc-editor.org/rfc/rfc7348.html): 4.3 (VTEPs must not fragment; MTU must allow for encapsulation); 5 VXLAN Frame Format
- [RFC 3649: HighSpeed TCP](https://www.rfc-editor.org/rfc/rfc3649.html): 1 Introduction (average window roughly 1.2/sqrt(p) segments)
- [RFC 6349: Framework for TCP Throughput Testing](https://www.rfc-editor.org/rfc/rfc6349.html): 1.2 Terminology (bandwidth-delay product); 3.3.1 (TCP throughput = RWND x 8 / RTT)
