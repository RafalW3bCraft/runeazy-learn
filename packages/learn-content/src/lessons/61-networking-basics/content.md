## Overview

Every web page, message and video call travels as small **packets** of data, passed from machine to machine across the internet. This first topic follows them: how a packet finds its way, how two programs on two machines find each other, and the two ways of sending data that almost everything is built on, **TCP** and **UDP**.

The running example is a home. Your laptop loads a shop's home page, 250 KB, from the shop's server at `203.0.113.10`. Your phone, on the same Wi-Fi, is on a video call. Both go through your home router, your internet provider's router and the routers of the internet. A round trip to the shop, there and back, takes 40 ms.

You will see why a page that is only 250 KB still takes 7 round trips, why a faster broadband line barely helps when the server is far away, and why a video call would rather lose a frame than wait for it. Client and server, HTTP and HTTPS, and DNS come next, and each builds on what you learn here.

## How it works

- **IP addresses and packets:** data is cut into packets of up to about 1,500 bytes. Each packet carries a header with the address it comes from and the address it goes to, like an envelope. An IPv4 address is four numbers from 0 to 255, such as `203.0.113.10`: about 4.3 billion addresses in all. IPv6 addresses are much longer, so there are enough for every device. The 250 KB page is about 172 packets.
- **Routers and hops:** no machine knows the whole way. A router reads a packet's destination, looks it up in its routing table and passes it to the next router: one **hop**. Your page crosses your home router, your provider's router and router A to reach the shop. If a router fails, the others learn new routes and send packets another way, often a longer one. Each hop lowers a counter in the packet (the TTL), so a packet that loops is dropped; `traceroute` uses that to list the hops.
- **Ports:** an address finds the machine; a port, a number from 0 to 65535, finds the program on it. The shop's web server listens on port 443 (HTTPS), DNS on 53, SSH on 22. Your laptop picks a free port of its own for each connection, such as 51200. A connection is known by four things: both addresses and both ports.
- **The TCP handshake:** before TCP sends any data, the two sides agree to talk. The laptop sends SYN, the server answers SYN-ACK, the laptop sends ACK. That costs one full round trip, 40 ms here, before the first byte of the request; HTTPS with TLS 1.3 then adds one more for encryption (see HTTP and HTTPS). Every round trip is paid in time set by distance, and no bandwidth makes it shorter.
- **Reliable delivery:** TCP numbers every byte. The receiver acknowledges what it got (ACK), puts packets back in order, and asks again for what is missing; the sender resends it. Nothing is lost and nothing is out of order, but a lost packet costs at least one more round trip, and everything behind it waits (**head-of-line blocking**). TCP also starts slowly, about 14 KB in the first round trip and twice as much each round trip after, and slows down when packets are lost, so it does not flood the network.
- **UDP:** a packet with ports and nothing else: no handshake, no acknowledgements, no resending, no order. What arrives arrives, at once; what is lost is gone. That suits things that are small or live: DNS questions, video and voice calls, online games, where a late frame is worse than a missing one. **QUIC**, the protocol under HTTP/3, runs on UDP and does its own resending, stream by stream.
- **Latency and bandwidth:** latency is how long one packet takes to get there, set mostly by distance: light in fibre covers about 200 km a millisecond, so London to New York and back takes at least 56 ms. Bandwidth is how much data a second the line can carry. A small page waits on round trips, so latency rules it; a big download waits on bandwidth. **Packet loss** makes both worse for TCP, which resends, and costs UDP only the lost packets.
- **NAT and private addresses:** there are not enough IPv4 addresses for every device, so homes and offices use private ones (`192.168.x.x`, `10.x.x.x`, `172.16.x.x` to `172.31.x.x`) that only work inside. The home router has one public address, `198.51.100.7`, and swaps it in on the way out, using the port to remember which device each answer is for: Network Address Translation. A device behind NAT can call out, but nobody outside can call it first unless the router forwards a port to it.

## Real world

Google designed QUIC, a transport protocol built on UDP, because TCP lives in every operating system's kernel and in the middleboxes along the way, and is slow to change. QUIC joins its handshake with the encryption one, so a new connection costs one round trip and a repeat visit none, and a lost packet holds up only the stream it belongs to.

