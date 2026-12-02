## Overview

TCP turns a network that loses packets into a reliable stream of bytes. This lesson follows one download, 58,400 bytes in 40 segments of 1,460 bytes, from a server to your laptop, and reads it the way a packet trace shows it. Every byte has a **sequence number**; the receiver sends back **acknowledgments**; the receiver's **window** says how much it can take; and the sender's **congestion window** says how much it dares to send before hearing back. A lost segment is repaired either quickly, by **fast retransmit**, or slowly, by the **retransmission timer**, and which one happens can turn 200 ms into 1,200 ms. This is a teaching model: the server sends a round trip's worth of segments at a time, and the window rules follow the RFCs in simplified form.

## How it works

- **Sequence and acknowledgment numbers:** every byte of the stream is numbered. The SYN takes one number, so the data starts one after the initial sequence number; tools show it as relative sequence 1. A segment carrying bytes 1 to 1,460 is shown as seq 1:1461. The receiver acknowledges cumulatively: ack 5841 means it has every byte before 5,841 and expects 5,841 next. Initial sequence numbers are chosen unpredictably, so a trace's absolute numbers differ every time.
- **The receive window:** every ACK carries the receiver's window: how many more bytes it can accept beyond the ACK. The sender may not have more unacknowledged data in flight than that. The header field is 16 bits, at most 65,535 bytes; the window scale option, agreed in the handshake, allows up to 1 GiB. A small window caps the speed at one window per round trip, whatever the network could carry. This is flow control.
- **Duplicate ACKs and fast retransmit:** when segment 5 is lost, segments 6 to 12 still arrive, and each makes the receiver repeat ack 5841, the start of the hole. Three duplicate ACKs tell the sender that data is getting through but one segment is missing, so it resends segment 5 at once and halves its congestion window, without waiting for a timer.
- **Retransmission timeouts:** if too few segments follow a loss to produce three duplicate ACKs, typically the last segments of a transfer, only the retransmission timer can tell. Its timeout is computed from measured round trips but rounded up to at least 1 second, and doubles on each further timeout; after it fires the window drops to one segment. Losing the last segment costs a full second, even on a 40 ms path.
- **Slow start and congestion avoidance:** the congestion window starts small, 4 segments here, and grows by one segment for every segment acknowledged, so it doubles each round trip: 4, 8, 16, 32. After a loss the sender sets a threshold at half the data in flight; below it the window keeps doubling, above it the window grows by about one segment per round trip. CUBIC, the default in Linux, Windows and Apple systems, grows and backs off differently, but responds to loss in the same way.

## Try it

1. Press play at the defaults: a 40 ms round trip, nothing lost, a 64-segment receive window. The window doubles from 4 to 8, 16 and then 32 segments. **Transfer time** reads 200 ms: **Round trips** 5, one for the handshake and four for the data. **Largest window** reads 32 segments.
2. Set **Lose a segment** to Segment 5 (early). Seven later segments arrive and produce duplicate ACKs, so the server resends segment 5 at once. **Fast retransmits** reads 1 and **Retransmissions** 1, and **Transfer time** grows to 320 ms as the halved window rebuilds.
3. Set **Lose a segment** to Segment 40 (the last). Nothing follows it, so there are no duplicate ACKs, and the server waits for its timer. **Timeouts** reads 1 and **Transfer time** jumps to 1,200 ms.
4. Set **Lose a segment** back to None and **Receive window** to 4 segments. The receiver now caps every round trip at 4 segments. **Largest window** reads 4 segments and **Transfer time** 440 ms: 10 round trips of data instead of 4.
5. Set **Receive window** back to 64 and **Round trip time** to 200 ms. The same 5 round trips each take five times as long. **Transfer time** reads 1,000 ms; **Round trips** is still 5.

## Model limits

This is a teaching model, not a TCP implementation. The server sends a whole round trip's segments at once and the client acknowledges each round once, where real receivers often acknowledge every second segment and senders pace segments out. Only one segment is ever lost, never reordered or duplicated. Fast recovery is reduced to resending the hole and continuing from half the window; selective acknowledgment is assumed, so only the hole is resent. The initial window of 4 segments is this model's choice. The timeout uses the first-sample estimate of three round trips with the 1-second floor.

## Sources

- [RFC 9293: Transmission Control Protocol (2022)](https://www.rfc-editor.org/rfc/rfc9293.html): 3.1 Header Format (Acknowledgment Number, Window); 3.4 Sequence Numbers (cumulative acknowledgment; SYN and FIN in sequence space); 3.4.1 Initial Sequence Number Selection; 3.5 Establishing a Connection
- [RFC 7323: TCP Extensions for High Performance (2014)](https://www.rfc-editor.org/rfc/rfc7323.html): 1.1 and 2 Window Scale Option (shift count up to 14, windows up to 1 GiB)
- [RFC 6298: Computing TCP's Retransmission Timer (2011)](https://www.rfc-editor.org/rfc/rfc6298.html): 2.2 and 2.3 (RTO = SRTT + max(G, 4 x RTTVAR)), 2.4 (round up to 1 second), 5.5 (back off by doubling)
- [RFC 5681: TCP Congestion Control (2009)](https://www.rfc-editor.org/rfc/rfc5681.html): 3.1 Slow Start and Congestion Avoidance; 3.2 Fast Retransmit/Fast Recovery (three duplicate ACKs)
- [RFC 9438: CUBIC for Fast and Long-Distance Networks (2023)](https://www.rfc-editor.org/rfc/rfc9438.html): Abstract (default in Linux, Windows and Apple stacks); 4.6 Multiplicative Decrease (0.7)
