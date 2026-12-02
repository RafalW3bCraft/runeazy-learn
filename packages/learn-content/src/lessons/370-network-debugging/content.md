## Overview

A request fails and the only evidence is an error. Each layer it crosses can be the one that broke: the name, the route, the port, TLS, or the size of the packets. Each tool sees some of those layers and is blind to others, and a tool that "works" can mislead. This lesson breaks one request to https://shop.example/ in six ways and runs six tools against each. Switch **Fault** and **Tool** to see what each prints, or run the commands in the terminal. The outputs are written the way the real tools print them; exact wording and timings vary between versions.

## How it works

- **Work up the layers:** a request needs, in order, an address for the name, a route to it, a port that answers, a TLS handshake that succeeds, and packets of every size getting through. Test them in that order with the tool that sees each one, and stop at the first that fails: everything above it will fail too.
- **Names: dig:** dig shows the resolver's status line. NOERROR with an answer means the name is fine; NXDOMAIN means the name does not exist. curl reports a name failure as exit code 6, could not resolve host, at once.
- **Reachability: ping and traceroute:** ping sends ICMP echo requests; traceroute sends probes with a time to live of 1, 2, 3 and so on and lists the routers whose ICMP time exceeded comes back, printing * where nothing answers. A route that drops packets after hop 3 shows as stars from hop 4. But ping and traceroute use ICMP and UDP, not your TCP port: a successful ping says nothing about port 443.
- **Ports: refused or filtered:** a host with nothing listening on a port answers a SYN with RST (RFC 9293, 3.10.7.1), so curl fails in one round trip with exit 7, connection refused. A firewall that silently drops the SYN gives no answer at all: the client retransmits the SYN until it gives up, and curl reports a timeout, exit 28. Linux's default 6 SYN retries end an attempt after about two minutes, so a time limit on curl is worth setting.
- **TLS and packet size:** curl -v prints each TLS step; an expired certificate stops it with exit 60. A path MTU black hole lets the handshake and the small ClientHello through and loses the server's full-size reply, so curl hangs after the ClientHello. ping with Don't Fragment and a full-size packet, -M do -s 1472, shows it: small pings pass, full-size ones get no reply. tcpdump shows what actually crossed the wire in every case.

## Try it

1. Press play at the defaults: nothing listening on 443, tool curl -v. **curl exit code** reads 7 and **Fails at** reads port (closed).
2. Set **Tool** to tcpdump. **This tool shows the fault** reads yes: a SYN goes out and an RST comes straight back.
3. Set **Fault** to Firewall drops port 443 and **Tool** to curl -v. **curl exit code** reads 28 and **curl gave up after** reads 10 s.
4. Set **Tool** to ping. **This tool shows the fault** reads no: ping gets every reply, because the firewall drops only TCP port 443.
5. Set **Fault** to Route drops after hop 3 and **Tool** to traceroute. **This tool shows the fault** reads yes and **Fails at** reads route.
6. Set **Fault** to Path MTU black hole and **Tool** to ping -M do -s 1472. **This tool shows the fault** reads yes and **curl exit code** reads 28.

## Model limits

This is a teaching model with one fault at a time; real outages often stack two. Tool output follows the real tools' formats, but wording, timings and exit messages vary between versions and operating systems, and curl is run with --max-time 10. traceroute uses its default UDP probes, which the firewall here drops along with port 443. "This tool shows the fault" is a judgement about whether the output points at the cause: yes, partly (something is wrong but not what), or no. Addresses are from the documentation ranges.

## Sources

- [curl man page](https://curl.se/docs/manpage.html): Exit codes (6, 7, 28, 35, 60); -v, --verbose; --connect-timeout
- [traceroute(8)](https://man7.org/linux/man-pages/man8/traceroute.8.html): DESCRIPTION (TTL from 1, ICMP time exceeded, * for no reply); -m max_ttl (default 30)
- [ping(8)](https://man7.org/linux/man-pages/man8/ping.8.html): DESCRIPTION (ICMP ECHO_REQUEST); -M do (set DF); -s packetsize
- [ss(8)](https://man7.org/linux/man-pages/man8/ss.8.html): -t, -i (internal TCP information), -n
- [Linux kernel ip-sysctl: tcp_syn_retries](https://docs.kernel.org/networking/ip-sysctl.html): default 6; final timeout for an active connection attempt about 131 seconds (kernel 7.4 documentation)
- [RFC 9293: TCP](https://www.rfc-editor.org/rfc/rfc9293.html): 3.5.2 Reset Generation; 3.10.7.1 CLOSED STATE (an incoming segment not containing a RST causes a RST)
- [RFC 792: ICMP](https://www.rfc-editor.org/rfc/rfc792.html): Time Exceeded Message (code 0, time to live exceeded in transit)