Google's 2017 paper reports that QUIC cut Google Search latency by 8.0% on desktop and 3.6% on mobile, and YouTube rebuffers by 18.0% and 15.3%. It carried over 30% of Google's egress traffic, about 7% of the internet's. QUIC became an IETF standard (RFC 9000) in 2021, and HTTP/3 runs on it.

## Try it

1. Press play and watch the home at the defaults. Page requests go from **YOUR LAPTOP** through the **HOME ROUTER (NAT)**, the **ISP ROUTER** and **ROUTER A** to the **SHOP SERVER**, and the page comes back. **Page load time** settles at 380 ms: 7 round trips of 40 ms, plus 100 ms to send 250 KB. Call packets flow from **YOUR PHONE** to the **CALL SERVER**, with **Call delay** near 25 ms and **Frames lost** at 0%.
2. Drag **Round trip time** to 200 ms. **Page load time** jumps to 1,500 ms, about four times as long, because each of the 7 round trips now takes 200 ms. **Call delay** rises to about 105 ms: a call packet only goes one way, so it waits half a round trip.
3. Drag **Bandwidth** from 20 to 100 Mbit/s. Five times the bandwidth, and **Page load time** only falls from 1,500 to 1,420 ms. Sending 250 KB took 100 ms and now takes 20 ms, but the 7 round trips still take 1,400 ms.
4. Drag **Packet loss** to 5%. **Retransmissions / s** on the server climbs and **Page load time** rises to about 3,000 ms: each lost packet is sent again, and that costs one more round trip of 200 ms. The UDP call does not wait: **Frames lost** shows a few percent, and **Call delay** stays near 105 ms.
5. Set **Call sent over** to **TCP**. **Frames lost** falls to 0%, but **Late frames** climbs, often past 20%, and **Call delay** grows. TCP resends each lost frame and holds back every frame behind it until it arrives, so the picture freezes.

## Sources

- [The QUIC Transport Protocol: Design and Internet-Scale Deployment (Langley et al., SIGCOMM 2017)](https://storage.googleapis.com/gweb-research2023-media/pubtools/4102.pdf): Search latency -8.0% desktop / -3.6% mobile, YouTube rebuffers -18.0% / -15.3%, over 30% of Google egress and ~7% of internet traffic, June 2013 Chrome start, <0.025% in early 2014, YouTube app September 2016 (15% to over 30%), 95.3% / 4.4% (corporate firewalls), TCP delayed up to 300 ms, TLS adding two round trips
- [RFC 9000: QUIC: A UDP-Based Multiplexed and Secure Transport (May 2021)](https://www.rfc-editor.org/rfc/rfc9000.html): QUIC standardised in 2021
- [RFC 6928: Increasing TCP's Initial Window (April 2013)](https://www.rfc-editor.org/rfc/rfc6928.html): initial window of 10 segments, about 14 KB
- [RFC 1918: Address Allocation for Private Internets](https://www.rfc-editor.org/rfc/rfc1918.html): the 10/8, 172.16/12 and 192.168/16 private ranges
- [RFC 9438: CUBIC for Fast and Long-Distance Networks (August 2023)](https://www.rfc-editor.org/rfc/rfc9438.html): CUBIC is the Linux default, beta 0.7 vs Reno's 0.5
- [NGINX ngx_http_core_module: listen](https://nginx.org/en/docs/http/ngx_http_core_module.html#listen): backlog defaults to 511 outside FreeBSD, DragonFly BSD and macOS
- [Linux Documentation/networking/ip-sysctl.rst](https://github.com/torvalds/linux/blob/master/Documentation/networking/ip-sysctl.rst): tcp_syn_retries default 6, initial RTO 1 s, tcp_syn_linear_timeouts, tcp_syncookies default 1
- Linux source (torvalds/linux master): [fib_trie.c](https://github.com/torvalds/linux/blob/master/net/ipv4/fib_trie.c) longest-prefix match in fib_table_lookup; [tcp_input.c](https://github.com/torvalds/linux/blob/master/net/ipv4/tcp_input.c) out_of_order_queue red-black tree
